/**
 * Table node with a Markdown serializer that keeps images in cells.
 *
 * tiptap-markdown's own table serializer writes a cell only when it has text
 * (`textContent.trim()`), so a cell holding just an image was saved empty. This
 * is the same serializer with that one check widened to any inline content.
 * tiptap-markdown replaces a node's serializer as a whole, so it is copied
 * rather than wrapped.
 */
import { Table } from "@tiptap/extension-table";
import type { Editor } from "@tiptap/core";

// ProseMirror's Node, reached through TipTap so no extra dependency is needed.
type PMNode = Editor["state"]["doc"];

// deno-lint-ignore no-explicit-any
type SerializerState = any;

/** True when a cell paragraph holds text or an inline leaf such as an image. */
export function cellHasContent(cell: PMNode): boolean {
  let found = false;
  cell.descendants((node) => {
    if (found) return false;
    if (node.isText ? node.text!.trim() !== "" : node.isLeaf && node.type.name !== "hardBreak") {
      found = true;
    }
    return !found;
  });
  return found;
}

function children(node: PMNode): PMNode[] {
  const out: PMNode[] = [];
  node.forEach((child) => out.push(child));
  return out;
}

const hasSpan = (cell: PMNode) => cell.attrs.colspan > 1 || cell.attrs.rowspan > 1;

/** Plain pipe tables only: a header row, single-paragraph cells, no spans. */
export function isMarkdownTable(table: PMNode): boolean {
  const [first, ...body] = children(table);
  if (
    children(first).some((c) => c.type.name !== "tableHeader" || hasSpan(c) || c.childCount > 1)
  ) {
    return false;
  }
  return !body.some((row) =>
    children(row).some((c) => c.type.name === "tableHeader" || hasSpan(c) || c.childCount > 1)
  );
}

export function serializeTable(state: SerializerState, node: PMNode): void {
  if (!isMarkdownTable(node)) {
    // What tiptap-markdown does for anything it can't write as a pipe table
    // while HTML output is off (which is how the editor is configured).
    state.write("[table]");
    state.closeBlock(node);
    return;
  }
  state.inTable = true;
  node.forEach((row, _offset, i) => {
    state.write("| ");
    row.forEach((cell, _o, j) => {
      if (j) state.write(" | ");
      const content = cell.firstChild!;
      if (cellHasContent(content)) state.renderInline(content);
    });
    state.write(" |");
    state.ensureNewLine();
    if (!i) {
      const delimiter = Array.from({ length: row.childCount }).map(() => "---").join(" | ");
      state.write(`| ${delimiter} |`);
      state.ensureNewLine();
    }
  });
  state.closeBlock(node);
  state.inTable = false;
}

export const MarkdownTable = Table.extend({
  addStorage() {
    return {
      markdown: {
        serialize: serializeTable,
        parse: {}, // parsing is done by markdown-it
      },
    };
  },
});
