/**
 * InlineEditManager — session lifecycle and WebSocket upgrade handler.
 *
 * One Y.Doc + Awareness pair lives in memory per actively-edited document.
 * Sessions are garbage-collected after 5 minutes of inactivity with no
 * connected clients.
 */

import { warnThrottled } from "./log.ts";
import type * as Y from "yjs";
import * as awarenessProtocol from "y-protocols/awareness";
import type { InlineEditManager } from "@dune/plugin-api";
import type { InlineEditClient, InlineEditManagerOptions, InlineEditSession } from "./types.ts";
import { deleteYDoc, loadYDoc, persistYDoc } from "./ydoc-manager.ts";
import { connectClient } from "./ws-server.ts";
import { commitDoc, patchFrontmatterFields, splitFile } from "./commit.ts";
import { createRequestHandler, type PageEngine } from "./http.ts";
import type { WriteGuard } from "./content-trust.ts";

// ── Security limits ────────────────────────────────────────────────────────────

const GC_INTERVAL_MS = 5 * 60 * 1000; // 5 min
const SESSION_IDLE_TTL_MS = 5 * 60 * 1000;

let _gcHandle: ReturnType<typeof setInterval> | undefined;

/**
 * What the manager does with a committed edit. Not part of core's
 * `InlineEditManager` (core never calls it: the routes in `http.ts` do), but
 * kept on the object so tests and scripts can drive it directly.
 */
export interface InlineEditWriter {
  commit(sourcePath: string, author: string, authorize?: WriteGuard): Promise<void>;
  patchFields(
    sourcePath: string,
    fields: Record<string, unknown>,
    author: string,
    authorize?: WriteGuard,
  ): Promise<void>;
  /**
   * Give the manager the site's engine (page index and rebuild) so the `pages` route can index
   * a page it creates. Called from `mount()`, the first point where the engine exists.
   */
  attachEngine(engine: PageEngine): void;
}

// ── Factory ────────────────────────────────────────────────────────────────────

/**
 * Create an inline edit manager.
 *
 * @example
 * ```ts
 * const inlineEdit = createInlineEditManager({ storage, history, dataDir: "data" });
 * // in admin route:
 * return inlineEdit.handleUpgrade(req, { id: user.id, name: user.username });
 * ```
 */
