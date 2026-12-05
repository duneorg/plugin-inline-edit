# Changelog

## [Unreleased]

## [3.4.0] — 2026-12-05

Needs `@dune/core` 0.37.5 and `@dune/plugin-api` 2.2.0, as 3.3.0.

### Added

- **`add:` entries can fill in `date`, author and the like (#18).** A string in an entry's `frontmatter` that is exactly `$today` (`2026-12-05`), `$now` (an ISO 8601 timestamp, UTC) or `$user` (the editor's username) is replaced when the page is created, so the value is in the page's first write and a site needs no `onPageCreate` hook for it. Nested values are resolved too, other text is left as written and `$$` at the start gives a literal `$`.

## [3.3.0] — 2026-12-05

Needs `@dune/core` 0.37.5 (`PluginRuntime.authoring`) and `@dune/plugin-api` 2.2.0.

### Added

- **Buttons to add a page, attach a file and publish, on the bar.** A signed-in editor gets `+ Page`
  (below the page being viewed), `+ Attachment` (stored beside the page, linked at the cursor of an open body
  editor or appended to the text) and `Publish` / `Unpublish`, each shown when their permission allows it, for a
  site login or an admin session alike. New pages are drafts that editors see and can publish. In the
  plugin's `config:`: `add:` lists page buttons (`id`, `label`, `parent` as `current`, `root` or a page's
  `sourcePath`, `template`, `frontmatter`, `published`, `numbered`, `prompt`), `buttons:` switches
  `add`, `attachment` and `publish` off, `labels:` renames them.
- **Routes behind them, on core's authoring service:** `POST /api/inline-edit/pages` (`{ add, title, page }`),
  `POST` and `DELETE /api/inline-edit/media`, `POST /api/inline-edit/publish`. The permission (`pages.create`,
  `media.upload`, `media.delete`, `pages.update`), the author rule, file types and size, names, hooks and the
  rebuild are core's. A request can only pick one of the configured entries, not frontmatter or a parent.
- **The bar's Insert image button uploads a file** (Shift-click still pastes a URL), then inserts it at the cursor.
- **`window.__DUNE_BODY_EDITOR__` exposes the open body editor, with a new `insertLink(url, text)`.** Scripts that
  other plugins add to the bar can insert an image or link at the cursor, through the live session, instead of
  rewriting the file. It is `null` when no body editor is open.

### Changed

- Depends on `@dune/plugin-api` 2.2.0 (exact) and sets `requiresCore`, so a core without the authoring service
  skips the plugin with a message.

## [3.2.1] — 2026-12-03

### Fixed

- **Saving a page no longer damages the text around an image.** The block after an image was joined to it, so a
  heading became literal `####` text and a divider literal `---`, and a link around an image was dropped.
- **An image alone in a table cell is no longer deleted on save.** The cell was written out empty. Cells with
  an image next to text were not affected.

## [3.2.0] — 2026-11-30

Security release. Upgrade together with `@dune/core` 0.37.3 and
`@dune/plugin-admin` 5.0.1.

### Security

- **Editing MDX pages, and pages with `trusted_html`, needs the admin role** by default. Configure with `system.content.allow_mdx_format` and `allow_trusted_html`.
- A page's owner (`createdBy`) can't be changed through the editor.

### Fixed

- **Editing something that belongs to another file than the page now saves to that file.** On a page showing several files, such as posts listed on an article, a post's title or text was saved into the page's own file, replacing the page's title or body. Every such body is now editable too, not only the first.

## [3.1.0] — 2026-11-13

### Changed

- **Depends on `@dune/plugin-api` (`^1.2`), not on `@dune/core`.** `StorageAdapter`, `HistoryEngine`, `HookRegistry`,
  `InlineEditManager`, `InlineEditRequestContext`, `DunePlugin` and the capability key helpers come from the contract
  package, so a core release no longer forces a new version of this plugin. Works with any Dune that implements
  plugin-api 1 (0.36 and later). A `src/` import of `@dune/core` now fails the tests; the tests themselves still boot
  core.

## [3.0.0] — 2026-11-10

Pairs with `@dune/core` 0.36 and needs it.

### Changed — BREAKING

