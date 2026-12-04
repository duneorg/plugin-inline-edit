/**
 * The plugin's HTTP routes, below `/api/inline-edit/`.
 *
 * Core has already authenticated the editor, checked `pages.update` and the
 * origin of writes (see `InlineEditManager.handleRequest`); what is left is
 * what is specific to a page: which files this editor may write.
 *
 *   GET   content/:encodedSourcePath/source   the Markdown body, no frontmatter
 *   POST  content/:encodedSourcePath/commit   flush the live session to history and disk
 *   PATCH content/:encodedSourcePath/fields   `{ fields: { title: "…", __body: "…" } }`
 *   POST  pages                               `{ parent, title, template? }` creates a child page of `parent`
 *   POST  media                               multipart `file` + `page`: stores a file beside that page
 *
 * `:encodedSourcePath` is the URL-encoded page source path,
 * e.g. `pages%2Fabout%2Fdefault.md`.
 *
 * @module
 */

import type { HookRegistry, InlineEditRequestContext, StorageAdapter } from "@dune/plugin-api";
import { dirPathToRoute, getMimeType, isMediaFile } from "@dune/plugin-api";
import { stringify as stringifyYaml } from "@std/yaml";
import { splitFile } from "./commit.ts";
import { ContentTrustError, skipsSanitizing, type WriteGuard } from "./content-trust.ts";
import { warnThrottled } from "./log.ts";

/** Frontmatter key the admin stamps on create; the author of a page owns it. */
const PAGE_OWNER_KEY = "createdBy";

/** What the routes need from the manager that serves them. */
export interface RequestHandlerOptions {
  storage: StorageAdapter;
  contentDir: string;
  /** Roles that may write `.tsx` pages (`system.content.allow_tsx_format`); default admin only. */
  allowTsxFormat?: readonly string[];
  /** Roles that may write `.mdx` pages (`system.content.allow_mdx_format`); default admin only. */
  allowMdxFormat?: readonly string[];
  /** Roles that may write pages with `trusted_html`; default admin only. */
  allowTrustedHtml?: readonly string[];
  commit(sourcePath: string, author: string, authorize: WriteGuard): Promise<void>;
  patchFields(
    sourcePath: string,
    fields: Record<string, unknown>,
    author: string,
    authorize: WriteGuard,
  ): Promise<void>;
  /**
   * The site's page index and rebuild, read per request (the engine exists only once core has
   * mounted plugins). Without it `pages` answers 501: a new page cannot be indexed.
   */
  engine?: () => PageEngine | undefined;
  /** Fired with `onPageCreate` after a page is created. */
  hooks?: HookRegistry;
  /** Largest upload in bytes; default 50 MB. */
  maxUploadBytes?: number;
}

/** The part of core's engine the page-creating route uses. */
export interface PageEngine {
  pages: readonly { sourcePath: string }[];
  rebuild(): Promise<void>;
}

function dirname(p: string): string {
  const i = p.lastIndexOf("/");
  return i < 0 ? "" : p.slice(0, i);
}
function basename(p: string): string {
  return p.slice(p.lastIndexOf("/") + 1);
}

/** `Über uns & mehr` → `ueber-uns-mehr` */
export function slugify(title: string): string {
  const fold: Record<string, string> = { "ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss" };
  return title.toLowerCase().replace(/[äöüß]/g, (c) => fold[c])
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}

const json = (body: unknown, status = 200) => Response.json(body, { status });

/**
 * A page path from a URL: relative, no traversal, nothing outside
 * `[a-zA-Z0-9._@-]` per segment.
 */
