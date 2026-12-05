/**
 * Values an `add:` entry's `frontmatter` computes when the page is created.
 *
 * A string that is exactly `$today` (`2026-12-05`), `$now` (an ISO 8601 timestamp in UTC)
 * or `$user` (the editor's username) is replaced; nested objects and lists are resolved
 * too. Any other string is left as written, and `$$` at the start stands for a literal
 * `$` (`$$today` gives `$today`).
 *
 * @module
 */

/** What the tokens stand for. */
export interface TokenContext {
  /** The editor adding the page. */
  username: string;
  /** The moment of creation (default: now). */
  now?: Date;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** `value` with its tokens replaced; the input is not changed. */
export function resolveTokens<T>(value: T, ctx: TokenContext): T {
  const now = ctx.now ?? new Date();
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") {
      if (v === "$today") {
        return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      }
      if (v === "$now") return now.toISOString();
      if (v === "$user") return ctx.username;
      if (v.startsWith("$$")) return v.slice(1);
      return v;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  return walk(value) as T;
}
