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
function installFocusReconnect(ctx) {
  const connection = ctx.get?.('connection') ?? ctx.connection
  if (connection === undefined) return
  if (typeof connection.reconnect !== 'function') return
  if (typeof connection.state?.getSnapshot !== 'function') return

  ctx.effect(() => {
    let timer

    const check = () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return
      clearTimeout(timer)
      timer = setTimeout(() => {
        /* Only a dead gateway is repaired. `connecting` already has its own
         * retry, and `connected` must never be reset under a running turn. */
        if (connection.state.getSnapshot() === 'disconnected') connection.reconnect()
      }, RECONNECT_SETTLE_MS)
    }

    const events = [
      [window, 'focus', check],
      [window, 'pageshow', check],
      [window, 'online', check],
      [document, 'visibilitychange', check],
    ]
    for (const [target, name, listener] of events) target.addEventListener(name, listener)
    return () => {
      clearTimeout(timer)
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
        installFocusReconnect(ctx)
      },
    }
  },
})