- **Serves its own HTTP routes, so the bar works without an admin (#127).** `source`, `commit` and
  `fields` are at `/api/inline-edit/content/<encoded path>/...` (core gates them: signed-in editor
  holding `pages.update`, same-origin writes), with the TSX and page-ownership rules the admin's
  routes enforced. The bar is injected for any such editor, including a site user on a site with no
  admin, and no longer requires an `admin.prefix` provider. The bar no longer renders "Edit source"
  or "Open in admin": the admin contributes those through `bar.actions`. `commit()` and
  `patchFields()` stay on the manager object but are not part of core's `InlineEditManager`.
  `onPageUpdate` carries the editor's name as `actor`.
  The author limit (an `author` writes only the pages it created) follows `EditorIdentity.relation`,
  which core derives from `system.role_grants`, not role names.

- **The bar declares its own extension point, and reads what it needs per request (#127).**
  `bar.actions` is declared here, as the typed key `BAR_ACTIONS`, with its types `BarAction` and
  `BarActionContext` (renamed from core's `AdminBarAction` / `AdminBarActionContext`, which
  left core's contract; the context no longer carries `adminPrefix`). A plugin that adds a
  button imports the types and `BAR_ACTIONS` from `@dune/plugin-inline-edit` (or recreates the key from
  the name `bar.actions`). `transformResponse` reads the
  contributions and the `admin.prefix` slot from `ResponseTransformContext.capabilities`
  instead of `barActions` / `adminPrefix`.
- **Provides the `editor.inline` capability and reads `bar.actions`, instead of
  `adminServices` and `ctx.plugins` (duneorg/dune#97, `@dune/core` 0.36).** The manager
  is declared in `setup()` with `api.capabilities.provide("editor.inline", ...)`; the admin
  bar collects its buttons from `ResponseTransformContext.barActions`, which carries what
  plugins contributed with `capabilities.contribute("bar.actions", ...)`. Core 0.36
  removed `DunePlugin.adminServices`, `adminBarActions` and
  `ResponseTransformContext.plugins`, so this release needs `@dune/core` 0.36 or newer
  and a major version bump (3.0.0) at release.

### Fixed

- **Failed saves and dropped frames are no longer silent (#3).** A failed write of the
  collaborative document (on each update, on idle eviction, on the last client
  leaving), a failed flush, a throwing `onPageUpdate` hook, and any error while
  handling a websocket frame were swallowed by empty `catch`es. They now log a
  warning, at most one per kind per minute.
- **`plugin.version` reported `2.1.4`.** It now matches `deno.json`, and a test
  keeps the two in step.

## [2.2.3] — 2026-10-27

### Fixed

- **`@dune/core` pin bumped to `^0.35.0`.** The previous `^0.34.0` range doesn't
  cover `@dune/core` 0.35 — a site running it would have loaded a second, stale
  copy of core just for this plugin. No behavior change; nothing in this
  release depends on a 0.35-only export.

## [2.2.2] — 2026-08-27

### Fixed

- **`@dune/core` pin bumped to `^0.34.0`.** The previous `^0.33.0` range didn't
  cover `@dune/core`'s current version — a site running a newer core would have
  loaded a second, stale copy just for this plugin. No behavior change; nothing
  in this release depends on a 0.34-only export.

## [2.2.1] — 2026-08-23

### Fixed

- **`@dune/core` pin bumped to `^0.33.0`.** The previous `^0.32.0` range didn't
  cover `@dune/core`'s current version — a site running a newer core would have
  loaded a second, stale copy just for this plugin. No behavior change; nothing
  in this release depends on a 0.33-only export.

## [2.2.0] — 2026-08-22

### Added

- **Buttons contributed via `DunePlugin.adminBarActions` now render in the admin
  bar**, between Save and the "Open in admin" escape link — an `href` renders as
  a link, `onClick` as a button running that literal JS (label/icon/href
  HTML-escaped; `onClick` attribute-escaped for syntax safety). Lets another
  plugin (e.g. a PDF export) add a quick-link to the shared toolbar without this
  plugin knowing anything about what it does. Requires `@dune/core@0.32.0`,
  which added `ctx.plugins` to `ResponseTransformContext`; pin bumped to
  `^0.32.0` accordingly.
- **In-page "Edit source" overlay** for the full MDX editor — opens
  `/admin/pages/edit?path=...` in an on-page iframe modal, for editing MDX-heavy
  pages the inline body-editor can't annotate (no single `data-dune-body`
  element). Requires `@dune/plugin-admin@2.0.0`'s same-origin framing support
  for `/pages/edit`. The overlay's iframe passes `embedded=1`, which drops
  plugin-admin's sidebar/topbar chrome (redundant when floated over a content
  page with nowhere else to navigate). The escape link stays un-embedded, since
  that's a real full-page navigation.

### Fixed

- **The admin bar and its overlays no longer print.** Printing straight from the
  browser (Ctrl+P / print-to-PDF) while viewing a page baked the fixed admin
  toolbar, and the new source-editing overlay, into the printout — nothing hid
  this admin-only chrome under `@media print`. Only affects manual browser
  printing; the scripted PDF export browses anonymously and never sees the admin
  bar at all.
- **Save button no longer shows before any edit is made.** It now starts hidden
  and appears the moment a field edit begins, hiding again after a successful
  commit.
- **"Editing" toggle and Save button no longer render on a page with nothing
  editable.** Both were previously always shown, even when no title/body element
  was annotated — clicking "Editing" enabled hover handles that could never find
  a target, and there was nothing a commit could save. "Edit source" still
  renders — it works independent of inline annotation.
- **The "Open in admin →" escape link 404'd.** It pointed at
  `${adminPrefix}/pages/${path}`, a route plugin-admin never registered (only
  `/pages/edit?path=...` and `/pages/builder` exist). Fixed to use the correct
  URL.

## [2.1.8] — 2026-08-16

### Fixed

- **The body-editing toolbar overlapped the editor's first line of content.**
  `.dune-ao-body-toolbar` is a deliberately zero-height sticky container so it
  floats without displacing page layout, but nothing reserved the space its
  visible pill actually renders in. Added `margin-top` to the editor to clear
  it.
- **`deno check` failed on `src/client/editor.ts`** — `syncTimer`'s type didn't
  match what `setTimeout` returns in this lib configuration. No runtime behavior
  change.

## [2.1.7] — 2026-08-04

### Fixed

- **`commitDoc()`/`patchFrontmatterFields()` never fired `onPageUpdate`.** They
  wrote straight to storage via the history engine, with no hook firing anywhere
  in the path — unlike `@dune/plugin-admin`'s own page-save route, which fires
  `onPageUpdate` right after its write. Any plugin relying on that hook (e.g. to
  regenerate content derived from the edited page) silently never saw edits made
  through inline-edit, only edits made through the admin CRUD routes. Threads an
  optional `hooks: HookRegistry` through `InlineEditManagerOptions` →
  `createInlineEditManager` → `commitDoc`/`patchFrontmatterFields`, sourced from
  `@dune/core`'s `AdminServicesContext` (requires `@dune/core` ≥0.31.5, which
  added `AdminServicesContext.hooks`). Optional and fire-and-forget
  (`.catch(() => {})`, matching `plugin-admin`'s own call site) so older
  `@dune/core` versions without `AdminServicesContext.hooks`, and any hook
  handler that throws, never affect the save itself.
- **`@dune/core` pin narrowed to `^0.31.6`.** `AdminServicesContext.hooks`
  doesn't exist before `0.31.5` — the previous bare `@0.31` pin's floor would
  type-check against a core version that predates this release's own dependency,
  the same JSR-oldest-version-in-range issue hit on previous releases.

## [2.1.6] — 2026-07-18

### Fixed

- **The `@dune/core` dependency range was stale (`^0.19`)**, unrelated to the
  actual `@dune/core@^0.25` this package has required since 2.1.5 — a site on a
  newer core loaded a second, older copy of `@dune/core` just for this plugin.
  Bumped to a bounded per-minor pin, `jsr:@dune/core@0.31` (auto-tracks patch
  releases within that minor), so Deno unifies it with the host site's pinned
  core version. An unbounded range (`@0`, any 0.x) was tried first and reverted:
  JSR validates a package's `jsr:` subpath imports against the _oldest_ version
  satisfying the declared range, not the newest, so an open floor resolves to
  the earliest `@dune/core` ever published and fails publish for any subpath
  that postdates it (this package's `@dune/core/inline-edit` didn't exist until
  core 0.16.3).
- **`minimumDependencyAge` now excludes `jsr:@dune/core`** from Deno's 24-hour
  freshness gate (default since Deno 2.9) — without this, a version bump
  immediately after a `@dune/core` release fails publish since the new core
  version is "too fresh." `@dune/core` is a same-org first-party dependency
  published by the same release process, so the supply-chain risk that gate
  protects against doesn't apply here. Scoped to just this one package so
  third-party npm dependencies keep the full 24-hour window.

## [2.1.5] — 2026-07-01

### Changed

- **WebSocket path updated to `/api/inline-edit/ws`** — the inline-edit admin
  bar now connects to the endpoint registered by `@dune/core` directly rather
  than deriving it from the admin prefix. Requires `@dune/core ^0.25`.

---

## [2.1.4] — 2026-06-16

### Fixed

- **Collaborative editing was non-functional** — the WebSocket sync handshake
  passed an invalid (genuinely empty) state vector into Y.js's update encoder,
  which threw on every connection attempt and on every broadcast of an edit to
  other connected editors. Inline editing's local UI (TipTap, bubble menu,
  toolbar) appeared to work normally because none of it depends on the WebSocket
  layer, but the real-time Y.js sync and persistence path was silently broken.
  Connections now complete the sync handshake correctly.
- **Idle-session GC leaked a timer per evicted document** — each editing
  session's `Awareness` instance starts its own cleanup interval that was never
  stopped when the session was garbage-collected after 5 minutes of inactivity.
  Long-running servers editing many documents over time would accumulate one
  leaked timer per evicted session. The interval is now stopped alongside the
  session's Y.Doc.
- Added test coverage (`tests/`) for the persistence path: frontmatter/body
  splicing, commit and field-patch flows against real storage and history, Y.js
  draft load/persist/delete round-trips, and end-to-end WebSocket sync tests
  that exercise the real wire protocol — these caught both fixes above.

---

## [2.1.3] — 2026-06-14

### Fixed

- **Editor bundle cache-busting** — the admin bar's dynamic `import()` of the
  editor bundle now appends `?v={pluginVersion}` to the URL. This ensures the
  browser fetches a fresh copy whenever the plugin is upgraded, rather than
  serving a stale `max-age=3600` cached bundle.

---

## [2.1.2] — 2026-06-13

### Fixed

- **Internal version field corrected** — `mod.ts` now reports `"2.1.2"` matching
  the package version, so the bundle cache key (`inline-edit-2.1.2-editor-*.js`)
  will always correspond to the correct editor build.

---

## [2.1.1] — 2026-06-13

### Fixed

- **Bundle cache never invalidated** — the plugin's internal `version` field in
  `mod.ts` was still `"1.0.0"` (never updated since the initial release), so
  Dune's client-bundle cache always found a stale hit and served the 1.0.0
  editor bundle regardless of the installed JSR version. The internal version
  now matches the package version and will be kept in sync going forward.

---

## [2.1.0] — 2026-06-13

### Added

- **Bubble formatting toolbar** — selecting text while body editing shows a
  floating toolbar above the selection with buttons for Bold, Italic,
  Strikethrough, Inline code, H1/H2/H3, Bullet list, Ordered list, Task list,
  Blockquote, Code block, Link, Image, and Table. Buttons reflect the active
  mark/node at the cursor. Link and Image switch the toolbar to a URL-input
  sub-view that stays open while the user types (via tippy's `interactive`
  option); confirming sets the mark/inserts the node and returns to the
  formatting bar.
- **Link support** — `@tiptap/extension-link` preserves `[text](url)` markdown
  syntax through edit sessions. `openOnClick: false` lets links be selected and
  edited rather than followed.
- **Image support** — `@tiptap/extension-image` preserves `![alt](url)` image
  syntax. Images can be inserted via the toolbar URL-input flow.
- **Table support** — `@tiptap/extension-table` (+ row/cell/header) adds
  markdown GFM table editing. The toolbar inserts a 3×3 table with a header row;
  existing tables in markdown round-trip losslessly.
- **Task list support** — `@tiptap/extension-task-list` + `task-item` adds GFM
  `- [ ] task` / `- [x] done` syntax with nested task support.
- **Placeholder** — `@tiptap/extension-placeholder` shows a subtle hint in an
  empty editor.

---

## [2.0.0] — 2026-06-12

Requires `@dune/core` ≥ 0.19.

### Breaking Changes

- **`./ui/editable` export removed** — the Preact island component kit is gone.
  Themes now opt in through the `data-dune-*` marker vocabulary, written as raw
  attributes or rendered with the server-only marker components from
  `@dune/core/ui/editable`. Templates never import from this plugin anymore, so
  the site `deno.json` import-map entry can be dropped.

### Changed

- **Marker-based architecture** — the plugin consumes markers from the rendered
  HTML. Body editing requires an explicit `data-dune-body` marker; the
  container-detection heuristic and the lossy HTML→Markdown walker are removed —
  markdown round-trips losslessly via tiptap-markdown.
- **Editing activates from a floating ✎ Edit handle**, never by clicking
  content, so links inside editable regions stay followable.
- **Editor ships via core's `clientEntries`** — the TipTap/Y.js editor is
  bundled by core at startup, served at `/plugins/inline-edit/editor.js`, and
  lazy-imported on first body edit. Syncs through the existing WebSocket wire
  protocol with presence display and CRDT merging; falls back to standalone
  editing + fields-API save when the socket is unavailable.

## [1.0.0] — 2026-06-11

Initial release: inline editing extracted from `@dune/core` (≤ 0.16) into a
plugin — Y.js sessions, WebSocket sync, admin bar injection, and the Preact
island component kit at `./ui/editable`.
