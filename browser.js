// Client fragment. Construct once during the bundle's apply(ctx).
function createKnowledgeBrowser(React, ctx, request) {
  const { createElement: h, useState, useRef, useMemo, useEffect } = React
  const namespace = 'dsh-knowledge.browser'
  const en = {
    title: 'Knowledge', search: 'Search topics and notes', domain: 'Filter by domain', all: 'All domains',
    base: 'Knowledge base', activeBase: 'Active directory', basePath: 'Checkout directory',
    baseHelp: 'Choose a trusted folder containing INDEX.md and knowledge/, or an empty folder. Use an absolute or ~/ path. This changes /learn and note access for every session in this profile. No files are moved.',
    pendingDefault: 'Select Switch base to use the default: {root}',
    automatic: 'Use default', apply: 'Switch base', saving: 'Switching…', close: 'Close',
    readOnly: 'Read-only', editable: 'Agent edits subject to session permissions',
    noEditor: 'This profile cannot save settings. Set DSH_KNOWLEDGE_ROOT before starting DSH.',
    switched: 'Active knowledge base: {root}',
    domains: 'Browse by domain', guide: 'Domain guide', topics: 'Topics', count: '{n} topics', one: '1 topic',
    refresh: 'Refresh', health: 'Validation issues ({n})', healthy: 'No validation issues',
    loading: 'Loading…', failed: 'Could not load knowledge', retry: 'Try again',
    empty: 'No topics yet. Check the configured knowledge directory and refresh.',
    none: 'No matching topics', reset: 'Clear filters', prev: 'Previous page', next: 'Next page',
    page: '{start}–{end} of {total}', back: 'Back to topics', sections: 'Jump to section', top: 'Top of note',
    sources: 'Sources ({n})', verified: 'Verified', review: 'Needs review', unknown: 'Unverified',
    date: 'Last verified', applies: 'Applies to', more: 'Load more of this note',
    changed: 'The note changed while you were reading. Refresh to load the current version.',
    read: 'Select a topic to read its notes, sections, and sources.', prior: 'Previous note',
    noContent: 'This note has no content.',
  }
  const zh = {
    title: '知识库', search: '搜索主题和笔记', domain: '按领域筛选', all: '全部领域',
    base: '知识库设置', activeBase: '当前目录', basePath: '仓库目录',
    baseHelp: '选择包含 INDEX.md 和 knowledge/ 的可信目录，或一个空目录。使用绝对路径或 ~/ 路径。切换会改变此配置中所有会话的 /learn 及笔记访问目录，不会移动文件。',
    pendingDefault: '点击「切换知识库」以使用默认目录：{root}',
    automatic: '使用默认值', apply: '切换知识库', saving: '切换中…', close: '关闭',
    readOnly: '只读', editable: '智能体写入受会话权限限制',
    noEditor: '当前配置不支持保存设置。请在启动 DSH 前设置 DSH_KNOWLEDGE_ROOT。',
    switched: '当前知识库：{root}',
    domains: '按领域浏览', guide: '领域指南', topics: '主题', count: '{n} 个主题', one: '1 个主题',
    refresh: '刷新', health: '校验问题（{n}）', healthy: '未发现校验问题',
    loading: '加载中…', failed: '无法加载知识库', retry: '重试',
    empty: '暂无主题。请检查知识库目录配置后刷新。',
    none: '没有匹配的主题', reset: '清除筛选', prev: '上一页', next: '下一页',
    page: '第 {start}–{end} 条，共 {total} 条', back: '返回主题列表', sections: '跳转到章节', top: '笔记开头',
    sources: '来源（{n}）', verified: '已核实', review: '待复核', unknown: '未核实',
    date: '上次核实', applies: '适用于', more: '加载后续内容',
    changed: '阅读期间笔记已更改。请刷新以加载最新版本。',
    read: '选择主题以阅读笔记、章节和参考来源。', prior: '上一篇笔记', noContent: '这篇笔记暂无内容。',
  }
  ctx.effect(() => ctx.locale.register(namespace, { en, zh }), 'knowledge browser locale')
  const t = ctx.locale.bind(namespace)
  const subscribe = fn => ctx.locale.subscribe(fn)
  const snapshot = () => ctx.locale.getSnapshot()
  const count = n => n === 1 ? t('one') : t('count', { n })
  const pageSize = 24

  const styles = `
  .dsk-browser {
    --kb-bg:var(--dsw-alias-bg-base); --kb-layer:var(--dsw-alias-bg-layer-1); --kb-fill:var(--dsw-alias-bg-layer-2);
    --kb-ink:var(--dsw-alias-label-primary); --kb-dim:var(--dsw-alias-label-secondary); --kb-accent:var(--dsw-alias-brand-primary);
    --kb-line:var(--dsw-alias-border-l1); --kb-edge:var(--dsw-alias-border-l2); --kb-warn:var(--dsw-alias-state-warn-primary);
    container:dsk-browser / inline-size; display:flex; flex-direction:column; flex:1 1 auto; width:100%; height:100%; min-width:0; min-height:0;
    overflow:auto; color:var(--kb-ink); background:var(--kb-bg); font:inherit; font-size:14px; line-height:1.5; overflow-wrap:anywhere;
  }
  .dsk-browser *, .dsk-browser { box-sizing:border-box }
  .dsk-browser :is(button,input,select) { font:inherit; color:inherit; border:0; background:transparent; min-width:0; margin:0; padding:0 }
  .dsk-browser :is(button,select,summary) { cursor:pointer }
  .dsk-browser button:disabled { opacity:.45; cursor:default }
  .dsk-browser :is(button,select,summary,a,[tabindex]):focus-visible { outline:2px solid var(--kb-accent); outline-offset:-2px }
  .dsk-browser .kb-top, .dsk-browser .kb-tools, .dsk-browser .kb-line { display:flex; gap:10px; align-items:center; min-width:0 }
  .dsk-browser .kb-top { padding:12px 20px; flex:none; border-bottom:1px solid var(--kb-line) }
  .dsk-browser .kb-top h1 { margin:0 auto 0 0; font-size:18px; font-weight:600; letter-spacing:-.02em }
  .dsk-browser .kb-settings { flex:none; max-height:55%; padding:14px 20px; border-bottom:1px solid var(--kb-line); background:var(--kb-layer); overflow:auto }
  .dsk-browser .kb-settings form { display:grid; gap:8px; max-width:700px; margin:0 auto }
  .dsk-browser .kb-settings .kb-line { flex-wrap:wrap; gap:6px }
  .dsk-browser .kb-settings .kb-field { background:var(--kb-bg); outline-offset:2px }
  .dsk-browser .kb-settings code { user-select:text; font-size:13px }
  .dsk-browser .kb-settings .kb-apply { border:1px solid var(--kb-accent); color:var(--kb-accent); font-weight:600 }
  .dsk-browser .kb-settings .kb-apply:focus-visible { outline-offset:2px }
  .dsk-browser .kb-root { padding:5px 20px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; flex:none; user-select:text; border-bottom:1px solid var(--kb-line) }
  .dsk-browser .kb-dim { color:var(--kb-dim); font-size:12px }
  .dsk-browser .kb-icon { width:16px; height:16px; flex:none; vertical-align:middle }
  .dsk-browser .kb-btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; min-height:32px; border-radius:8px; padding:5px 9px; font-size:13px; white-space:nowrap }
  .dsk-browser .kb-btn:not(:disabled):hover, .dsk-browser .kb-btn[aria-expanded=true] { background:var(--kb-fill) }
  .dsk-browser .kb-border { border:1px solid var(--kb-edge); background:var(--kb-layer) }
  .dsk-browser .kb-warn { color:var(--kb-warn) }
  .dsk-browser .kb-ok { color:var(--dsw-alias-state-success-primary) }
  .dsk-browser .kb-issues { padding:10px 20px 10px 36px; font-size:13px; margin:0; background:var(--kb-layer); border-bottom:1px solid var(--kb-line); max-height:26%; flex:none; overflow:auto }
  .dsk-browser .kb-body { display:grid; grid-template-columns:clamp(250px,31%,335px) minmax(0,1fr); flex:1; min-height:190px }
  .dsk-browser .kb-nav, .dsk-browser .kb-reader { display:flex; flex-direction:column; min-height:0; min-width:0 }
  .dsk-browser .kb-nav { border-right:1px solid var(--kb-line) }
  .dsk-browser .kb-filters { display:grid; gap:8px; padding:14px 14px 9px; grid-template-columns:minmax(0,1fr) }
  .dsk-browser .kb-field { padding:6px 10px; font-size:13px; border-radius:8px; height:35px; width:100%; border:1px solid var(--kb-edge); background:var(--kb-layer) }
  .dsk-browser .kb-field:focus-within { border-color:var(--kb-accent) }
  .dsk-browser .kb-field input { width:100%; outline:none }
  .dsk-browser input::placeholder { color:var(--kb-dim); opacity:1 }
  .dsk-browser option { color:var(--kb-ink); background:var(--kb-layer) }
  .dsk-browser .kb-scroll { overflow:auto; overscroll-behavior:contain; flex:1; min-height:0; scrollbar-width:thin }
  .dsk-browser .kb-results { padding:0 8px 8px }
  .dsk-browser .kb-topic { display:block; width:100%; text-align:start; padding:10px 11px; border-radius:8px; line-height:1.4; margin-block:2px }
  .dsk-browser .kb-topic:hover, .dsk-browser .kb-domain:hover { background:var(--kb-fill) }
  .dsk-browser .kb-topic[aria-current=true] { background:color-mix(in srgb,var(--kb-accent) 10%,var(--kb-bg)); color:var(--kb-accent) }
  .dsk-browser .kb-topic-title { font-weight:550 }
  .dsk-browser .kb-topic .kb-line { margin-top:4px; gap:6px; flex-wrap:wrap }
  .dsk-browser .kb-topic time { margin-left:auto; font-variant-numeric:tabular-nums }
  .dsk-browser .kb-snippet { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; margin-top:5px; color:var(--kb-dim); font-size:13px }
  .dsk-browser .kb-pager { border-top:1px solid var(--kb-line); padding:6px 12px; flex:none; gap:2px }
  .dsk-browser .kb-pager span { margin-right:auto; font-variant-numeric:tabular-nums }
  .dsk-browser .kb-message { padding:24px 18px; text-align:center; color:var(--kb-dim); font-size:13px }
  .dsk-browser .kb-message strong { display:block; color:var(--kb-ink); margin-bottom:6px; font-weight:550 }
  .dsk-browser .kb-message button { display:flex; margin:12px auto 0 }
  .dsk-browser progress { display:block; width:100%; height:3px; border:0; accent-color:var(--kb-accent); margin-bottom:8px }
  .dsk-browser .kb-content { width:100%; max-width:820px; padding:clamp(18px,3cqi,36px) clamp(18px,4cqi,50px) 48px; margin:0 auto }
  .dsk-browser .kb-content h2 { margin:0 0 8px; font-size:23px; letter-spacing:-.025em; font-weight:600; line-height:1.3 }
  .dsk-browser .kb-overview { display:grid; margin-top:21px; grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr)); gap:12px }
  .dsk-browser .kb-domain { display:flex; flex-direction:column; align-items:stretch; gap:9px; padding:16px; border-radius:12px; border:1px solid var(--kb-line); text-align:start; background:var(--kb-layer) }
  .dsk-browser .kb-domain[aria-pressed=true] { border-color:var(--kb-accent) }
  .dsk-browser .kb-domain .kb-line { justify-content:space-between; font-size:15px; font-weight:550 }
  .dsk-browser .kb-domain .kb-snippet { margin:0; -webkit-line-clamp:3 }
  .dsk-browser .kb-tools { padding:10px 14px; border-bottom:1px solid var(--kb-line); user-select:none; flex:none }
  .dsk-browser .kb-tools select { margin-left:auto; max-width:min(52%,265px); font-size:13px; border-radius:6px; padding:4px; text-overflow:ellipsis }
  .dsk-browser .kb-overline { margin:0 0 10px; font-size:12px; color:var(--kb-dim); letter-spacing:.025em }
  .dsk-browser .kb-meta { font-size:13px; color:var(--kb-dim); line-height:1.6; padding-bottom:15px; border-bottom:1px solid var(--kb-line); margin-bottom:20px }
  .dsk-browser .kb-meta .kb-line { gap:5px 12px; flex-wrap:wrap; margin-bottom:2px }
  .dsk-browser summary { width:fit-content; color:var(--kb-accent); margin-top:6px }
  .dsk-browser .kb-links { margin:6px 0 0; padding-left:18px }
  .dsk-browser .kb-links li { margin:4px 0 }
  .dsk-browser a, .dsk-browser .kb-link { color:var(--kb-accent); text-decoration:none; text-align:inherit; display:inline }
  .dsk-browser :is(a,.kb-link):hover { text-decoration:underline; text-underline-offset:3px }
  .dsk-browser .kb-doc { font-size:14px; line-height:1.72; user-select:text }
  .dsk-browser .kb-doc :is(h3,h4,h5,h6) { line-height:1.35; font-weight:600; margin:1.5em 0 .55em; font-size:15px }
  .dsk-browser .kb-doc h3 { font-size:18px; letter-spacing:-.015em }
  .dsk-browser .kb-doc h4 { font-size:16px }
  .dsk-browser .kb-doc > :first-child { margin-top:0 }
  .dsk-browser .kb-doc :is(p,pre,ul,ol,blockquote,.kb-table) { margin:0 0 1em }
  .dsk-browser .kb-doc :is(ul,ol) { padding-inline-start:1.5em; list-style:revert }
  .dsk-browser .kb-doc li { margin:4px 0 }
  .dsk-browser .kb-doc blockquote { border-left:3px solid var(--kb-edge); color:var(--kb-dim); padding:3px 14px }
  .dsk-browser .kb-doc :is(code,pre) { font-family:ui-monospace,monospace; tab-size:2; font-size:.92em; background:var(--kb-fill); border-radius:5px; padding:2px 4px }
  .dsk-browser .kb-doc pre { max-width:100%; overflow:auto; padding:12px 14px; border-radius:9px; line-height:1.6; white-space:pre }
  .dsk-browser .kb-doc pre code { font-size:inherit; padding:0; white-space:inherit; background:transparent }
  .dsk-browser .kb-table { overflow:auto; border:1px solid var(--kb-line); border-radius:8px }
  .dsk-browser table { width:100%; border-collapse:collapse; font-size:13px; line-height:1.5 }
  .dsk-browser :is(td,th) { text-align:start; vertical-align:top; padding:8px 10px; min-width:90px }
  .dsk-browser th { background:var(--kb-fill); font-weight:550 }
  .dsk-browser td { border-top:1px solid var(--kb-line) }
  .dsk-browser .kb-doc hr { border:0; border-top:1px solid var(--kb-line); margin:20px 0 }
  @container dsk-browser (max-width:680px) {
    .dsk-browser .kb-body { grid-template-columns:minmax(0,1fr) }
    .dsk-browser .kb-nav { border:0 }
    .dsk-browser .kb-body[data-reading=true] .kb-nav, .dsk-browser .kb-directory { display:none }
    .dsk-browser .kb-top { padding:8px 12px; gap:6px }
    .dsk-browser .kb-filters { grid-template-columns:minmax(0,1fr) minmax(115px,38%); padding:10px 12px 6px }
    .dsk-browser .kb-tools { padding:7px 8px; gap:4px }
    .dsk-browser .kb-content h2 { font-size:21px }
  }
  @container dsk-browser (max-width:420px) {
    .dsk-browser .kb-top .kb-wide { display:none }
    .dsk-browser .kb-top .kb-btn { padding:5px 7px }
    .dsk-browser .kb-filters { grid-template-columns:minmax(0,1fr) }
  }
  `

  const paths = {
    base: 'M10 4H3a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1h-9l-2-3ZM2 10h20',
    search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6',
    refresh: 'M20 5v5h-5M4 19v-5h5M4 10a8 8 0 0 1 15.5-1M20 14a8 8 0 0 1-15.5 1',
    left: 'm15 6-6 6 6 6', right: 'm9 6 6 6-6 6',
    check: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M8 12l3 3 5-6',
    warn: 'M12 3 2 21h20L12 3zm0 7v4m0 3v.15',
  }
  function icon(name, className = '') {
    return h('svg', { className: 'kb-icon ' + className, viewBox: '0 0 24 24', 'aria-hidden': true,
      fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' },
    h('path', { d: paths[name] }))
  }
  function loading() {
    return h('div', { className: 'kb-message', role: 'status' }, h('progress', { 'aria-label': t('loading') }), t('loading'))
  }
  function failure(message, retry) {
    return h('div', { className: 'kb-message', role: 'alert' }, h('strong', null, t('failed')), message,
      h('button', { type: 'button', className: 'kb-btn kb-border', onClick: retry }, t('retry')))
  }

  // A request key also invalidates a previous result synchronously, before the
  // next effect runs. Debouncing and effect cleanup prevent stale search races.
  function useRemote(input, refresh, delay = 0) {
    const key = JSON.stringify([refresh, input])
    const [result, setResult] = useState(null)
    useEffect(() => {
      let live = true
      const timer = setTimeout(async () => {
        try {
          const data = await request(input)
          if (live) setResult({ key, data })
        } catch (e) {
          if (live) setResult({ key, error: String(e?.message || e) })
        }
      }, delay)
      return () => { live = false; clearTimeout(timer) }
    }, [key, delay])
    return result?.key === key ? result : {}
  }

  // Render a small Markdown subset directly into elements. No HTML parsing,
  // image embeds or arbitrary URL protocols. Unsupported syntax stays as text.
  function external(label, url, key) {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
      try {
        const target = new URL(url)
        if (!target.username && !target.password) return h('a', {
          href: target.href, target: '_blank', rel: 'noopener noreferrer', key,
          title: target.href,
        }, label)
      } catch { /* malformed destination: retain the readable label */ }
    }
    return h('span', { key }, label)
  }
  function markdown(note, navigate) {
    function inline(text) {
      const pieces = []
      const tokens = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|!?\[([^\]\n]{1,400})\]\(([^\s)]{1,2048})\)|\*([^*\n]+)\*/g
      let start = 0
      for (const m of text.matchAll(tokens)) {
        if (m.index > start) pieces.push(text.slice(start, m.index))
        const key = m.index
        if (m[1] || m[2] || m[5]) {
          pieces.push(h(m[1] ? 'code' : m[2] ? 'strong' : 'em', { key }, m[1] || m[2] || m[5]))
        } else {
          const [, , , label, url] = m
          const local = /^(?:\.\/|\.\.\/([a-z0-9-]+)\/)?([a-z0-9-]+|README)\.md(?:#([\w-]+))?$/.exec(url)
          if (m[0][0] === '!') pieces.push(label)
          else if (local) pieces.push(h('button', { key, className: 'kb-link', type: 'button',
            onClick: () => navigate({ id: (local[1] || note.domain) + '/' + local[2], section: local[3] }) }, label))
          else pieces.push(external(label, url, key))
        }
        start = m.index + m[0].length
      }
      pieces.push(text.slice(start))
      return pieces
    }
    function cells(line) {
      // Preserve pipes inside code spans and escaped pipes in table cells.
      const fields = ['']
      let code = false
      for (const char of line.trim().replace(/^\||\|$/g, '')) {
        const i = fields.length - 1
        if (char === '`') code = !code
        if (char === '|' && !code && !fields[i].endsWith('\\')) fields.push('')
        else fields[i] += char
      }
      return fields.map(value => value.trim().replace(/\\\|/g, '|'))
    }
    const lines = note.content.replace(/\r\n?/g, '\n').split('\n')
    const blocks = [], headings = []
    const item = /^\s*([-+*]|\d+\.)\s+(.+)/
    const boundary = /^\s*(?:#{1,6}\s|[-+*]\s|\d+\.\s|`{3,}|~{3,}|>|\||---+\s*$)/
    let i = 0
    while (i < lines.length && !lines[i].trim()) i++
    if (/^#\s/.test(lines[i])) i++
    while (i < lines.length && !lines[i].trim()) i++
    if (/^>\s*Last verified:/i.test(lines[i])) {
      i++
      if (/^>\s*Sources:/i.test(lines[i])) i++
    }
    while (i < lines.length) {
      const key = i, line = lines[i++].trim()
      if (!line) continue
      const fence = /^(`{3,}|~{3,})/.exec(line)
      const heading = /^(#{1,6})\s+(.+)/.exec(line)
      if (fence) {
        const from = i
        while (i < lines.length && !lines[i].trim().startsWith(fence[1])) i++
        blocks.push(h('pre', { key }, h('code', null, lines.slice(from, i).join('\n'))))
        i++
      } else if (heading) {
        const name = heading[1].length > 1 ? note.sections?.[headings.length] : undefined
        const index = headings.push((name || heading[2]).replace(/[`*]/g, '')) - 1
        blocks.push(h('h' + Math.min(6, Math.max(3, heading[1].length + 1)),
          { key, 'data-kb-section': index }, inline(heading[2])))
      } else if (line.startsWith('|') && /^\s*\|\s*:?-+/.test(lines[i])) {
        const rows = []
        const row = (value, tag, rowKey) => h('tr', { key: rowKey }, cells(value).map((cell, n) => h(tag, { key: n }, inline(cell))))
        i++
        while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(row(lines[i], 'td', i++))
        blocks.push(h('div', { key, className: 'kb-table' }, h('table', null,
          h('thead', null, row(line, 'th', key)), h('tbody', null, rows))))
      } else if (item.test(line)) {
        const ordered = /^\d/.test(line), values = []
        i--
        while (i < lines.length && item.test(lines[i]) && ordered === /^\d/.test(lines[i].trim())) {
          const marker = item.exec(lines[i++])
          let text = marker[2]
          while (i < lines.length && lines[i].trim() && !boundary.test(lines[i])) text += ' ' + lines[i++].trim()
          values.push(h('li', { key: values.length }, inline(text)))
        }
        blocks.push(h(ordered ? 'ol' : 'ul', { key, start: ordered ? parseInt(line, 10) : undefined }, values))
      } else if (line.startsWith('>')) {
        const quote = [line.slice(1)]
        while (i < lines.length && lines[i].trim().startsWith('>')) quote.push(lines[i++].trim().slice(1))
        blocks.push(h('blockquote', { key }, inline(quote.join(' '))))
      } else if (/^---+$/.test(line)) blocks.push(h('hr', { key }))
      else {
        let text = line
        while (i < lines.length && lines[i].trim() && !boundary.test(lines[i])) text += ' ' + lines[i++].trim()
        blocks.push(h('p', { key }, inline(text)))
      }
    }
    return { blocks, headings }
  }

  function Reader({ selection, navigate, close, refresh, retry }) {
    const [previous, setPrevious] = useState(null)
    const offset = previous?.nextOffset || 0
    const { data, error } = useRemote({ action: 'read', id: selection.id, limit: 131072, offset }, refresh)
    const changed = data && previous && data.revision !== previous.revision
    const note = changed ? previous : data || previous
    const content = (previous?.content || '') + (changed ? '' : data?.content || '')
    const article = useRef(null), back = useRef(null)
    const doc = useMemo(() => note ? markdown({ ...note, content }, link => {
      const { id, title } = selection
      navigate({ ...link, prior: { id, title, scroll: article.current?.scrollTop || 0 } })
    }) : null, [content, note?.id, navigate, selection])
    function jump(index) {
      const container = article.current
      const target = container?.querySelector('[data-kb-section="' + index + '"]')
      if (container) container.scrollTop = target ? target.offsetTop - 18 : 0
    }
    useEffect(() => { back.current?.focus({ preventScroll: true }) }, [selection])
    useEffect(() => {
      if (!doc || previous) return
      if (selection.scroll !== undefined && article.current) {
        article.current.scrollTop = selection.scroll
        return
      }
      const normalize = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
      jump(selection.section ? doc.headings.findIndex(title => normalize(title) === normalize(selection.section)) : -1)
    }, [selection, doc, previous])
    const status = note?.status === 'verified' ? 'verified' : note?.status === 'needs-recheck' ? 'review' : 'unknown'
    return h('section', { className: 'kb-reader', 'aria-label': selection.title || selection.id },
      h('div', { className: 'kb-tools' },
        h('button', { ref: back, className: 'kb-btn', type: 'button',
          onClick: () => selection.prior ? navigate(selection.prior) : close() }, icon('left'), t(selection.prior ? 'prior' : 'back')),
        doc?.headings.length > 0 && h('select', { value: '', 'aria-label': t('sections'), onChange: e => jump(Number(e.target.value)) },
          h('option', { value: '', disabled: true }, t('sections')),
          h('option', { value: '-1' }, t('top')),
          doc.headings.map((heading, i) => h('option', { key: i, value: i }, heading)))),
      h('div', { className: 'kb-scroll', style: { position: 'relative' }, tabIndex: 0, ref: article },
        note && h('article', { className: 'kb-content' },
          h('div', { className: 'kb-overline' }, note.id), h('h2', null, note.title),
          h('div', { className: 'kb-meta' },
            h('div', { className: 'kb-line' },
              h('span', { className: status === 'verified' ? 'kb-ok' : 'kb-warn' }, t(status)),
              note.verified && h('span', null, t('date'), ' ', h('time', { dateTime: note.verified }, note.verified))),
            note.appliesTo && h('div', null, t('applies'), ' ', note.appliesTo),
            note.sources?.length > 0 && h('details', null,
              h('summary', null, t('sources', { n: note.sources.length })),
              h('ul', { className: 'kb-links' }, note.sources.map((source, i) => h('li', { key: i },
                external(source.title || source.url, source.url, i)))))),
          h('div', { className: 'kb-doc' }, doc.blocks.length ? doc.blocks : t('noContent')),
          !changed && data?.nextOffset > offset && h('button', { type: 'button', className: 'kb-btn kb-border',
            onClick: () => setPrevious({ ...data, content }) }, t('more'))),
        changed || error ? failure(changed ? t('changed') : error, retry) : !data && loading()))
  }

  // Directory selection is independent of the catalog: it must remain usable
  // even if a previous checkout has moved or its index cannot be loaded.
  function BaseSettings({ close, onSwitch, saving, setSaving }) {
    const [reload, setReload] = useState(0)
    const { data, error } = useRemote({ action: 'settings' }, reload)
    const [draft, setDraft] = useState(null)
    const field = useRef(null)
    const [message, setMessage] = useState(null)
    const value = draft ?? data?.configuredRoot ?? ''
    useEffect(() => { if (message && data && !saving) field.current?.focus() }, [message, data, saving])
    async function submit(event) {
      event.preventDefault()
      if (saving || !data?.canSwitch || value === data.configuredRoot) return
      setMessage(null)
      setSaving(true)
      try {
        const result = await request({ action: 'switch', root: value, expectedRoot: data.root })
        onSwitch(result.root)
      } catch (e) {
        setMessage(String(e?.message || e))
        setReload(n => n + 1)
      } finally { setSaving(false) }
    }
    return h('section', { className: 'kb-settings', 'aria-label': t('base'), id: 'dsk-location' },
      error ? failure(error, () => setReload(n => n + 1)) : !data ? loading() :
        h('form', { onSubmit: submit, 'aria-busy': saving },
          h('div', null, t('activeBase'), ': ', h('code', null, data.root)),
          h('div', { className: 'kb-dim' }, t(data.writable ? 'editable' : 'readOnly')),
          h('label', { htmlFor: 'dsk-base-path' }, t('basePath')),
          h('input', { id: 'dsk-base-path', type: 'text', className: 'kb-field', maxLength: 4096,
            ref: field, value, placeholder: data.defaultRoot, disabled: saving || !data.canSwitch, spellCheck: false,
            'aria-describedby': message ? 'dsk-base-help dsk-base-error' : 'dsk-base-help',
            onChange: e => { setDraft(e.target.value); setMessage(null) } }),
          h('div', { className: 'kb-dim', id: 'dsk-base-help' }, t(data.canSwitch ? 'baseHelp' : 'noEditor')),
          value === '' && data.configuredRoot && h('div', { role: 'status' }, t('pendingDefault', { root: data.defaultRoot })),
          message && h('div', { role: 'alert', id: 'dsk-base-error', className: 'kb-warn' }, message),
          h('div', { className: 'kb-line' },
            h('button', { className: 'kb-btn kb-apply', type: 'submit', disabled: saving || !data.canSwitch || data.configuredRoot === value }, t(saving ? 'saving' : 'apply')),
            h('button', { className: 'kb-btn kb-border', type: 'button', disabled: saving || !data.canSwitch || !value,
              onClick: () => { setDraft(''); setMessage(null) } }, t('automatic')),
            h('button', { className: 'kb-btn', type: 'button', disabled: saving, onClick: close }, t('close')))))
  }

  return function KnowledgeBrowser() {
    React.useSyncExternalStore(subscribe, snapshot, snapshot)
    const [refresh, setRefresh] = useState(0)
    const [issuesOpen, setIssuesOpen] = useState(false)
    const [settingsOpen, setSettingsOpen] = useState(false)
    const [saving, setSaving] = useState(false)
    const settingsButton = useRef(null)
    const [domain, setDomain] = useState('')
    const [query, setQuery] = useState('')
    const [offset, setOffset] = useState(0)
    const [selection, navigate] = useState(null)
    const lastTopic = useRef(null), search = useRef(null)
    const pageTarget = useRef(null), firstResult = useRef(null)
    const status = useRemote({ action: 'status' }, refresh)
    const filter = query.trim()
    const results = useRemote({ action: 'search', domain: domain || undefined, query: filter || undefined,
      limit: pageSize, offset }, refresh, filter && !offset ? 240 : 0)
    const { domains = [], issues = [], count: total } = status.data || {}
    const { items = [], total: matches = 0 } = results.data || {}
    useEffect(() => {
      if (pageTarget.current === null || (!results.data && !results.error)) return
      if (pageTarget.current === offset) (firstResult.current || search.current)?.focus()
      pageTarget.current = null
    }, [results.data, results.error, offset])
    const retry = () => { setRefresh(n => n + 1); setOffset(0) }
    const closeSettings = () => { setSettingsOpen(false); requestAnimationFrame(() => settingsButton.current?.focus()) }
    function switched() {
      pageTarget.current = null
      setIssuesOpen(false)
      setDomain('')
      setQuery('')
      navigate(null)
      retry()
      closeSettings()
    }
    const choose = value => { setDomain(value); setOffset(0); navigate(null) }
    const clear = () => { setQuery(''); choose(''); search.current?.focus() }
    function close() {
      navigate(null)
      requestAnimationFrame(() => (lastTopic.current?.isConnected ? lastTopic : search).current?.focus())
    }
    useEffect(() => {
      if (status.data && domain && !domains.some(d => d.id === domain)) setDomain('')
    }, [status.data, domain])
    const pane = status.error ? failure(status.error, retry) : !status.data ? loading() : !total ?
      h('div', { className: 'kb-message' }, t('empty')) : h('div', { className: 'kb-body', 'data-reading': !!selection },
        h('nav', { className: 'kb-nav', 'aria-label': t('topics') },
          h('div', { className: 'kb-filters' },
            h('label', { className: 'kb-line kb-field' }, icon('search', 'kb-dim'),
              h('input', { ref: search, type: 'search', maxLength: 256, 'aria-label': t('search'), placeholder: t('search'),
                value: query, onChange: e => { setQuery(e.target.value); setOffset(0) } })),
            h('select', { className: 'kb-field', value: domain, 'aria-label': t('domain'), onChange: e => choose(e.target.value) },
              h('option', { value: '' }, t('all')),
              domains.map(d => h('option', { key: d.id, value: d.id }, d.title + ' (' + d.count + ')')))),
          h('div', { key: JSON.stringify([filter, domain, offset]), className: 'kb-scroll kb-results' },
            domain && !filter && !offset ? h('button', { type: 'button', className: 'kb-topic kb-dim',
              'aria-current': selection?.id === domain + '/README' ? 'true' : undefined,
              onClick: e => { lastTopic.current = e.currentTarget; navigate({ id: domain + '/README' }) },
            }, t('guide'), icon('right')) : null,
            results.error ? failure(results.error, retry) : !results.data ? loading() : !items.length ?
              h('div', { role: 'status', className: 'kb-message' }, t('none'),
                h('button', { type: 'button', className: 'kb-btn kb-border', onClick: clear }, t('reset'))) :
              items.map((item, i) => h('button', { type: 'button', className: 'kb-topic', key: item.id,
                ref: i === 0 ? firstResult : undefined,
                'aria-current': selection?.id === item.id ? 'true' : undefined,
                onClick: e => { lastTopic.current = e.currentTarget; navigate({ ...item, section: filter ? item.section : undefined }) } },
              h('span', { className: 'kb-topic-title' }, item.title),
              h('span', { className: 'kb-line kb-dim' }, item.domain,
                item.status === 'needs-recheck' && h('span', { className: 'kb-warn' }, t('review')),
                item.verified && h('time', { dateTime: item.verified }, item.verified)),
              filter && item.snippet && h('span', { className: 'kb-snippet' },
                item.snippet.replace(/^#{1,6}\s+/, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/`+|\*\*/g, ''))))),
          results.data && h('div', { className: 'kb-line kb-pager kb-dim' },
            h('span', { role: 'status' }, matches <= pageSize ? count(matches) :
              t('page', { start: offset + 1, end: offset + items.length, total: matches })),
            matches > pageSize && ['prev', 'next'].map((name, i) => h('button', {
              key: name, type: 'button', className: 'kb-btn', title: t(name), 'aria-label': t(name),
              disabled: i ? offset + items.length >= matches : !offset,
              onClick: () => {
                pageTarget.current = i ? offset + items.length : Math.max(0, offset - pageSize)
                setOffset(pageTarget.current)
              },
            }, icon(i ? 'right' : 'left'))))),
        selection ? h(Reader, { key: selection.id, selection, navigate, close, refresh, retry }) :
          h('section', { className: 'kb-scroll kb-directory' }, h('div', { className: 'kb-content' },
            h('h2', null, t('domains')), h('div', { style: { color: 'var(--kb-dim)' } }, t('read')),
            h('div', { className: 'kb-overview' }, domains.map(d => h('button', { key: d.id, type: 'button',
              className: 'kb-domain', 'aria-pressed': domain === d.id, onClick: () => choose(domain === d.id ? '' : d.id) },
            h('span', { className: 'kb-line' }, d.title, h('span', { className: 'kb-dim' }, count(d.count))),
            d.covers && h('span', { className: 'kb-snippet' }, d.covers)))))))
    return h('section', { className: 'dsk-browser', 'aria-label': t('title') },
      h('style', null, styles),
      h('div', { className: 'kb-top' }, h('h1', null, t('title')),
        h('button', { type: 'button', className: 'kb-btn kb-border', ref: settingsButton,
          'aria-expanded': settingsOpen, 'aria-controls': settingsOpen ? 'dsk-location' : undefined,
          'aria-label': t('base'), title: t('base'), disabled: saving, onClick: () => setSettingsOpen(v => !v) },
        icon('base'), h('span', { className: 'kb-wide' }, t('base'))),
        status.data && (issues.length ? h('button', { className: 'kb-btn', type: 'button', 'aria-expanded': issuesOpen,
          onClick: () => setIssuesOpen(open => !open), 'aria-label': t('health', { n: issues.length }) },
        icon('warn', 'kb-warn'), h('span', { className: 'kb-wide' }, t('health', { n: issues.length }))) :
          h('span', { className: 'kb-line kb-dim', title: t('healthy') }, icon('check', 'kb-ok'), h('span', { className: 'kb-wide' }, t('healthy')))),
        h('button', { type: 'button', className: 'kb-btn kb-border', onClick: retry, disabled: !status.data && !status.error,
          'aria-label': t('refresh'), title: t('refresh') }, icon('refresh'), h('span', { className: 'kb-wide' }, t('refresh')))),
      settingsOpen && h(BaseSettings, { close: closeSettings, onSwitch: switched, saving, setSaving }),
      !settingsOpen && status.data?.root && h('div', { className: 'kb-root kb-dim', role: 'status', title: status.data.root },
        t('switched', { root: status.data.root })),
      issuesOpen && issues.length > 0 && h('ul', { className: 'kb-issues' }, issues.map((issue, i) => h('li', { key: i }, issue))),
      pane)
  }
}
