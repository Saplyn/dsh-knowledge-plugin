import { createHash } from 'node:crypto'
import { posix } from 'node:path'

export const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const revision = text => createHash('sha256').update(text).digest('hex')

// The store uses ATX headings and inline Markdown links, not arbitrary HTML.
// Ignore code examples when looking for headings, index tables and links.
function lines(text) {
  let fence, offset = 0
  const input = text.split('\n', 32769)
  if (input.length > 32768) throw new Error('Markdown file exceeds 32768 lines')
  return input.map(raw => {
    const start = offset
    offset += raw.length + 1
    const line = raw.replace(/\r$/, '')
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)/.exec(line)
    let code = !!fence
    if (marker && !fence) {
      fence = marker[1]
      code = true
    } else if (marker && marker[1].startsWith(fence) && !marker[2].trim()) {
      fence = null
    }
    return { line, start, code }
  })
}

function links(line) {
  const plain = line.replace(/`[^`]*`/g, '')
  return Array.from(plain.matchAll(/\[([^\[\]\n]*)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g),
    ([, title, url]) => ({ title: title.trim(), url }))
}

function isWeb(url) {
  try {
    const u = new URL(url)
    return /^https?:\/\//i.test(url) && !u.username && !u.password
  } catch { return false }
}

// Add only missing, named links. Never rebuild an authored guide from its
// topic table or consider example code a resource that has already been cited.
export function addResources(guide, resources) {
  if (resources === undefined) return guide
  if (!Array.isArray(resources) || !resources.length || resources.length > 20) {
    throw new Error('Supply 1–20 resources or omit the field')
  }
  const rows = lines(guide)
  const known = new Set()
  for (const { line, code } of rows) {
    if (code) continue
    for (const { url } of links(line)) if (isWeb(url)) known.add(new URL(url).href)
  }
  const additions = []
  for (const resource of resources) {
    const { title, url } = resource ?? {}
    if (typeof title !== 'string' || !title.trim() || title.length > 240 || /[\x00-\x1f<>\[\]`\\]/.test(title) ||
        typeof url !== 'string' || url.length > 2048 || /[\s\x00-\x1f<>\\]/.test(url) || !isWeb(url) ||
        Object.keys(resource).some(key => !['title', 'url'].includes(key))) {
      throw new Error('Each resource needs a plain title and an HTTP(S) URL without credentials')
    }
    const href = new URL(url).href.replaceAll('(', '%28').replaceAll(')', '%29')
    if (known.has(href) || known.has(new URL(url).href)) continue
    known.add(href)
    additions.push(`- [${title.trim()}](${href})`)
  }
  if (!additions.length) return guide
  const eol = guide.includes('\r\n') ? '\r\n' : '\n'
  const heading = '## Additional resources'
  const section = rows.findIndex(r => !r.code && r.line.trim() === heading)
  const end = section < 0 ? -1 : rows.findIndex((r, i) => i > section && !r.code && /^#{1,2}\s/.test(r.line))
  const at = end < 0 ? guide.length : rows[end].start
  const before = guide.slice(0, at).replace(/(?:\r?\n)+$/, '')
  const result = before + (section < 0 ? eol + eol + heading + eol : '') + eol + additions.join(eol) + eol +
    (end < 0 ? '' : eol + guide.slice(at))
  const visible = new Set(lines(result).filter(r => !r.code).map(r => r.line))
  if (!additions.every(item => visible.has(item))) throw new Error('Check unclosed code fences in the domain guide')
  return result
}

