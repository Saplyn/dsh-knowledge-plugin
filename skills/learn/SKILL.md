---
name: learn
description: Use when the user explicitly asks to learn, study, research, or remember something for the global DSH knowledge store. Use the active dsh-knowledge tools for validated notes and indexes when installed. Not for project-specific facts or ordinary work.
---

# Learn

Use this skill for explicit learning requests. The default checkout is
`~/.dshlyn/knowledge`, but the plugin can select a different one. **Never
infer the active store from this skill's installation path.** Ordinary work
only permits required version refreshes or directly verified corrections.

## Ground rules

- Store only reusable, project-agnostic knowledge. Project-specific
  architecture, internal APIs, and one-project setup do not belong here; a
  user-global environment or toolchain fact that affects work across projects
  may be recorded in the relevant domain note.
- Never write secrets, credentials, tokens, or confidential project internals.
- Write notes in English. Technical names, code, errors, and quotations stay
  as-is.
- Default to a focused survey: official documentation and a few strong
  sources, then a domain README and a handful of focused topic notes. Go
  deeper only when the user asks.
- Notes are conclusions, not research dumps. No raw search results, no long
  excerpts from copyrighted sources.
- Do not create new DSH skills unless the user asks. Notes are the default
  product.

## Scope, structure, and sources

- Treat the user's suggested links as starting points, not as boundaries. Use
  other credible primary sources when they improve the notes, and record which
  sources were added.
- Prefer focused topics. Propose any move, merge or deletion separately;
  the plugin intentionally does not expose destructive operations.
- Add adjacent topics that clearly improve the requested domain. For a
  substantial adjacent subject (a new note, tool, or library), flag it in the
  report or ask the user before doing a deep study.
- Record every resource the user suggested in the domain README, even if the
  first pass only summarizes it.
- If you discover a worthwhile tool or topic the user did not mention, mention
  it in the report as a candidate for a later study rather than silently
  expanding the scope.
- Durable machine or toolchain facts that affect commands (for example, a Node
  version manager) belong in the relevant domain note, not in project notes.

## Workflow

1. **Scope.** Identify the domain (language, library, tool, or practice) and
   the topic. If it is clearly project-specific, stop and flag it. Ask the
   user only if the target or scope is genuinely ambiguous.
2. **Identify the store and check existing work.** If any `knowledge_*` tools
   are present, use `knowledge_status` first. Record `root`, `writable`, and
   baseline issues. Use `knowledge_search` and `knowledge_read` for the domain
   guide (`domain/README`) and matching topics (`domain/topic`). Do not create
   duplicates. Read the entire original before replacing it, following
   `nextOffset` with an unchanged `revision`. Compare project versions with
   `Applies to` and verify newer versions against current primary sources.

   **Plugin mode is mandatory when installed.** Never edit topic files,
   domain guides or `INDEX.md` with filesystem tools, scripts or shell commands.
   If disabled for writes, restricted, unavailable mid-task, misconfigured,
   or missing an operation, stop and report the problem and any pending work.
   Don't switch stores, invent a path, or fall back to manual writes on error.
   Confirm the active root before saving and before any Git operation.

   **Standalone only:** if no plugin is installed, use the checkout specified
   by the user or standalone router (normally `~/.dshlyn/knowledge`). Check
   `INDEX.md`, `AGENT_README.md` and the domain files there. If the target is
   uncertain, ask. Never recreate a missing checkout or write to its parent.
3. **Research.** Use web search/fetch when available. Prefer primary sources:
   official documentation, source repositories, RFCs, release notes, and
   official guides. Use secondary sources only for context. When sources
   conflict, prefer the current official source and state the uncertainty.
   Note versions and dates. If you cannot verify something, mark it
   `needs-recheck` rather than asserting it.
4. **Draft each topic.** Write complete Markdown with a `# Title`, then:

   ```markdown
   > Last verified: YYYY-MM-DD · Applies to: <versions or "any"> · Status: verified
   > Sources: [Primary source](https://example.org/)

   Concise, reusable conclusions go here.
   ```

   Use `needs-recheck` for unverified or version-sensitive claims. Cite
   specific claims inline when non-obvious. Keep each note focused; split
   broad subjects into several topic files. Use relative links to related
   notes. Update `Last verified` when you re-verify a note.
5. **Save and verify, one topic at a time.** In plugin mode:

   - Call `knowledge_update` with `id`, `revision` (full original revision or
     `new`), `content` and `dryRun: true`. Supply `summary` for the topic row,
     `covers` for the **complete** domain coverage cell (preserve prior terms),
     and `resources: [{"title":"…","url":"https://…"}]` for user-supplied
     links. Omit unchanged optional fields. Create link targets first.
   - Review the returned `root` and `changed` paths. If changed, immediately
     call `knowledge_update` with **only** `id`, the returned `preview` token,
     and `dryRun: false` in this session. Do not resend content or use the
     proposed revision as the original. This saves the topic and both index
     entries together. Do not manually patch the generated tables.
   - Re-read the saved topic and domain guide. Check `knowledge_status` for
     the same root and no new issues. On stale data, re-read and reconcile
     before previewing again. If the base changed, stop and report it.
   - Standalone only: maintain `knowledge/<domain>/<topic>.md`, its domain
     README's `Topic | Use it for` table and resources, and the root
     `Domain | Covers | Entry point` table using relative links. Preserve
     unrelated prose and rows. Verify metadata, links and index consistency.
6. **Promote procedures only on request.** If the user asks for the learned
   material to be available as a DSH skill, create
   `skills/<name>/SKILL.md` in the user-approved skill location with `name` and `description`
   (kebab-case name; the description says when to use it), a concise procedure,
   and links to the supporting notes. Do not create skills unprompted.
7. **Publish separately.** The plugin never runs Git. Follow the user's rules
   and the **active** store's publication policy, not a different checkout's.
   Confirm the Git top-level equals the selected root and verify its remote.
   If there is no Git repository or no publication policy, leave changes local.
   For this public store, unless the user specifies otherwise, review the diff,
   stage only this session's intended changes, and commit using the active
   store's `knowledge/git/conventional-commits.md` conventions.
   Use `docs(<domain>): add <topic> notes` or
   `docs(<domain>): refresh <topic> for <version>` for knowledge,
   `fix(<domain>): ...` for verified factual corrections, `docs(workflow): ...`
   for agent-instruction updates, and `chore(store): ...` for maintenance.
   Make one commit per learning session. Push to `origin` (the public GitHub
   repository). If the push is rejected because the remote moved, reconcile
   before retrying; do not force-push unless the user explicitly requests a
   history rewrite. When asked to rewrite, verify the remote and use
   `--force-with-lease`. If the push fails, report it and leave the commit
   local for a retry.
8. **Report.** In the final response give: the key takeaways (brief), files
   added/updated, commit hash and push status, sources worth remembering,
   anything marked `needs-recheck`, any project-specific material you declined
   to store, and optional follow-up topics you discovered.

See `AGENT_README.md` in the active checkout for store-specific conventions.
