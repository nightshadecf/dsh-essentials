import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after } from 'node:test'

import { apply, internals } from '../index.js'

/** A path that definitely does not exist, so the Host registers no font route. */
const NO_FONT = join(tmpdir(), 'dsh-essentials-no-such-font.ttf')

/** Mount the plugin against a minimal Cordis-shaped context and collect routes. */
function mount(fontPath = NO_FONT) {
  process.env[internals.FONT_ENV] = fontPath
  const routes = new Map()
  const ctx = {
    effect(run) {
      return run()
    },
    webServer: {
      register(route) {
        routes.set(route.path, route)
        return () => {}
      },
    },
  }
  apply(ctx)
  return routes
}

/** Invoke a route handler with a fake request/response pair. */
function call(handler, method = 'GET') {
  const state = { status: 0, headers: {}, body: undefined }
  handler({ method }, {
    writeHead(status, headers) {
      state.status = status
      state.headers = headers
    },
    end(body) {
      state.body = body
    },
  })
  return state
}

after(() => {
  delete process.env[internals.FONT_ENV]
})

test('registers exact manifest and launch routes', () => {
  const routes = mount()
  assert.deepEqual([...routes.keys()].sort(), ['/essentials/version', '/launch.html', '/manifest.webmanifest'])
  assert.equal(routes.get('/manifest.webmanifest').kind, 'exact')
  assert.equal(routes.get('/launch.html').kind, 'exact')
})

test('serves the plugin version for the client badge', () => {
  const response = call(mount().get(internals.VERSION_PATH).handler)
  assert.equal(response.status, 200)
  assert.match(response.headers['content-type'], /^application\/json/)
  const body = JSON.parse(response.body.toString('utf8'))
  assert.equal(body.name, 'dsh-essentials')
  assert.equal(body.version, internals.VERSION)
})

test('manifest points at the bootstrap and keeps install metadata', () => {
  const response = call(mount().get('/manifest.webmanifest').handler)
  assert.equal(response.status, 200)
  assert.match(response.headers['content-type'], /^application\/manifest\+json/)
  assert.equal(response.headers['cache-control'], 'no-cache')
  const manifest = JSON.parse(response.body.toString('utf8'))
  assert.equal(manifest.start_url, './launch.html')
  assert.equal(manifest.id, './')
  assert.equal(manifest.scope, './')
  assert.equal(manifest.display, 'standalone')
  assert.ok(manifest.name)
  assert.equal(manifest.icons.length, 3)
})

test('only GET and HEAD are answered', () => {
  const handler = mount().get('/manifest.webmanifest').handler
  const head = call(handler, 'HEAD')
  assert.equal(head.status, 200)
  assert.equal(head.body, undefined)
  const post = call(handler, 'POST')
  assert.equal(post.status, 405)
  assert.equal(post.headers.allow, 'GET, HEAD')
  assert.equal(call(mount().get('/launch.html').handler, 'PUT').status, 405)
})

test('launch page redirects same-origin and reads no token', () => {
  const response = call(mount().get('/launch.html').handler)
  assert.equal(response.status, 200)
  assert.match(response.headers['content-type'], /^text\/html/)
  const html = response.body.toString('utf8')
  assert.match(html, /location\.replace\(new URL\('\.\/', location\.href\)\.href\)/)
  assert.doesNotMatch(html, /location\.search|URLSearchParams|document\.cookie/)
})

test('serves the local Google Sans Flex when configured', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-essentials-font-'))
  const font = join(directory, 'GoogleSansFlex.ttf')
  const bytes = Buffer.from([0x00, 0x01, 0x00, 0x00, 0xde, 0xad, 0xbe, 0xef])
  writeFileSync(font, bytes)
  try {
    const routes = mount(font)
    const route = routes.get(internals.FONT_PATH)
    assert.ok(route, 'font route is registered')
    assert.equal(route.kind, 'exact')

    const response = call(route.handler)
    assert.equal(response.status, 200)
    assert.match(response.headers['content-type'], /^font\/ttf/)
    assert.equal(response.headers['cache-control'], 'public, max-age=86400')
    assert.equal(response.headers['content-length'], String(bytes.length))
    assert.deepEqual(response.body, bytes)

    assert.equal(call(route.handler, 'HEAD').body, undefined)
    assert.equal(call(route.handler, 'POST').status, 405)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('finds the bundled OFL font when no override is set', () => {
  delete process.env[internals.FONT_ENV]
  assert.equal(internals.findFontPath(), internals.BUNDLED_FONT)
  assert.ok(existsSync(internals.BUNDLED_FONT))
})

test('buildManifest overrides entry points and keeps upstream metadata', () => {
  const manifest = internals.buildManifest({
    name: 'Custom App',
    short_name: 'CA',
    display: 'fullscreen',
    theme_color: '#000000',
    icons: [{ src: 'x.png', sizes: '192x192', type: 'image/png' }],
    start_url: '/somewhere',
    scope: '/old',
    id: '/old-id',
  })
  assert.equal(manifest.name, 'Custom App')
  assert.equal(manifest.short_name, 'CA')
  assert.equal(manifest.display, 'fullscreen')
  assert.equal(manifest.theme_color, '#000000')
  assert.equal(manifest.start_url, './launch.html')
  assert.equal(manifest.scope, './')
  assert.equal(manifest.id, './')
  assert.deepEqual(manifest.icons, [{ src: 'x.png', sizes: '192x192', type: 'image/png' }])
})

test('buildManifest falls back to the shipped Web metadata', () => {
  const manifest = internals.buildManifest(undefined)
  assert.equal(manifest.name, 'DeepSeek Harness')
  assert.equal(manifest.start_url, './launch.html')
  assert.equal(manifest.icons.length, 3)
})