function localLink(file, url) {
  if (url.startsWith('#') || isWeb(url)) return null
  const target = decodeURIComponent(url.split(/[?#]/)[0])
  if (!target || target.startsWith('/') || /[\\:\x00-\x1f]/.test(target)) throw new Error()
  const path = posix.join(posix.dirname(file), target)
  if (!/^(?:knowledge\/[a-z0-9-]+\/(?:[a-z0-9-]+|README)|README|AGENTS|AGENT_README|INDEX)\.md$/.test(path)) throw new Error()
  return path
}

const header = /^>\s*Last verified:\s*(\d{4}-\d{2}-\d{2})\s*·\s*Applies to:\s*(\S.{0,511}?)\s*·\s*Status:\s*(verified|needs-recheck)\s*$/

export function parseNote(id, content) {
  const rows = lines(content)
  const issues = [], sections = [], targets = new Set(), names = new Map()
  const [domain, topic] = id.split('/')
  const intro = rows.filter(r => !r.code && r.line.trim()).slice(0, 3)
  const title = /^#\s+(.+)/.exec(intro[0]?.line)?.[1].trim()
  if (!title || title.length > 240) issues.push('Expected a # Title (1–240 characters)')
  const [, verified = '', appliesTo = '', status = 'needs-recheck'] = header.exec(intro[1]?.line) || []
  const sourceLine = intro[2]?.line || ''
  const sources = sourceLine.length <= 16384 && /^>\s*Sources:/.test(sourceLine) ? links(sourceLine).filter(x => x.title && isWeb(x.url)) : []
  if (topic !== 'README' || verified) {
    if (!verified || new Date(verified).toJSON()?.slice(0, 10) !== verified || !appliesTo.trim() || appliesTo.length > 512) {
      issues.push('Expected > Last verified: YYYY-MM-DD · Applies to: <versions> · Status: verified or needs-recheck')
    }
    if (!sources.length || sources.length > 64) issues.push('Expected > Sources: with 1–64 [title](https://...) links')
  }
  const stack = []
  for (const { line, start, code } of rows) {
    if (code) continue
    const heading = /^ {0,3}(#{2,6})\s+(\S.*)$/.exec(line.trimEnd())
    if (heading) {
      if (sections.length >= 256 || heading[2].length > 256) throw new Error(`${id}: too many or too long section headings`)
      const depth = heading[1].length
      while (stack.length && stack.at(-1).depth >= depth) stack.pop().end = start
      const label = heading[2].replace(/\s+#+$/, '')
      const count = (names.get(label.toLowerCase()) || 0) + 1
      names.set(label.toLowerCase(), count)
      const section = { name: count === 1 ? label : `${label} (${count})`, depth, start, end: content.length }
      sections.push(section)
      stack.push(section)
    }
    for (const { url } of links(line)) {
      try {
        const path = localLink(`knowledge/${id}.md`, url)
        if (path) targets.add(path)
      } catch {
        if (issues.length < 10) issues.push(`Invalid link: ${url.slice(0, 120)}`)
      }
    }
    if (targets.size > 256) throw new Error(`${id}: too many relative links`)
  }
  const last = verified ? intro[2] : intro[0]
  const body = last ? content.slice(last.start + last.line.length).trim() : content
  if (topic !== 'README' && !body) issues.push('Expected a non-empty topic body after Sources')
  return {
    meta: { id, title: title?.slice(0, 240) || topic, domain, verified, appliesTo: appliesTo.slice(0, 512), status },
    content, body, sections, sources: sources.slice(0, 64), targets, issues,
  }
}

const schemas = {
  domains: ['Domain', 'Covers', 'Entry point'],
  topics: ['Topic', 'Use it for'],
}

function cells(line) {
  return line.trim().slice(1, -1).split(/(?<!\\)\|/).map(c => c.trim())
}

// Replace only the matching summary cell, leaving hand-written labels, ordering,
// explanatory prose, and other tables (including tables of links) untouched.
export function indexTable(text, type) {
  const headers = schemas[type]
  const rows = lines(text)
  const isRow = r => r && !r.code && /^\s*\|.*\|\s*$/.test(r.line)
  const matchesHeader = r => isRow(r) && cells(r.line).join(':').toLowerCase() === headers.join(':').toLowerCase()
  const start = rows.findIndex(matchesHeader)
  if (start >= 0 && rows.findLastIndex(matchesHeader) !== start) throw new Error(`Duplicate ${type} index table`)
  const divider = rows[start + 1]
  if (start < 0 || !isRow(divider) || cells(divider.line).length !== headers.length ||
      !cells(divider.line).every(c => /^:?-+:?$/.test(c))) throw new Error(`Expected a ${headers.join(' | ')} Markdown index table`)
  let end = start + 2
  const entries = new Map()
  while (isRow(rows[end])) {
    const row = cells(rows[end].line)
    const key = type === 'domains' ? row[0].replace(/^`|`$/g, '') : /^(?:\.\/)?([a-z0-9-]+)\.md$/.exec(links(row[0])[0]?.url)?.[1]
    if (row.length !== headers.length || !key || !slug.test(key) || entries.has(key)) throw new Error(`Malformed or duplicate ${type} index row ${end + 1}`)
    entries.set(key, { row, number: end++ })
  }
  return {
    entries,
    upsert(key, value, fallback) {
      const old = entries.get(key)
      if (old && !value) return text
      const row = old?.row || (type === 'domains'
        ? [`\`${key}\``, '', `[${key}/README.md](knowledge/${key}/README.md)`]
        : [`[${key}.md](${key}.md)`, ''])
      row[1] = (value || fallback).replaceAll('|', '\\|')
      const line = `| ${row.join(' | ')} |`
      if (old) rows[old.number].line = line
      else rows.splice(end, 0, { line })
      return rows.map(r => r.line).join(text.includes('\r\n') ? '\r\n' : '\n')
    },
  }
}