export function validatePagePath(p: string): boolean {
  if (p.length === 0 || p.length > 1024) return false;
  if (p.includes("\0") || p.includes("\\") || p.startsWith("/")) return false;
  const lower = p.toLowerCase();
  if (lower.includes("%2e%2e") || lower.includes("%00")) return false;
  if (/^[a-zA-Z]:\//.test(p)) return false;
  return p.split("/").every((seg) =>
    seg !== "" && seg !== "." && seg !== ".." && /^[a-zA-Z0-9._@-]+$/.test(seg)
  );
}

/** Build `InlineEditManager.handleRequest`. */
export function createRequestHandler(opts: RequestHandlerOptions) {
  const { storage, contentDir, commit, patchFields } = opts;
  const allowTsx = opts.allowTsxFormat ?? ["admin"];
  const allowMdx = opts.allowMdxFormat ?? ["admin"];
  const allowTrusted = opts.allowTrustedHtml ?? ["admin"];

  return async function handleRequest(
    req: Request,
    ctx: InlineEditRequestContext,
  ): Promise<Response> {
    if (ctx.path === "pages") return await createPage(req, ctx);
    if (ctx.path === "media") return await uploadMedia(req, ctx);

    const parts = ctx.path.split("/");
    if (parts.length !== 3 || parts[0] !== "content") return json({ error: "Not found" }, 404);

    let sourcePath: string;
    try {
      sourcePath = decodeURIComponent(parts[1]);
    } catch {
      return json({ error: "Invalid path" }, 400);
    }
    if (!validatePagePath(sourcePath)) return json({ error: "Invalid path" }, 400);
    const action = parts[2];

    if (action === "source") {
      if (req.method !== "GET") return json({ error: "Use GET" }, 405);
      return await readSource(sourcePath);
    }
    if (action !== "commit" && action !== "fields") return json({ error: "Not found" }, 404);
    const expected = action === "commit" ? "POST" : "PATCH";
    if (req.method !== expected) return json({ error: `Use ${expected}` }, 405);

    const holds = (roles: readonly string[]) => ctx.editor.roles.some((r) => roles.includes(r));

    // Writes: TSX executes server-side code, so only the roles named for it may
    // rewrite one; and authors may only write their own pages.
    const { editor } = ctx;
    if (/\.tsx$/i.test(sourcePath) && !holds(allowTsx)) {
      return json({
        error:
          "TSX format requires admin role. TSX pages execute server-side code and must be edited by trusted authors.",
      }, 403);
    }
    // MDX expressions and imports run on the server too.
    if (/\.mdx$/i.test(sourcePath) && !holds(allowMdx)) {
      return json({
        error:
          "MDX format requires admin role. MDX pages execute server-side code and must be edited by trusted authors.",
      }, 403);
    }
    // A page served unsanitized, before or after the write, needs a trusted role.
    const authorize: WriteGuard = (before, after) => {
      if (!holds(allowTrusted) && (skipsSanitizing(before) || skipsSanitizing(after))) {
        throw new ContentTrustError();
      }
    };
    // `relation` is core's decision from system.role_grants: admin and editor edit any page, an
    // author only the pages it created.
    if (editor.relation === "author") {
      const frontmatter = await ctx.pageFrontmatter(sourcePath);
      if (!frontmatter) return json({ error: "Page not found" }, 404);
      if (frontmatter[PAGE_OWNER_KEY] !== editor.id) return json({ error: "Forbidden" }, 403);
    } else if (!await ctx.pageFrontmatter(sourcePath)) {
      return json({ error: "Page not found" }, 404);
    }

    try {
      if (action === "commit") {
        await commit(sourcePath, editor.username, authorize);
        return json({ ok: true });
      }
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return json({ error: "Invalid JSON body" }, 400);
      }
      const fields = (body as { fields?: unknown } | null)?.fields;
      if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
        return json({ error: "Body must be { fields: { ... } }" }, 400);
      }
      // Ownership is not client-writable.
      const { createdBy: _ignored, ...writable } = fields as Record<string, unknown>;
      await patchFields(sourcePath, writable, editor.username, authorize);
      return json({ ok: true });
    } catch (err) {
      if (err instanceof ContentTrustError) return json({ error: err.message }, 403);
      warnThrottled(`http:${action}`, `${action} failed`, err);
      return json({ error: "Internal error" }, 500);
    }
  };

  /** The 403/404 for an editor who may not write `sourcePath`, or null when they may. */
  async function denyWrite(
    ctx: InlineEditRequestContext,
    sourcePath: string,
  ): Promise<Response | null> {
    const frontmatter = await ctx.pageFrontmatter(sourcePath);
    if (!frontmatter) return json({ error: "Page not found" }, 404);
    if (ctx.editor.relation === "author" && frontmatter[PAGE_OWNER_KEY] !== ctx.editor.id) {
      return json({ error: "Forbidden" }, 403);
    }
    return null;
  }

  async function createPage(req: Request, ctx: InlineEditRequestContext): Promise<Response> {
    if (req.method !== "POST") return json({ error: "Use POST" }, 405);
    const engine = opts.engine?.();
    if (!engine) return json({ error: "Creating pages is not available" }, 501);

    let body: { parent?: unknown; title?: unknown; template?: unknown };
    try {
      body = await req.json();
    } catch {
      return json({ error: "Invalid JSON body" }, 400);
    }
    const parent = body.parent;
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const template = body.template === undefined ? "default" : body.template;
    if (typeof parent !== "string" || !validatePagePath(parent)) {
      return json({ error: "Invalid parent" }, 400);
    }
    if (!title || title.length > 200) {
      return json({ error: "A title of 1-200 characters is required" }, 400);
    }
    if (typeof template !== "string" || !/^[a-z0-9_-]{1,64}$/i.test(template)) {
      return json({ error: "Invalid template" }, 400);
    }
    // The new page is a child of `parent`: a folder inside the parent page's folder.
    if (!await ctx.pageFrontmatter(parent)) return json({ error: "Parent page not found" }, 404);

    const slug = slugify(title);
    if (!slug) return json({ error: "The title has no usable letters" }, 400);
    const dir = dirname(parent);
    let next = 1;
    for (const p of engine.pages) {
      const folder = dirname(p.sourcePath);
      if (dirname(folder) !== dir) continue;
      const m = /^(\d+)\./.exec(basename(folder));
      if (m) next = Math.max(next, parseInt(m[1], 10) + 1);
    }
    const folder = `${String(next).padStart(2, "0")}.${slug}`;
    const pageDir = dir ? `${dir}/${folder}` : folder;
    const sourcePath = `${pageDir}/default.md`;
    const target = `${contentDir}/${sourcePath}`;
    try {
      if (await storage.exists(target)) return json({ error: "That page already exists" }, 409);
      const fm: Record<string, unknown> = { title, template, published: true };
      fm[PAGE_OWNER_KEY] = ctx.editor.id;
      await storage.write(target, `---\n${stringifyYaml(fm).trimEnd()}\n---\n\n`);
      opts.hooks?.fire("onPageCreate", { sourcePath, title, actor: ctx.editor.username }).catch((
        err,
      ) => warnThrottled("hook", "onPageCreate hook failed", err));
      await engine.rebuild();
      return json({ ok: true, sourcePath, route: dirPathToRoute(pageDir) || "/" }, 201);
    } catch (err) {
      warnThrottled("http:pages", "create failed", err);
      return json({ error: "Internal error" }, 500);
    }
  }

  async function uploadMedia(req: Request, ctx: InlineEditRequestContext): Promise<Response> {
    if (req.method !== "POST") return json({ error: "Use POST" }, 405);
    const max = opts.maxUploadBytes ?? 50 * 1024 * 1024;
    const length = Number(req.headers.get("content-length") ?? "0");
    if (length > max + 64 * 1024) return json({ error: "File too large" }, 413);

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return json({ error: "Expected multipart form data" }, 400);
    }
    const file = form.get("file");
    const page = form.get("page");
    if (!(file instanceof File)) return json({ error: "file required" }, 400);
    if (typeof page !== "string" || !validatePagePath(page)) {
      return json({ error: "Invalid page" }, 400);
    }
    if (file.size > max) return json({ error: "File too large" }, 413);
    const denied = await denyWrite(ctx, page);
    if (denied) return denied;

    const safe = file.name
      .replace(/[/\\:*?"<>|]/g, "_").replace(/\s+/g, "_").replace(/_{2,}/g, "_")
      .replace(/^\.+/, "").slice(0, 200);
    if (!safe || !isMediaFile(safe)) return json({ error: "Unsupported file type" }, 415);

    try {
      const dir = dirname(page);
      const dot = safe.lastIndexOf(".");
      let name = safe;
      for (let i = 1; await storage.exists(`${contentDir}/${dir ? dir + "/" : ""}${name}`); i++) {
        name = `${safe.slice(0, dot)}-${i}${safe.slice(dot)}`;
      }
      await storage.write(
        `${contentDir}/${dir ? dir + "/" : ""}${name}`,
        new Uint8Array(await file.arrayBuffer()),
      );
      return json({
        ok: true,
        name,
        url: `${dirPathToRoute(dir)}/${name}`,
        type: getMimeType(name),
        size: file.size,
      }, 201);
    } catch (err) {
      warnThrottled("http:media", "upload failed", err);
      return json({ error: "Internal error" }, 500);
    }
  }

  async function readSource(sourcePath: string): Promise<Response> {
    try {
      const raw = await storage.readText(`${contentDir}/${sourcePath}`);
      return json({ body: splitFile(raw).body });
    } catch (err) {
      warnThrottled("http:source", "source read failed", err);
      return json({ error: "Internal error" }, 500);
    }
  }
}
