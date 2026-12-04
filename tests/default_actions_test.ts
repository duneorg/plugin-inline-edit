import { assertEquals, assertStringIncludes } from "@std/assert";
import { actionScript, defaultActions } from "../src/default-actions.ts";
import { DEFAULT_ADD, readConfig } from "../src/config.ts";

const all = () => true;
const page = { sourcePath: "02.docs/default.md" };
const cfg = (raw?: unknown) => readConfig(raw);
const ids = (a: { id: string }[]) => a.map((x) => x.id);

Deno.test("defaults: + Page, + Attachment and a publish toggle", () => {
  const actions = defaultActions({ config: cfg(), page, can: all });
  assertEquals(ids(actions), [
    "inline-edit:add:page",
    "inline-edit:attachment",
    "inline-edit:publish",
  ]);
  assertEquals(actions.map((a) => a.label), ["+ Page", "+ Attachment", "Unpublish"]);
});

Deno.test("a draft offers Publish, a published page Unpublish", () => {
  const label = (draft: boolean) =>
    defaultActions({ config: cfg(), page: { ...page, draft }, can: all }).at(-1)!.label;
  assertEquals([label(true), label(false)], ["Publish", "Unpublish"]);
});

Deno.test("buttons follow what the editor may do", () => {
  const only = (...perms: string[]) =>
    ids(defaultActions({ config: cfg(), page, can: (p) => perms.includes(p) }));
  assertEquals(only(), []);
  assertEquals(only("pages.create"), ["inline-edit:add:page"]);
  assertEquals(only("media.upload"), ["inline-edit:attachment"]);
  assertEquals(only("pages.update"), ["inline-edit:publish"]);
});

Deno.test("config: switch buttons off, rename them, add entries", () => {
  const actions = defaultActions({
    config: cfg({
      add: [{ id: "story", label: "+ Story" }, { id: "page", label: "+ Seite", prompt: "Titel?" }],
      buttons: { attachment: false },
      labels: { publish: "Veröffentlichen", unpublish: "Zurückziehen" },
    }),
    page: { ...page, draft: true },
    can: all,
  });
  assertEquals(actions.map((a) => a.label), ["+ Story", "+ Seite", "Veröffentlichen"]);
  assertStringIncludes(actions[1].onClick!, '"prompt":"Titel?"');
  assertEquals(
    ids(
      defaultActions({ config: cfg({ buttons: { add: false, publish: false } }), page, can: all }),
    ),
    ["inline-edit:attachment"],
  );
  assertEquals(cfg({ add: [] }).add, []);
});

Deno.test("readConfig drops what cannot be used", () => {
  assertEquals(cfg(undefined).add.map((e) => [e.id, e.label]), [[
    DEFAULT_ADD.id,
    DEFAULT_ADD.label,
  ]]);
  assertEquals(cfg("nonsense").add.map((e) => e.id), [DEFAULT_ADD.id]);
  const c = cfg({
    add: [
      { id: "ok", label: "OK", frontmatter: { a: 1 }, numbered: false, published: true },
      { id: "bad id", label: "x" },
      { id: "nolabel" },
      "string",
      { id: "arrfm", label: "A", frontmatter: [1] },
    ],
  });
  assertEquals(c.add.map((e) => e.id), ["ok", "arrfm"]);
  assertEquals(c.add[0].frontmatter, { a: 1 });
  assertEquals([c.add[0].numbered, c.add[0].published], [false, true]);
  assertEquals(c.add[1].frontmatter, undefined);
});

Deno.test("the scripts are valid JavaScript and carry their arguments safely", () => {
  for (
    const args of [
      { kind: "add", page: "a/default.md", add: "page", prompt: 'Titel </script> "x"' },
      { kind: "file", page: "a/default.md" },
      { kind: "publish", page: "a/default.md", publish: true },
    ]
  ) {
    const script = actionScript(args);
    // Parses as an expression; never closes a surrounding <script>.
    new Function(`return ${script}`);
    assertEquals(script.includes("</script>"), false);
    assertStringIncludes(script, JSON.stringify(args.page));
  }
});
