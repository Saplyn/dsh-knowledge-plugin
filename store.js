import { isAbsolute, resolve } from 'node:path'
import { checkRoot, checkSize, commit, list, read, withWriter } from './lib/files.js'
import { addResources, indexTable, parseNote, revision, slug } from './lib/markdown.js'

const valid = value => typeof value === 'string' && value.length <= 100 && slug.test(value)
const INDEX = '# Knowledge index\n\n| Domain | Covers | Entry point |\n|---|---|---|\n'
const TOPICS = '## Topic index\n\n| Topic | Use it for |\n|---|---|\n'

function checkedId(id, writable = false) {
  const parts = typeof id === 'string' && id.length <= 201 ? id.split('/') : []
  const [domain, topic] = parts
  if (parts.length !== 2 || !valid(domain) || !(valid(topic) || (!writable && topic === 'README')) || topic === 'readme') {
    throw new Error('Expected a lowercase domain/topic ID without .md; use domain/README for read-only indexes')
  }
  return { domain, topic, file: `knowledge/${id}.md` }
}

function bounded(value, name, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${name} must be an integer from ${min} to ${max}`)
  return value
}

function cell(value, name) {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || !value.trim() || value.length > 1024 || /[\x00-\x1f]|\]\(|[<>]/.test(value)) {
    throw new Error(`${name} must be a single plain-text line of 1–1024 characters`)
  }
  return value.trim()
}

function paginate(data, offset, limit) {
  bounded(offset, 'offset', 0, Number.MAX_SAFE_INTEGER)
  const end = offset + limit
  return { offset, total: data.length, ...(end < data.length ? { nextOffset: end } : {}) }
}

function tokens(value) {
  return [...new Set(value.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])]
}

// Short identifiers such as UI and JS must stand alone: "build" is not a UI
// hit. Prefixes still find plurals and longer identifiers (dashboard/s, SQL/ite).
function matcher(term) {
  if (!/^[a-z0-9]+$/.test(term)) return new RegExp(term, 'u')
  return new RegExp(`(?<![a-z0-9])${term}${term.length <= 2 ? '(?![a-z0-9])' : ''}`)
}

function rank(note, terms, query, normalized, summary) {
  const { meta, body, sections } = note
  const title = meta.title.toLowerCase()
  const keywords = new Set(tokens(`${meta.id} ${title}`))
  const description = summary.toLowerCase()
  const text = body.toLowerCase()
  let score = 0, section, best = 0
  const hits = []
  if (query) {
    const titleWords = tokens(title).join(' ')
    if (query === meta.id || (titleWords && normalized === titleWords)) score += 100
    else if (title.includes(query) && terms.some(t => t.pattern.test(title))) score += 20
    else if (titleWords && ` ${normalized} `.includes(` ${titleWords} `)) score += 8
    let keywordHits = 0
    for (const term of terms) {
      if (keywords.has(term.word)) { score += 14; keywordHits++ }
      else if (term.pattern.test(title)) score += 8
      else if (term.pattern.test(description)) score += 5
      else if (term.pattern.test(text)) score += 1
      else continue
      hits.push(term)
      term.frequency++
    }
    if (!hits.length) return null
    // Prefer the specific integration note over a general library overview.
    if (keywordHits > 1) score += 10
    if (hits.length === terms.length) score += 25
    if (terms.length > 1 && text.includes(query)) score += 5
    for (const heading of sections) {
      const name = heading.name.toLowerCase()
      const matches = hits.filter(t => t.pattern.test(name)).length
      const value = matches * 6 + (matches && name.includes(query) ? 10 : 0)
      if (value > best) { section = heading; best = value }
    }
    // Prefer the deepest heading containing an exact body phrase over a
    // partial heading match. Offsets must refer to the untrimmed document.
    if (terms.length > 1 && text.includes(query) && !section?.name.toLowerCase().includes(query)) {
      const match = note.content.indexOf(body) + text.indexOf(query)
      section = sections.findLast(h => h.start <= match && match < h.end)
    }
  }
  return { note, hits, section, score: score + best }
}

function excerpt({ note, hits, section, score }, query) {
  const { body, meta } = note
  // Prefer the least common matched word over a generic term such as "data".
  const ranked = hits.toSorted((a, b) => a.frequency - b.frequency)
  if (!section && query) {
    for (const hit of ranked) {
      const pos = body.toLowerCase().search(hit.pattern)
      if (pos < 0) continue
      const match = note.content.indexOf(body) + pos
      section = note.sections.findLast(h => h.start <= match && match < h.end)
      break
    }
  }
  const fragment = section ? note.content.slice(section.start, section.end) : body
  const flat = fragment.replace(/\s+/g, ' ')
  const lower = flat.toLowerCase()
  const position = hits.length === 1 ? lower.search(hits[0].pattern) : lower.indexOf(query)
  const fallback = ranked.find(t => t.pattern.test(lower))
  const start = Math.max(0, (position >= 0 ? position : fallback ? lower.search(fallback.pattern) : 0) - 60)
  const snippet = (start ? '…' : '') + flat.slice(start, start + 240) + (flat.length > start + 240 ? '…' : '')
  return { ...meta, snippet, score, ...(section ? { section: section.name } : {}) }
}

async function catalog(root, domain, audit) {
  const domains = [], notes = [], issues = [], known = new Set(), referenced = []
  let bytes = 0
  function issue(message) { if (issues.length < 100) issues.push(message) }
  async function table(path, type) {
    const content = await read(root, path)
    if (content === null) issue(`${path}: missing index`)
    else {
      known.add(path)
      try { return { content, entries: indexTable(content, type).entries } }
      catch (error) { issue(`${path}: ${error.message}`) }
    }
    return { content, entries: new Map() }
  }
  const index = await table('INDEX.md', 'domains')
  for (const dir of await list(root, 'knowledge')) {
    const id = dir.name
    if (!valid(id) || (domain && domain !== id)) continue
    if (dir.isSymbolicLink()) { issue(`knowledge/${id}: symlink skipped`); continue }
    if (!dir.isDirectory()) continue
    if (domains.length >= 256) throw new Error('Knowledge store exceeds 256 domains')
    const path = `knowledge/${id}`
    const file = `${path}/README.md`
    const { content, entries } = await table(file, 'topics')
    const title = content?.match(/^#\s+(.+)$/m)?.[1]?.trim().slice(0, 240) || id
    const row = index.entries.get(id)?.row
    const record = { id, title, count: 0, covers: row?.[1].slice(0, 1024) || '' }
    domains.push(record)
    if (!row || !row[2].includes(`(${file})`)) issue(`${file}: missing or incorrect link in INDEX.md`)
    for (const entry of await list(root, path)) {
      const topic = entry.name.slice(0, -3)
      if (!entry.name.endsWith('.md') || entry.name === 'README.md') continue
      const name = `${path}/${entry.name}`
      if (!valid(topic) || topic === 'readme' || !entry.isFile()) { issue(`${name}: invalid name or unsafe file skipped`); continue }
      if (notes.length >= 4096) throw new Error('Knowledge store exceeds 4096 topics')
      const text = await read(root, name)
      if (text === null) continue
      bytes += Buffer.byteLength(text)
      if (bytes > 32 * 1024 * 1024) throw new Error('Knowledge store exceeds 32 MiB of topics')
      const note = parseNote(`${id}/${topic}`, text)
      const summary = entries.get(topic)?.row[1]
      notes.push({ note, summary: summary || '' })
      record.count++
      known.add(name)
      if (!summary) issue(`${name}: missing topic index entry`)
      if (audit) {
        for (const message of note.issues) issue(`${name}: ${message}`)
        for (const target of note.targets) referenced.push([name, target])
      }
    }
    for (const key of entries.keys()) if (!known.has(`${path}/${key}.md`)) issue(`${file}: missing topic ${key}`)
  }
  if (audit) {
    for (const key of index.entries.keys()) if (!domains.some(d => d.id === key)) issue(`INDEX.md: missing domain ${key}`)
    for (const [name, target] of referenced) {
      if (!known.has(target) && (target.startsWith('knowledge/') || await read(root, target) === null)) issue(`${name}: missing link target ${target}`)
    }
  }
  return { domains, notes, issues }
}

async function search(root, { query = '', domain, limit = 20, offset = 0 }) {
  if (typeof query !== 'string' || query.length > 256) throw new Error('Query must be a string up to 256 characters')
  if (domain !== undefined && !valid(domain)) throw new Error('Invalid knowledge domain')
  bounded(limit, 'limit', 1, 100)
  const allWords = tokens(query)
  if (allWords.length > 32) throw new Error('Use up to 32 search terms')
  // In a library query, version fragments like 4, 13 and 3 are poor evidence
  // on their own. Preserve numeric-only searches and the original phrase.
  const keywords = allWords.filter(word => !/^\d+$/.test(word))
  const words = keywords.length ? keywords : allWords
  const { notes } = await catalog(root, domain, false)
  let phrase = query.trim().toLowerCase()
  function collect(words) {
    const terms = words.map(word => ({ word, pattern: matcher(word), frequency: 0 }))
    const normalized = words.join(' ')
    return notes.map(({ note, summary }) => rank(note, terms, phrase, normalized, summary)).filter(Boolean)
  }
  let matches = collect(words)
  // Only broaden an empty search: a component name like UDashboardNavbar
  // may not be present verbatim, but the notes may discuss dashboards.
  if (!matches.length && words.length) {
    const parts = tokens(query.replace(/(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/g, ' '))
      .filter(word => word.length > 1 && !/^\d+$/.test(word))
    if (parts.length <= 32 && parts.some(word => !words.includes(word))) {
      phrase = parts.join(' ')
      matches = collect(parts)
    }
  }
  // A rare keyword is more diagnostic than a generic heading hit. Keep OR
  // semantics for cross-domain tasks, and don't penalize missing vocabulary.
  for (const match of matches) {
    for (const hit of match.hits) match.score += Math.round(4 * Math.log2((1 + notes.length) / (1 + hit.frequency)))
  }
  matches.sort((a, b) => b.score - a.score || a.note.meta.id.localeCompare(b.note.meta.id))
  const items = matches.slice(offset, offset + limit).map(match => excerpt(match, phrase))
  return { ...paginate(matches, offset, limit), items }
}

async function readNote(root, { id, section, limit = 16384, offset = 0 }) {
  const { file } = checkedId(id)
  bounded(limit, 'limit', 1, 131072)
  const text = await read(root, file)
  if (text === null) throw new Error(`Knowledge note not found: ${id}`)
  const note = parseNote(id, text)
  let content = text
  if (section !== undefined) {
    const selected = typeof section === 'string' && note.sections.find(h => h.name.toLowerCase() === section.trim().toLowerCase())
    if (!selected) {
      const names = note.sections.map(s => s.name)
      const suggestions = names.slice(0, 12).join(' · ').slice(0, 800)
      const more = names.length > 12 || suggestions.length === 800 ? ' … (omit section for all headings)' : ''
      throw new Error(`Section not found in ${id}. ${suggestions ? `Available headings: ${suggestions}${more}` : 'No headings; omit section.'}`)
    }
    content = text.slice(selected.start, selected.end)
  }
  return {
    ...note.meta, ...paginate(content, offset, limit), revision: revision(text),
    sections: note.sections.map(s => s.name), sources: note.sources,
    content: content.slice(offset, offset + limit),
  }
}

async function update(root, request) {
  const { id, content, revision: expected, dryRun = false } = request
  const { file, domain, topic } = checkedId(id, true)
  checkSize(content)
  const summary = cell(request.summary, 'summary'), covers = cell(request.covers, 'covers')
  const note = parseNote(id, content)
  if (note.issues.length) throw new Error(`${id}: ${note.issues.join('; ')}`)
  const before = await read(root, file)
  if (!expected) throw new Error('A revision is required; read first or pass "new" to create a topic')
  if (expected !== (before === null ? 'new' : revision(before))) throw new Error(`Revision conflict for ${id}; read the latest note before retrying`)
  const readme = `knowledge/${domain}/README.md`
  const original = await read(root, readme)
  const index = await read(root, 'INDEX.md')
  const label = domain.split('-').map(word => word[0].toUpperCase() + word.slice(1)).join(' ')
  const domainTable = indexTable(original ?? `# ${label}\n\n${TOPICS}`, 'topics')
  const rootTable = indexTable(index ?? INDEX, 'domains')
  const existing = rootTable.entries.get(domain)
  if (existing && !existing.row[2].includes(`(${readme})`)) throw new Error(`Correct the ${domain} link in INDEX.md before updating`)
  const topicText = domainTable.upsert(topic, summary, note.meta.title)
  const guide = addResources(topicText, request.resources)
  const directory = rootTable.upsert(domain, covers, note.meta.title)
  const topicRow = indexTable(guide, 'topics').entries.get(topic)?.row
  const domainRow = indexTable(directory, 'domains').entries.get(domain)?.row
  if (!topicRow?.[1] || !domainRow?.[1] || !domainRow[2].includes(`(${readme})`)) {
    throw new Error('Invalid index output; check the title, summary and domain coverage')
  }
  const pending = [
    { file, before, after: content },
    { file: readme, before: original, after: guide },
    { file: 'INDEX.md', before: index, after: directory },
  ]
  for (const change of pending) checkSize(change.after)
  for (const target of note.targets) {
    if (!pending.some(change => change.file === target) && await read(root, target) === null) throw new Error(`${id}: missing link target ${target}`)
  }
  // Recomputed under the writer lock on save. Even an index-only change by
  // another session invalidates a draft instead of overwriting its wording.
  const preview = revision(JSON.stringify([root, id, pending.map(c => [c.file, c.before, c.after])]))
  if (request.preview !== undefined && request.preview !== preview) throw new Error('Preview conflict; validate again')
  const changes = pending.filter(c => c.before !== c.after)
  if (changes.length && !dryRun) await commit(root, domain, changes)
  return { id, changed: changes.map(c => c.file), revision: revision(content), dryRun, preview }
}

export class KnowledgeStore {
  constructor(rootAbsolutePath) {
    if (typeof rootAbsolutePath !== 'string' || !isAbsolute(rootAbsolutePath)) throw new Error('Knowledge root must be an absolute path')
    this.root = resolve(rootAbsolutePath)
  }

  async run(request) {
    await checkRoot(this.root)
    switch (request?.action) {
      case 'status': {
        const { domains, notes, issues } = await catalog(this.root, undefined, true)
        return { domains, count: notes.length, issues }
      }
      case 'search': return search(this.root, request)
      case 'read': return readNote(this.root, request)
      case 'update':
        if (request.dryRun !== undefined && typeof request.dryRun !== 'boolean') throw new Error('dryRun must be a boolean')
        return request.dryRun ? update(this.root, request) : withWriter(this.root, () => update(this.root, request))
      default: throw new Error('Expected action status, search, read, or update')
    }
  }
}
