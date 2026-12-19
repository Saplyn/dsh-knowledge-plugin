import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const SKILL_FILES = [
  new URL('../skills/learn/SKILL.md', import.meta.url),
  new URL('../skills/recall/SKILL.md', import.meta.url),
]
const PROVIDER_NAME = 'dsh-knowledge'
// DSH's BUNDLED_SKILL_RANK. Project, custom, and user roots outrank it, so a
// linked store or user skill can still override the packaged workflow.
const BUNDLED_RANK = 600

export function parseSkill(raw, path = 'SKILL.md') {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw)
  if (frontmatter?.[1] === undefined) {
    throw new Error(`${path} has no YAML frontmatter`)
  }
  const fields = {}
  for (const line of frontmatter[1].split(/\r?\n/)) {
    const match = /^([A-Za-z][\w-]*):\s*(.*?)\s*$/u.exec(line)
    if (match) fields[match[1]] = match[2]
  }
  if (!fields.name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(fields.name)) {
    throw new Error(`${path} has an invalid skill name`)
  }
  if (!fields.description) throw new Error(`${path} has no description`)
  return {
    name: fields.name,
    description: fields.description,
    content: raw.slice(frontmatter[0].length).trim(),
  }
}

export function registerKnowledgeSkills(ctx) {
  const skills = []
  for (const url of SKILL_FILES) {
    try {
      const file = fileURLToPath(url)
      skills.push({
        ...parseSkill(readFileSync(file, 'utf8'), file),
        file,
        directory: dirname(file),
      })
    } catch (error) {
      ctx.logger?.warn(`dsh-knowledge: bundled skill unavailable: ${error.message}`)
    }
  }
  if (skills.length === 0) return
  ctx.skills.registerProvider(() => ({
    name: PROVIDER_NAME,
    async list() {
      return skills.map(skill => ({
        name: skill.name,
        description: skill.description,
        invocation: { modelInvocable: true, userInvocable: true },
        provider: PROVIDER_NAME,
        source: 'bundled',
        rank: BUNDLED_RANK,
        path: skill.file,
        resourceBase: { kind: 'directory', path: skill.directory },
        locator: skill.file,
      }))
    },
    async get(candidate) {
      const skill = skills.find(item => item.name === candidate.name && item.file === candidate.locator)
      if (!skill) return undefined
      const { rank: _rank, locator: _locator, ...summary } = candidate
      return { ...summary, content: skill.content }
    },
  }))
}
