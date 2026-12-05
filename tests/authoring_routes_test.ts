/**
 * The routes that add and change things, on core's authoring service.
 */

import { assertEquals } from "@std/assert";
import { AuthoringError } from "@dune/plugin-api";
import type { BoundAuthoring, InlineEditRequestContext } from "@dune/plugin-api";
import { createRequestHandler } from "../src/http.ts";
import type { AddEntry } from "../src/config.ts";

function setup(opts: { add?: AddEntry[]; authoring?: Partial<BoundAuthoring> | null } = {}) {
  const calls: [string, unknown][] = [];
  const record = <T>(name: string, result: T) => (input: unknown) => {
    calls.push([name, input]);
    return Promise.resolve(result);
  };
  const authoring: Partial<BoundAuthoring> | undefined = opts.authoring === null ? undefined : {
    createPage: record("createPage", {
      sourcePath: "a/01.x/default.md",
      route: "/a/x/",
      published: false,
    }),
    setPublished: ((sourcePath: string, published: boolean) => {
      calls.push(["setPublished", [sourcePath, published]]);
      return Promise.resolve({ published });
    }) as BoundAuthoring["setPublished"],
    addMedia: record("addMedia", {
      name: "f.pdf",
      url: "/a/f.pdf",
      type: "application/pdf",
      size: 3,
    }),
    removeMedia: record("removeMedia", undefined),
    ...opts.authoring,
  };
  const handle = createRequestHandler({
    storage: {} as never,
    contentDir: "content",
    commit: () => Promise.resolve(),
    patchFields: () => Promise.resolve(),
    authoring: { add: opts.add, maxUploadBytes: 1024 },
  });
  const run = (path: string, init: RequestInit) =>
    handle(new Request(`http://localhost/api/inline-edit/${path}`, init), {
      editor: {
        id: "u1",
        username: "alice",
        roles: ["editor"],
        relation: "editor",
        source: "site",
      },
      path,
      pageFrontmatter: () => Promise.resolve({}),
      authoring,
    } as InlineEditRequestContext);
  const post = (path: string, body: unknown) =>
    run(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const upload = (page: unknown, file: File | string | null = new File(["abc"], "f.pdf")) => {
    const form = new FormData();
    if (file !== null) form.set("file", file);
    if (page !== undefined) form.set("page", String(page));
    return run("media", { method: "POST", body: form });
  };
  return { calls, run, post, upload };
}

Deno.test("pages: the default entry adds a page below the one being viewed", async () => {
  const t = setup();
  const res = await t.post("pages", {
    add: "page",
    title: "New one",
    page: "04.einstieg/default.md",
  });
  assertEquals(res.status, 201);
  assertEquals(await res.json(), {
    ok: true,
    sourcePath: "a/01.x/default.md",
    route: "/a/x/",
    published: false,
  });
  assertEquals(t.calls[0][1], {
    parent: "04.einstieg/default.md",
    title: "New one",
    template: undefined,
    frontmatter: undefined,
    published: undefined,
    numbered: undefined,
  });
});

Deno.test("pages: an entry of the config decides parent, template, frontmatter and draft state", async () => {
  const t = setup({
    add: [
      {
        id: "story",
        label: "+ Story",
        parent: "stories/default.md",
        template: "post",
        frontmatter: { visible: true },
        published: true,
        numbered: false,
      },
      { id: "top", label: "+ Top", parent: "root" },
    ],
  });
  await t.post("pages", { add: "story", title: "S", page: "elsewhere/default.md" });
  assertEquals(t.calls[0][1], {
    parent: "stories/default.md",
    title: "S",
    template: "post",
    frontmatter: { visible: true },
    published: true,
    numbered: false,
  });
  await t.post("pages", { add: "top", title: "T", page: "elsewhere/default.md" });
  assertEquals((t.calls[1][1] as { parent: unknown }).parent, null);
});

Deno.test("pages: tokens in the entry's frontmatter are resolved for this editor", async () => {
  const t = setup({
    add: [{
      id: "story",
      label: "+ Story",
      frontmatter: { date: "$today", author: "$user", visible: true },
    }],
  });
  await t.post("pages", { add: "story", title: "S", page: "stories/default.md" });
  const fm = (t.calls[0][1] as { frontmatter: Record<string, unknown> }).frontmatter;
  assertEquals(fm.author, "alice");
  assertEquals(fm.visible, true);
  assertEquals(/^\d{4}-\d\d-\d\d$/.test(fm.date as string), true);
});

Deno.test("pages: what a request cannot choose", async () => {
  const t = setup();
  // Only the entries of the config; not frontmatter, parent or template of its own.
  assertEquals(
    (await t.post("pages", { add: "nope", title: "x", page: "a/default.md" })).status,
    400,
  );
  await t.post("pages", {
    add: "page",
    title: "x",
    page: "a/default.md",
    parent: "other/default.md",
    template: "tsx",
    frontmatter: { roles: "public" },
    published: true,
  });
  assertEquals(t.calls[0][1], {
    parent: "a/default.md",
    title: "x",
    template: undefined,
    frontmatter: undefined,
    published: undefined,
    numbered: undefined,
  });
  assertEquals((await t.post("pages", { add: "page", title: "x", page: "../etc" })).status, 400);
  assertEquals((await t.post("pages", { add: "page", title: "x" })).status, 400);
  assertEquals((await t.run("pages", { method: "GET" })).status, 405);
  assertEquals((await t.run("pages", { method: "POST", body: "not json" })).status, 400);
});

Deno.test("media: a file beside a page, and the limits before the service is asked", async () => {
  const t = setup();
  const res = await t.upload("a/default.md");
  assertEquals(res.status, 201);
  assertEquals((await res.json()).name, "f.pdf");
  const [name, input] = t.calls[0] as [string, { page: string; file: File }];
  assertEquals([name, input.page, input.file.name], ["addMedia", "a/default.md", "f.pdf"]);

  assertEquals((await t.upload("a/default.md", null)).status, 400);
  assertEquals((await t.upload("a/default.md", "text, not a file")).status, 400);
  assertEquals((await t.upload("../x")).status, 400);
  assertEquals((await t.upload(undefined)).status, 400);
  const big = await t.run("media", {
    method: "POST",
    headers: { "content-length": String(1024 + 64 * 1024 + 1) },
    body: new FormData(),
  });
  assertEquals(big.status, 413);
  assertEquals(t.calls.length, 1);
});

Deno.test("media: delete, and publish", async () => {
  const t = setup();
  const del = await t.run("media", {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ page: "a/default.md", name: "f.pdf" }),
  });
  assertEquals(del.status, 200);
  assertEquals(t.calls[0], ["removeMedia", { page: "a/default.md", name: "f.pdf" }]);
  assertEquals((await t.run("media", { method: "DELETE", body: "{}" })).status, 400);
  assertEquals((await t.run("media", { method: "PUT" })).status, 405);

  const pub = await t.post("publish", { page: "a/default.md", published: true });
  assertEquals(await pub.json(), { ok: true, published: true });
  assertEquals(t.calls[1], ["setPublished", ["a/default.md", true]]);
  assertEquals((await t.post("publish", { page: "a/default.md", published: "yes" })).status, 400);
  assertEquals((await t.post("publish", { published: true })).status, 400);
});

Deno.test("a refusal of the service is its status and message, anything else a 500", async () => {
  const t = setup({
    authoring: {
      createPage: () => Promise.reject(new AuthoringError("You may not do this", 403)),
      removeMedia: () => Promise.reject(new Error("disk on fire")),
    },
  });
  const refused = await t.post("pages", { add: "page", title: "x", page: "a/default.md" });
  assertEquals([refused.status, (await refused.json()).error], [403, "You may not do this"]);
  const broken = await t.run("media", {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ page: "a/default.md", name: "f.pdf" }),
  });
  assertEquals([broken.status, (await broken.json()).error], [500, "Internal error"]);
});

Deno.test("without the authoring service (an older Dune) the routes say so", async () => {
  const t = setup({ authoring: null });
  for (const path of ["pages", "media", "publish"]) {
    assertEquals((await t.post(path, {})).status, 501, path);
  }
});
