import { constants } from 'node:fs'
import { lstat, mkdir, open, opendir, realpath, rename, rmdir, unlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'

const MAX_FILE = 512 * 1024
const queues = new Map()

export function checkSize(text) {
  if (typeof text !== 'string' || text.length > MAX_FILE || Buffer.byteLength(text) > MAX_FILE || text.includes('\0')) {
    throw new Error('Expected Markdown text up to 512 KiB without NUL bytes')
  }
}

export async function checkRoot(root) {
  if (!(await lstat(root)).isDirectory() || await realpath(root) !== root) {
    throw new Error('The knowledge root must be a real directory, not a symlink; use its canonical path')
  }
}

// Only generated paths below the canonical store root are used. Reject symlinks
// in intermediate directories as well as the leaf (including dangling links).
async function inspect(root, file, directory = false) {
  const parts = file.split('/')
  let path = root
  for (const part of parts) {
    if (!part || /[\\:]/.test(part) || part === '.' || part === '..') throw new Error('Invalid knowledge path')
    path = join(path, part)
    const stat = await lstat(path).catch(error => {
      if (error.code !== 'ENOENT') throw error
      return null
    })
    if (!stat) return null
    if (stat.isSymbolicLink()) throw new Error(`${file}: symlinks are not supported`)
    if (path === resolve(root, file) && !directory) {
      if (!stat.isFile() || stat.nlink !== 1) throw new Error(`${file}: expected a regular Markdown file without hard links`)
      if (stat.size > MAX_FILE) throw new Error(`${file}: exceeds 512 KiB`)
      return stat
    }
    if (!stat.isDirectory()) throw new Error(`${file}: expected a directory`)
  }
  return true
}

export async function list(root, dir) {
  if (!await inspect(root, dir, true)) return []
  const entries = []
  for await (const entry of await opendir(join(root, dir))) {
    if (entries.length >= 4096) throw new Error(`${dir}: too many directory entries`)
    entries.push(entry)
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name))
}

export async function read(root, file) {
  const stat = await inspect(root, file)
  if (!stat) return null
  const handle = await open(join(root, file), constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0))
  try {
    const actual = await handle.stat()
    if (actual.ino !== stat.ino || actual.dev !== stat.dev || actual.size !== stat.size || !actual.isFile()) {
      throw new Error(`${file}: changed while opening, retry`)
    }
    const buffer = Buffer.alloc(stat.size + 1)
    let size = 0
    while (size < buffer.length) {
      const { bytesRead } = await handle.read(buffer, size, buffer.length - size, size)
      if (!bytesRead) break
      size += bytesRead
    }
    if (size !== stat.size) throw new Error(`${file}: changed while reading, retry`)
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer.subarray(0, size))
  } finally { await handle.close() }
}

const missing = error => { if (error.code !== 'ENOENT') throw error }

async function replace(root, file, expected, text) {
  const stat = await inspect(root, file)
  const target = join(root, file)
  const temp = `${target}.${randomUUID()}.tmp`
  if (text === null) {
    if (await read(root, file) !== expected) throw new Error(`${file}: changed before rollback`)
    return unlink(target)
  }
  const handle = await open(temp, 'wx', stat ? stat.mode & 0o777 : 0o600)
  try {
    try { await handle.writeFile(text, 'utf8') } finally { await handle.close() }
    if (await read(root, file) !== expected) throw new Error(`${file}: changed during update; retry`)
    await rename(temp, target)
  } catch (error) {
    await unlink(temp).catch(missing)
    throw error
  }
}

// Same-directory renames are atomic per file. On a later failure, restore only
// the files this operation wrote, never overwrite a concurrent external edit.
export async function commit(root, domain, changes) {
  const created = [], applied = []
  try {
    for (const dir of ['knowledge', `knowledge/${domain}`]) {
      if (!await inspect(root, dir, true)) {
        await mkdir(join(root, dir))
        created.push(dir)
      }
    }
    for (const change of changes) {
      await replace(root, change.file, change.before, change.after)
      applied.push(change)
    }
  } catch (error) {
    const failed = []
    for (const { file, before, after } of applied.reverse()) {
      try { await replace(root, file, after, before) } catch { failed.push(file) }
    }
    for (const dir of created.reverse()) {
      try { if (await inspect(root, dir, true)) await rmdir(join(root, dir)) } catch { failed.push(dir) }
    }
    if (failed.length) throw new Error(`${error.message}; incomplete rollback: ${failed.join(', ')}`)
    throw error
  }
}

// Serialize same-process writes per root. The exclusive lock also refuses a
// conflicting writer in a second process; never guess that an old lock is stale.
export async function withWriter(root, fn) {
  const previous = queues.get(root) || Promise.resolve()
  const work = previous.catch(() => {}).then(async () => {
    await checkRoot(root)
    const path = join(root, '.dsh-knowledge.lock')
    const lock = await open(path, 'wx', 0o600).catch(error => {
      if (error.code === 'EEXIST') throw new Error('Knowledge store busy: .dsh-knowledge.lock exists; retry when the writer is done')
      throw error
    })
    try { return await fn() } finally {
      await lock.close()
      await unlink(path).catch(missing)
    }
  })
  queues.set(root, work)
  try { return await work } finally { if (queues.get(root) === work) queues.delete(root) }
}
