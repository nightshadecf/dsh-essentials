import assert from 'node:assert/strict'
import test from 'node:test'

import { apply, internals } from '../index.js'

/** Mount the plugin against a minimal Cordis-shaped context and collect routes. */
function mount() {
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

test('registers exact manifest and launch routes', () => {
  const routes = mount()
  assert.deepEqual([...routes.keys()].sort(), ['/launch.html', '/manifest.webmanifest'])
  assert.equal(routes.get('/manifest.webmanifest').kind, 'exact')
  assert.equal(routes.get('/launch.html').kind, 'exact')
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
