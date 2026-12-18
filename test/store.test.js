import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, mkdir, readFile, readdir, rm, symlink, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { KnowledgeStore } from '../store.js'
import { commit } from '../lib/files.js'

const note = (title, body = 'Description') => `# ${title}

> Last verified: 2026-12-17 · Applies to: Vite 8 · Status: verified
> Sources: [Docs](https://vite.dev/guide/), [Source](https://example.org/)

${body}
`
const rootIndex = '# Knowledge index\n\n| Domain | Covers | Entry point |\n|---|---|---|\n| `web` | Vue, Vite | [web/README.md](knowledge/web/README.md) |\n'
const topicIndex = '| Topic | Use it for |\n|---|---|\n| [Handwritten label](vue.md) | Components |\n'

async function fixture(t) {
  const temp = await realpath(tmpdir())
  const root = await mkdtemp(join(temp, 'dsh-knowledge-test-'))
  t.after(async () => {
    assert.equal(dirname(root), temp)
    assert.ok(root.startsWith(join(temp, 'dsh-knowledge-test-')))
    await rm(root, { recursive: true })
  })
  const store = new KnowledgeStore(root)
  const put = async (file, text) => {
    const target = join(root, file)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, text)
  }
  return { root, put, get: file => readFile(join(root, file), 'utf8'), run: input => store.run(input) }
}

test('new domain, dry run, stable revision, clean catalog and no-op edits', async t => {
  const { root, run, get } = await fixture(t)
  const req = { action: 'update', id: 'web/vue', content: note('Vue'), revision: 'new', summary: 'Web | app', covers: 'Vue and Vite' }
  const preview = await run({ ...req, dryRun: true })
  assert.deepEqual(await readdir(root), [])
  const result = await run(req)
  assert.deepEqual(result.changed, ['knowledge/web/vue.md', 'knowledge/web/README.md', 'INDEX.md'])
  assert.deepEqual(preview, { ...result, dryRun: true })
  assert.match(await get('knowledge/web/README.md'), /Web \\\| app/)
  assert.deepEqual(await run({ action: 'status' }), { count: 1, issues: [], domains: [{ id: 'web', title: 'Web', covers: 'Vue and Vite', count: 1 }] })
  const saved = await run({ action: 'read', id: req.id })
  assert.equal(saved.verified, '2026-12-17')
  assert.equal(saved.status, 'verified')
  assert.equal(saved.appliesTo, 'Vite 8')
  assert.equal(saved.sources[0].url, 'https://vite.dev/guide/')
  assert.equal(saved.revision, result.revision)
  assert.deepEqual((await run({ ...req, revision: result.revision })).changed, [])
  await assert.rejects(run(req), /conflict/i)
  await assert.rejects(run({ ...req, revision: undefined }), /required/i)
})

test('both index styles preserve titles, extra tables, prose and CRLF', async t => {
  const { run, put, get } = await fixture(t)
  const file = 'knowledge/web/README.md'
  for (const prefix of ['# Web\n\n', '# Web\n\n| Tools | Data |\n|---|---|\n| [Vue](vue.md) | Extra |\n\n## Topic index\n\n']) {
    const text = `${prefix}${topicIndex}\n## Other\nPreserve!\n`.replaceAll('\n', '\r\n')
    await put('INDEX.md', rootIndex)
    await put(file, text)
    await put('knowledge/web/vue.md', note('Vue'))
    const { revision } = await run({ action: 'read', id: 'web/vue' })
    await run({ action: 'update', id: 'web/vue', revision, content: note('Vue', 'Updated'), summary: 'Reactive state', covers: 'Web apps' })
    assert.equal((await run({ action: 'read', id: 'web/README' })).content, text.replace('Components', 'Reactive state'))
    assert.equal(await get('INDEX.md'), rootIndex.replace('Vue, Vite', 'Web apps'))
  }
})

