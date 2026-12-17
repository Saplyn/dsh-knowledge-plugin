# dsh-knowledge

Local Markdown knowledge for DeepSeek Harness. Open **Knowledge** in the Web
sidebar to filter by domain, search, read sections and sources, and see index
or metadata problems. The browser is read-only. The agent can maintain topics
through a separate validated tool; nothing in this bundle commits or pushes.

## Install

1. Clone or provide a trusted knowledge store such as
   [dsh-global-context](https://github.com/Saplyn/dsh-global-context) at
   `~/.dshlyn`. Keep it separate from this plugin checkout. Use your own fork
   if you plan to publish edits. No automatic download or synchronization.
2. In DSH Web, use **Plugins → Add plugin** and select this package directory.
   The checked-in client artifact is ready to use. Keep the checkout in place:
   a local installation links to it. This bundle targets DSH `0.3.0-rc.3`.
3. Verify `knowledge_status` and the Knowledge panel. If you previously linked
   `~/.dsh/AGENTS.md` to the store's router, move **only that symlink** aside
   after checking its target. Leave unrelated global instructions alone. Keep
   the store's `learn` skill wired separately; it owns research and publication.
   Start a fresh session. For rollback restore that symlink and disable the
   bundle. Markdown and Git history stay intact.

### Configuration

The `dsh-knowledge` Host row accepts `root` (existing absolute directory or
`~/...`, default `~/.dshlyn`), `routing` (default `true`) and `writable`
(default `true`). To customize it, use a DSH configuration override of that
row. `writable: false` omits the update tool. The root must be a physical
directory. The browser's read-only endpoint requires an authenticated DSH
owner. Only use a store that should be readable across this profile.

## Agent workflow

- Start with `knowledge_search` using library names and task keywords, e.g.
  `{"query":"SQLite foreign keys Python"}`. Scope by domain if useful. Results
  rank matching titles, headings and distinctive words; if nothing matches,
  a compound identifier may be split into words. A result is a lead, not
  proof that a note covers the exact API. Check installed types and source.
  This is guidance for agents, not an enforced precondition for edits.
  No conversation scraping, embeddings or external service.
- `knowledge_status` lists domains, coverage, counts and validation issues.
- `knowledge_read` takes `id` such as `sql/README` or `sql/sqlite-python`.
  Optional `section` selects a heading, including nested content. A miss lists
  up to 12 available headings so you can retry without loading the whole note. Use
  `nextOffset` for more. Compare `appliesTo` and `verified` with current facts.
- `knowledge_update` validates one complete topic. Pass `revision` from a
  fresh full read (or `"new"`), `id` and Markdown `content`. **Defaults to a
  dry run.** To write, repeat the same request with `dryRun: false` and the
  original revision. Supply `summary` and `covers` to replace the topic and
  domain index descriptions. These are complete cells, not additions.

Updates need an eligible session file policy. A per-store writer lock and
revision checks catch conflicting edits. Each file is replaced independently;
rollback is best effort, not a multi-file crash transaction. If interrupted,
review the diff and check for an active writer before recovering a leftover
`.dsh-knowledge.lock`. Verify changes with Git before publishing outside the
plugin. No secret scanner is provided: keep private content out of public notes.

## Store convention

`INDEX.md` has a `Domain | Covers | Entry point` Markdown table. Each
`knowledge/<domain>/README.md` has a `Topic | Use it for` table. Use lowercase
kebab-case topic IDs and `.md` files. A minimal topic looks like this:

```markdown
# Topic name

> Last verified: 2026-12-17 · Applies to: any · Status: verified
> Sources: [Primary source](https://example.org/)

## Decision

Summarize the relevant tradeoff. Link related notes with relative paths.
```

`needs-recheck` marks uncertain material. Validation checks structure and
local note links, not the truth of claims or availability of websites. The
reader supports a subset of Markdown; it never renders raw HTML or embeds.

## Development

No package dependencies or install scripts. Use Node 22+ and `npm test`.
Edit `browser.js` or `client-entry.js`, then `npm run build` to regenerate
`client.js`; `node build.js --check` checks reproducibility. Recompose the
installed plugin in DSH after local changes. The host and browser call the
same `KnowledgeStore` methods. Test writes only in temporary fixtures.
