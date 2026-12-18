import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { lstat, opendir } from 'node:fs/promises'
import { checkRoot, read } from './files.js'
import { indexTable } from './markdown.js'

export function resolveRoot(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096 || /[\x00-\x1f]/.test(value)) {
    throw new Error('Provide a knowledge directory, not an empty or invalid path')
  }
  const path = value.startsWith('~/') ? join(homedir(), value.slice(2)) : value
  if (!isAbsolute(path)) throw new Error('Use an absolute or ~/ path to the knowledge checkout')
  return resolve(path)
}

export function location(config = {}, env = process.env) {
  const defaultRoot = resolveRoot(env.DSH_KNOWLEDGE_ROOT || '~/.dshlyn/knowledge')
  const configuredRoot = config.root ?? ''
  return { root: configuredRoot === '' ? defaultRoot : resolveRoot(configuredRoot), configuredRoot, defaultRoot }
}

// Reject a mistaken parent, topics subdirectory, or unrelated working tree.
// An explicitly prepared empty folder can receive its first topic and indexes.
export async function validateBase(root) {
  await checkRoot(root)
  const index = await read(root, 'INDEX.md')
  if (index !== null) {
    indexTable(index, 'domains')
    const dir = await lstat(join(root, 'knowledge')).catch(error => {
      if (error.code !== 'ENOENT') throw error
      return null
    })
    if (dir?.isDirectory()) return
    throw new Error('Expected a real knowledge/ folder beside INDEX.md')
  }
  for await (const entry of await opendir(root)) {
    if (entry.name !== '.git' || !entry.isDirectory()) {
      throw new Error('Select the checkout containing INDEX.md and knowledge/, or an empty directory')
    }
  }
}

// Only the authenticated owner can grant the profile access to another root.
// Neither a model tool nor note content can change this setting.
export function baseSettings(ctx, config) {
  const active = location(config)
  const entry = ctx.fiber?.entry
  const editor = ctx.get?.('configEditor')
  const canSwitch = !!(entry && editor)
  return {
    ...active, writable: config.writable ?? true, canSwitch,
    async switchTo(input) {
      if (!canSwitch) throw new Error('Configuration cannot be saved in this profile')
      if (typeof input?.root !== 'string' || input.expectedRoot !== active.root) {
        throw new Error('Knowledge base changed; reload before switching')
      }
      const next = location({ root: input.root })
      await validateBase(next.root)
      await editor.edit(entry, current => {
        if (location(current).root !== active.root) throw new Error('Knowledge base changed; reload before switching')
        const updated = { ...current }
        if (next.configuredRoot) updated.root = next.configuredRoot
        else delete updated.root
        return updated
      })
      return { root: next.root }
    },
  }
}

export function switchHandler(settings) {
  return async (req, res, peer) => {
    function send(status, value) {
      res.writeHead(status, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(value))
    }
    if (req.method !== 'POST') return send(405, { error: 'POST required' })
    if (peer?.principal?.kind !== 'owner' || req.headers['sec-fetch-site'] !== 'same-origin' ||
        req.headers['content-type'] !== 'application/json' || req.headers['x-dsh-knowledge'] !== 'switch') {
      return send(403, { error: 'Switch from the Knowledge panel as the profile owner' })
    }
    try {
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 32768) return send(413, { error: 'Configuration is too large' })
        chunks.push(chunk)
      }
      const input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      return send(200, await settings.switchTo(input))
    } catch (error) {
      return send(400, { error: error.message })
    }
  }
}
