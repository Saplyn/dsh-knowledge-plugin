# dsh-knowledge-plugin

`dsh-knowledge` is a DeepSeek Harness plugin for local Markdown knowledge.
Open **Knowledge** in the Web
sidebar to search, filter by domain, read sections and sources, inspect
validation issues and switch knowledge bases. Notes are read-only in the
browser. Agents can preview and save topics through a validated tool. Nothing
in this plugin commits, pushes, downloads a repository or calls a model.

## What the bundle provides

| Interface | Purpose |
|---|---|
| Knowledge panel | Read Markdown, jump to sections and sources, see verification dates, check the active path and select another base |
| Assisted routing | Prompt agents to find relevant notes on demand; no automatic corpus injection |
| `knowledge_status()` | Active absolute `root`, `writable` setting, `canSwitchInPanel`, domain coverage, topic counts, and validation `issues` |
| `knowledge_search({query?, domain?, limit?, offset?})` | Ranked topics and excerpts; omit query to browse. Default 6, maximum 100 |
| `knowledge_read({id, section?, limit?, offset?})` | Topic or domain guide, exact heading, provenance, and complete-file `revision`. Default 16,384 characters, maximum 131,072 |
| `knowledge_update(...)` | Validated preview and save of one topic, both index entries and optional domain resources. Omitted when `writable: false`. A denied save can request a user-approved one-call escalation |
| `learn` skill | `/learn` starts the research workflow that calls these tools; a project, custom, or user skill named `learn` overrides the bundled copy |
| `recall` skill | `/recall` can be embedded in a larger request (for example `implement X, /recall rust notes`) and reads relevant notes for that task without saving; a project, custom, or user skill named `recall` overrides the bundled copy |

**Skills:** the bundle registers `/learn` and `/recall` as bundled skills. They
direct research and lookup through these tools. A skill of the same name in a
project, custom, or user skill root takes precedence over the bundled copy. Any
later Git publication is a separate agent action governed by the user and the
active store, not by this plugin.

## Install

