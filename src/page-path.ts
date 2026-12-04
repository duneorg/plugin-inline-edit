/** Page paths taken from a request. @module */

/**
 * A page path from a URL: relative, no traversal, nothing outside
 * `[a-zA-Z0-9._@-]` per segment.
 */
export function validatePagePath(p: string): boolean {
  if (p.length === 0 || p.length > 1024) return false;
  if (p.includes("\0") || p.includes("\\") || p.startsWith("/")) return false;
  const lower = p.toLowerCase();
  if (lower.includes("%2e%2e") || lower.includes("%00")) return false;
  if (/^[a-zA-Z]:\//.test(p)) return false;
  return p.split("/").every((seg) =>
    seg !== "" && seg !== "." && seg !== ".." && /^[a-zA-Z0-9._@-]+$/.test(seg)
  );
}
