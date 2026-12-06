/**
 * dsh-essentials — client half.
 *
 * Injects the Google Sans Flex @font-face and makes it the Web UI's text
 * family. The font bytes come from the Host route
 * `/fonts/GoogleSansFlex.ttf`; when the Host cannot find a local font that
 * route is absent and the browser falls back to the rest of the stack.
 *
 * The token override is what the UI actually consumes:
 *   font-family: Inter, var(--dsw-font-family)
 *   --dsw-font-family -> --dsh-font-family-text-default
 * The body rule is deliberate: Inter still wins the first slot when the user
 * happens to have Inter installed, so force the family on the text surface.
 */

const STYLE_ID = 'dsh-essentials-font'
const FONT_PATH = '/fonts/GoogleSansFlex.ttf'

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

window.__ModuleLoader__.load({
  id: 'dsh-essentials',
  factory() {
    return {
      apply(ctx) {
        ctx.effect(() => {
          if (document.getElementById(STYLE_ID)) return () => {}
          const style = document.createElement('style')
          style.id = STYLE_ID
          style.textContent = CSS
          document.head.append(style)
          return () => style.remove()
        })
      },
    }
  },
})