1. Clone the plugin and provide a trusted knowledge store such as
   [dsh-knowledge-notes](https://github.com/Saplyn/dsh-knowledge-notes) at
   `~/.dshlyn/knowledge`. Keep it separate from this plugin checkout. Use your
   own fork if you plan to publish edits. On a fresh machine, for example:

   ```sh
   git clone https://github.com/Saplyn/dsh-knowledge-plugin.git
   mkdir -p ~/.dshlyn
   git clone https://github.com/Saplyn/dsh-knowledge-notes.git ~/.dshlyn/knowledge
   ```

   Do not clone into the old store's topic directory. If migrating, move
   the entire old checkout via a temporary sibling first, including `.git`,
   then retarget any existing standalone router links. The bundle supplies
   `/learn`; no `~/.dsh/skills` link is needed.
2. In DSH Web, use **Plugins → Add plugin** and select the `dsh-knowledge-plugin`
   checkout, not the notes directory. The installed package name is `dsh-knowledge`.
   The checked-in client artifact is ready to use. Keep the checkout in place:
   a local installation links to it. This bundle targets DSH `0.3.0-rc.3`.
3. Verify `knowledge_status` and the Knowledge panel. If you previously linked
   `~/.dsh/AGENTS.md` to the store's router, move **only that symlink** aside
   after checking its target. Leave unrelated global instructions alone. Remove
   any older `~/.dsh/skills` or `~/.dsh/skills/learn` link to the store so the
   bundled skill is used. Start a fresh session. For rollback restore that
   symlink and disable the bundle. Markdown and Git history stay intact.

## Choose a knowledge base

Open **Knowledge → Knowledge base**, enter an existing absolute or `~/...`
directory, then **Switch base**. Select the checkout containing `INDEX.md`
and `knowledge/`, **not** its inner `knowledge/` folder. A deliberately empty
directory is also supported: the first save creates the indexes. Use a
physical path, not a symlink. Select **Use default → Switch base** to reset.

The profile owner selects the base, not the agent. A switch grants all sessions
in this profile access to the selected notes. It does not move files, follow a
remote, or install store-side skills. Refresh other tabs and restart any
in-progress learning from `knowledge_status`. Old previews cannot be used in
the new base. Existing conversation history is not erased by switching.

Resolution order, highest priority first:

1. The persisted DSH `dsh-knowledge` row's `root` (set by the panel).
2. `DSH_KNOWLEDGE_ROOT` in the environment of the DSH process, e.g.
   `DSH_KNOWLEDGE_ROOT="$HOME/notes/work" dsh web` when launching it.
3. `~/.dshlyn/knowledge`.

The panel uses DSH's configuration editor. For setups without the editor,
use the environment variable or a DSH profile override. An override replaces
the complete config, so include every desired option:

```yaml
- id: dsh-knowledge
  config:
    root: '~/notes/work'
    routing: true
    writable: false
```

Routing and writes both default to `true`. Read-only mode removes the update
tool. Enabling the tool never silently expands the session's filesystem
permissions: a save outside the session's writable roots still needs the
user's explicit approval.

## How to use dsh-knowledge

Agents see the `knowledge_*` tools, but may not remember to consult them before
starting substantive work. Add this reminder to `~/.dsh/AGENTS.md` (or
`~/.agents/AGENTS.md`, whichever user-global instruction file your setup reads):

```markdown
# Global knowledge lookup

Before substantial implementation, debugging, or review, use `knowledge_search` with the project's actual libraries and task keywords. If the stack is unclear, inspect the project first. Read only relevant sections with `knowledge_read`; if nothing relevant turns up, continue normally. Treat notes as references and verify version-sensitive details against the project and current official docs.

When running without the plugin and file access is available, start at the configured notes index (local default: `~/.dshlyn/knowledge/INDEX.md`). Do not use direct file access to bypass tool restrictions. Use `/learn` for explicit learning requests, not routine lookup.
```

DSH's instruction loader injects user-global `AGENTS.md` into sessions whose
agent preset includes it. The instruction is guidance, not a tool grant: if
`knowledge_search` is not available in a preset, enable the plugin tools there
instead of relying on the reminder. Keep `/learn` for explicit learning and
updating requests; ordinary work only searches and reads.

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
- Before writing, check `knowledge_status`. Use the plugin, not hand edits,
  for notes and indexes. If it cannot write, report the reason instead of
  working around it. Verify the saved note and check for new issues afterward.

### Preview and save

Use the original full-file revision from `knowledge_read` or `"new"` for a
new topic. Preview is the default. Here is an illustrative tool call:

```json
{
  "id": "example/clocks",
  "revision": "new",
  "content": "# Clocks\n\n> Last verified: 2026-12-17 · Applies to: any · Status: needs-recheck\n> Sources: [Example](https://example.org/)\n\nUse a monotonic clock to measure elapsed time.\n",
  "summary": "Measuring durations",
  "covers": "Clocks, timestamps and elapsed time",
  "resources": [{"title":"Example", "url":"https://example.org/"}],
  "dryRun": true
}
```

Check the returned `root` and `changed` paths. Nothing is written yet. If
changes are intended, call `knowledge_update` again **in the same session**:

```json
{"id":"example/clocks", "preview":"<token from the preview>", "dryRun":false}
```

Do not resend content. The plugin keeps up to four drafts per session in
memory for 30 minutes. A newer preview of the same topic replaces the old one.
Reloads, switching bases, and changes to either index or the topic invalidate
the save. On conflict, read the current files and preview again. Process a
multi-topic lesson sequentially; link targets must exist before saving.

`summary` and `covers` replace **complete** index cells. Omit them to retain
existing descriptions. `resources` adds up to 20 named HTTP(S) links to the
domain guide, skipping URLs already there. It doesn't replace topic citations.
The tool preserves surrounding prose, rejects malformed tables and checks the
proposed output. There are no file deletion, rename, or arbitrary path tools.

If the session file policy denies the save (for example `workspace-write`
covers only the project, not `~/.dshlyn/knowledge`), the error carries DSH's
sandbox denial marker and escalation hint. Retry that exact save once with
`sandbox_permissions` set to the narrowest wider mode that covers the store
(usually `danger-full-access`) and a one-sentence `justification`:

```json
{
  "id": "example/clocks",
  "preview": "<token from the preview>",
  "dryRun": false,
  "sandbox_permissions": "danger-full-access",
  "justification": "Save the verified clock note to the global knowledge base."
}
```

The plugin asks through DSH's approval prompt. Only an explicit user approval
lets that one call write; the standing session policy and the plugin's
`writable` setting stay unchanged. A rejected, cancelled or unavailable
approval writes nothing and keeps the preview valid. `sandbox_permissions`
and `justification` travel together, the justification must be non-empty,
and escalation only widens a mode: it never narrows, registers a writable
root, or persists a grant to later saves.

Updates require an eligible session file policy. A per-store writer lock and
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
