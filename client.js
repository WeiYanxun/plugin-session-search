/**
 * 会话搜索：在 DSH 右侧栏提供一个跨会话全文检索面板。
 *
 * 面板本身不实现检索，直接复用宿主 `sessions.search`（Host 侧由
 * `@deepseek-ai/dsh-session-query-sqlite` 提供索引），因此结果与宿主
 * 自身的会话搜索完全一致。界面文字全部走客户端 locale 服务。
 */
window.__ModuleLoader__.load({
  id: '@weipc2026/plugin-session-search',
  factory: (require) => {
    const React = require('react')
    const { useState, useCallback, useRef, useEffect } = React

    const NS = 'sessionSearch'

    const dictionaries = {
      zh: {
        tabTitle: '会话搜索',
        guideDesc: '在所有会话的消息全文中检索关键词，点结果直达对应会话。',
        placeholder: '搜索所有会话的消息全文，回车检索',
        search: '搜索',
        searching: '搜索中…',
        searchingHint: '正在检索全部会话…',
        empty: '没有找到包含该关键词的会话。',
        failed: '会话搜索失败',
        apiMissing: '当前 DSH 版本未提供会话搜索接口（sessions.search 不可用）',
        unnamed: '未命名会话',
        blank: '新会话',
        count: '命中 {n} 个会话',
        countCapped: '显示前 {n} 条（已达单次检索上限 {limit} 条），可换更精确的关键词',
      },
      en: {
        tabTitle: 'Session search',
        guideDesc: 'Search the full text of every session and jump straight to a hit.',
        placeholder: 'Search all session messages, press Enter',
        search: 'Search',
        searching: 'Searching…',
        searchingHint: 'Searching every session…',
        empty: 'No session contains that keyword.',
        failed: 'Session search failed',
        apiMissing: 'This DSH version exposes no session search API (sessions.search is unavailable)',
        unnamed: 'Untitled session',
        blank: 'New session',
        count: '{n} sessions matched',
        countCapped: 'Showing the first {n} hits (the per-search limit is {limit}); try a narrower keyword',
      },
    }

    // Two independent sidebar hosts exist in this build:
    //   - the host's own `sidebarRightTabs` registry (native column);
    //   - `dsh-better-sidebar`'s `betterSidebar` registry, which mirrors every
    //     descriptor it holds into the SAME native registry, using the
    //     descriptor id as the native tab kind.
    // Registering both with one kind makes the second one throw
    // `sidebarRight: tab kind "session-search" is already registered
    // (extension)` and the card never appears. The native fallback therefore
    // uses its own kind, while `session-search` is left to better-sidebar.
    const TAB_ID = 'dsh-session-search-native'
    const TAB_KIND = 'session-search-native'
    // better-sidebar keeps its OWN tab registry: its `+` menu and the empty-pane
    // card grid are built from `ctx.betterSidebar.getTabs()`, not from the host
    // `sidebarRightTabs` registry. Registering only the host type therefore made
    // the panel reachable through the native column but invisible in the start
    // page the user actually looks at.
    const BS_TAB_ID = 'session-search'

    const S = {
      root: { display: 'flex', flexDirection: 'column', height: '100%', gap: '10px', padding: '12px', fontSize: '13px', color: 'var(--color-foreground, #111)', background: 'transparent' },
      bar: { display: 'flex', gap: '8px', flex: '0 0 auto' },
      input: { flex: '1', minWidth: '0', padding: '8px 10px', fontSize: '13px', border: '1px solid var(--color-border, #d4d4d4)', borderRadius: '6px', outline: 'none', background: 'var(--color-background, #fff)', color: 'inherit' },
      btn: { padding: '8px 14px', fontSize: '13px', border: 'none', borderRadius: '6px', background: '#4f46e5', color: '#fff', cursor: 'pointer', flex: '0 0 auto' },
      btnDisabled: { opacity: '0.55', cursor: 'default' },
      hint: { color: 'var(--color-text-tertiary, #888)', padding: '8px 0', lineHeight: '1.6' },
      error: { color: '#dc2626', padding: '8px 0', wordBreak: 'break-word', lineHeight: '1.6' },
      results: { display: 'flex', flexDirection: 'column', gap: '8px', overflowY: 'auto', flex: '1 1 auto' },
      item: { border: '1px solid var(--color-border, #e5e5e5)', borderRadius: '8px', padding: '10px 12px', cursor: 'pointer', background: 'var(--color-surface, #fafafa)' },
      itemHead: { display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '6px' },
      itemTitle: { fontWeight: '600', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: '0' },
      time: { fontSize: '11px', color: 'var(--color-text-tertiary, #888)', marginLeft: 'auto', flex: '0 0 auto' },
      snippet: { color: 'var(--color-text-secondary, #555)', lineHeight: '1.55', wordBreak: 'break-word' },
      hit: { background: '#fde68a', color: 'inherit', borderRadius: '2px', padding: '0 1px' },
      footer: { flex: '0 0 auto', fontSize: '11px', color: 'var(--color-text-tertiary, #888)' },
    }

    // Text resolved from the locale service. `t` is bound in `apply`; the
    // fallback keeps the panel readable if the dictionary is missing.
    let t = (key) => key
    function fill(key, values) {
      let text = t(key)
      if (typeof text !== 'string') return key
      for (const name of Object.keys(values)) text = text.split('{' + name + '}').join(String(values[name]))
      return text
    }

    function escapeRegExp(s) {
      return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    }

    function highlight(text, query) {
      if (!text || !query) return [text]
      const parts = String(text).split(new RegExp('(' + escapeRegExp(query) + ')', 'ig'))
      return parts.map((part, i) =>
        part.toLowerCase() === query.toLowerCase()
          ? React.createElement('mark', { key: i, style: S.hit }, part)
          : React.createElement('span', { key: i }, part))
    }

    function formatTime(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return ''
      const d = new Date(value)
      if (Number.isNaN(d.getTime())) return ''
      const pad = (n) => String(n).padStart(2, '0')
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
    }

    function SearchPanel({ services }) {
      const [query, setQuery] = useState('')
      const [status, setStatus] = useState('idle')
      const [results, setResults] = useState([])
      const [hasMore, setHasMore] = useState(false)
      const [error, setError] = useState('')
      const inputRef = useRef(null)
      const abortRef = useRef(null)
      const limit = services.sessions?.searchResultLimit ?? 20

      useEffect(() => {
        inputRef.current?.focus()
        return () => { abortRef.current?.abort() }
      }, [])

      const doSearch = useCallback(async (raw) => {
        const term = String(raw ?? query).trim()
        if (!term) return
        abortRef.current?.abort()
        const controller = new AbortController()
        abortRef.current = controller
        setStatus('searching')
        setError('')
        setResults([])
        setHasMore(false)
        try {
          const sessions = services.sessions
          if (sessions === undefined || typeof sessions.search !== 'function') {
            throw new Error(t('apiMissing'))
          }
          const result = await sessions.search(term, controller.signal)
          if (controller.signal.aborted) return
          if (result?.ok !== true) {
            throw new Error(result?.error?.message || t('failed'))
          }
          const items = Array.isArray(result.value?.items) ? result.value.items : []
          setResults(items)
          setHasMore(result.value?.hasMore === true)
          setStatus('done')
        } catch (e) {
          if (controller.signal.aborted) return
          setError(e?.message || String(e))
          setStatus('error')
        }
      }, [query, services])

      const sessionRow = useCallback((sessionId) => {
        try {
          const snapshot = services.sessions?.list?.getSnapshot?.()
          return snapshot?.byId?.[sessionId]
        } catch {
          return undefined
        }
      }, [services])

      const openSession = useCallback((sessionId) => {
        const open = services.openSession
        if (typeof open !== 'function') {
          console.warn('dsh-session-search: uiWorkspace 尚未就绪，无法跳转会话', sessionId)
          return
        }
        try {
          open(sessionId)
        } catch (e) {
          console.warn('dsh-session-search: 打开会话失败', e)
        }
      }, [services])

      const body = error
        ? React.createElement('div', { style: S.error }, error)
        : status === 'searching'
          ? React.createElement('div', { style: S.hint }, t('searchingHint'))
          : status === 'done' && results.length === 0
            ? React.createElement('div', { style: S.hint }, t('empty'))
            : React.createElement('div', { style: S.results },
                results.map((hit, i) => {
                  const sessionId = hit?.sessionId || ''
                  const row = sessionRow(sessionId)
                  const title = row?.blank === true ? t('blank') : (row?.title || sessionId || t('unnamed'))
                  const when = formatTime(row?.updatedAt)
                  return React.createElement('div', {
                    key: sessionId + '-' + i,
                    style: S.item,
                    title: sessionId,
                    onClick: () => openSession(sessionId),
                    onMouseEnter: (e) => { e.currentTarget.style.borderColor = '#4f46e5' },
                    onMouseLeave: (e) => { e.currentTarget.style.borderColor = '' },
                  },
                    React.createElement('div', { style: S.itemHead },
                      React.createElement('span', { style: S.itemTitle, title }, title),
                      when ? React.createElement('span', { style: S.time }, when) : null),
                    hit?.snippet ? React.createElement('div', { style: S.snippet },
                      highlight(hit.snippet, query.trim())) : null)
                }))

      return React.createElement('div', { style: S.root },
        React.createElement('div', { style: S.bar },
          React.createElement('input', {
            ref: inputRef,
            style: S.input,
            type: 'text',
            value: query,
            placeholder: t('placeholder'),
            onChange: (e) => setQuery(e.target.value),
            onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); doSearch() } },
          }),
          React.createElement('button', {
            type: 'button',
            style: { ...S.btn, ...(status === 'searching' ? S.btnDisabled : {}) },
            disabled: status === 'searching',
            onClick: () => doSearch(),
          }, status === 'searching' ? t('searching') : t('search'))),
        body,
        status === 'done' && results.length > 0
          ? React.createElement('div', { style: S.footer },
              hasMore
                ? fill('countCapped', { n: results.length, limit })
                : fill('count', { n: results.length }))
          : null)
    }

    function TabTitle() {
      return React.createElement('span', null, t('tabTitle'))
    }

    return {
      name: '@weipc2026/plugin-session-search',
      inject: ['slots', 'locale'],
      apply: (ctx) => {
        ctx.effect(() => ctx.locale.register(NS, dictionaries), 'dsh-session-search: dictionaries')
        t = ctx.locale.bind(NS)

        // Services the panel needs at click time. They are resolved through a
        // child context whose own `inject` declares them, because a bare
        // `ctx.get(name)` on an undeclared name throws
        // `cannot get property "x" without inject` (strict reflect).
        // Each name is waited for on its own: `uiWorkspace` may appear later
        // than `sessions`, and a combined inject would gate both behind it.
        const services = { sessions: undefined, openSession: undefined }
        const sessionsSeat = ctx.inject(['sessions'], (scope) => {
          services.sessions = scope.sessions
          console.info('[dsh-session-search] sessions 已就绪')
          return () => { services.sessions = undefined }
        })
        const openSeat = ctx.inject(['uiWorkspace'], (scope) => {
          services.openSession = (sessionId) => { scope.uiWorkspace.openSession(sessionId) }
          console.info('[dsh-session-search] uiWorkspace 已就绪')
          return () => { services.openSession = undefined }
        })

        // `sidebarRightTabs` is provided reflectively by the host package, so it
        // is waited for imperatively — the same lifecycle the host's own
        // sidebar packages use. Inside the callback the parameter is a CHILD
        // context whose `inject` already declares the name, so a plain property
        // read resolves it. A `get(name)` call goes through the strict reflect
        // path instead and returns undefined while the provider fiber is not
        // ACTIVE, which made this plugin register nothing at all without
        // logging anything.
        const seat = ctx.inject(['sidebarRightTabs'], (scope) => {
          let tabs
          let slots
          try {
            tabs = scope.sidebarRightTabs
            slots = scope.slots
          } catch (e) {
            console.warn('[dsh-session-search] 读取宿主服务失败', e)
            return
          }
          if (tabs === undefined || typeof tabs.register !== 'function') {
            console.warn('[dsh-session-search] sidebarRightTabs 不可用，跳过注册')
            return
          }
          if (slots === undefined || typeof slots.register !== 'function') {
            console.warn('[dsh-session-search] slots 不可用，跳过注册')
            return
          }

          const disposers = []
          const keep = (disposer) => { if (typeof disposer === 'function') disposers.push(disposer) }
          try {
            // No `guide` here on purpose: better-sidebar's registerDescriptor()
            // already synthesizes a start-page card from the descriptor registered
            // below (client-registry.js:36901-36921). Adding one here as well puts a
            // second "会话搜索" card into the same guide catalog under a different
            // providerKey, and DSH does not dedupe across providers.
            keep(tabs.register({
              id: TAB_ID,
              kind: TAB_KIND,
              keepMounted: true,
              title: () => t('tabTitle'),
            }))

            keep(slots.inject('sidebar.right.pane.tab', () =>
              slots.register({ name: 'sidebar.right.pane.tab', key: TAB_ID }, () => React.createElement(SearchPanel, { services }))))

            keep(slots.inject('sidebar.right.pane.tab.title', () =>
              slots.register({ name: 'sidebar.right.pane.tab.title', key: TAB_ID }, TabTitle)))
          } catch (e) {
            for (const dispose of disposers) dispose()
            console.error('[dsh-session-search] 注册右侧栏标签失败', e)
            return
          }

          console.info('[dsh-session-search] 已注册右侧栏标签与指南入口')
          return () => { for (const dispose of disposers) dispose() }
        })
        // better-sidebar (an optional third-party sidebar host) publishes its own
        // `betterSidebar` service. Its start-page cards and its `+` menu come from
        // that registry alone, so a type registered only on `sidebarRightTabs`
        // never shows up there. Wait for the service separately: the plugin may
        // be absent entirely, and the native column must keep working either way.
        // better-sidebar's guideIconOf calls descriptor.icon(size) and expects an
        // <svg> sized to that argument. Passing a prebuilt <svg> without width/height
        // makes it stretch to the card slot (observed 215x215), which covers the
        // neighbouring start-page cards. Keep this a size-aware factory.
        const sidebarIcon = (size = 16) => React.createElement('svg', {
          width: size, height: size,
          viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round',
        }, [
          React.createElement('circle', { key: 'c', cx: 10.5, cy: 10.5, r: 6.5 }),
          React.createElement('line', { key: 'l', x1: 15.5, y1: 15.5, x2: 21, y2: 21 }),
        ])
        const panelComponent = () => React.createElement(SearchPanel, { services })
        const betterSeat = ctx.inject(['betterSidebar'], (scope) => {
          const sidebar = scope.betterSidebar
          if (sidebar === undefined || typeof sidebar.registerTab !== 'function') return
          const descriptor = {
            id: BS_TAB_ID,
            title: () => t('tabTitle'),
            description: () => t('guideDesc'),
            icon: sidebarIcon,
            order: 32,
            single: true,
            component: panelComponent,
          }
          let dispose
          try {
            dispose = sidebar.registerTab(descriptor)
          } catch (e) {
            // Another provider already owns this id (a duplicate plugin copy, or a
            // stale registration from a previous load). Not fatal: the native
            // column entry above still exists.
            console.warn('[dsh-session-search] better-sidebar 注册被拒绝', e)
            return
          }
          console.info('[dsh-session-search] 已注册 better-sidebar 标签')
          return () => { if (typeof dispose === 'function') dispose() }
        })
        return () => {
          seat?.dispose?.()
          betterSeat?.dispose?.()
          sessionsSeat?.dispose?.()
          openSeat?.dispose?.()
        }
      },
    }
  },
})

