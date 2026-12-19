import test from 'node:test'
import assert from 'node:assert/strict'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { mkdir, mkdtemp, readFile, realpath, rm, readdir, symlink, writeFile } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { apply } from '../index.js'
import { baseSettings, location, resolveRoot, validateBase } from '../lib/location.js'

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
  const tools = {}, session = {}, web = {}, policy = { mode: 'danger-full-access' }, approvals = [], providers = []
  let approval = 'allowed-once'
  const entry = { options: { config: { root, ...config } } }
  const editor = { async edit(target, change) {
    assert.equal(target, entry)
    target.options.config = change(target.options.config)
  } }
  const approvalService = { async request(request) {
    approvals.push(request)
    return typeof approval === 'function' ? approval(request) : approval
  } }
  const skills = { registerProvider(create) {
    providers.push(create({ signal: new AbortController().signal, invalidate() {} }))
    return () => {}
  } }
  const ctx = {
    fiber: { entry }, get: service => service === 'configEditor' ? editor : service === 'approval' ? approvalService : undefined,
    tools: { register(tool) { tools[tool.name] = tool } },
    sandboxPolicy: { resolve(req) { assert.equal(req.session, session); return policy } },
    inject(deps, mount) {
      if (deps.includes('webServer')) {
        assert.deepEqual(deps, ['webServer'])
        mount({ effect: start => t.after(start()), webServer: {
          register(route) {
            const key = route.resource ? 'route' : 'settings'
            web[key] = route
            return () => { delete web[key] }
          },
        } })
      } else if (deps.includes('skills')) {
        assert.deepEqual(deps, ['skills'])
        mount({ skills })
      } else {
        throw new Error(`unexpected inject dependencies: ${deps.join(', ')}`)
      }
    },
  }
  apply(ctx, { root, ...config })
  const run = (action, args = {}, exec = {}) => tools[`knowledge_${action}`].execute(args, { agent: { session }, ...exec })
  const view = (query, peer = owner) => web.route.resource(new Request(`http://localhost${web.route.path}?${new URLSearchParams(query)}`), peer)
  const save = async input => {
    const { preview } = await run('update', input)
    return run('update', { id: input.id, preview, dryRun: false })
  }
  return { root, tools, policy, web, run, view, save, entry, ctx, session, approvals, providers,
    setApproval(value) { approval = value } }
}

