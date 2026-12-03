# dsh-pwa-fix

Make an installed DeepSeek Harness web app authenticate after Chrome launches it from the launcher.

## The problem

`dsh web` prints a URL with a one-process `?token=`. Chrome installs a PWA from the manifest's
`start_url`, not from the tab the install started on, so the installed app always opens the bare
origin — no token. That is intentional on DSH's side: tokens rotate with every `dsh web` process.

The durable credential is the signed `HttpOnly; SameSite=Strict` cookie minted by that token URL.
On a launcher cold start, Chromium gives the first navigation an opaque initiator and withholds
`SameSite=Strict` cookies; Chromium keeps that behavior on purpose (crbug 40061152). DSH then returns
its normal 401 text and the installed app never reaches the UI. Reinstalling alone replays the same
broken launch. See the DSH discussion [Android WebAPK cold launch withholds SameSite=Strict session
cookie](https://github.com/deepseek-ai/deepseek-harness/discussions/5362).

## How this plugin fixes it

It serves two things from the Host and changes nothing about authentication:

| Path | Response |
| --- | --- |
| `/manifest.webmanifest` | The installed frontend's manifest with `id` and `scope` set to `./` and `start_url` set to `./launch.html`. Name, icons, and colours are preserved. |
| `/launch.html` | A public page that runs `location.replace(new URL('./', location.href).href)`. |

A cold launch now opens `/launch.html`, which needs no cookie. Its redirect is a same-site top-level
navigation initiated by a same-origin document, so Chromium sends the existing `SameSite=Strict`
cookie and the root renders. The cookie stays `HttpOnly`, authority-bound, HMAC-signed, and Strict;
`/` still answers 401 without a valid cookie. The bootstrap carries no token and reads no query
string.

`start_url`, `scope`, and `id` stay relative to the manifest URL, so a reverse proxy that serves the
GUI under a path prefix keeps the same app identity and resolves the bootstrap inside that prefix.

## Install

Requires DeepSeek Harness with the `web` profile.

```sh
dsh plugin --profile web add "github:nightshadecf/dsh-pwa-fix"
```

Pin a commit or tag for a reproducible install:

```sh
dsh plugin --profile web add "github:nightshadecf/dsh-pwa-fix#<commit-or-tag>"
```

Then:

1. Restart `dsh web`.
2. In the same Chrome profile that will host the app, open the `?token=` URL printed at startup once.
   This is what mints the browser-session cookie; if that profile already has a valid cookie, skip it.
3. Remove the old installed app and install it again from the authenticated tab. Chrome caches an
   installed app's `start_url`, so a fresh install is required once after this plugin takes effect.

The manifest now points at `/launch.html`; later launches authenticate through the cookie.

## Verify

```sh
curl -s http://127.0.0.1:3080/manifest.webmanifest | jq '{id, start_url, scope, display}'
curl -sI http://127.0.0.1:3080/launch.html
```

Expected: `start_url` is `./launch.html`, and `/launch.html` answers `200` without a cookie while `/`
still answers `401` without one.

## Limitations

- The plugin only covers the `web` profile's Host. It does not change DSH authentication, tokens, or
  cookies.
- An installed app keeps its old `start_url` until it is installed again; the plugin cannot migrate
  an existing install.
- The upstream manifest is read at activation from the running CLI's installation. When that probe
  is unavailable (for example a packaged Desktop runtime), a built-in manifest matching the shipped
  Web app is served instead.
- Upstream may eventually change the Web manifest or authentication path. This plugin deliberately
  touches only the two exact routes above, so unrelated DSH changes do not affect it.

## Development

The package has no dependencies. Run the route and manifest tests with:

```sh
npm test
```

## Uninstall

```sh
dsh plugin --profile web remove dsh-pwa-fix
```

Restart `dsh web`; remove and reinstall the Chrome app to point it back at the upstream `start_url`.

## License

MIT
