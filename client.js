/**
 * dsh-essentials — client half.
 *
 * 1. Injects the Google Sans Flex @font-face and makes it the Web UI's text
 *    family. The font bytes come from the Host route
 *    `/fonts/GoogleSansFlex.ttf`; when the Host cannot find a local font that
 *    route is absent and the browser falls back to the rest of the stack.
 *
 *    The token override is what the UI actually consumes:
 *      font-family: Inter, var(--dsw-font-family)
 *      --dsw-font-family -> --dsh-font-family-text-default
 *    The body rule is deliberate: Inter still wins the first slot when the user
 *    happens to have Inter installed, so force the family on the text surface.
 *
 * 2. Reconnects promptly when the page regains focus. Android/Chrome freezes a
 *    backgrounded tab or PWA: the gateway socket dies and JS timers stop, so the
 *    connection's own backoff timer may not run until the page is unfrozen.
 *    On focus/visibility/pageshow/online, if the client is still `disconnected`,
 *    call `ctx.connection.reconnect()` — but never while `connected`, so an
 *    active turn is not interrupted.
 */

const STYLE_ID = 'dsh-essentials-font'
const FONT_PATH = '/fonts/GoogleSansFlex.ttf'
const VERSION_PATH = '/essentials/version'
const BADGE_ID = 'dsh-essentials-version'
/** Let the browser deliver its own online/state events before we inspect. */
const RECONNECT_SETTLE_MS = 150

const CSS = `
@font-face {
  font-family: 'Google Sans Flex';
  src: url('${FONT_PATH}') format('truetype');
  font-weight: 1 1000;
  font-style: normal;
  font-display: swap;
}

:root {
  --dsh-font-family-text-default: 'Google Sans Flex', -apple-system, BlinkMacSystemFont,
    'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei',
    'Helvetica Neue', Helvetica, Arial, sans-serif !important;
  --dsh-font-family-text: 'Google Sans Flex', -apple-system, BlinkMacSystemFont,
    'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei',
    'Helvetica Neue', Helvetica, Arial, sans-serif !important;
}

body {
  font-family: 'Google Sans Flex', -apple-system, BlinkMacSystemFont, 'Segoe UI',
    'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Helvetica Neue',
    Helvetica, Arial, sans-serif !important;
}
`

/** @param {import('@deepseek-ai/cordis').Context} ctx */
function installFont(ctx) {
  ctx.effect(() => {
    if (document.getElementById(STYLE_ID)) return () => {}
    const style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = CSS
    document.head.append(style)
    return () => style.remove()
  })
}

/** @param {import('@deepseek-ai/cordis').Context} ctx */
function installVersionBadge(ctx) {
  ctx.effect(() => {
    const badge = document.createElement('div')
    badge.id = BADGE_ID
    badge.textContent = 'dsh-essentials'
    badge.title = 'dsh-essentials client bundle'
    Object.assign(badge.style, {
      position: 'fixed',
      left: '12px',
      top: '40px',
      zIndex: '2147483000',
      font: '10px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      padding: '2px 6px',
      borderRadius: '6px',
      color: '#fff',
      background: 'rgba(15, 15, 20, 0.55)',
      border: '1px solid rgba(255, 255, 255, 0.18)',
      pointerEvents: 'none',
      opacity: '0.85',
      letterSpacing: '0.02em',
      backdropFilter: 'blur(4px)',
      whiteSpace: 'nowrap',
    })
    ;(document.body ?? document.documentElement).append(badge)

    const controller = new AbortController()
    fetch(VERSION_PATH, { cache: 'no-store', signal: controller.signal })
      .then((response) => response.ok ? response.json() : undefined)
      .then((body) => {
        if (badge.isConnected && typeof body?.version === 'string') {
          badge.textContent = `dsh-essentials ${body.version}`
        }
      })
      .catch(() => {})

    return () => {
      controller.abort()
      badge.remove()
    }
  })
}

/** @param {import('@deepseek-ai/cordis').Context} ctx */
function installFocusReconnect(ctx) {
  const connection = ctx.get?.('connection') ?? ctx.connection
  if (connection === undefined) return
  if (typeof connection.reconnect !== 'function') return
  if (typeof connection.state?.getSnapshot !== 'function') return
  if (typeof connection.state?.subscribe !== 'function') return

  ctx.effect(() => {
    const timers = new Set()
    let resumeUntil = 0
    let forced = false

    const clearTimers = () => {
      for (const timer of timers) clearTimeout(timer)
      timers.clear()
    }

    /**
     * Force at most one reconnect per resume. Android can deliver focus before
     * the socket close event, so a single early check is not enough; delayed
     * checks and the state subscription below catch the later transition.
     */
    const forceIfDown = () => {
      if (forced) return
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return
      if (connection.state.getSnapshot() !== 'disconnected') return
      forced = true
      console.info('[dsh-essentials] focus reconnect')
      connection.reconnect()
    }

    const schedule = (ms) => {
      const timer = setTimeout(() => {
        timers.delete(timer)
        forceIfDown()
      }, ms)
      timers.add(timer)
    }

    const onResume = () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return
      resumeUntil = Date.now() + 15_000
      forced = false
      clearTimers()
      for (const ms of [150, 750, 2_000, 5_000]) schedule(ms)
    }

    const unsubscribe = connection.state.subscribe(() => {
      if (forced || Date.now() > resumeUntil) return
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return
      if (connection.state.getSnapshot() !== 'disconnected') return
      clearTimers()
      schedule(50)
    })

    const events = [
      [window, 'focus', onResume],
      [window, 'pageshow', onResume],
      [window, 'online', onResume],
      [document, 'visibilitychange', onResume],
    ]
    for (const [target, name, listener] of events) target.addEventListener(name, listener)

    return () => {
      unsubscribe()
      clearTimers()
      for (const [target, name, listener] of events) target.removeEventListener(name, listener)
    }
  })
}

window.__ModuleLoader__.load({
  id: 'dsh-essentials',
  factory() {
    return {
      inject: ['connection'],
      apply(ctx) {
        installFont(ctx)
        installVersionBadge(ctx)
        installFocusReconnect(ctx)
      },
    }
  },
})
