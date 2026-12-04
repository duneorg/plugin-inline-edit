/**
 * The plugin's site configuration: `config:` of its entry in `plugins:`.
 *
 * ```yaml
 * plugins:
 *   - src: jsr:@dune/plugin-inline-edit@3.3.0
 *     config:
 *       add:                       # "+ Page"-style buttons (default: one, below the current page)
 *         - id: story
 *           label: "+ Story"
 *           parent: stories/default.md
 *           frontmatter: { visible: true }
 *       buttons: { attachment: true, publish: true }
 *       labels: { attachment: "+ File" }
 * ```
 *
 * @module
 */

/** One button that adds a page. */
export interface AddEntry {
  /** Names the entry in requests; letters, digits, `-` and `_`. */
  id: string;
  /** Button label. */
  label: string;
  /**
   * Where the page goes: `"current"` (below the page being viewed, the default),
   * `"root"` (the top of the content folder), or the `sourcePath` of a page
   * (`stories/default.md`).
   */
  parent?: string;
  /** Template of the new page. Default `"default"`. */
  template?: string;
  /** More frontmatter for the new page. */
  frontmatter?: Record<string, unknown>;
  /** Visible to visitors at once. Default `false`: a draft editors see and can publish. */
  published?: boolean;
  /** Give the folder an ordering number. Default `true`. */
  numbered?: boolean;
  /** What the title prompt says. */
  prompt?: string;
}

/** The plugin's `config:`. */
export interface InlineEditConfig {
  add?: AddEntry[];
  /** Switch a default button off with `false`. */
  buttons?: { add?: boolean; attachment?: boolean; publish?: boolean };
  labels?: { attachment?: string; publish?: string; unpublish?: string };
}

/** The `+ Page` button a site gets without configuring anything. */
export const DEFAULT_ADD: AddEntry = { id: "page", label: "+ Page" };

const ID = /^[a-zA-Z0-9_-]{1,64}$/;

/** What `config.plugins["inline-edit"]` says, with what is not usable dropped. */
export function readConfig(
  raw: unknown,
): Required<Pick<InlineEditConfig, "add">> & InlineEditConfig {
  const cfg = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const add: AddEntry[] = [];
  const entries = Array.isArray(cfg.add) ? cfg.add : cfg.add === undefined ? [DEFAULT_ADD] : [];
  for (const e of entries) {
    if (!e || typeof e !== "object") continue;
    const entry = e as Record<string, unknown>;
    if (typeof entry.id !== "string" || !ID.test(entry.id)) continue;
    if (typeof entry.label !== "string" || !entry.label) continue;
    add.push({
      id: entry.id,
      label: entry.label,
      parent: typeof entry.parent === "string" ? entry.parent : undefined,
      template: typeof entry.template === "string" ? entry.template : undefined,
      frontmatter: entry.frontmatter && typeof entry.frontmatter === "object" &&
          !Array.isArray(entry.frontmatter)
        ? entry.frontmatter as Record<string, unknown>
        : undefined,
      published: entry.published === true,
      numbered: entry.numbered === false ? false : undefined,
      prompt: typeof entry.prompt === "string" ? entry.prompt : undefined,
    });
  }
  const buttons = cfg.buttons && typeof cfg.buttons === "object"
    ? cfg.buttons as InlineEditConfig["buttons"]
    : undefined;
  const labels = cfg.labels && typeof cfg.labels === "object"
    ? cfg.labels as InlineEditConfig["labels"]
    : undefined;
  return { add, buttons, labels };
}
