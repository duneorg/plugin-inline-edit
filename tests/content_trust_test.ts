/** Server-side code and unsanitized HTML stay with trusted roles. */

import { assertEquals } from "@std/assert";
import { createRequestHandler } from "../src/http.ts";
import { patchFrontmatterFields } from "../src/commit.ts";

function setup(file: string, source: string, allow: Record<string, string[]> = {}) {
  let content = source;
  const storage = {
    readText: () => Promise.resolve(content),
    write: (_p: string, next: string) => (content = next, Promise.resolve()),
  } as never;
  const history = { record: () => Promise.resolve() } as never;
  const handle = createRequestHandler({
    storage,
    contentDir: "content",
    ...allow,
    commit: () => Promise.resolve(),
    patchFields: (sourcePath, fields, author, authorize) =>
      patchFrontmatterFields({
        sourcePath,
        fields,
        author,
        authorize,
        storage,
        history,
        contentDir: "content",
      }),
  });
  const patch = async (fields: Record<string, unknown>, role = "author") => {
    const res = await handle(
      new Request("http://localhost/", { method: "PATCH", body: JSON.stringify({ fields }) }),
      {
        editor: { id: "u1", username: "a", roles: [role], relation: "author", source: "site" },
        path: `content/${encodeURIComponent(file)}/fields`,
        pageFrontmatter: () => Promise.resolve({ createdBy: "u1" }),
      },
    );
    await res.body?.cancel();
    return res.status;
  };
  return { patch, read: () => content };
}

const PAGE = "---\ntitle: A\ncreatedBy: u1\n---\n\nHello\n";

Deno.test("an author cannot turn sanitizing off", async () => {
  const { patch, read } = setup("a/default.md", PAGE);
  assertEquals(await patch({ trusted_html: true }), 403);
  assertEquals(read(), PAGE);
});

Deno.test("an author cannot edit a page that is already trusted", async () => {
  const trusted = "---\ntrusted_html: true\ncreatedBy: u1\n---\n\nHello\n";
  const { patch, read } = setup("a/default.md", trusted);
  assertEquals(await patch({ __body: "<script></script>" }), 403);
  assertEquals(await patch({ trusted_html: false }), 403);
  assertEquals(read(), trusted);
});

Deno.test("a body cannot supply the frontmatter of a page without one", async () => {
  for (const head of ["---\ntrusted_html: true\n---\n", "---js\n{}\n---\n"]) {
    const { patch, read } = setup("a/default.md", "Hello\n");
    assertEquals(await patch({ __body: head + "x" }), 403);
    assertEquals(read(), "Hello\n");
  }
});

Deno.test("an author cannot write MDX unless the site allows it", async () => {
  const closed = setup("a/default.mdx", PAGE);
  assertEquals(await closed.patch({ __body: "{1 + 1}" }), 403);
  assertEquals(closed.read(), PAGE);
  const open = setup("a/default.mdx", PAGE, { allowMdxFormat: ["author"] });
  assertEquals(await open.patch({ __body: "ok" }), 200);
});

Deno.test("trusted roles and ordinary edits still work; ownership is not writable", async () => {
  const admin = setup("a/default.md", PAGE);
  assertEquals(await admin.patch({ trusted_html: true }, "admin"), 200);
  const author = setup("a/default.md", PAGE);
  assertEquals(await author.patch({ title: "B", createdBy: "someone-else" }), 200);
  assertEquals(author.read().includes("createdBy: u1"), true);
  assertEquals(author.read().includes("someone-else"), false);
});
