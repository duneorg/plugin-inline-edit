/**
 * The routes that add and change things from the page, on core's authoring
 * service: the editor's permission, the author rule, file types and sizes, names,
 * hooks and the rebuild all live there.
 *
 *   POST   pages    `{ add, title, page }`  add a page as the `add` entry of the
 *                   plugin's config says, below `page` (the page being viewed)
 *   POST   media    multipart `file` + `page`  store a file beside that page
 *   DELETE media    `{ page, name }`  remove a file stored beside a page
 *   POST   publish  `{ page, published }`  publish or unpublish a Markdown page
 *
 * @module
 */

import { resolveTokens } from "./tokens.ts";
import type { InlineEditRequestContext } from "@dune/plugin-api";
import { isAuthoringError } from "@dune/plugin-api";
import { type AddEntry, DEFAULT_ADD } from "./config.ts";
import { warnThrottled } from "./log.ts";
import { validatePagePath } from "./page-path.ts";

const json = (body: unknown, status = 200) => Response.json(body, { status });

/** The route names this module serves. */
export const AUTHORING_PATHS = ["pages", "media", "publish"] as const;

export interface AuthoringRoutesOptions {
  /** The `add` entries of the plugin's config. */
  add?: readonly AddEntry[];
  /** Largest upload in bytes; the early refusal before the body is read. Default 25 MB. */
  maxUploadBytes?: number;
}

/** Build the handler for {@link AUTHORING_PATHS}. */
export function createAuthoringRoutes(opts: AuthoringRoutesOptions = {}) {
  const entries = opts.add ?? [DEFAULT_ADD];
  const max = opts.maxUploadBytes ?? 25 * 1024 * 1024;

  async function body(req: Request): Promise<Record<string, unknown> | null> {
    try {
      const parsed = await req.json();
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  const pageOf = (value: unknown): string | null =>
    typeof value === "string" && validatePagePath(value) ? value : null;

  return async function handle(req: Request, ctx: InlineEditRequestContext): Promise<Response> {
    const authoring = ctx.authoring;
    if (!authoring) {
      return json({ error: "This needs a newer Dune: it has no authoring service" }, 501);
    }
    try {
      if (ctx.path === "pages") {
        if (req.method !== "POST") return json({ error: "Use POST" }, 405);
        const input = await body(req);
        if (!input) return json({ error: "Invalid JSON body" }, 400);
        const entry = entries.find((e) => e.id === input.add);
        if (!entry) return json({ error: "Unknown kind of page" }, 400);
        const below = entry.parent === undefined || entry.parent === "current"
          ? pageOf(input.page)
          : entry.parent === "root"
          ? null
          : pageOf(entry.parent);
        // Below the page being viewed or below a named page: it has to be a page path.
        if (below === null && entry.parent !== "root") {
          return json({ error: "Invalid parent" }, 400);
        }
        const parent = below;
        const created = await authoring.createPage({
          parent,
          title: typeof input.title === "string" ? input.title : "",
          template: entry.template,
          frontmatter: entry.frontmatter &&
            resolveTokens(entry.frontmatter, { username: ctx.editor.username }),
          published: entry.published,
          numbered: entry.numbered,
        });
        return json({ ok: true, ...created }, 201);
      }

      if (ctx.path === "media" && req.method === "POST") {
        const length = Number(req.headers.get("content-length") ?? "0");
        if (length > max + 64 * 1024) return json({ error: "File too large" }, 413);
        let form: FormData;
        try {
          form = await req.formData();
        } catch {
          return json({ error: "Expected multipart form data" }, 400);
        }
        const file = form.get("file");
        const page = pageOf(form.get("page"));
        if (!(file instanceof File)) return json({ error: "file required" }, 400);
        if (!page) return json({ error: "Invalid page" }, 400);
        return json({ ok: true, ...await authoring.addMedia({ page, file }) }, 201);
      }

      if (ctx.path === "media" && req.method === "DELETE") {
        const input = await body(req);
        const page = pageOf(input?.page);
        if (!page || typeof input?.name !== "string") {
          return json({ error: "page and name required" }, 400);
        }
        await authoring.removeMedia({ page, name: input.name });
        return json({ ok: true });
      }

      if (ctx.path === "publish") {
        if (req.method !== "POST") return json({ error: "Use POST" }, 405);
        const input = await body(req);
        const page = pageOf(input?.page);
        if (!page || typeof input?.published !== "boolean") {
          return json({ error: "page and published required" }, 400);
        }
        return json({ ok: true, ...await authoring.setPublished(page, input.published) });
      }

      return json({ error: "Use POST, or DELETE for media" }, 405);
    } catch (err) {
      if (isAuthoringError(err)) return json({ error: err.message }, err.status);
      warnThrottled(`authoring:${ctx.path}`, `${ctx.path} failed`, err);
      return json({ error: "Internal error" }, 500);
    }
  };
}
