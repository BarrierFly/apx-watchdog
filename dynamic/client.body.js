/**
 * apx-watchdog - Client half (dynamic Cordis Package `code.client` field).
 *
 * Plain JavaScript FUNCTION BODY returning a Cordis Plugin object. No
 * import/require/export/JSX - the sandbox injects:
 *   ctx     - restricted Context (ctx.get('slots'), ctx.interval via timer)
 *   React   - React runtime (use React.createElement only)
 *   host    - host.call(method, args) -> this Package's Host half RPC
 *   styles  - styles.insert(css) lifecycle-owned stylesheet
 *   console - package-tagged logging
 *
 * UI: registers a list entry in the `shell.overlay` Slot. Renders nothing
 * while no interaction is pending; otherwise a draggable frame (top-right
 * default, double-click header to reset) listing every pending approval /
 * question across ALL sessions, with direct answering wired through the
 * native POST /api/respond chain.
 */
return {
  inject: ['timer'],
  apply(ctx) {
    const slots = ctx.get('slots')
    if (slots === undefined) return

    styles.insert([
      '.apx-wd{position:fixed;right:16px;top:72px;bottom:auto;z-index:9999;width:352px;max-height:62vh;',
      'display:flex;flex-direction:column;border-radius:12px;overflow:hidden;',
      'background:rgba(24,26,34,0.94);color:#e8eaf0;box-shadow:0 8px 28px rgba(0,0,0,0.35);',
      'font-size:13px;line-height:1.45;border:1px solid rgba(255,255,255,0.12)}',
      '.apx-wd-head{display:flex;align-items:center;gap:8px;padding:8px 12px;',
      'background:rgba(255,255,255,0.06);user-select:none;flex:none;cursor:grab;touch-action:none}',
      '.apx-wd-head:active{cursor:grabbing}',
      '.apx-wd-dot{width:9px;height:9px;border-radius:50%;background:#f5b431;flex:none;',
      'animation:apx-pulse 1.6s ease-in-out infinite}',
      '@keyframes apx-pulse{0%,100%{opacity:1}50%{opacity:0.35}}',
      '.apx-wd-title{font-weight:600;flex:1}',
      '.apx-wd-count{background:#f5b431;color:#20232c;border-radius:10px;padding:0 8px;font-weight:700;font-size:12px}',
      '.apx-wd-hint{opacity:0.45;font-size:10.5px;margin-left:2px}',
      '.apx-wd-body{overflow-y:auto;padding:8px;display:flex;flex-direction:column;gap:8px}',
      '.apx-wd.collapsed .apx-wd-body{display:none}',
      '.apx-wd-card{border:1px solid rgba(255,255,255,0.14);border-radius:10px;padding:10px;background:rgba(255,255,255,0.04)}',
      '.apx-wd-card.warn{border-color:#f5b431}',
      '.apx-wd-card.alert{border-color:#ff5d5d;box-shadow:0 0 0 1px #ff5d5d55}',
      '.apx-wd-tag{display:inline-block;font-size:11px;font-weight:700;border-radius:5px;padding:1px 7px;margin-right:6px;',
      'background:#3d7bfd;color:#fff}',
      '.apx-wd-tag.q{background:#9a5cf5}',
      '.apx-wd-tag.plan{background:#0fa87a}',
      '.apx-wd-sess{opacity:0.75;font-size:12px}',
      '.apx-wd-age{float:right;opacity:0.65;font-size:11px}',
      '.apx-wd-tool{font-weight:700;margin-top:4px;word-break:break-all}',
      '.apx-wd-reason{opacity:0.85;margin-top:2px;white-space:pre-wrap;word-break:break-word}',
      '.apx-wd-qhead{font-weight:600;margin-top:8px}',
      '.apx-wd-opt{display:block;width:100%;text-align:left;margin-top:5px;padding:6px 9px;border-radius:8px;cursor:pointer;',
      'background:rgba(255,255,255,0.08);color:inherit;border:1px solid transparent;font-size:12.5px}',
      '.apx-wd-opt:hover{background:rgba(255,255,255,0.16)}',
      '.apx-wd-opt.sel{border-color:#3d7bfd;background:rgba(61,123,253,0.25)}',
      '.apx-wd-opt.ok{border-color:#0fa87a}',
      '.apx-wd-opt.ok:hover{background:rgba(15,168,122,0.3)}',
      '.apx-wd-desc{display:block;opacity:0.65;font-size:11.5px;margin-top:1px}',
      '.apx-wd-row{display:flex;gap:6px;margin-top:8px}',
      '.apx-wd-btn{flex:1;padding:7px 0;border-radius:8px;border:none;cursor:pointer;font-weight:700;font-size:13px}',
      '.apx-wd-btn.allow{background:#0fa87a;color:#fff}',
      '.apx-wd-btn.allow:hover{background:#0cc089}',
      '.apx-wd-btn.deny{background:rgba(255,93,93,0.16);color:#ff8080;border:1px solid rgba(255,93,93,0.4)}',
      '.apx-wd-btn.submit{background:#3d7bfd;color:#fff}',
      '.apx-wd-btn:disabled{opacity:0.45;cursor:default}',
      '.apx-wd-input{width:100%;box-sizing:border-box;margin-top:6px;padding:6px 9px;border-radius:8px;',
      'background:rgba(0,0,0,0.3);border:1px solid rgba(255,255,255,0.18);color:inherit;font-size:12.5px}',
      '.apx-wd-note{margin-top:6px;font-size:11.5px;color:#ffb84d}',
      '.apx-wd-err{margin-top:6px;font-size:11.5px;color:#ff8080}',
      '.apx-wd-degraded{padding:2px 12px 8px;font-size:11.5px;color:#ffb84d}'
    ].join(''))

    const el = React.createElement

    function fmtAge(ms) {
      const s = Math.floor(ms / 1000)
      if (s < 60) return s + 's'
      const m = Math.floor(s / 60)
      if (m < 60) return m + 'm' + (s % 60) + 's'
      return Math.floor(m / 60) + 'h' + (m % 60) + 'm'
    }

    function kindTag(item) {
      if (item.kind === 'approval') return el('span', { className: 'apx-wd-tag' }, '\u5ba1\u6279')
      if (item.planReview) return el('span', { className: 'apx-wd-tag plan' }, '\u8ba1\u5212\u8bc4\u5ba1')
      return el('span', { className: 'apx-wd-tag q' }, '\u63d0\u95ee')
    }

    function QuestionBlock(props) {
      const q = props.q
      const state = props.state
      const sel = state.selected
      const kids = []
      kids.push(el('div', { className: 'apx-wd-qhead' },
        (q.header ? q.header + ' \u00b7 ' : '') + q.question))
      if (q.detail) kids.push(el('div', { className: 'apx-wd-reason' }, q.detail))
      q.options.forEach(function (o, i) {
        const cls = ['apx-wd-opt']
        if (sel.has(o.label)) cls.push('sel')
        if (q.approveLabel && o.label === q.approveLabel) cls.push('ok')
        const inner = [o.label]
        if (o.description) inner.push(el('span', { className: 'apx-wd-desc' }, o.description))
        kids.push(el('button', {
          key: i,
          className: cls.join(' '),
          onClick: function () {
            if (q.multiSelect) {
              if (sel.has(o.label)) sel.delete(o.label)
              else sel.add(o.label)
              props.onChange()
            } else if (props.instant) {
              props.onSubmit([{ id: q.id, selected: [o.label] }])
            } else {
              sel.clear(); sel.add(o.label); props.onChange()
            }
          }
        }, inner))
      })
      if (q.options.length === 0 || props.allowCustom) {
        kids.push(el('input', {
          className: 'apx-wd-input',
          placeholder: '\u81ea\u5b9a\u4e49\u56de\u7b54\uff08\u53ef\u9009\uff09',
          value: state.custom,
          onChange: function (e) { state.custom = e.target.value; props.onChange() }
        }))
      }
      return el('div', {}, kids)
    }

    function cardClass(item) {
      let c = 'apx-wd-card'
      if (item.ageMs > 15 * 60000) c += ' alert'
      else if (item.ageMs > 5 * 60000) c += ' warn'
      return c
    }

    function Card(props) {
      const item = props.item
      const kids = []
      kids.push(el('div', {},
        el('span', { className: 'apx-wd-age' }, fmtAge(item.ageMs)),
        kindTag(item),
        el('span', { className: 'apx-wd-sess' }, item.title || item.sessionId)))

      if (item.kind === 'approval') {
        if (item.toolName) kids.push(el('div', { className: 'apx-wd-tool' }, item.toolName))
        if (item.reason) kids.push(el('div', { className: 'apx-wd-reason' }, item.reason))
        if (item.displayOnly) {
          kids.push(el('div', { className: 'apx-wd-note' },
            '\u964d\u7ea7\u6a21\u5f0f\uff08mux \u4e0d\u53ef\u7528\uff09\uff1a\u4ec5\u5c55\u793a\u3002\u8bf7 F5 \u5237\u65b0\u9875\u9762\u540e\u7528\u539f\u751f\u5361\u7247\u5e94\u7b54\u3002'))
        } else {
          kids.push(el('div', { className: 'apx-wd-row' },
            el('button', {
              className: 'apx-wd-btn allow', disabled: !!props.busy,
              onClick: function () { props.onRespond({ outcome: 'allowed-once' }) }
            }, '\u5141\u8bb8\u4e00\u6b21'),
            el('button', {
              className: 'apx-wd-btn deny', disabled: !!props.busy,
              onClick: function () { props.onRespond({ outcome: 'rejected' }) }
            }, '\u62d2\u7edd')))
        }
      } else {
        const states = props.qStates
        item.questions.forEach(function (q) {
          kids.push(el(QuestionBlock, {
            key: q.id, q: q, state: states[q.id],
            instant: item.questions.length === 1 && !q.multiSelect && q.options.length > 0,
            allowCustom: q.options.length > 0 && item.questions.length > 1,
            onChange: props.bump,
            onSubmit: function (partial) {
              const answers = item.questions.map(function (qq) {
                const found = partial && partial.filter(function (p) { return p.id === qq.id })[0]
                if (found) return { id: qq.id, selected: found.selected }
                const st = states[qq.id]
                const out = { id: qq.id, selected: Array.from(st.selected) }
                if (st.custom && st.custom.trim()) out.custom = st.custom.trim()
                return out
              })
              props.onRespond({ answers: answers })
            }
          }))
        })
        if (!(item.questions.length === 1 && !item.questions[0].multiSelect && item.questions[0].options.length > 0)) {
          const ready = item.questions.every(function (qq) {
            const st = states[qq.id]
            return st.selected.size > 0 || (st.custom && st.custom.trim())
          })
          kids.push(el('div', { className: 'apx-wd-row' },
            el('button', {
              className: 'apx-wd-btn submit', disabled: !ready || !!props.busy,
              onClick: function () {
                const answers = item.questions.map(function (qq) {
                  const st = states[qq.id]
                  const out = { id: qq.id, selected: Array.from(st.selected) }
                  if (st.custom && st.custom.trim()) out.custom = st.custom.trim()
                  return out
                })
                props.onRespond({ answers: answers })
              }
            }, '\u63d0\u4ea4\u56de\u7b54')))
        }
      }
      if (props.busy) kids.push(el('div', { className: 'apx-wd-err' }, props.busy))
      return el('div', { className: cardClass(item) }, kids)
    }

    function Panel() {
      const dataState = React.useState({ items: [], connected: true, lastError: '' })
      const data = dataState[0], setData = dataState[1]
      const busyState = React.useState({})
      const busyMap = busyState[0], setBusyMap = busyState[1]
      const openState = React.useState(true)
      const open = openState[0], setOpen = openState[1]
      const posState = React.useState(null)
      const pos = posState[0], setPos = posState[1]
      const bumpState = React.useState(0)
      const bump = bumpState[1]
      const statesRef = React.useRef({})
      const rootRef = React.useRef(null)
      const dragRef = React.useRef(null)
      const movedRef = React.useRef(false)

      React.useEffect(function () {
        return ctx.interval(function () {
          host.call('apx-watchdog.snapshot').then(function (snap) {
            if (snap) setData(snap)
          }).catch(function () {})
        }, 1500)
      }, [])

      // Dragging: pointer capture on the header keeps move/up events even when
      // the cursor leaves the element; a real movement suppresses the click
      // that would otherwise toggle collapse. Double-click resets position.
      const onHeadDown = function (e) {
        if (e.button !== 0) return
        let r = null
        try { r = rootRef.current.getBoundingClientRect() } catch (err) { r = null }
        if (!r) return
        dragRef.current = { dx: e.clientX - r.left, dy: e.clientY - r.top }
        movedRef.current = false
        setPos({ x: r.left, y: r.top })
        try {
          if (e.currentTarget.setPointerCapture) e.currentTarget.setPointerCapture(e.pointerId)
        } catch (err) {}
      }
      const onHeadMove = function (e) {
        const d = dragRef.current
        if (!d) return
        movedRef.current = true
        setPos({ x: e.clientX - d.dx, y: e.clientY - d.dy })
      }
      const onHeadUp = function (e) {
        dragRef.current = null
        try {
          if (e.currentTarget.releasePointerCapture) e.currentTarget.releasePointerCapture(e.pointerId)
        } catch (err) {}
      }

      const statesFor = function (item) {
        const bag = statesRef.current
        if (!bag[item.key] || bag[item.key]._qs !== item.questions.length) {
          const fresh = { _qs: item.questions.length }
          item.questions.forEach(function (q) {
            fresh[q.id] = { selected: new Set(), custom: '' }
          })
          bag[item.key] = fresh
        }
        return bag[item.key]
      }

      const respond = function (item, payload) {
        setBusyMap(function (m) { const n = Object.assign({}, m); n[item.key] = '\u53d1\u9001\u4e2d\u2026'; return n })
        host.call('apx-watchdog.respond', Object.assign({ key: item.key }, payload)).then(function (r) {
          setBusyMap(function (m) { const n = Object.assign({}, m); delete n[item.key]; return n })
          if (r && !r.accepted) {
            setBusyMap(function (m) { const n = Object.assign({}, m); n[item.key] = '\u5931\u8d25: ' + (r.reason || '\u672a\u77e5') + '\uff08\u53ef\u80fd\u5df2\u5728\u5176\u4ed6\u7a97\u53e3\u5e94\u7b54\uff09'; return n })
          }
          return host.call('apx-watchdog.snapshot').then(function (s) { if (s) setData(s) })
        }).catch(function (err) {
          setBusyMap(function (m) { const n = Object.assign({}, m); n[item.key] = '\u9519\u8bef: ' + (err && err.message ? err.message : String(err)); return n })
        })
      }

      const items = data.items || []
      if (items.length === 0) return null

      const bodyKids = items.map(function (item) {
        return el(Card, {
          key: item.key, item: item,
          busy: busyMap[item.key] || '',
          qStates: statesFor(item),
          bump: function () { bump(function (n) { return n + 1 }) },
          onRespond: function (payload) { respond(item, payload) }
        })
      })

      const rootStyle = pos
        ? { left: pos.x + 'px', top: pos.y + 'px', right: 'auto', bottom: 'auto' }
        : null

      return el('div', {
        ref: rootRef,
        className: 'apx-wd' + (open ? '' : ' collapsed'),
        style: rootStyle
      }, [
        el('div', {
          className: 'apx-wd-head',
          onPointerDown: onHeadDown,
          onPointerMove: onHeadMove,
          onPointerUp: onHeadUp,
          onClick: function () { if (!movedRef.current) setOpen(!open) },
          onDoubleClick: function () { setPos(null) }
        },
          el('span', { className: 'apx-wd-dot' }),
          el('span', { className: 'apx-wd-title' }, '\u5ba1\u6279\u770b\u95e8\u72d7'),
          el('span', { className: 'apx-wd-count' }, String(items.length)),
          el('span', { className: 'apx-wd-hint' }, '\u62d6\u52a8\u79fb\u52a8 \u00b7 \u53cc\u51fb\u590d\u4f4d'),
          el('span', {}, open ? '\u25bc' : '\u25b6')),
        (!data.connected && data.lastError) ? el('div', { className: 'apx-wd-degraded' },
          'mux \u91cd\u8fde\u4e2d: ' + data.lastError) : null,
        el('div', { className: 'apx-wd-body' }, bodyKids)
      ])
    }

    slots.inject('shell.overlay', function () {
      return slots.register(
        { name: 'shell.overlay', id: 'apx-watchdog', order: -50, label: '\u5ba1\u6279\u770b\u95e8\u72d7' },
        function () { return el(Panel) }
      )
    })

    console.log('[apx-watchdog] client half mounted')
  }
}
