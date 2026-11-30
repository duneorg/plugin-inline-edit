/**
 * Which pages run code on the server or skip HTML sanitizing, read with the
 * parser core uses.
 *
 * @module
 */

import matter from "gray-matter";

/** Called with the file as it is and as it would be written; throws to refuse. */
export type WriteGuard = (before: string, after: string) => void;

/** A {@link WriteGuard} refusal. */
export class ContentTrustError extends Error {
  constructor() {
    super("Pages with trusted_html (or unreadable frontmatter) require admin role.");
    this.name = "ContentTrustError";
  }
}

function refuseCode(): never {
  throw new Error("script frontmatter is not supported");
}

/**
 * True when this file sets `trusted_html: true`, and also when its frontmatter
 * cannot be read (so that nothing unreadable passes as harmless). Script
 * frontmatter engines are switched off.
 */
export function skipsSanitizing(raw: string): boolean {
  try {
    const { data } = matter(raw, { engines: { javascript: refuseCode } });
    return (data as Record<string, unknown>).trusted_html === true;
  } catch {
    return true;
  }
}
