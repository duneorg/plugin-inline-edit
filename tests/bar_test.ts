import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { annotateEditableElements, buildAdminBarHtml } from "../src/bar.ts";
import plugin from "../src/mod.ts";

const baseOpts = {
  sourcePath: "03.arbeitswelt/01.test.mdx",
  pageTitle: "Test",
  userName: "admin",
  pluginVersion: "2.1.8",
};

Deno.test("buildAdminBarHtml: no actions — bar renders with no action elements", () => {
  const html = buildAdminBarHtml(baseOpts);
  // The CSS rule for .dune-ab-action is always present (static stylesheet);
  // what must be absent is an actual rendered element using that class.
  assertEquals(html.includes('class="dune-ab-action"'), false);
});

Deno.test("buildAdminBarHtml: save, source and field calls go to this plugin's own /api/inline-edit routes, with no admin involved", () => {
  const html = buildAdminBarHtml(baseOpts);
  const enc = "03.arbeitswelt%2F01.test.mdx";
  assertStringIncludes(
    html,
    `window.__DUNE_COMMIT_URL__ = "/api/inline-edit/content/${enc}/commit"`,
  );
  assertStringIncludes(
    html,
    `window.__DUNE_FIELDS_URL__ = "/api/inline-edit/content/${enc}/fields"`,
  );
  assertStringIncludes(
    html,
    `window.__DUNE_SOURCE_URL__ = "/api/inline-edit/content/${enc}/source"`,
  );
  // Nothing of the admin's is baked in: its links and overlay are bar.actions it contributes.
  assertEquals(html.includes("/admin"), false);
  assertEquals(html.includes("dune-source-overlay"), false);
  assertEquals(html.includes("Open in admin"), false);
});

Deno.test("buildAdminBarHtml: @media print hides the admin bar and its overlays", () => {
  // An admin printing straight from the browser (Ctrl+P / print-to-PDF)
  // while viewing a page would otherwise get the fixed toolbar baked into the printout. The scripted
  // PDF export (scripts/export-pdf.ts) browses anonymously and never sees
  // any of this to begin with — this covers the manual-print path only.
  const html = buildAdminBarHtml(baseOpts);
  const printBlock = html.match(/@media print\s*{([^]*?)}\s*}/)?.[0];
  if (!printBlock) throw new Error("no @media print block found");
  assertStringIncludes(printBlock, "#dune-admin-bar");
  assertStringIncludes(printBlock, "#dune-ao-edit-handle");
  assertStringIncludes(printBlock, ".dune-bubble-menu");
  assertStringIncludes(printBlock, ".dune-ao-body-toolbar");
  assertStringIncludes(printBlock, "display: none !important");
});

Deno.test("buildAdminBarHtml: href action renders as a link", () => {
  const html = buildAdminBarHtml({
    ...baseOpts,
    actions: [{
      id: "pdf-export:download",
      label: "PDF",
      icon: "⬇",
      href: "/pdf/download?path=x",
    }],
  });
  assertStringIncludes(
    html,
    `<a id="pdf-export:download" class="dune-ab-action" href="/pdf/download?path=x">⬇ PDF</a>`,
  );
});

Deno.test("buildAdminBarHtml: onClick action renders as a button", () => {
  const html = buildAdminBarHtml({
    ...baseOpts,
    actions: [{
      id: "my-plugin:open",
      label: "Open",
      onClick: "openModal('x')",
    }],
  });
  assertStringIncludes(
    html,
    `<button id="my-plugin:open" class="dune-ab-action" onclick="openModal('x')">Open</button>`,
  );
});

Deno.test("buildAdminBarHtml: href takes precedence over onClick when both are set", () => {
  const html = buildAdminBarHtml({
    ...baseOpts,
    actions: [{ id: "x", label: "X", href: "/x", onClick: "shouldNotRun()" }],
  });
  assertStringIncludes(
    html,
    `<a id="x" class="dune-ab-action" href="/x">X</a>`,
  );
  assertEquals(html.includes("shouldNotRun"), false);
});

Deno.test("buildAdminBarHtml: label/icon/href are HTML-escaped", () => {
  const html = buildAdminBarHtml({
    ...baseOpts,
    actions: [{
      id: "y",
      label: `<script>alert(1)</script>`,
      href: `/x?a="b"`,
    }],
  });
  assertEquals(html.includes("<script>alert(1)</script>"), false);
  assertStringIncludes(html, "&lt;script&gt;");
});

// ---------------------------------------------------------------------------
// The "Editing"/"Save" buttons are omitted entirely on pages with nothing
// to edit; buttons other plugins contribute stay.
// ---------------------------------------------------------------------------

Deno.test("buildAdminBarHtml: hasEditableContent defaults to true — Editing/Save render", () => {
  const html = buildAdminBarHtml(baseOpts);
  assertStringIncludes(html, `<button id="dune-ab-edit-toggle">`);
  assertStringIncludes(html, `<button id="dune-ab-save">`);
});

Deno.test("buildAdminBarHtml: hasEditableContent:false omits Editing/Save", () => {
  const html = buildAdminBarHtml({ ...baseOpts, hasEditableContent: false });
  assertEquals(html.includes(`id="dune-ab-edit-toggle"`), false);
  assertEquals(html.includes(`id="dune-ab-save"`), false);
});

// ---------------------------------------------------------------------------
// Save starts hidden and only appears once a field edit actually begins.
// ---------------------------------------------------------------------------

