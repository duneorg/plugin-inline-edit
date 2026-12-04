/**
 * The routes that add things: `pages` creates a child page, `media` stores a file beside a page.
 */

import { assertEquals } from "@std/assert";
import { createRequestHandler, slugify } from "../src/http.ts";

const PARENT = "04.einstieg/default.md";

function setup(opts: { engine?: boolean; frontmatter?: Record<string, unknown> | null } = {}) {
  const files = new Map<string, string | Uint8Array>();
  files.set("content/04.einstieg/01.alt/default.md", "x");
  files.set("content/04.einstieg/03.neu/default.md", "x");
  const events: unknown[][] = [];
  let rebuilt = 0;
  const handle = createRequestHandler({
    storage: {
      exists: (p: string) => Promise.resolve(files.has(p)),
      write: (p: string, d: string | Uint8Array) => (files.set(p, d), Promise.resolve()),
      readText: () => Promise.reject(new Error("unused")),
    } as never,
    contentDir: "content",
    commit: () => Promise.resolve(),
    patchFields: () => Promise.resolve(),
    hooks: { fire: (...a: unknown[]) => (events.push(a), Promise.resolve()) } as never,
    engine: opts.engine === false ? undefined : () => ({
      pages: [...files.keys()].filter((k) => k.endsWith("/default.md"))
        .map((k) => ({ sourcePath: k.slice("content/".length) })),
      rebuild: () => (rebuilt++, Promise.resolve()),
    }),
  });
  const frontmatter = opts.frontmatter === undefined ? { title: "Einstieg" } : opts.frontmatter;
  const run = (
    path: string,
    body: BodyInit,
    headers: Record<string, string> = {},
    relation: "editor" | "author" = "editor",
  ) =>
    handle(
      new Request(`http://localhost/api/inline-edit/${path}`, { method: "POST", body, headers }),
      {
        editor: { id: "u1", username: "alice", roles: [relation], relation, source: "site" },
        path,
        pageFrontmatter: () => Promise.resolve(frontmatter),
      },
    );
  const create = (b: unknown, relation: "editor" | "author" = "editor") =>
    run("pages", JSON.stringify(b), { "content-type": "application/json" }, relation);
  const upload = (name: string, page: string, relation: "editor" | "author" = "editor") => {
    const form = new FormData();
    form.append("file", new File([new Uint8Array([1, 2, 3])], name));
    form.append("page", page);
    return run("media", form, {}, relation);
  };
  return { files, events, rebuilt: () => rebuilt, create, upload };
}

Deno.test("slugify folds umlauts and punctuation", () => {
  assertEquals(slugify("Über uns & mehr!"), "ueber-uns-mehr");
  assertEquals(slugify("???"), "");
});

Deno.test("pages: creates a numbered child, stamps the owner, fires the hook and rebuilds", async () => {
  const t = setup();
  const res = await t.create({ parent: PARENT, title: "Neue Seite" });
  assertEquals(res.status, 201);
  assertEquals(await res.json(), {
    ok: true,
    sourcePath: "04.einstieg/04.neue-seite/default.md",
    route: "/einstieg/neue-seite",
  });
  const written = t.files.get("content/04.einstieg/04.neue-seite/default.md") as string;
  assertEquals(written.includes("title: Neue Seite"), true);
  assertEquals(written.includes("createdBy: u1"), true);
  assertEquals(t.events[0][0], "onPageCreate");
  assertEquals(t.rebuilt(), 1);
});

Deno.test("pages: a title with YAML-special characters is quoted, not injected", async () => {
  const t = setup();
  await t.create({ parent: PARENT, title: "a: b\nadmin: true" });
  const written = [...t.files.entries()].find(([k]) => k.includes("a-b-admin-true"))![1] as string;
  assertEquals(/^admin: true$/m.test(written), false);
});

Deno.test("pages: rejects bad input and unknown parents", async () => {
  const t = setup();
  assertEquals((await t.create({ parent: "../x/default.md", title: "T" })).status, 400);
  assertEquals((await t.create({ parent: PARENT, title: "  " })).status, 400);
  assertEquals((await t.create({ parent: PARENT, title: "???" })).status, 400);
  assertEquals((await t.create({ parent: PARENT, title: "T", template: "../x" })).status, 400);
  assertEquals(
    (await setup({ frontmatter: null }).create({ parent: PARENT, title: "T" })).status,
    404,
  );
});

Deno.test("pages: 501 until the engine is attached", async () => {
  assertEquals((await setup({ engine: false }).create({ parent: PARENT, title: "T" })).status, 501);
});

Deno.test("media: stores the file beside the page and returns its URL", async () => {
  const t = setup();
  const res = await t.upload("My Photo.jpg", PARENT);
  assertEquals(res.status, 201);
  const j = await res.json();
  assertEquals(j.name, "My_Photo.jpg");
  assertEquals(j.url, "/einstieg/My_Photo.jpg");
  assertEquals(t.files.has("content/04.einstieg/My_Photo.jpg"), true);
});

Deno.test("media: never overwrites, it numbers the new file", async () => {
  const t = setup();
  await t.upload("a.jpg", PARENT);
  const j = await (await t.upload("a.jpg", PARENT)).json();
  assertEquals(j.name, "a-1.jpg");
});

Deno.test("media: refuses unsupported types, and an author on someone else's page", async () => {
  const t = setup({ frontmatter: { createdBy: "someone-else" } });
  assertEquals((await t.upload("run.exe", PARENT)).status, 415);
  assertEquals((await t.upload("a.jpg", PARENT, "author")).status, 403);
  assertEquals((await t.upload("a.jpg", "../x/default.md")).status, 400);
});