test('browser and tools read the same data; browser never changes the store', async t => {
  const { root, run, web, view, save } = await fixture(t)
  assert.equal(web.route.auth, 'required')
  assert.equal((await run('update', edit)).dryRun, true)
  assert.deepEqual(await readdir(root), [])
  await save(edit)
  const status = await run('status')
  assert.equal(status.root, root)
  assert.equal(status.writable, true)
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
  const { preview } = await run('update', edit)
  const change = { id: edit.id, preview, dryRun: false }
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

test('a denied save offers per-call escalation and writes only after approval', async t => {
  const { root, policy, run, approvals, setApproval } = await fixture(t)
  policy.mode = 'workspace-write'
  policy.workspaceRoot = join(root, 'other-workspace')
  const { preview } = await run('update', edit)
  const save = { id: edit.id, preview, dryRun: false }
  const escalated = { ...save, sandbox_permissions: 'danger-full-access', justification: 'Save the noted clock guidance' }
  await assert.rejects(run('update', save), error => {
    assert.match(error.message, /file policy/)
    assert.match(error.message, /\[sandbox: file access denied under workspace-write mode\]/)
    assert.match(error.message, /\[sandbox: escalation available — retry this exact knowledge save/)
    return true
  })
  assert.deepEqual(await readdir(root), [])
  await assert.rejects(run('update', { ...edit, sandbox_permissions: 'danger-full-access', justification: 'Save the note' }), /only valid when saving/)
  await assert.rejects(run('update', { ...save, sandbox_permissions: 'danger-full-access' }), /requires a justification/)
  await assert.rejects(run('update', { ...save, justification: 'Save the note' }), /only valid together/)
  await assert.rejects(run('update', { ...save, sandbox_permissions: 'danger-full-access', justification: '   ' }), /non-empty/)
  await assert.rejects(run('update', { ...save, sandbox_permissions: 'read-only', justification: 'Save the note' }), /unsupported sandbox escalation target/)
  await assert.rejects(run('update', { ...save, sandbox_permissions: 'workspace-write', justification: 'Save the note' }), /file policy/)
  assert.equal(approvals.length, 0)
  assert.deepEqual(await readdir(root), [])

  setApproval('rejected')
  await assert.rejects(run('update', escalated), /rejected/)
  assert.equal(approvals.length, 1)
  assert.equal(approvals[0].toolName, 'knowledge_update')
  assert.equal(approvals[0].reason, 'escalate sandbox to danger-full-access: Save the noted clock guidance')
  assert.match(approvals[0].displayReason.en, /Allow this knowledge save with danger-full-access permissions/)
  assert.match(approvals[0].displayReason.zh, /允许本次知识保存使用 danger-full-access 权限/)
  assert.equal(approvals[0].signal, undefined)
  assert.deepEqual(await readdir(root), [])

  setApproval('cancelled')
  await assert.rejects(run('update', escalated), /was cancelled/)
  setApproval('unavailable')
  await assert.rejects(run('update', escalated), /no approval channel/)
  assert.equal(approvals.length, 3)
  assert.deepEqual(await readdir(root), [])

  setApproval('allowed-once')
  const result = await run('update', escalated, { callId: 'call-1' })
  assert.equal(approvals.length, 4)
  assert.equal(approvals[3].callId, 'call-1')
  assert.deepEqual(result.changed, ['knowledge/time/clocks.md', 'knowledge/time/README.md', 'INDEX.md'])
  assert.equal(policy.mode, 'workspace-write')
  assert.equal((await run('read', { id: edit.id })).content, content)

  // The approval is consumed by that call: the standing policy still denies the next save.
  const note = await run('read', { id: edit.id })
  const next = await run('update', { ...edit, content: content + '\nFollow-up.', revision: note.revision })
  await assert.rejects(run('update', { id: edit.id, preview: next.preview, dryRun: false }), /file policy/)
  assert.equal(approvals.length, 4)
})

test('read-only escalates to workspace-write only when the store is inside the workspace', async t => {
  const { root, policy, run, approvals, setApproval } = await fixture(t)
  policy.mode = 'read-only'
  policy.workspaceRoot = join(root, 'other-workspace')
  const { preview } = await run('update', edit)
  const save = { id: edit.id, preview, dryRun: false }
  await assert.rejects(run('update', save), /\[sandbox: file access denied under read-only mode\]/)
  await assert.rejects(run('update', { ...save, sandbox_permissions: 'workspace-write', justification: 'Save the note' }), /workspace-write does not cover the knowledge store root/)
  assert.equal(approvals.length, 0)
  assert.deepEqual(await readdir(root), [])
  policy.workspaceRoot = root
  setApproval('allowed-once')
  const result = await run('update', { ...save, sandbox_permissions: 'workspace-write', justification: 'Save the note' })
  assert.equal(approvals.length, 1)
  assert.equal(approvals[0].reason, 'escalate sandbox to workspace-write: Save the note')
  assert.deepEqual(result.changed.length, 3)
})

test('a same escalation target needs no approval, and a missing approval service fails closed', async t => {
  const { root, policy, run, approvals, ctx } = await fixture(t)
  policy.mode = 'workspace-write'
  policy.workspaceRoot = root
  const { preview } = await run('update', edit)
  const same = { id: edit.id, preview, dryRun: false, sandbox_permissions: 'workspace-write', justification: 'Save the note' }
  assert.deepEqual((await run('update', same)).changed.length, 3)
  assert.equal(approvals.length, 0)

  const other = await fixture(t)
  other.policy.mode = 'workspace-write'
  other.policy.workspaceRoot = join(other.root, 'other-workspace')
  const draft = await other.run('update', edit)
  const get = other.ctx.get
  other.ctx.get = service => service === 'approval' ? undefined : get(service)
  await assert.rejects(other.run('update', { id: edit.id, preview: draft.preview, dryRun: false }), error => {
    assert.match(error.message, /file policy/)
    assert.doesNotMatch(error.message, /escalation available/)
    return true
  })
  await assert.rejects(other.run('update', { id: edit.id, preview: draft.preview, dryRun: false,
    sandbox_permissions: 'danger-full-access', justification: 'Save the note' }), /no approval service/)
  assert.deepEqual(await readdir(other.root), [])
})

test('optional maintenance and routing can be disabled', async t => {
  const { tools, run } = await fixture(t, { writable: false, routing: false })
  assert.equal((await run('status')).writable, false)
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
  await mkdir(home)
  await symlink(file, join(home, 'AGENTS.md'))
  assert.match(hint(), /standalone/)
  assert.doesNotMatch(hint(), /not a system prompt/)
})

test('drafts are session-local, single use, and cannot be modified at save time', async t => {
  const { root, tools, run, ctx } = await fixture(t)
  const draft = await run('update', edit)
  assert.match(draft.preview, /^[a-f0-9]{64}$/)
  const commit = { id: edit.id, preview: draft.preview, dryRun: false }
  await assert.rejects(run('update', { ...edit, dryRun: false }), /matching preview/)
  await assert.rejects(run('update', { ...commit, content: 'replacement' }), /only id/)
  const other = {}
  ctx.sandboxPolicy.resolve = () => ({ mode: 'danger-full-access' })
  await assert.rejects(tools.knowledge_update.execute(commit, { agent: { session: other } }), /matching preview/)
  assert.deepEqual(await readdir(root), [])
  const next = await run('update', { ...edit, content: content + '\nFollow-up.' })
  await assert.rejects(run('update', commit), /matching preview/)
  const approved = { ...commit, preview: next.preview }
  const result = await run('update', approved)
  assert.deepEqual(result.changed, next.changed)
  assert.equal((await run('read', { id: edit.id })).content, content + '\nFollow-up.')
  await assert.rejects(run('update', approved), /matching preview/)
})

test('stale preview cannot overwrite a concurrent index or guide edit', async t => {
  const { root, run, save } = await fixture(t)
  await save(edit)
  for (const name of ['INDEX.md', 'knowledge/time/README.md']) {
    const note = await run('read', { id: edit.id })
    const input = { ...edit, content: content + '\nUpdated.', revision: note.revision, covers: 'Changed coverage' }
    const { preview } = await run('update', input)
    const file = join(root, name)
    const external = (await readFile(file, 'utf8')) + '\nExternal work\n'
    await writeFile(file, external)
    await assert.rejects(run('update', { id: edit.id, preview, dryRun: false }), /Preview conflict/)
    assert.equal(await readFile(file, 'utf8'), external)
    assert.equal((await run('read', { id: edit.id })).content, content)
  }
})

test('portable root precedence and rejection of unsafe or mistaken targets', async t => {
  const { root, save } = await fixture(t)
  assert.equal(location({}, {}).root, join(homedir(), '.dshlyn/knowledge'))
  const env = { DSH_KNOWLEDGE_ROOT: '~/another' }
  assert.equal(location({}, env).root, join(homedir(), 'another'))
  assert.equal(location({ root }, env).root, root)
  assert.throws(() => resolveRoot('./relative'), /absolute/)
  assert.throws(() => resolveRoot('/tmp/bad\npath'), /invalid/)
  await validateBase(root)
  await save(edit)
  await validateBase(root)
  await assert.rejects(validateBase(join(root, 'knowledge')), /checkout/)
  await symlink(root, join(root, 'link'), 'dir')
  await assert.rejects(validateBase(join(root, 'link')), /symlink/)
  await assert.rejects(validateBase(join(root, 'missing')), /ENOENT/)
  assert.equal(baseSettings({}, { root }).canSwitch, false)
})

test('owner-only switching persists just root, validates paths and detects stale settings', async t => {
  const { root, ctx, entry, web, view, run, tools, session } = await fixture(t, { routing: false })
  const other = await fixture(t)
  await other.save(edit)
  assert.equal(web.settings.auth, 'required')
  const settings = await (await view({ action: 'settings' })).json()
  assert.equal(settings.canSwitch, true)
  assert.equal((await run('status')).canSwitchInPanel, true)
  assert.equal(settings.root, root)
  const input = { root: other.root, expectedRoot: root }
  const send = async (payload, peer = owner, method = 'POST', site = 'same-origin') => {
    const req = Readable.from([Buffer.from(JSON.stringify(payload))])
    req.method = method
    req.headers = { 'sec-fetch-site': site, 'x-dsh-knowledge': 'switch', 'content-type': 'application/json' }
    const res = { writeHead(code) { this.code = code }, end(body) { this.body = JSON.parse(body) } }
    await web.settings.handler(req, res, peer)
    return res
  }
  assert.equal((await send(input, { principal: { kind: 'guest' } })).code, 403)
  assert.equal((await send(input, owner, 'POST', 'cross-site')).code, 403)
  assert.equal((await send(input, owner, 'GET')).code, 405)
  assert.equal((await send({ ...input, root: join(other.root, 'knowledge') })).code, 400)
  assert.equal((await send({ ...input, expectedRoot: other.root })).code, 400)
  assert.equal((await view({ action: 'switch', ...input })).status, 400)
  await assert.rejects(run('status', { root: other.root }), /Unknown/)
  const { preview } = await run('update', edit)
  assert.equal((await send(input)).code, 200)
  assert.equal((await send(input)).code, 400)
  assert.deepEqual(entry.options.config, { root: other.root, routing: false })
  apply(ctx, entry.options.config)
  assert.equal((await run('status')).root, other.root)
  assert.equal((await run('read', { id: edit.id })).content, content)
  await assert.rejects(tools.knowledge_update.execute({ id: edit.id, dryRun: false, preview }, { agent: { session } }), /matching preview/)
  assert.deepEqual(await readdir(root), [])
})

test('reset selects the launch default and preserves unrelated config', async t => {
  const { root, ctx, entry } = await fixture(t, { routing: false, writable: false })
  const other = await fixture(t)
  const before = process.env.DSH_KNOWLEDGE_ROOT
  t.after(() => {
    if (before === undefined) delete process.env.DSH_KNOWLEDGE_ROOT
    else process.env.DSH_KNOWLEDGE_ROOT = before
  })
  process.env.DSH_KNOWLEDGE_ROOT = other.root
  const settings = baseSettings(ctx, entry.options.config)
  assert.equal(settings.root, root)
  assert.equal(settings.defaultRoot, other.root)
  assert.deepEqual(await settings.switchTo({ root: '', expectedRoot: root }), { root: other.root })
  assert.deepEqual(entry.options.config, { routing: false, writable: false })
  assert.equal(baseSettings(ctx, entry.options.config).root, other.root)
})

test('registers bundled skills below project, custom, and user skills', async t => {
  const { providers } = await fixture(t)
  assert.equal(providers.length, 1)
  const [provider] = providers
  assert.equal(provider.name, 'dsh-knowledge')
  const candidates = await provider.list({})
  assert.deepEqual(candidates.map(candidate => candidate.name).sort(), ['learn', 'recall'])
  for (const candidate of candidates) {
    assert.equal(candidate.source, 'bundled')
    assert.equal(candidate.provider, 'dsh-knowledge')
    assert.equal(candidate.rank, 600)
    assert.deepEqual(candidate.invocation, { modelInvocable: true, userInvocable: true })
    assert.match(candidate.description, /knowledge store/)
    assert.match(candidate.path, new RegExp(`skills[\\\\/]${candidate.name}[\\\\/]SKILL\\.md$`))
    const loaded = await provider.get(candidate, {})
    assert.equal(loaded.name, candidate.name)
    assert.equal(loaded.source, 'bundled')
    assert.match(loaded.content, /knowledge_/u)
    assert.doesNotMatch(loaded.content, /^---/u)
    assert.doesNotMatch(loaded.content, /\.\.\/\.\.\/knowledge/u)
  }
  const recall = await provider.get(candidates.find(candidate => candidate.name === 'recall'), {})
  assert.match(recall.content, /^# Recall/u)
  assert.match(recall.content, /read-only/u)
  const learn = await provider.get(candidates.find(candidate => candidate.name === 'learn'), {})
  assert.match(learn.content, /^# Learn/u)
  assert.match(learn.content, /knowledge_update/u)
})
