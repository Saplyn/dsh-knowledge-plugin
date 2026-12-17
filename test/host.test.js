import test from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { mkdtemp, realpath, rm, readdir, symlink, writeFile } from 'node:fs/promises'
import { apply } from '../index.js'

const content = `# Clocks

> Last verified: 2026-12-17 · Applies to: any · Status: verified
> Sources: [Example](https://example.org/)

## Reading

Use a monotonic clock to measure duration.
`
const edit = { id: 'time/clocks', content, revision: 'new' }
const owner = { principal: { kind: 'owner' } }

async function fixture(t, config) {
  const parent = await realpath(tmpdir())
  const root = await mkdtemp(join(parent, 'dsh-knowledge-host-'))
  t.after(async () => {
    assert.equal(dirname(root), parent)
    assert.ok(root.startsWith(join(parent, 'dsh-knowledge-host-')))
    await rm(root, { recursive: true })
  })
  const tools = {}, session = {}, web = {}, policy = { mode: 'danger-full-access' }
  const ctx = {
    tools: { register(tool) { tools[tool.name] = tool } },
    sandboxPolicy: { resolve(req) { assert.equal(req.session, session); return policy } },
    inject(deps, mount) {
      assert.deepEqual(deps, ['webServer'])
      mount({ effect: start => t.after(start()), webServer: {
        register(route) { web.route = route; return () => { delete web.route } },
      } })
    },
  }
  apply(ctx, { root, ...config })
  const run = (action, args = {}) => tools[`knowledge_${action}`].execute(args, { agent: { session } })
  const view = (query, peer = owner) => web.route.resource(new Request(`http://localhost${web.route.path}?${new URLSearchParams(query)}`), peer)
  return { root, tools, policy, web, run, view }
}

test('browser and tools read the same data; browser never changes the store', async t => {
  const { root, run, web, view } = await fixture(t)
  assert.equal(web.route.auth, 'required')
  assert.equal((await run('update', edit)).dryRun, true)
  assert.deepEqual(await readdir(root), [])
  await run('update', { ...edit, dryRun: false })
  for (const [action, args] of [['status', {}], ['search', { query: 'clock', limit: 6 }],
    ['read', { id: edit.id, limit: 131072 }], ['read', { id: edit.id, section: 'Reading' }]]) {
    const response = await view({ action, ...args })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('cache-control'), /no-store/)
    assert.deepEqual(await response.json(), await run(action, args))
  }
  assert.equal((await view({ action: 'status' }, { principal: { kind: 'guest' } })).status, 403)
  assert.equal((await view({ action: 'update', ...edit })).status, 400)
  assert.equal((await view({ action: 'read', id: '../bad' })).status, 400)
  await assert.rejects(run('read', { id: edit.id, action: 'update' }), /Unknown/)
  await assert.rejects(run('update', { ...edit, dryRun: 'false' }), /boolean/)
  assert.equal((await run('read', { id: edit.id })).content, content)
})

test('write policy is resolved per session and never widened', async t => {
  const { policy, tools, root, run } = await fixture(t)
  const change = { ...edit, dryRun: false }
  await assert.rejects(tools.knowledge_update.execute(change, {}), /session/)
  policy.mode = 'read-only'
  await assert.rejects(run('update', change), /file policy/)
  policy.mode = 'workspace-write'
  policy.workspaceRoot = join(root, 'other')
  await assert.rejects(run('update', change), /file policy/)
  assert.deepEqual(await readdir(root), [])
  policy.workspaceRoot = root
  assert.equal((await run('update', change)).changed.length, 3)
})

test('optional maintenance and routing can be disabled', async t => {
  const { tools } = await fixture(t, { writable: false, routing: false })
  assert.deepEqual(Object.keys(tools).sort(), ['knowledge_read', 'knowledge_search', 'knowledge_status'])
  assert.equal(tools.knowledge_search.guidance, undefined)
})

test('routing follows the standalone symlink and never includes note text', async t => {
  const { root, tools } = await fixture(t)
  const home = join(root, 'standalone')
  const old = process.env.DSH_HOME
  t.after(() => { if (old === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = old })
  const file = join(root, 'AGENTS.md')
  await writeFile(file, 'not a system prompt')
  process.env.DSH_HOME = home
  const hint = tools.knowledge_search.guidance.text
  assert.match(hint(), /Before substantive technical work, use knowledge_search/)
  assert.match(hint(), /knowledge_read for relevant sections/)
  const { mkdir } = await import('node:fs/promises')
  await mkdir(home)
  await symlink(file, join(home, 'AGENTS.md'))
  assert.match(hint(), /standalone/)
  assert.doesNotMatch(hint(), /not a system prompt/)
})
