/**
 * dsh-pwa-fix — give the installed DeepSeek Harness Web app a launcher-safe
 * start URL.
 *
 * Chromium installs a PWA from the manifest's `start_url`, not from the page
 * the user installed it on, so a per-process `?token=` in the tab URL is never
 * part of the installed app. The launcher's cold-start navigation also carries
 * an opaque initiator, so the Harness browser-session cookie (HttpOnly;
 * SameSite=Strict) is withheld from that first root request and the app shows
 * the normal 401 text.
 *
 * This plugin keeps the authentication model untouched. It serves a manifest
 * whose `start_url` is a public bootstrap page, and that page navigates back to
 * the root from a same-origin document. The redirect is a same-site top-level
 * navigation, so Chromium sends the Strict cookie; no cookie attribute, token,
 * or auth route changes.
 *
 * @module dsh-pwa-fix
 */

import { readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'

/** Manifest path served by the upstream frontend and intercepted here. */
const MANIFEST_PATH = '/manifest.webmanifest'
/** Public bootstrap page used as the installed app's start URL. */
const LAUNCH_PATH = '/launch.html'
/** Upstream manifest read at activation to keep name, icons, and colours in sync. */
const MANIFEST_SPEC = '@deepseek-ai/dsh-web-frontend/dist/manifest.webmanifest'

/**
 * Used when the installed DSH does not expose the frontend package to this
 * plugin's module resolution (for example a Desktop bundle). Mirrors the
 * shipped Web manifest; only metadata needed for a valid install is kept.
 */
const FALLBACK_MANIFEST = {
  name: 'DeepSeek Harness',
  short_name: 'DSH',
  display: 'standalone',
  background_color: '#ffffff',
  theme_color: '#ffffff',
  icons: [
    { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}

/**
 * The bootstrap document. It is intentionally public and inert: it carries no
 * state, reads no query string, and only replaces itself with the application
 * root. `location.replace` keeps a single history entry, so Back does not
 * bounce through the bootstrap.
 */
const LAUNCH_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>DeepSeek Harness</title>
    <script>
      // A launcher cold start cannot carry the per-process ?token= in start_url.
      // This page needs no cookie; the same-origin navigation below makes
      // Chromium attach the HttpOnly SameSite=Strict session cookie, which the
      // opaque-initiator root request would otherwise omit.
      location.replace(new URL('./', location.href).href)
    </script>
    <style>
      html, body { margin: 0; height: 100%; background: #ffffff; }
      @media (prefers-color-scheme: dark) { html, body { background: #151517; } }
    </style>
  </head>
  <body></body>
</html>
`

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Read the upstream Web manifest if this installation exposes it.
 *
 * The plugin normally lives in a profile whose `node_modules` does not contain
 * the DSH packages, so a plain resolution from `import.meta.url` misses. The
 * running CLI's own entry point is the reliable anchor: `process.argv[1]` is
 * the global `dsh` bin (possibly a symlink), and resolving from its real path
 * finds the frontend package the CLI itself uses.
 *
 * @returns {Record<string, unknown> | undefined} parsed manifest, if readable
 */
function readManifest() {
  const candidates = [import.meta.url]
  if (typeof process.argv[1] === 'string' && process.argv[1] !== '') {
    try {
      candidates.push(realpathSync(process.argv[1]))
    } catch {
      // A virtual or removed argv entry is not fatal; fall back to the static manifest.
    }
  }
  for (const candidate of candidates) {
    try {
      const require = createRequire(candidate)
      const parsed = JSON.parse(readFileSync(require.resolve(MANIFEST_SPEC), 'utf8'))
      if (isRecord(parsed)) return parsed
    } catch {
      // Try the next anchor, then the fallback.
    }
  }
  return undefined
}

/**
 * Merge upstream manifest metadata with the launcher-safe entry points.
 *
 * `id` and `start_url` are relative to the manifest URL, so a reverse proxy
 * that serves the GUI under a path prefix keeps the same app identity and
 * resolves the bootstrap inside that prefix.
 *
 * @param {unknown} [base] upstream manifest, usually {@link readManifest}'s result
 * @returns {Record<string, unknown>} manifest to serve
 */
function buildManifest(base = readManifest()) {
  const source = isRecord(base) ? base : FALLBACK_MANIFEST
  const icons = Array.isArray(source.icons) && source.icons.length > 0
    ? source.icons
    : FALLBACK_MANIFEST.icons
  return {
    ...source,
    id: './',
    name: typeof source.name === 'string' ? source.name : FALLBACK_MANIFEST.name,
    short_name: typeof source.short_name === 'string'
      ? source.short_name
      : FALLBACK_MANIFEST.short_name,
    display: typeof source.display === 'string' ? source.display : FALLBACK_MANIFEST.display,
    start_url: './launch.html',
    scope: './',
    icons,
  }
}

/**
 * Build a small GET/HEAD responder for a fixed body.
 * @param {string} contentType response content type
 * @param {Buffer} body bytes returned for GET
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void} route handler
 */
function httpHandler(contentType, body) {
  return (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, {
        allow: 'GET, HEAD',
        'cache-control': 'no-store',
        'content-type': 'text/plain; charset=utf-8',
      })
      res.end('method not allowed\n')
      return
    }
    res.writeHead(200, {
      'cache-control': 'no-cache',
      'content-length': String(body.byteLength),
      'content-type': contentType,
      'x-content-type-options': 'nosniff',
    })
    res.end(req.method === 'HEAD' ? undefined : body)
  }
}

/** Stable Cordis plugin name. */
export const name = 'dsh-pwa-fix'

/** WebServer owns both routes. */
export const inject = ['webServer']

/**
 * Mount the launcher-safe manifest and its public bootstrap page.
 * @param {import('@deepseek-ai/cordis').Context} ctx Host context carrying `webServer`
 */
export function apply(ctx) {
  const manifestBody = Buffer.from(`${JSON.stringify(buildManifest(), null, 2)}\n`, 'utf8')
  const launchBody = Buffer.from(LAUNCH_HTML, 'utf8')
  ctx.effect(
    () => ctx.webServer.register({
      kind: 'exact',
      path: MANIFEST_PATH,
      handler: httpHandler('application/manifest+json; charset=utf-8', manifestBody),
    }),
    'dsh-pwa-fix: tokenless PWA start URL',
  )
  ctx.effect(
    () => ctx.webServer.register({
      kind: 'exact',
      path: LAUNCH_PATH,
      handler: httpHandler('text/html; charset=utf-8', launchBody),
    }),
    'dsh-pwa-fix: public launch bootstrap',
  )
}

/** Internals exposed for package tests; not part of the plugin contract. */
export const internals = {
  FALLBACK_MANIFEST,
  LAUNCH_HTML,
  LAUNCH_PATH,
  MANIFEST_PATH,
  buildManifest,
  readManifest,
}