export function createInlineEditManager(
  opts: InlineEditManagerOptions,
): InlineEditManager & InlineEditWriter {
  const { storage, history, dataDir, contentDir, hooks } = opts;
  const autoFlushMs = opts.autoFlushMs ?? 120_000;
  let engine: PageEngine | undefined;

  /**
   * In-memory map of sourcePath → { doc, awareness, session }.
   */
  const sessions = new Map<
    string,
    { doc: Y.Doc; awareness: awarenessProtocol.Awareness; session: InlineEditSession }
  >();

  // ── Session access ───────────────────────────────────────────────────────────

  async function getOrCreateSession(
    sourcePath: string,
    contentDir: string,
  ): Promise<{ doc: Y.Doc; awareness: awarenessProtocol.Awareness; session: InlineEditSession }> {
    const existing = sessions.get(sourcePath);
    if (existing) return existing;

    // Load current body from the content file.
    let initialBody = "";
    try {
      const raw = await storage.readText(`${contentDir}/${sourcePath}`);
      initialBody = splitFile(raw).body;
    } catch { /* new or missing file */ }

    const doc = await loadYDoc(dataDir, sourcePath, initialBody, storage);
    const awareness = new awarenessProtocol.Awareness(doc);
    const session: InlineEditSession = {
      sourcePath,
      ydocState: new Uint8Array(), // tracked via doc, not used directly
      clients: new Map(),
      flushTimer: undefined,
      lastActivity: Date.now(),
    };

    sessions.set(sourcePath, { doc, awareness, session });
    return { doc, awareness, session };
  }

  // ── Auto-flush callback ──────────────────────────────────────────────────────

  async function onFlush(sourcePath: string): Promise<void> {
    const entry = sessions.get(sourcePath);
    if (!entry) return;
    const { doc, session } = entry;

    try {
      // Only flush if anyone has connected (doc has content beyond seed).
      if (session.clients.size === 0) {
        // Persist Y.js state but don't commit to history on idle eviction.
        await persistYDoc(dataDir, sourcePath, doc, storage);
      }
    } catch { /* best-effort */ }
  }

  // ── GC ───────────────────────────────────────────────────────────────────────

  function startGc(): void {
    if (_gcHandle) return;
    _gcHandle = setInterval(() => {
      const now = Date.now();
      for (const [path, { session, doc, awareness }] of sessions) {
        if (
          session.clients.size === 0 &&
          now - session.lastActivity > SESSION_IDLE_TTL_MS
        ) {
          // Persist before evicting.
          persistYDoc(dataDir, path, doc, storage).catch((err) =>
            warnThrottled("persist", `saving ${path} before eviction failed`, err)
          );
          if (session.flushTimer !== undefined) {
            clearTimeout(session.flushTimer);
          }
          // Awareness starts its own outdated-state setInterval on
          // construction; without destroying it here, every evicted
          // document session leaks that timer for the rest of the
          // process's lifetime.
          awareness.destroy();
          doc.destroy();
          sessions.delete(path);
        }
      }
    }, GC_INTERVAL_MS);
    if (typeof Deno !== "undefined") {
      // Don't keep the process alive just for GC.
      try {
        (_gcHandle as unknown as { unref?: () => void }).unref?.();
      } catch { /* ignore */ }
    }
  }

  startGc();

  // ── Public API ───────────────────────────────────────────────────────────────

  const manager: InlineEditManager & InlineEditWriter = {
    handleUpgrade(req: Request, user: { id: string; name: string }): Response {
      if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") {
        return new Response("Expected WebSocket upgrade", { status: 426 });
      }

      // Origin check (CSWSH defence).
      const origin = req.headers.get("origin");
      if (origin) {
        try {
          const reqUrl = new URL(req.url);
          if (new URL(origin).host !== reqUrl.host) {
            return new Response("Cross-origin WebSocket rejected", { status: 403 });
          }
        } catch {
          return new Response("Cross-origin WebSocket rejected", { status: 403 });
        }
      }

      const url = new URL(req.url);
      const sourcePath = url.searchParams.get("path");
      if (!sourcePath) {
        return new Response("Missing ?path= parameter", { status: 400 });
      }

      const { socket, response } = Deno.upgradeWebSocket(req);

      // Session setup is async; we kick it off after the upgrade response is sent.
      socket.onopen = async () => {
        try {
          const { doc, awareness, session } = await getOrCreateSession(sourcePath, contentDir);

          const clientId = crypto.randomUUID();
          const client: InlineEditClient = {
            clientId,
            userId: user.id,
            name: user.name,
            color: "#3498db", // will be overridden in connectClient
            socket,
          };

          connectClient({
            socket,
            doc,
            awareness,
            session,
            client,
            dataDir,
            storage,
            autoFlushMs,
            onFlush,
          });
        } catch (err) {
          console.error("[inline-edit] session setup error:", err);
          socket.close(1011, "Server error");
        }
      };

      return response;
    },

    async commit(sourcePath: string, author: string, authorize?: WriteGuard): Promise<void> {
      const entry = sessions.get(sourcePath);

      if (!entry) {
        // No active session — read file and record a no-op revision, or skip.
        return;
      }

      const { doc } = entry;
      await commitDoc({
        doc,
        sourcePath,
        author,
        storage,
        history,
        contentDir,
        hooks,
        authorize,
      });

      // Remove the Y.js binary after a successful commit — the `.md` file is
      // now the canonical state; the draft is cleared.
      await deleteYDoc(dataDir, sourcePath, storage);
    },

    async patchFields(
      sourcePath: string,
      fields: Record<string, unknown>,
      author: string,
      authorize?: WriteGuard,
    ): Promise<void> {
      await patchFrontmatterFields({
        sourcePath,
        fields,
        author,
        storage,
        history,
        contentDir,
        hooks,
        authorize,
      });
    },

    handleRequest: (req, ctx) => requestHandler(req, ctx),

    attachEngine(e: PageEngine) {
      engine = e;
    },

    getPresence() {
      const result: import("@dune/plugin-api").DocumentPresence[] = [];
      for (const [sourcePath, { session }] of sessions) {
        if (session.clients.size === 0) continue;
        result.push({
          sourcePath,
          editors: [...session.clients.values()].map((c) => ({
            userId: c.userId,
            name: c.name,
            color: c.color,
          })),
        });
      }
      return result;
    },
  };

  const requestHandler = createRequestHandler({
    storage,
    contentDir,
    allowTsxFormat: opts.allowTsxFormat,
    allowMdxFormat: opts.allowMdxFormat,
    allowTrustedHtml: opts.allowTrustedHtml,
    engine: () => engine,
    hooks,
    maxUploadBytes: opts.maxUploadBytes,
    commit: manager.commit,
    patchFields: manager.patchFields,
  });

  return manager;
}
