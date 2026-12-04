/// <reference lib="dom" />
/**
 * The buttons the bar offers without any other plugin: add a page, attach a file,
 * publish or unpublish. They call the routes in `authoring-routes.ts`.
 *
 * @module
 */

import type { BarAction } from "./bar-actions.ts";
import type { InlineEditConfig } from "./config.ts";

/** What a button's script is given. */
export interface ActionArgs {
  /** `add`, `file`, `publish`. */
  kind: string;
  /** The page being viewed. */
  page: string;
  /** `add`: the entry's id and what the prompt says. */
  add?: string;
  prompt?: string;
  /** `publish`: the state to switch to. */
  publish?: boolean;
}

/** Browser-side code. Serialised with toString(), so it must stay self-contained plain JS. */
async function browserRun(args: ActionArgs): Promise<void> {
  const fail = (m: string) => alert("Could not do that: " + m);
  const errOf = async (r: Response) => {
    if (r.status === 401) return "your session has expired, sign in again";
    if (r.status === 403) return "you don't have permission to do this";
    try {
      return (await r.json()).error || r.statusText;
    } catch {
      return r.statusText;
    }
  };
  const json = { "content-type": "application/json" };

  if (args.kind === "add") {
    const title = prompt(args.prompt || "Title of the new page:");
    if (!title || !title.trim()) return;
    const res = await fetch("/api/inline-edit/pages", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ add: args.add, title: title.trim(), page: args.page }),
    });
    if (!res.ok) return fail(await errOf(res));
    location.href = (await res.json()).route;
    return;
  }

  if (args.kind === "publish") {
    if (args.publish && !confirm("Make this page visible to everyone?")) return;
    const res = await fetch("/api/inline-edit/publish", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ page: args.page, published: args.publish }),
    });
    if (!res.ok) return fail(await errOf(res));
    location.reload();
    return;
  }

  // A file: pick it, store it beside the page, link it in the text. An open body editor
  // takes the link at the cursor through its live session; otherwise it is appended.
  // deno-lint-ignore no-explicit-any
  const live = (globalThis as any).__DUNE_BODY_EDITOR__ as
    | { insertLink(u: string, t: string): void }
    | null
    | undefined;
  if (document.querySelector(".dune-ao-editor-wrap") && !live?.insertLink) {
    return fail("the editor cannot take a file while it is open. Save or cancel the edit first.");
  }
  const input = document.createElement("input");
  input.type = "file";
  const file: File | null = await new Promise((resolve) => {
    input.addEventListener("change", () => resolve(input.files?.[0] ?? null));
    input.addEventListener("cancel", () => resolve(null));
    input.click();
  });
  if (!file) return;
  const form = new FormData();
  form.append("file", file);
  form.append("page", args.page);
  const up = await fetch("/api/inline-edit/media", { method: "POST", body: form });
  if (!up.ok) return fail(await errOf(up));
  const item = await up.json() as { name: string; url: string };
  if (live) {
    live.insertLink(item.url, item.name);
    return;
  }
  const base = "/api/inline-edit/content/" + encodeURIComponent(args.page);
  const src = await fetch(base + "/source");
  if (!src.ok) return fail(await errOf(src));
  const body: string = (await src.json()).body;
  const patch = await fetch(base + "/fields", {
    method: "PATCH",
    headers: json,
    body: JSON.stringify({
      fields: { __body: body.replace(/\s*$/, "") + "\n\n" + `[${item.name}](${item.url})` + "\n" },
    }),
  });
  if (!patch.ok) return fail(await errOf(patch));
  location.reload();
}

/** The `onClick` for a button: the script above called with `args`. */
export function actionScript(args: ActionArgs): string {
  return `(${browserRun.toString()})(${JSON.stringify(args).replace(/</g, "\\u003c")})`;
}

/**
 * The default buttons for a page. `can` says what the editor's role allows (an
 * approximation for showing buttons; the routes check for real).
 */
export function defaultActions(opts: {
  config: InlineEditConfig & { add: NonNullable<InlineEditConfig["add"]> };
  page: { sourcePath: string; draft?: boolean };
  can(permission: string): boolean;
}): BarAction[] {
  const { config, page, can } = opts;
  const actions: BarAction[] = [];
  if (config.buttons?.add !== false && can("pages.create")) {
    for (const entry of config.add) {
      actions.push({
        id: `inline-edit:add:${entry.id}`,
        label: entry.label,
        onClick: actionScript({
          kind: "add",
          page: page.sourcePath,
          add: entry.id,
          prompt: entry.prompt,
        }),
      });
    }
  }
  if (config.buttons?.attachment !== false && can("media.upload")) {
    actions.push({
      id: "inline-edit:attachment",
      label: config.labels?.attachment ?? "+ Attachment",
      onClick: actionScript({ kind: "file", page: page.sourcePath }),
    });
  }
  if (config.buttons?.publish !== false && can("pages.update")) {
    const draft = page.draft === true;
    actions.push({
      id: "inline-edit:publish",
      label: draft ? config.labels?.publish ?? "Publish" : config.labels?.unpublish ?? "Unpublish",
      onClick: actionScript({ kind: "publish", page: page.sourcePath, publish: draft }),
    });
  }
  return actions;
}
