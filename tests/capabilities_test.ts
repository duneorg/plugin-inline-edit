/**
 * The plugin meets core through the capability registry: it provides the
 * `editor.inline` slot in `setup()` and renders the `bar.actions` contributions
 * it reads from `ResponseTransformContext.capabilities`.
 */

import { assertEquals, assertExists, assertStringIncludes } from "@std/assert";
import { createHistoryEngine, createStorage } from "jsr:@dune/core@^0.37.0";
import plugin from "../src/mod.ts";

Deno.test("setup() provides the inline-edit slot, built from the capability context", async () => {
  const provided: Record<string, (ctx: unknown) => unknown> = {};
  // deno-lint-ignore no-explicit-any
  (plugin.setup as any)({
    capabilities: {
      provide: (name: string, factory: (ctx: unknown) => unknown) => {
        provided[name] = factory;
      },
      contribute: () => {},
    },
  });
  assertEquals(Object.keys(provided), ["editor.inline"]);

  const root = await Deno.makeTempDir({ prefix: "dune_inline_edit_caps_" });
  try {
    const storage = createStorage({ rootDir: root });
    const manager = provided["editor.inline"]({
      storage,
      history: createHistoryEngine({ storage, maxRevisions: 5, dataDir: ".dune/history" } as never),
      dataDir: ".dune/admin",
      contentDir: "content",
      hooks: undefined,
      config: { system: { content: {} } },
    }) as { handleUpgrade?: unknown; handleRequest?: unknown; getPresence?: unknown };
    assertExists(manager);
    assertEquals(typeof manager.handleUpgrade, "function");
    assertEquals(typeof manager.handleRequest, "function");
    assertEquals(typeof manager.getPresence, "function");
  } finally {
    await Deno.remove(root, { recursive: true }).catch(() => {});
  }
});

/** A reader holding the `admin.prefix` slot and the given `bar.actions` contributions. */
function reader(barActions: unknown[], prefix: string | null = "/admin") {
  return {
    get: (name: string) => (name === "admin.prefix" && prefix ? { prefix } : undefined),
    list: (key: { name: string }) => (key.name === "bar.actions" ? barActions : []),
    providers: () => [],
  };
}

Deno.test("transformResponse renders the buttons read from the bar.actions contributions", async () => {
  const response = new Response("<html><body><h1>Hi</h1></body></html>", {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
  // deno-lint-ignore no-explicit-any
  const out = await (plugin.transformResponse as any)({
    req: new Request("http://localhost/about"),
    response,
    auth: { username: "alice", role: "admin", hasPermission: () => true },
    page: { sourcePath: "content/about.md", route: "/about", title: "About", template: "post" },
    config: {},
    capabilities: reader([
      () => [{ id: "pdf:download", label: "PDF export", href: "/pdf/about" }],
      ({ page }: { page: { template: string } | null }) =>
        page?.template === "post" ? [{ id: "x:post-only", label: "Post only", href: "/x" }] : [],
    ]),
  }) as Response;
  const html = await out.text();
  assertStringIncludes(html, "PDF export");
  assertStringIncludes(html, "Post only");
});

Deno.test("transformResponse does nothing for visitors without edit rights", async () => {
  const response = new Response("<html><body>x</body></html>", {
    headers: { "Content-Type": "text/html" },
  });
  // deno-lint-ignore no-explicit-any
  const out = await (plugin.transformResponse as any)({
    req: new Request("http://localhost/about"),
    response,
    auth: null,
    page: { sourcePath: "content/about.md", route: "/about", title: "About", template: "post" },
    config: {},
    capabilities: reader([() => [{ id: "a", label: "Never shown", href: "/a" }]]),
  }) as Response;
  assertEquals(out, response);
});

Deno.test("transformResponse injects the bar on a site with no admin at all", async () => {
  const response = new Response("<html><body><h1>Hi</h1></body></html>", {
    headers: { "Content-Type": "text/html" },
  });
  // deno-lint-ignore no-explicit-any
  const out = await (plugin.transformResponse as any)({
    req: new Request("http://localhost/about"),
    response,
    auth: { username: "alice", role: "editor", hasPermission: () => true },
    page: { sourcePath: "content/about.md", route: "/about", title: "About", template: "post" },
    config: {},
    capabilities: reader([], null),
  }) as Response;
  const html = await out.text();
  assertStringIncludes(html, 'id="dune-admin-bar"');
  assertStringIncludes(html, "/api/inline-edit/content/content%2Fabout.md/commit");
});

Deno.test("transformResponse skips the admin's own pages, using the prefix the admin provides", async () => {
  const response = new Response("<html><body>x</body></html>", {
    headers: { "Content-Type": "text/html" },
  });
  // deno-lint-ignore no-explicit-any
  const out = await (plugin.transformResponse as any)({
    req: new Request("http://localhost/panel/pages"),
    response,
    auth: { username: "alice", role: "admin", hasPermission: () => true },
    page: { sourcePath: "content/about.md", route: "/about", title: "About", template: "post" },
    config: {},
    capabilities: reader([], "/panel"),
  }) as Response;
  assertEquals(out, response);
});

Deno.test("transformResponse puts the default buttons on the bar, before the contributed ones", async () => {
  const render = async (
    auth: Record<string, unknown>,
    page: Record<string, unknown>,
    config: Record<string, unknown> = {},
  ) => {
    // deno-lint-ignore no-explicit-any
    const out = await (plugin.transformResponse as any)({
      req: new Request("http://localhost/about"),
      response: new Response("<html><body><h1>Hi</h1></body></html>", {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      }),
      auth,
      page: {
        sourcePath: "about/default.md",
        route: "/about/",
        title: "About",
        template: "default",
        ...page,
      },
      config,
      capabilities: reader([() => [{ id: "x:own", label: "Own button", href: "/x" }]]),
    }) as Response;
    return await out.text();
  };
  const editor = (...perms: string[]) => ({
    username: "alice",
    role: "editor",
    hasPermission: (p: string) => perms.includes(p),
  });

  const full = await render(editor("pages.update", "pages.create", "media.upload"), {
    draft: true,
  });
  for (const label of ["+ Page", "+ Attachment", "Publish", "Own button"]) {
    assertStringIncludes(full, label);
  }
  assertEquals(full.indexOf("+ Page") < full.indexOf("Own button"), true);
  assertStringIncludes(full, "/api/inline-edit/pages");

  const updateOnly = await render(editor("pages.update"), {});
  assertEquals(updateOnly.includes("+ Page"), false);
  assertEquals(updateOnly.includes("+ Attachment"), false);
  assertStringIncludes(updateOnly, "Unpublish");

  // A site's own entries and labels.
  const configured = await render(editor("pages.update", "pages.create"), {}, {
    plugins: {
      "inline-edit": {
        add: [{ id: "story", label: "+ Neue Story" }],
        buttons: { publish: false },
      },
    },
  });
  assertStringIncludes(configured, "+ Neue Story");
  assertEquals(configured.includes("+ Page"), false);
  assertEquals(configured.includes("Unpublish"), false);
});
