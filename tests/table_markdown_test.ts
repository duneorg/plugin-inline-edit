import { assertEquals } from "@std/assert";
import { cellHasContent, serializeTable } from "../src/client/table-markdown.ts";

// Minimal stand-ins for the ProseMirror nodes the serializer reads.
// deno-lint-ignore no-explicit-any
type N = any;

const text = (t: string): N => ({ isText: true, text: t, isLeaf: true, type: { name: "text" } });
const image: N = { isText: false, isLeaf: true, type: { name: "image" } };
const hardBreak: N = { isText: false, isLeaf: true, type: { name: "hardBreak" } };

function node(name: string, kids: N[] = [], attrs: N = { colspan: 1, rowspan: 1 }): N {
  const n: N = {
    isText: false,
    isLeaf: false,
    type: { name },
    attrs,
    childCount: kids.length,
    firstChild: kids[0],
    forEach: (fn: N) => kids.forEach((k, i) => fn(k, 0, i)),
    descendants(fn: N) {
      const walk = (parent: N) =>
        parent.forEach?.((k: N) => {
          if (fn(k) !== false) walk(k);
        });
      walk(n);
    },
  };
  return n;
}

const cell = (kind: string, ...inline: N[]) => node(kind, [node("paragraph", inline)]);

function render(table: N): string {
  let out = "";
  const state = {
    inTable: false,
    write: (s: string) => (out += s),
    ensureNewLine: () => {
      if (!out.endsWith("\n")) out += "\n";
    },
    closeBlock: () => {},
    renderInline: (p: N) => p.forEach((k: N) => (out += k.isText ? k.text : `![](${k.type.name})`)),
  };
  serializeTable(state, table);
  return out;
}

Deno.test("cellHasContent: text and images count, blanks and breaks do not", () => {
  assertEquals(cellHasContent(node("paragraph", [text("a")])), true);
  assertEquals(cellHasContent(node("paragraph", [image])), true);
  assertEquals(cellHasContent(node("paragraph", [text("  ")])), false);
  assertEquals(cellHasContent(node("paragraph", [hardBreak])), false);
  assertEquals(cellHasContent(node("paragraph", [])), false);
});

Deno.test("table serializer keeps an image that is alone in a cell", () => {
  const table = node("table", [
    node("tableRow", [cell("tableHeader", text("a")), cell("tableHeader", text("b"))]),
    node("tableRow", [cell("tableCell", image), cell("tableCell", text("x"))]),
    node("tableRow", [cell("tableCell"), cell("tableCell", text("y"))]),
  ]);
  assertEquals(
    render(table),
    "| a | b |\n| --- | --- |\n| ![](image) | x |\n|  | y |\n",
  );
});
