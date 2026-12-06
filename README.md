# dsh-essentials

Three small Web-profile essentials for DeepSeek Harness:

1. **PWA launcher auth** — an installed Web app opens through a public
   same-origin bootstrap so Chromium sends the existing Strict session cookie.
2. **Google Sans Flex text font** — serves a locally installed font and makes it
   the Web UI's text family, with a real variable-weight range.
3. **Focus reconnect** — when a frozen tab/PWA is brought back, a disconnected
   gateway is reconnected immediately instead of waiting for the backoff timer.
4. **Version label** — the loaded client version next to the Harness mark, plus
   `GET /essentials/version` for scripting and diagnostics.

Nothing here changes DSH authentication, tokens, cookies, or the profile's
session data.

## PWA launcher auth

`dsh web` prints a URL with a one-process `?token=`. Chrome installs a PWA from
the manifest's `start_url`, not from the tab the install started on, so the
installed app always opens the bare origin — no token. The durable credential is
the signed `HttpOnly; SameSite=Strict` cookie minted by that token URL. On a
launcher cold start Chromium withholds Strict cookies from the opaque-initiator
navigation, and the app gets DSH's normal 401 text.

The Host side serves:

| Path | Response |
| --- | --- |
| `/manifest.webmanifest` | The installed frontend's manifest with `id` and `scope` set to `./` and `start_url` set to `./launch.html`. Name, icons, and colours are preserved. |
| `/launch.html` | A public page that runs `location.replace(new URL('./', location.href).href)`. |

The redirect is a same-site top-level navigation initiated by a same-origin
document, so Chromium sends the existing Strict cookie. The cookie stays
`HttpOnly`, authority-bound, HMAC-signed, and Strict; `/` still answers 401
without a valid cookie. The bootstrap carries no token and reads no query
string.

`start_url`, `scope`, and `id` stay relative to the manifest URL, so a reverse
proxy that serves the GUI under a path prefix keeps the same app identity and
resolves the bootstrap inside that prefix.

## Google Sans Flex text font

The Host serves the font at:

```
GET /fonts/GoogleSansFlex.ttf
```

and the client module injects:

- `@font-face { font-family: 'Google Sans Flex'; font-weight: 1 1000; ... }`
- the DSH text tokens (`--dsh-font-family-text` and
  `--dsh-font-family-text-default`), which feed
  `font-family: Inter, var(--dsw-font-family)` in the Web UI;
- a forced `body` family, because otherwise a client machine with Inter
  installed would still pick Inter from the first CSS slot.

### Font

