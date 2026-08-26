/**
 * apx-watchdog - Host half (dynamic Cordis Package `code.host` field).
 *
 * This file is a plain JavaScript FUNCTION BODY. Its evaluation must return
 * a Cordis Plugin object. Do NOT add import/require/export - the dynamic
 * runner evaluates it in a restricted sandbox that injects:
 *   ctx      - restricted Cordis Context (ctx.get / ctx.on / ctx.effect)
 *   harness  - Package-private RPC registry (harness.handle)
 *   console  - package-tagged logging
 *
 * Data flow:
 *   apiProxy.events.mux()  -> authoritative frame stream (second subscriber,
 *                             independent replay per connection, stable rpcId)
 *   items Map              -> pending approval/question truth on the HOST side
 *   harness.handle(...)    -> 'apx-watchdog.snapshot' / 'apx-watchdog.respond'
 *                             consumed by the Client half via host.call()
 *   session/event listener -> audit fallback ('approval/asked|decided') used
 *                             when the mux channel is unavailable (display-only)
 */
return {
  inject: ['timer'],
  apply(ctx) {
    const items = new Map()      // rpcId -> pending entry (authoritative mirror)
    const titles = new Map()     // sessionId -> title (lazy, via sessionQuery)
    let connected = false
    let lastError = ''
    let disposed = false

    const svc = ctx.get('apiProxy')
    const sessionQuery = ctx.get('sessionQuery')

    console.log('[apx-watchdog] host half up; apiProxy=', !!svc, 'mux=', !!(svc && svc.events && svc.events.mux))

    function noteTitle(sessionId) {
      if (titles.has(sessionId)) return
      titles.set(sessionId, '')
      if (sessionQuery && typeof sessionQuery.readTitle === 'function') {
        sessionQuery.readTitle(sessionId).then(function (snap) {
          titles.set(sessionId, snap && snap.title ? String(snap.title) : '')
        }).catch(function () { titles.set(sessionId, '') })
      }
    }

    function put(entry) {
      items.set(entry.key, entry)
      noteTitle(entry.sessionId)
    }

    function handleFrame(msg) {
      const p = msg && msg.payload
      if (!p || typeof p.type !== 'string') return
      if (p.type === 'approval/requested') {
        put({
          key: String(msg.rpcId), kind: 'approval', planReview: false,
          sessionId: String(p.sessionId), approvalId: String(p.approvalId),
          toolName: p.toolName ? String(p.toolName) : '',
          reason: p.reason ? String(p.reason) : '',
          questions: [], at: Date.now(), displayOnly: false
        })
      } else if (p.type === 'question/requested') {
        const qs = Array.isArray(p.questions) ? p.questions.map(function (q) {
          return {
            id: String(q.id),
            question: String(q.question || ''),
            header: q.header ? String(q.header) : '',
            detail: q.detail ? String(q.detail) : '',
            multiSelect: !!q.multiSelect,
            approveLabel: (q.intent && q.intent.kind === 'plan-review') ? String(q.intent.approve || '') : '',
            options: Array.isArray(q.options) ? q.options.map(function (o) {
              return { label: String(o.label || ''), description: o.description ? String(o.description) : '' }
            }) : []
          }
        }) : []
        put({
          key: String(msg.rpcId), kind: 'question',
          planReview: qs.some(function (q) { return q.approveLabel !== '' }),
          sessionId: String(p.sessionId), approvalId: '', toolName: '', reason: '',
          questions: qs, at: Date.now(), displayOnly: false
        })
      } else if (p.type === 'approval/resolved') {
        const aid = String(p.approvalId)
        for (const pair of Array.from(items)) {
          if (pair[1].kind === 'approval' && pair[1].approvalId === aid) items.delete(pair[0])
        }
      } else if (p.type === 'question/resolved') {
        items.delete(String(p.questionRpcId))
      }
    }

    // Audit-stream fallback: approvals are always logged as asked/decided pairs.
    // Without mux we can still SHOW pending approvals (answering stays disabled,
    // because the audit id is not the wire rpcId).
    ctx.on('session/event', function (session, event) {
      if (!event || typeof event.type !== 'string') return
      try {
        const sid = String((session && (session.id || session.sessionId)) || '')
        if (event.type === 'approval/asked') {
          const aid = String(event.id)
          let known = false
          for (const e of items.values()) {
            if (e.kind === 'approval' && e.approvalId === aid) { known = true; break }
          }
          if (!known) {
            put({
              key: 'audit:' + aid, kind: 'approval', planReview: false,
              sessionId: sid, approvalId: aid,
              toolName: event.toolName ? String(event.toolName) : '',
              reason: event.reason ? String(event.reason) : '',
              questions: [], at: Date.now(), displayOnly: true
            })
          }
        } else if (event.type === 'approval/decided') {
          const aid = String(event.id)
          for (const pair of Array.from(items)) {
            if (pair[1].kind === 'approval' && pair[1].approvalId === aid && pair[1].displayOnly) items.delete(pair[0])
          }
        }
      } catch (e) {}
    })

    // The dynamic sandbox exposes no AbortController; a stub signal plus a
    // racing "exited" promise gives the stream loop a deterministic exit.
    function stubSignal() {
      return {
        get aborted() { return disposed },
        addEventListener: function () {},
        removeEventListener: function () {}
      }
    }

    function pump(attempt) {
      if (disposed) return
      let wake = null
      const exited = new Promise(function (r) { wake = r })
      ;(async function () {
        let it = null
        try {
          if (!svc || !svc.events || typeof svc.events.mux !== 'function') {
            throw new Error('apiProxy.events.mux unavailable')
          }
          const stream = svc.events.mux({ rpcId: 'apx-watchdog-' + attempt, payload: {} }, stubSignal())
          it = stream[Symbol.asyncIterator]()
          while (!disposed) {
            const nxt = await Promise.race([it.next(), exited.then(function () { return { done: true } })])
            if (!nxt || nxt.done) break
            connected = true
            lastError = ''
            handleFrame(nxt.value)
          }
        } catch (err) {
          lastError = err && err.message ? err.message : String(err)
          connected = false
        }
        try { if (it && typeof it.return === 'function') await it.return() } catch (e) {}
        if (!disposed) {
          ctx.timeout(function () { pump(attempt + 1) }, Math.min(5000, 400 * attempt))
        }
      })()
      ctx.effect(function () {
        return function () {
          disposed = true
          try { wake({ done: true }) } catch (e) {}
        }
      }, 'apx-watchdog pump ' + attempt)
    }

    pump(1)

    harness.handle('apx-watchdog.snapshot', async function () {
      const arr = []
      for (const e of items.values()) {
        arr.push({
          key: e.key,
          kind: e.kind,
          planReview: !!e.planReview,
          sessionId: e.sessionId,
          title: titles.get(e.sessionId) || '',
          toolName: e.toolName || '',
          reason: e.reason || '',
          questions: e.questions || [],
          ageMs: Date.now() - e.at,
          displayOnly: !!e.displayOnly
        })
      }
      arr.sort(function (a, b) { return a.ageMs - b.ageMs })
      return { items: arr, connected: connected, lastError: lastError }
    })

    harness.handle('apx-watchdog.respond', async function (args) {
      if (!svc || typeof svc.respond !== 'function') {
        return { accepted: false, reason: 'respond unavailable' }
      }
      const key = args ? String(args.key) : ''
      const entry = items.get(key)
      if (!entry || entry.displayOnly) return { accepted: false, reason: 'not-pending' }
      let value = null
      if (entry.kind === 'approval') {
        const outcome = args && args.outcome === 'allowed-once' ? 'allowed-once' : 'rejected'
        value = { sessionId: entry.sessionId, approvalId: entry.approvalId, outcome: outcome }
      } else {
        const raw = args && Array.isArray(args.answers) ? args.answers : []
        const answers = raw.map(function (a) {
          const out = { id: String(a.id), selected: Array.isArray(a.selected) ? a.selected.map(String) : [] }
          if (a.custom) out.custom = String(a.custom)
          return out
        })
        value = { sessionId: entry.sessionId, answer: { answers: answers } }
      }
      try {
        const receipt = await svc.respond({ type: 'client-response', rpcId: key, result: { ok: true, value: value } })
        return { accepted: !!(receipt && receipt.accepted), reason: receipt && receipt.reason ? String(receipt.reason) : '' }
      } catch (err) {
        return { accepted: false, reason: err && err.message ? err.message : 'error' }
      }
    })
  }
}
