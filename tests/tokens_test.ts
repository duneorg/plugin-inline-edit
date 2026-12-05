import { assertEquals } from "jsr:@std/assert@^1";
import { resolveTokens } from "../src/tokens.ts";

const ctx = { username: "chris", now: new Date(2026, 11, 5, 23, 59) };

Deno.test("tokens: $today, $now and $user, whole values only", () => {
  assertEquals(
    resolveTokens({ date: "$today", by: "$user", at: "$now" }, ctx),
    { date: "2026-12-05", by: "chris", at: ctx.now.toISOString() },
  );
});

Deno.test("tokens: nested objects and lists; other text and types stay as written", () => {
  assertEquals(
    resolveTokens({
      meta: { author: "$user", n: 3, ok: true, none: null },
      tags: ["$user", "plain", "price $5", "$today extra", "$unknown"],
    }, ctx),
    {
      meta: { author: "chris", n: 3, ok: true, none: null },
      tags: ["chris", "plain", "price $5", "$today extra", "$unknown"],
    },
  );
});

Deno.test("tokens: $$ escapes a literal token, and the input is not changed", () => {
  const input = { a: "$$today", b: "$today" };
  assertEquals(resolveTokens(input, ctx), { a: "$today", b: "2026-12-05" });
  assertEquals(input, { a: "$$today", b: "$today" });
});