Deno.test("buildAdminBarHtml: #dune-ab-save starts hidden via CSS (display: none)", () => {
  const html = buildAdminBarHtml(baseOpts);
  const rule = html.match(/#dune-ab-save\s*{[^}]*}/)?.[0];
  if (!rule) throw new Error("no #dune-ab-save CSS rule found");
  assertStringIncludes(rule, "display: none");
});

Deno.test("buildAdminBarHtml: client script reveals Save on markDirty(), guards null buttons", () => {
  const html = buildAdminBarHtml(baseOpts);
  assertStringIncludes(html, "function markDirty()");
  assertStringIncludes(html, "saveBtn.style.display = 'inline-block'");
  // Both listeners must be null-guarded — the buttons don't exist in the DOM
  // at all when hasEditableContent is false.
  assertStringIncludes(html, "if (toggleBtn) {");
  assertStringIncludes(html, "if (saveBtn) {");
});

// ---------------------------------------------------------------------------
// annotateEditableElements: hasEditableContent detection
// ---------------------------------------------------------------------------

Deno.test("annotateEditableElements: a page with an <h1> and no data-dune-body reports hasEditableContent:true", () => {
  const { hasEditableContent } = annotateEditableElements(
    "<html><body><h1>Title</h1><p>text</p></body></html>",
    "a.md",
  );
  assertEquals(hasEditableContent, true);
});

Deno.test("annotateEditableElements: a page with data-dune-body and no <h1> reports hasEditableContent:true", () => {
  const { hasEditableContent } = annotateEditableElements(
    `<html><body><div data-dune-body>text</div></body></html>`,
    "a.md",
  );
  assertEquals(hasEditableContent, true);
});

Deno.test("annotateEditableElements: a page with neither reports hasEditableContent:false", () => {
  const { hasEditableContent } = annotateEditableElements(
    "<html><body><p>Just some text, no heading or body marker.</p></body></html>",
    "a.md",
  );
  assertEquals(hasEditableContent, false);
});

Deno.test("annotateEditableElements: a page already hand-annotated with data-dune-field reports hasEditableContent:true", () => {
  // Elements already carrying data-dune-* are left untouched by the
  // annotation pass itself (see the module doc) -- must still count.
  const { html, hasEditableContent } = annotateEditableElements(
    `<html><body><span data-dune-field="custom" data-dune-source="a.md">x</span></body></html>`,
    "a.md",
  );
  assertEquals(hasEditableContent, true);
  assertStringIncludes(html, `data-dune-field="custom"`);
});

Deno.test("annotateEditableElements: every body with its own source is editable, one for the page", () => {
  const { html } = annotateEditableElements(
    `<div data-dune-body data-dune-source="posts/a.md">a</div>` +
      `<div data-dune-body data-dune-source="posts/b.md">b</div>` +
      `<div data-dune-body>page</div><div data-dune-body>second</div>`,
    "articles/list.md",
  );
  assertEquals(html.match(/data-dune-editable="body"/g)?.length, 3);
  assertStringIncludes(
    html,
    `<div data-dune-body data-dune-editable="body" data-dune-source="articles/list.md">page`,
  );
  assertStringIncludes(html, `<div data-dune-body>second</div>`);
});

Deno.test("buildAdminBarHtml: edits are saved to the element's own file", () => {
  const html = buildAdminBarHtml(baseOpts);
  // Source, fields and commit requests are all built from the element's file,
  // never from the page-wide URLs.
  assertStringIncludes(html, "contentUrl(sourcePath, 'source')");
  assertStringIncludes(html, "contentUrl(sourcePath, 'fields')");
  assertStringIncludes(html, "contentUrl(path, 'fields')");
  assertStringIncludes(html, "commitFile(sourcePath)");
  assertEquals(/fetch\(window\.__DUNE_(FIELDS|SOURCE|COMMIT)_URL__/.test(html), false);
});

Deno.test("annotateEditableElements: data-dune-no-edit on the body element means no editable content", () => {
  const { hasEditableContent } = annotateEditableElements(
    `<html><body><div data-dune-body data-dune-no-edit>text</div></body></html>`,
    "a.md",
  );
  assertEquals(hasEditableContent, false);
});

Deno.test("buildAdminBarHtml: multiple actions render in order", () => {
  const html = buildAdminBarHtml({
    ...baseOpts,
    actions: [
      { id: "a", label: "A", href: "/a" },
      { id: "b", label: "B", href: "/b" },
    ],
  });
  const aIdx = html.indexOf('id="a"');
  const bIdx = html.indexOf('id="b"');
  assertEquals(aIdx > -1 && bIdx > -1 && aIdx < bIdx, true);
});

Deno.test("buildAdminBarHtml: a draft page is labelled unpublished, a published one is not", () => {
  assertStringIncludes(
    buildAdminBarHtml({ ...baseOpts, draft: true }),
    'class="dune-ab-draft" title="Visitors cannot see this page">Unpublished</span>',
  );
  for (const opts of [baseOpts, { ...baseOpts, draft: false }]) {
    assertEquals(buildAdminBarHtml(opts).includes('<span class="dune-ab-draft"'), false);
  }
});

Deno.test("transformResponse: passes core's draft flag on to the bar", async () => {
  const bar = async (page: Record<string, unknown>) => {
    const res = await plugin.transformResponse!({
      req: new Request("http://localhost/news/secret"),
      response: new Response("<html><body><h1>T</h1></body></html>", {
        headers: { "content-type": "text/html" },
      }),
      auth: { username: "ed", role: "admin", hasPermission: () => true },
      config: {} as never,
      page: {
        sourcePath: "news/secret.md",
        route: "/news/secret",
        title: "T",
        template: "default",
        ...page,
      },
      capabilities: { get: () => undefined, list: () => [], providers: () => [] } as never,
    });
    return await res.text();
  };
  assertStringIncludes(await bar({ draft: true }), '<span class="dune-ab-draft"');
  assertEquals((await bar({})).includes('<span class="dune-ab-draft"'), false);
});
