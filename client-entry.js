window.__ModuleLoader__.load({
  id: 'dsh-knowledge',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const id = 'dsh-knowledge'

    // @include-browser

    function Book({ size }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24',
        'aria-hidden': true, fill: 'none', stroke: 'currentColor', strokeWidth: 1.65,
        strokeLinecap: 'round', strokeLinejoin: 'round' },
      h('path', { d: 'M12 6c-3-2-6-2-10-2v15c4 0 7 0 10 2 3-2 6-2 10-2V4c-4 0-7 0-10 2Zm0 0v15M16 4.5v7l1.75-1.5 1.75 1.5V4' }))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(id, {
          en: { panel: 'Knowledge', unavailable: 'Knowledge is unavailable. Reconnect and try again.' },
          zh: { panel: '知识库', unavailable: '知识库不可用，请重新连接后重试。' },
        }))
        const t = ctx.locale.bind(id)
        async function request(args) {
          const switching = args.action === 'switch'
          const params = new URLSearchParams()
          if (!switching) for (const [name, value] of Object.entries(args)) if (value !== undefined) params.set(name, String(value))
          const response = await fetch(switching ? '/dsh-knowledge/base' : `/dsh-knowledge/notes?${params}`, {
            credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(15000),
            ...(switching && {
              method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-Knowledge': 'switch' },
              body: JSON.stringify({ root: args.root, expectedRoot: args.expectedRoot }),
            }),
          })
          if (!response.headers.get('content-type')?.includes('application/json')) throw new Error(t('unavailable'))
          const result = await response.json()
          if (!response.ok) throw new Error(result.error || t('unavailable'))
          return result
        }
        const Browser = createKnowledgeBrowser(React, ctx, request)
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: id }, Browser))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id, order: 20, label: () => t('panel'),
        }, Book))
      },
    }
  },
})