The official **Google Sans Flex** variable font is bundled at
`fonts/GoogleSansFlex.ttf` and licensed under the **SIL Open Font License 1.1**
(see `fonts/OFL.txt` and `fonts/TRADEMARKS.md`). It comes from the
[google/fonts](https://github.com/google/fonts/tree/main/ofl/googlesansflex)
release; no proprietary Product Sans is used.

The Host resolves the font in this order:

1. `$DSH_ESSENTIALS_FONT` — exact path, and exclusive when set (a typo makes the
   route disappear rather than serving an unrelated file);
2. the bundled `fonts/GoogleSansFlex.ttf`;
3. `/usr/share/fonts/GoogleSansFlex/GoogleSansFlex.ttf`
4. `/usr/share/fonts/TTF/GoogleSansFlex.ttf`
5. `~/.local/share/fonts/GoogleSansFlex.ttf`
6. `~/.fonts/GoogleSansFlex.ttf`

The route is registered when the plugin activates. With the bundled font no
extra setup is required; restart `dsh web` after an upgrade that changes it.
Variable `wght` axes work best; a static TTF also loads, but gets a single
weight.

OFL notes: the font may be bundled, embedded, and redistributed with this
software. The file itself remains under OFL 1.1, and any derivative must not use
Google's reserved font names (see `fonts/TRADEMARKS.md`).

## Focus reconnect

Android and Chrome freeze a backgrounded tab or an installed PWA: the gateway
socket dies and JS timers (including DSH's backoff timer) stop until the page is
unfrozen. The client half listens for:

- `window.focus`
- `document.visibilitychange` (visible only)
- `window.pageshow` (bfcache restore)
- `window.online`

The client checks at 150 ms, 750 ms, 2 s and 5 s after resume, and also
subscribes to `ctx.connection.state` for 15 s: if the state becomes
`disconnected` after focus (Android often delivers the socket close later than
the focus event), it calls `ctx.connection.reconnect()`. At most one forced
retry is made per resume; it is a no-op while `connected` or `connecting`, so a
running turn is never interrupted and DSH's own backoff still owns failures
after that.

## Version badge

A small, pointer-transparent label is anchored to the bottom-right of the
Harness icon (found via its hashed `brandMark` class); if the sidebar is hidden
it falls back to the top-left, so the loaded version is always visible. The text is embedded in the client bundle
(`BUNDLE_VERSION`, kept in sync with `package.json`), so it reflects the bundle
the page actually loaded — if it is missing or old, the page is still on a
cached boot graph.

The Host also exposes:

```
GET /essentials/version  ->  {"name":"dsh-essentials","version":"1.0.0"}
```

That reports the Host module's version and naturally catches up after `dsh web`
is restarted; the visible label does not depend on it.

## Install

Requires DeepSeek Harness with the `web` profile.

```sh
dsh plugin --profile web add "github:nightshadecf/dsh-essentials"
```

Pin a commit or tag for reproducibility:

```sh
dsh plugin --profile web add "github:nightshadecf/dsh-essentials#<commit-or-tag>"
```

Then restart `dsh web` and refresh the tab. For the PWA part specifically:

1. In the same Chrome profile that will host the app, open the `?token=` URL
   printed at startup once (this mints the browser-session cookie).
2. Remove the old installed app and install it again from the authenticated tab.
   Chrome caches an installed app's `start_url`, so a fresh install is required
   once after this plugin takes effect.

## Verify

```sh
curl -s http://127.0.0.1:3080/manifest.webmanifest | jq '{id, start_url, scope, display}'
curl -sI http://127.0.0.1:3080/launch.html
curl -sI http://127.0.0.1:3080/fonts/GoogleSansFlex.ttf
```

Expected: `start_url` is `./launch.html`; `/launch.html` answers 200; the font
path answers 200 with `content-type: font/ttf`. In DevTools → Elements, the
`body` computed `font-family` starts with `Google Sans Flex`.

## Migrating from `dsh-pwa-fix`

The repository was renamed. GitHub redirects the old URL, but the package and
plugin name changed, so reinstall with the new spec:

```sh
dsh plugin --profile web remove dsh-pwa-fix
dsh plugin --profile web add "github:nightshadecf/dsh-essentials"
```

## Limitations

- Web profile Host only; no changes to DSH authentication, tokens, or cookies.
- An installed PWA keeps its old `start_url` until reinstalled.
- The upstream manifest is read at activation from the running CLI's
  installation; if that probe is unavailable, a built-in manifest is served.
- The font route lives at the origin root (`/fonts/...`). A reverse proxy that
  serves the GUI under a path prefix needs a matching prefix/proxy rule.
- Upstream may change its Web manifest, auth path, or theme tokens; the plugin
  only touches the routes above and the two font tokens.

## Development

No runtime dependencies. Run the route/font tests with:

```sh
npm test
```

The client module is a plain `__ModuleLoader__` bundle; no React or CDN is
required. After changing `client.js`, rebuild the web artifacts or run the
client dev watcher so the browser picks it up.

## Uninstall

```sh
dsh plugin --profile web remove dsh-essentials
```

Restart `dsh web`; remove and reinstall the Chrome app to point it back at the
upstream `start_url`.

## License

MIT for the plugin code. The bundled Google Sans Flex font is licensed under the
SIL Open Font License 1.1 — see `fonts/OFL.txt` and `fonts/TRADEMARKS.md`.
