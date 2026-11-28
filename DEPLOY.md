# Putting Volt Dash on its own subdomain

Volt Dash is a static site: a few files, no server code, no database, no cookies and no requests to other sites
(the font is served from the site itself). Any web host that serves files works.

Suggested address: **`voltdash.retr0plus.se`** (or `dash.retr0plus.se`). The steps below are for the owner's
EU-hosted Apache site, which already serves `forge.retr0plus.se` the same way. Website work is done in the Website
repository's own session; this repository only prepares the files.

## 1. Build the files to upload

```bash
node tools/build-site.js
```

This fills `dist/` with exactly the 16 files the site needs, stamps the offline cache version, and stops if the
page would load anything from another site:

```
index.html  style.css  game.js  sw.js  manifest.webmanifest  .htaccess  robots.txt
fonts/chakra-petch-500.woff2  fonts/chakra-petch-600.woff2  fonts/chakra-petch-700.woff2  fonts/OFL.txt
icons/icon-192.png  icons/icon-512.png  icons/icon-maskable-512.png  icons/apple-touch-icon.png  icons/favicon-32.png
```

Upload the **contents** of `dist/` (including the hidden `.htaccess`) to the subdomain's web root. Nothing else from
this repository belongs on the server (`tools/`, `shots/`, `README.md` stay here).

## 2. On the host

1. **DNS**: add the subdomain (an `A`/`AAAA` record or a `CNAME` to the main site), like `forge`.
2. **Web root**: point the subdomain at its own folder, so the game's `.htaccess` applies only to it.
3. **HTTPS**: issue a certificate (Let's Encrypt) and redirect `http` to `https`. The offline mode and the
   "install to home screen" button need HTTPS.
4. **Headers**: `.htaccess` sets them (needs `mod_headers`; `AllowOverride` must allow `FileInfo` and `Options`).
   Once HTTPS works, uncomment the `Strict-Transport-Security` line.
5. **Updates**: build again and upload. `index.html`, `game.js` and `style.css` are sent with `no-cache` and the
   offline worker fetches them fresh, so players get the new version on their next visit.

## 3. Check it is live and locked down

- Open the site on a phone: the menu shows Run and Trace; "Add to Home Screen" installs it with the spark icon.
- Turn on flight mode and open it again: it still plays.
- `curl -sI https://voltdash.retr0plus.se/ | grep -iE 'content-security|x-frame|nosniff|referrer|permissions'`
  should list all five headers.
- Locally, before uploading: `node tools/site-check.js` serves `dist/` with the same policy and checks that nothing
  is blocked, nothing leaves the site, the font is the site's own and the game works offline.

## 4. Sharing seeds

On the live site, **Copy** on the seed screen copies a link such as `https://voltdash.retr0plus.se/?seed=VD-0A3-K9QZ`.
Opening it shows that seed ready to play. The seed text is reduced to letters and digits before use.

## Prompt for the Website session

> Add Volt Dash as its own subdomain, `voltdash.retr0plus.se`, the same way `forge.retr0plus.se` is hosted. The files
> come from the `Retr0Plus95/Volt-Dash` repository: run `node tools/build-site.js` there and upload the contents of
> `dist/` (16 files, including `.htaccess`) to the subdomain's own web root. It is a static site with no server code,
> cookies or third-party requests. Set up DNS, an HTTPS certificate and an http→https redirect; make sure
> `mod_headers` is on and `.htaccess` is allowed (`AllowOverride FileInfo Options`); after HTTPS works, enable the
> `Strict-Transport-Security` line in its `.htaccess`. Add a link to it from the main site. If the main site's update
> tooling (like `tools/forge-update.mjs` for Maker Forge) should keep it up to date from `main`, add that too.

---

## Security review (v1, before going live)

What the game is: static files that run in the visitor's browser. It stores best scores, progress, found parts and
the sound setting in that browser's `localStorage` and nowhere else. It sends nothing to any server.

**Fixed**
- **Script injection from tampered saved data.** The Trace level list was built from an HTML string that included
  saved best scores, so a crafted value in `localStorage` ran as script (found by `tools/fuzz.js`, which plants
  hostile saves). Every list is now built from elements with plain text, and every saved value goes through a
  validating reader (numbers are clamped; objects and lists are checked field by field).
- **Corrupted saves could break menus** (wrong types for progress, seen intros, the catalogue). Now they fall back
  to defaults.
- **No third-party requests**: the font used to come from Google Fonts, which tells Google about every visitor. It is
  now served from the site.

**In place**
- Content security policy, as a header (`.htaccess`) and in the page: scripts, styles, fonts and images only from the
  site itself; no inline script or style; no forms; the page cannot be framed (`frame-ancestors 'none'`, `X-Frame-Options`).
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, a `Permissions-Policy` that turns off camera,
  microphone, location, payment, USB, Bluetooth and serial, `Cross-Origin-Opener-Policy` and `-Resource-Policy`.
- No `innerHTML`, `eval`, `new Function`, `document.write`, `fetch` or `postMessage` in the game code.
- Typed seeds and `?seed=` links are reduced to `A–Z0–9` (16 characters at most) before use.
- The offline worker only handles same-origin `GET` requests and only caches successful same-origin responses.
- The clipboard is only written when the player presses a Copy button; it is never read.
- No personal data is collected, so there is nothing to protect on a server or to declare beyond "scores are kept
  in your browser".

**Left for the host**: HTTPS and HSTS, keeping Apache updated, and a separate web root so the game's headers do not
affect other sites. A leaderboard, if added later, would bring a server and needs its own review (rate limits, score
validation, privacy).

**How it was tested**: `tools/fuzz.js` (random buttons, taps, holds, keys, window sizes, hostile seeds and saves, on
phone, landscape and desktop sizes), `tools/site-check.js` (the built site under its policy, offline),
`tools/bot-check.js`, `tools/levels-check.js` and `tools/run-check.js` (gameplay), all headless in Chromium.
Not yet tested on a real iPhone or Android phone.
