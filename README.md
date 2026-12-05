# @dune/plugin-inline-edit

Y.js-backed real-time inline content editing for [Dune CMS](https://jsr.io/@dune/core).

Provides everything inline editing needs, end to end:

- **Server side** — Y.js document sessions, WebSocket sync, debounced
  auto-flush to content history, commit/patch write-back to Markdown files
- **Admin bar injection** — injects the editing toolbar and overlay script
  for authenticated admins with edit rights (via core's `transformResponse`
  plugin hook)
- **Editor client** — a TipTap WYSIWYG editor over the page's Markdown
  source, bundled by core from this plugin's `clientEntries` and
  lazy-imported only when a body edit starts

Core defines the service interface and hosts the authenticated admin
endpoints; this plugin supplies the implementation. Without it, Dune's
inline-edit endpoints respond 501 and no edit chrome is injected.

## How it plugs into core

The plugin declares one capability in `setup()` and consumes one contribution
point in `transformResponse`:

- **Provides `inline-edit`** — core's `/api/inline-edit/ws` upgrades through this
  manager, and the admin's content endpoints use it for commits and presence.
  Any plugin can provide the same slot to replace it.
- **Renders `bar.actions`** — buttons that other plugins contribute with
  `api.capabilities.contribute("bar.actions", ({ page }) => [...])` show up in the
  bar; this plugin does not know what they do. It declares the point, so import
  `BarAction` / `BarActionContext` from `@dune/plugin-inline-edit`.

Admin identity comes from whichever plugin provides `auth.session` (the admin
plugin does); with none, no bar is injected.

## Adding pages and files from the page

The bar carries three buttons, each shown when the editor's permission allows it: **+ Page** (a draft below
the page being viewed), **+ Attachment** (a file stored beside the page and linked in its text) and
**Publish** / **Unpublish**. They call `/api/inline-edit/{pages,media,publish}`, which use core's
`runtime.authoring` service: the permission, the author rule (an author works only on pages they created),
file types and size, names, hooks and the rebuild are decided there, for a site login and an admin session alike.

Configure them in the plugin's entry in `plugins:`:

```yaml
plugins:
  - src: jsr:@dune/plugin-inline-edit@3.4.0
    config:
      add:
        - { id: story, label: "+ Story", parent: stories/default.md, template: post, frontmatter: { visible: true, date: "$today", author: "$user" } }
        - { id: page, label: "+ Page" }
      buttons: { attachment: true, publish: true }   # false switches one off
      labels: { attachment: "+ File", publish: "Publish", unpublish: "Unpublish" }
```

`parent` is `current` (the default), `root`, or the `sourcePath` of a page. In `frontmatter`, a value that is exactly `$today` (`2026-12-05`), `$now` (ISO 8601, UTC)
or `$user` (the editor's username) is filled in when the page is created, so it is in the first write; `$$` at
the start of a value gives a literal `$`. A request can only choose one of
these entries; it cannot send frontmatter or a parent of its own. A site whose content does not fit a child page
(its own model, its own fields) writes its own routes on `runtime.authoring` instead.

## Installation

Requires `@dune/core` ≥ 0.36 (the capability registry; earlier cores used `DunePlugin.adminServices`, which this plugin no longer implements).

Add the plugin to your site's `site.yaml`:

```yaml
plugins:
  - src: "jsr:@dune/plugin-inline-edit"
```

That's it — templates never import from this plugin, so no `deno.json`
import-map entry is needed.

## How themes opt in: markers

The plugin consumes the `data-dune-*` marker vocabulary from the rendered
HTML (see `@dune/core/ui/editable`). A theme marks the element wrapping the
rendered markdown body:

```tsx
<article>
  <h1>{page.title}</h1>
  <div data-dune-body dangerouslySetInnerHTML={{ __html: page.html }} />
</article>
```

or uses core's typed marker components, which render exactly the same
attributes:

```tsx
import { EditableText, EditableMarkdown } from "@dune/core/ui/editable";

<article>
  <h1>
    <EditableText field="title" sourcePath={page.sourcePath}>{page.title}</EditableText>
  </h1>
  <EditableMarkdown sourcePath={page.sourcePath}>
    <div dangerouslySetInnerHTML={{ __html: page.html }} />
  </EditableMarkdown>
</article>
```

The page title (first `<h1>`) is detected automatically; opt out per element
with `data-dune-no-edit`. The body is never guessed — without a
`data-dune-body` marker, body editing is unavailable for that page.

For admins, editing starts from a floating **✎ Edit** handle, so links inside
editable regions stay followable. Core scrubs all markers from HTML served to
anyone without a validated editing session — anonymous visitors get plain
markup and load no editor code.

## License

MIT