test('domain resources preserve authored prose, deduplicate URLs and maintain both indexes', async t => {
  const { run, put, get } = await fixture(t)
  const file = 'knowledge/web/README.md'
  await put(file, `# Web\r\n\r\n[Home](https://example.org/)\r\n\r\n${topicIndex.replaceAll('\n', '\r\n')}\r\n## Further reading\r\n\r\nKeep me.\r\n`)
  await put('knowledge/web/vue.md', note('Vue'))
  await put('INDEX.md', rootIndex)
  const input = { action: 'update', id: 'web/vite', content: note('Vite'), revision: 'new',
    summary: 'Build tools', covers: 'Vue, Vite, tools', resources: [
      { title: 'Already present', url: 'https://example.org' },
      { title: 'Guide', url: 'https://vite.dev/guide/' },
      { title: 'Duplicate', url: 'https://vite.dev/guide/' },
    ] }
  const { preview, changed } = await run({ ...input, dryRun: true })
  assert.equal(changed.length, 3)
  assert.doesNotMatch(await get(file), /Build tools/)
  const { revision } = await run({ ...input, preview, dryRun: false })
  const text = await get(file)
  assert.match(text, /Keep me\.\r\n\r\n## Additional resources\r\n\r\n- \[Guide\]/)
  assert.doesNotMatch(text, /Already present|Duplicate|(?<!\r)\n/)
  assert.match(await get('INDEX.md'), /Vue, Vite, tools/)
  assert.match(text, /Build tools/)
  assert.deepEqual((await run({ ...input, revision })).changed, [])
  await run({ ...input, revision, resources: [{ title: 'Extra', url: 'https://example.org/doc(a)' }] })
  const updated = await get(file)
  assert.equal(updated.split('## Additional resources').length, 2)
  assert.match(updated, /doc%28a%29/)
  assert.deepEqual((await run({ action: 'status' })).issues, [])
})

test('refuse unusable resources, bodyless topics and malformed auto indexes', async t => {
  const { run, root } = await fixture(t)
  const input = { action: 'update', id: 'web/new', content: note('Test'), revision: 'new' }
  for (const resources of [[], [{ title: 'x', url: 'file:///example' }], [{ title: 'bad](link)', url: 'https://example.org' }],
    [{ title: 'x', url: 'https://user:pwd@example.org' }], [{ title: 'x', url: 'https://example.org', bad: true }]]) {
    await assert.rejects(run({ ...input, resources }), /resource/)
  }
  await assert.rejects(run({ ...input, content: note('Blank', '') }), /body/)
  assert.deepEqual(await readdir(root), [])
})

test('read nested sections, skip fenced headings and paginate without changing revisions', async t => {
  const { run, put } = await fixture(t)
  const id = 'web/vue'
  const first = '## Setup\nHello\n### Child\n```sh\n## Example\n```\n'
  await put('knowledge/web/vue.md', note('Vue', first + '## Next\nWorld'))
  const input = { action: 'read', id, section: 'setup' }
  const result = await run(input)
  assert.equal(result.content, first)
  assert.deepEqual(result.sections, ['Setup', 'Child', 'Next'])
  const page = await run({ ...input, limit: 5 })
  const rest = await run({ ...input, offset: page.nextOffset })
  assert.equal(page.content + rest.content, first)
  assert.equal(page.revision, (await run({ action: 'read', id })).revision)
  await assert.rejects(run({ ...input, section: 'Example' }), /Available headings: Setup · Child · Next/)
  await assert.rejects(run({ ...input, limit: 131073 }), /limit/)
})

test('rank exact title and section above body; search updates on external edits', async t => {
  const { run, put } = await fixture(t)
  await put('knowledge/web/foo.md', note('Vue'))
  await put('knowledge/web/bar.md', note('SFC', '## Vue components\nComposition API'))
  await put('knowledge/sql/baz.md', note('DB', 'Use Vue.'))
  const input = { action: 'search', query: 'Vue', limit: 2 }
  const first = await run(input)
  assert.equal(first.total, 3)
  assert.deepEqual(first.items.map(x => x.id), ['web/foo', 'web/bar'])
  assert.equal(first.items[1].section, 'Vue components')
  assert.equal((await run({ ...input, offset: first.nextOffset })).items[0].id, 'sql/baz')
  await put('knowledge/web/foo.md', note('New'))
  assert.equal((await run({ ...input, domain: 'web' })).total, 1)
  await assert.rejects(run({ ...input, offset: -1 }), /offset/)
  await assert.rejects(run({ ...input, limit: 101 }), /limit/)
})

test('package names and short tokens do not confuse UI with build', async t => {
  const { run, put } = await fixture(t)
  await put('knowledge/web/nuxt-ui.md', note('Nuxt UI', '## Layouts\nUse dashboards to present data.'))
  await put('knowledge/web/nuxt.md', note('Nuxt', '## Build\nBuild the UI with @nuxt/ui.'))
  await put('knowledge/rust/patterns.md', note('Builders', '## Build\nA builder requires configuration.'))
  const search = query => run({ action: 'search', query })
  const result = await search('UI')
  assert.deepEqual(result.items.map(item => item.id), ['web/nuxt-ui', 'web/nuxt'])
  assert.equal((await search('@nuxt/ui')).items[0].id, 'web/nuxt-ui')
  await put('knowledge/rust/versions.md', note('Numbers', '## Chapters\n4, 13 and 3'))
  assert.deepEqual((await search('Nuxt UI 4.13.3')).items.map(i => i.id), ['web/nuxt-ui', 'web/nuxt'])
  assert.equal((await search('13')).items[0].id, 'rust/versions')
  const fallback = await search('UBreadcrumb UDashboardNavbar')
  assert.equal(fallback.items[0].id, 'web/nuxt-ui')
  assert.equal(fallback.items[0].section, 'Layouts')
  assert.equal((await search('UBreadcrumb')).total, 0)
  await put('knowledge/web/navbar.md', note('Navigation', '## Top bar\nUDashboardNavbar'))
  assert.deepEqual((await search('UDashboardNavbar')).items.map(i => i.id), ['web/navbar'])
})

test('rare task terms outrank incidental mentions of generic words', async t => {
  const { run, put } = await fixture(t)
  await put('knowledge/web/ui.md', note('Components', '## Layouts\nDashboards show data.'))
  for (let i = 0; i < 10; i++) await put(`knowledge/other/doc-${i}.md`, note('Notes', '## Data\nOther content.'))
  const { items } = await run({ action: 'search', query: 'dashboard navbar data' })
  assert.equal(items[0].id, 'web/ui')
  assert.equal(items[0].section, 'Layouts')
})

test('multiple title keywords prefer the language integration to an overview', async t => {
  const { run, put } = await fixture(t)
  await put('knowledge/sql/sqlite.md', note('SQLite', '## Foreign keys\nPython defaults.'))
  await put('knowledge/sql/sqlite-python.md', note('SQLite from Python', '## Setup\nConfigure foreign keys here.'))
  const { items } = await run({ action: 'search', query: 'SQLite foreign keys Python' })
  assert.equal(items[0].id, 'sql/sqlite-python')
})

test('an exact body match opens the innermost matching section', async t => {
  const { run, put } = await fixture(t)
  await put('knowledge/sql/sqlite.md', note('SQLite', '## Other PRAGMA rules\n### Maintenance\nUse `PRAGMA optimize` here.\n## Closing\nDone.'))
  const { items } = await run({ action: 'search', query: 'PRAGMA optimize' })
  assert.equal(items[0].section, 'Maintenance')
  const section = await run({ action: 'read', id: items[0].id, section: items[0].section })
  assert.match(section.content, /PRAGMA optimize/)
})

test('reject invalid metadata, broken links, unsafe IDs and oversized changes before creating files', async t => {
  const { root, run } = await fixture(t)
  const input = { action: 'update', id: 'new/topic', revision: 'new', content: note('Title') }
  for (const id of ['../outside', 'web/readme', 'web/README', 'web/../git', 'web/topic.md', 'web/Upper', 'web/..\\foo', 'a/b\0']) {
    await assert.rejects(run({ ...input, id }), /domain\/topic/)
  }
  for (const content of ['# Title', note('A').replace('12-17', '02-30'), note('A').replace('Status: verified', 'Status: nope'),
    note('A').replace('> Sources:', '> Source:'), note('A', '[broken](absent.md)'), note('A', '[bad](../../../../outside.md)'),
    note('A', '[invalid](file:///tmp/x)'), 'x'.repeat(524289)]) {
    await assert.rejects(run({ ...input, content }), /Expected|link|KiB/)
  }
  assert.deepEqual(await readdir(root), [])
  await run({ ...input, content: note('A', '```md\n[example](nonexistent.md)\n```') })
  await run({ ...input, id: 'web/vue', content: note('Vue', '[valid](../new/topic.md#heading)') })
  assert.deepEqual((await run({ action: 'status' })).issues, [])
})

test('symlinks in domain, note and index are not followed', async t => {
  const { root, run, put, get } = await fixture(t)
  await put('outside/test.md', 'private')
  await mkdir(join(root, 'knowledge/web'), { recursive: true })
  await symlink(join(root, 'outside'), join(root, 'knowledge/link'), 'dir')
  await symlink(join(root, 'outside/test.md'), join(root, 'knowledge/web/test.md'))
  for (const id of ['web/test', 'link/test']) {
    await assert.rejects(run({ action: 'read', id }), /symlink/)
    await assert.rejects(run({ action: 'update', id, revision: 'new', content: note('No') }), /symlink/)
  }
  assert.equal((await run({ action: 'search' })).total, 0)
  await symlink(join(root, 'outside/test.md'), join(root, 'INDEX.md'))
  await assert.rejects(run({ action: 'update', id: 'other/test', revision: 'new', content: note('No') }), /symlink/)
  assert.equal(await get('outside/test.md'), 'private')
})

test('concurrent writers preserve both rows and reject stale changes', async t => {
  const { root, run, get, put } = await fixture(t)
  const other = new KnowledgeStore(root)
  const input = { action: 'update', id: 'web/vue', revision: 'new', content: note('Vue') }
  const [first] = await Promise.all([run(input), other.run({ ...input, id: 'web/vite', content: note('Vite') })])
  assert.match(await get('knowledge/web/README.md'), /vue\.md[\s\S]*vite\.md|vite\.md[\s\S]*vue\.md/)
  const changed = [1, 2].map(i => run({ ...input, revision: first.revision, content: note(`Changed ${i}`) }))
  const outcomes = await Promise.allSettled(changed)
  assert.equal(outcomes.filter(x => x.status === 'fulfilled').length, 1)
  assert.match(outcomes.find(x => x.status === 'rejected').reason.message, /conflict/)
  await put('.dsh-knowledge.lock', 'other writer')
  await assert.rejects(run(input), /busy/)
  assert.equal(await get('.dsh-knowledge.lock'), 'other writer')
})

test('refuse malformed indexes and restore earlier changes on late index conflict', async t => {
  const { root, run, put, get } = await fixture(t)
  const file = 'knowledge/web/vue.md'
  await put(file, note('Original'))
  await put('INDEX.md', 'manual edit')
  const { revision } = await run({ action: 'read', id: 'web/vue' })
  await assert.rejects(run({ action: 'update', id: 'web/vue', content: note('New'), revision }), /index table/)
  assert.equal(await get(file), note('Original'))
  await assert.rejects(commit(root, 'web', [
    { file, before: note('Original'), after: note('Changed') },
    { file: 'knowledge/web/README.md', before: null, after: topicIndex },
    { file: 'INDEX.md', before: rootIndex, after: 'new index' },
  ]), /changed during update/)
  assert.equal(await get(file), note('Original'))
  assert.equal(await get('INDEX.md'), 'manual edit')
  assert.deepEqual(await readdir(join(root, 'knowledge/web')), ['vue.md'])
})
