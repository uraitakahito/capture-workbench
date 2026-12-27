---
title: How the server works
description: Where the server sends each request, sign-in, requests relayed to capture-ledger, headers, WACZ operations and errors.
---

This page explains where the server sends each request, what it passes on and what it refuses, and
why. The parameters and responses of each operation are in the [API reference](/api-reference/),
which is generated from the API definitions.

The server handles health checks and sign-in and sign-out, forwards WACZ operations to the daemon,
and relays `/api/` requests to capture-ledger. The UI runs in the browser (`public/`).

| Request | Answered by |
| --- | --- |
| [`GET /healthz`](/api-reference/#operation/GetWorkbenchHealth) | the server itself (liveness, and the settings the workbench needs) |
| [`GET /login`](/api-reference/#operation/Login), [`GET /callback`](/api-reference/#operation/LoginCallback), [`GET /logout`](/api-reference/#operation/Logout) | the server itself (signing in on the IdP, and signing out) |
| `GET` on `/api/*` | the ledger ([passed through](#api--passed-through-to-the-ledger)) |
| `POST` on `/api/*` | the ledger, for a fixed set of operations only ([conditions](#conditions-for-forwarding-post-requests)) |
| `/wacz/:id/…` | signed by the ledger, then answered by the daemon |
| `GET` a view's path (`/crawls`, `/crawls/<id>`, `/trace/…`, `/archive/…`, … — the first word is one of `SCREENS` in `public/paths.js`) | `public/index.html`, which opens the view from the path (when the sign-in is configured and there is no session, a redirect to `/login?back=<path>`) |
| anything else | the files in `public/` |

The routing is in `src/server.mjs`; parsing and rewriting the `/wacz/` routes is in
`src/wacz.mjs`.

Every route refuses with a 403 unless the request's `Host` is `127.0.0.1:<port>` or
`localhost:<port>`. That stops a page from another site from reading the workbench as if it were
its own origin, by pointing its domain name at 127.0.0.1 (DNS rebinding).

## /healthz

Returns liveness and the settings the workbench needs.

See the [response fields](/api-reference/#operation/GetWorkbenchHealth).

The workbench reads it when it opens, to learn who is signed in and where the deep links go.
`signedIn` comes from the access token's `username` and `cognito:groups`, read without checking the
signature (the ledger is the one that checks it). It is `null` without a session.
`writeLimit` is the largest body, in bytes, the route that writes accepts; the new crawl view stops
before sending a bigger one.
It does not live under `/api/`: that is where the ledger is passed through, and mixing this
server's answers in would make it unclear who answered.

## /login, /callback, /logout — signing in

You sign in on the IdP (identity provider; locally
[Floci](https://github.com/floci-io/floci), the compose service `idp` of capture-ledger). The flow is
authorization code with PKCE (Proof Key for Code Exchange). The code is in `src/auth.mjs`.

- `GET /login` reads the IdP's discovery (`<WORKBENCH_OIDC_ISSUER>/.well-known/openid-configuration`)
  once, remembers a fresh `state` and PKCE verifier, and redirects to the IdP's sign-in page. With
  `?back=<path>` it also remembers, with the `state`, the view to return to after signing in (only a
  view's path such as `/crawls/<id>`, up to 2,000 characters; anything else returns to `/`). Without
  `WORKBENCH_OIDC_ISSUER` and `WORKBENCH_OIDC_CLIENT_ID` it answers a 503 that names them.
- `GET /callback` is where the IdP sends you back. **It checks the `state`**, and each one works
  once: a callback another page made, one that took too long, or a second use is a 400. It turns the
  code into tokens at the IdP's token endpoint, keeps them in a session in memory (and, in dev with `WORKBENCH_SESSION_FILE`, in the file), sets the cookie
  `workbench_session` (HttpOnly, SameSite=Lax) and redirects to the remembered view (`/` without one).
- `GET /logout` drops the session and the cookie, then redirects to **the IdP's logout endpoint**
  (`…/logout?client_id=…&logout_uri=http://127.0.0.1:<WORKBENCH_PORT>/login`). The IdP drops its own
  sign-in (the browser's cookie) and sends you back to `/login`, so you land on the sign-in form and
  can sign in as another user. Dropping only the workbench's session leaves the IdP's sign-in in
  place, and you come straight back as the same user without a form. The IdP's
  logout endpoint is not in the discovery, so it is derived from the authorization endpoint
  (`…/oauth2/authorize`, the Cognito shape). Without a sign-in configuration, when the discovery
  cannot be reached, or when the shape differs, it redirects to `/` as before and writes the reason
  to standard error. Signing out of the IdP does not revoke the tokens already issued (they stay
  valid until they expire; the workbench drops them from memory, and from the file if there is one, and never gave them to the browser).
- Without a session (when the sign-in is configured), a view's path redirects to `/login?back=<that
  path>`, and `/` answers a small page that turns an old `/#…` address into a path and goes to
  `/login?back=…` (the server cannot see the part after `#`).

The callback is `http://127.0.0.1:<WORKBENCH_PORT>/callback` and the sign-out URL is
`http://127.0.0.1:<WORKBENCH_PORT>/login`; both must match what the IdP's app client has registered
exactly (even an added query is refused). Locally, capture-ledger's `pnpm run idp:bootstrap`
registers them on Floci (`dev:up` runs it every time). **When the IdP is Amazon Cognito, register
`http://127.0.0.1:<WORKBENCH_PORT>/login` as an allowed sign-out URL of the app client.** Without it,
**Sign out** stops at the IdP with `logout_uri is not registered for this client` (400) — if you see
that locally, run `pnpm run idp:bootstrap` in capture-ledger again (it does not recreate the pool,
and you stay signed in).

These routes are GET, because the way back from the IdP is a GET redirect, so
the checks of the routes that write (`Origin`, JSON) do not apply; the `state` and PKCE refuse a way
back that another page made. **`/logout` is not protected**: it stays a GET link, so another page
that sends the browser to `/logout` signs you out (the only harm is signing in again; nothing more
can be read or written).

## /api/* — passed through to the ledger

The ledger does not return CORS (Cross-Origin Resource Sharing, which lets pages from another
origin call it) headers (`OPTIONS /api/archives` is a 404). Since the browser
cannot call it directly, the server relays it to make it same-origin.

- The path and query go through unchanged, as a GET. Any other method is a 405 (the routes that
  write are the `POST` routes forwarded under [the conditions below](#conditions-for-forwarding-post-requests)).
- **A target of the wrong shape is refused with a 400 and not sent to the ledger** (CAPTURE-610;
  `isReadTarget` in `src/lib.mjs`). The path (before the `?`) passes only as `/api/` followed by
  segments of letters, digits, `-`, `_`, `.` and `~`; an empty segment (`//` or a trailing `/`), `.`,
  `..` and `%` do not pass. The query takes printable ASCII only (no `#` or `\`), and the whole
  target is at most 8 KiB. fetch folds the `..` of a URL (it reads `%2e` as `.` and `\` as `/`), so
  without this `/api/crawls/../../healthz` would reach the ledger's `/healthz` with the token attached.
  The shape is the same as capture-deck's relay (`is_read_target`). A target the page builds can
  be refused too: when an id taken from the address is outside ASCII (`/capture-scripts/%E6%97%A5…`),
  the page sends it with `%`, gets the 400, and shows "The read target has the wrong shape". The
  rule check on the new-crawl screen (which puts every seed and rule in the query) is not sent past
  8 KiB; the line under the table says, in red, how long it is and what the limit is (CAPTURE-611;
  the page and the server both read `MAX_READ_TARGET` in `public/paths.js`).
- **The language of the request is passed on, and nothing else from the browser is.** When the
  request's `Accept-Language` is exactly `ja` or `en` — what the page sends, the language the
  screen is in — it goes to the ledger. A ledger that looks at the language (capture-ledger v0.119.0 or later) returns the sentences it writes
  itself (a crawl's `error` when no page was captured) in that language; an earlier ledger does
  not read the header and returns the stored text. The value a browser adds by itself
  (`ja,en-US;q=0.9`) is not passed on: it is the browser's setting, not the screen's language. The
  ledger that looks at the language answers a request without one in English. The `POST` routes
  below pass it on too.
- Your session's access token is attached as `Authorization: Bearer`. Without a session it
  answers 401 `{"error":"not signed in","params":{},"login":"/login"}`, and the page goes to `/login`.
- **On a 401 from the ledger it gets a new token with the refresh token and retries once.** It does
  not track the token's lifetime: when the IdP's pool is made again its keys change, so a clock
  that says "still valid" cannot be trusted. A 401 says both "expired" and "the keys changed" in
  the same way. If the refresh token gets nothing, the session is dropped and the answer is a 401
  (`sign-in expired`, which the page words as `The sign-in has expired`) that sends you to sign in again.
- The ledger's status, `content-type` and body are returned as they are. The body is read as
  text.
- **There are two exceptions: the stage screenshot, [`GET /api/archives/:id/screenshots/:stage`](/api-reference/#operation/GetScreenshot), and the
  download of a crawl's replay bundle packed into one WACZ, [`GET /api/crawls/:id/replay-bundle/wacz`](/api-reference/#operation/GetReplayBundleWacz) (with no query but the version `rev`).** The one WACZ
  can run to gigabytes, so it is streamed through; if the ledger cuts off part-way, the relayed answer is broken rather
  than closed (the receiver does not take something shorter than `content-length` for a finished file). HEAD passes too.
  The screenshot's
  answer is WebP bytes, so it is not read as text: the status, the headers (the allowlist in
  [Headers that pass](#headers-that-pass)) and the bytes of the body stream through as they are.
  Read as text, the bytes that are not valid UTF-8 would be replaced and the picture broken. The
  shape is `isScreenshotRoute` in `src/lib.mjs`: a 36-character id of hex digits and hyphens, and
  only the stages `after-load` and `after-capture-scripts` (capture-ledger v0.120.0 or later, which answers with
  these names for older captures too), with no query, nothing after it and no `%`
  (anything else passes through as text, like the rest, when the target has the right shape). The **Look** (見た目) of the archives
  list and of the pages table ([Screens](/screens/)) loads it with an `<img>`.

The UI (`public/app.js`) chooses what to read. The server has no allowlist for GET requests
(it only checks the shape of the target, above).

## Conditions for forwarding POST requests

- Only the POST operations under `/api/` in the [API reference](/api-reference/) are forwarded. `isWriteRoute` in `src/lib.mjs` matches the entire URL. Extra path segments, query strings, percent escapes and dots are rejected. Other POST requests under `/api/` return 405.
- The `Origin` must match the workbench origin. Send JSON up to 1 MiB, using `{}` for operations with no arguments. [`POST /api/capture-scripts/check`](/api-reference/#operation/CheckScript), which asks what an inline script declares, writes nothing but follows the same rules because the source travels in the body.
- Crawl and schedule IDs accept lowercase hexadecimal digits and hyphens. Script names accept lowercase letters, digits and hyphens. A summary requires a lowercase UUID. Revocation requires 1–18 digits with no leading zero.
- The session token, retry on 401 and language handling work as for GET. The workbench forwards the body unchanged for capture-ledger to validate.
- Only `POST /api/crawls` forwards the `Idempotency-Key` header. The UI reuses the key for the same body after a network failure or 5xx. It generates a fresh key after editing the body or receiving a 202 or 4xx.

## /wacz/:id/… — routes into a WACZ

These routes validate a WACZ (the archive format that packs captured pages into one ZIP) and
read inside it. The WARC files in it (which record the captured requests and responses in order)
and its indexes are read one window at a time.

| The workbench calls | Sent to the daemon | Returns |
| --- | --- | --- |
| [`POST /wacz/:id/validate?locale=&profile=`](/api-reference/#operation/ValidateWacz) | `POST /validate` | the validation report, in the page's language, under the profile (`spec` or `browserhive`; the daemon's default `spec` when not sent) |
| [`GET /wacz/:id/lines?path=&from=&count=`](/api-reference/#operation/ListWaczLines) | `POST /lines` | a window of lines |
| [`GET /wacz/:id/line?path=&n=`](/api-reference/#operation/GetWaczLine) | `POST /line` | one whole line, and its fields |
| [`GET /wacz/:id/records?path=&from=&count=`](/api-reference/#operation/ListWaczRecords) | `POST /records` | the records, walking the WARC from the start |
| [`GET /wacz/:id/record?path=&offset=&length=`](/api-reference/#operation/GetWaczRecord) | `POST /record` | one record (WARC headers, HTTP, body) |
| [`GET /wacz/:id/record/body?path=&offset=&length=`](/api-reference/#operation/GetWaczRecordBody) | `POST /record/body` | the image itself; raster only, with `nosniff` and `sandbox`, 415 otherwise |

This table is checked against `OPS` in `src/wacz.mjs` (`npm run site:check`). To add a route,
change `OPS`, `paramsFor` and this table.

- **Every route takes the same two steps.** Get a signature from the ledger's
  `POST /api/archives/:id/url`, then hand that URL to the daemon (why in that order is in
  [WACZ validation and contents](/wacz/)).
- **`:id` is read only in the shape of a UUID** (8-4-4-4-12, lowercase hex; CAPTURE-611;
  `parseWaczRoute` in `src/wacz.mjs`, the same shape as capture-deck). Any other shape goes to neither
  the ledger nor the daemon, and gets a 404 `{"error":"not found"}`, as in capture-deck. Decoding the id from `%` and putting it in the signature request would turn `%2e%2e`
  into `..`, which fetch folds, reaching another of the ledger's endpoints. The id the page passes
  is always one the ledger answered with.
- **The workbench calls GET; the daemon gets POST.** `<img src>` is a GET too, so the image itself
  can be fetched with a GET. Only validation is a POST from the workbench as well (it runs only when
  you press it).
- The body sent to the daemon is `{ "source": { "kind": "uri", "uri": "<signed URL>" }, …arguments }`.
  Validation accepts `profile` and `locale`. The locale is `ja` or `en`, the language of the page (`ja` when the
  query has none). Any other value is a 400; it is not quietly turned into another language.

## Headers that pass

Which headers of the upstream answer (the ledger's or the daemon's) pass through is an
allowlist, `PASS_HEADERS` in `src/lib.mjs` (`content-type`, `content-length`,
`x-content-type-options`, `content-security-policy`, `cache-control`, `content-disposition`). The daemon's `date` and
`connection` are not mixed into the workbench's response. The image itself (`/wacz/:id/record/body`)
passes as bytes, together with the marks the daemon put on it (`nosniff`, `sandbox`, `no-store`).
A stage screenshot (`GET /api/archives/:id/screenshots/:stage`) also passes as bytes, with the marks
the ledger put on it (`nosniff`, `sandbox`, `private, max-age=300, immutable`). The download of one WACZ
(`GET /api/crawls/:id/replay-bundle/wacz`) passes as bytes too, with its file name
(`content-disposition`). From the other `/api/*` answers only `content-type` passes.

## What failures look like

A failure says what is missing. "You may not see it" and "it is not running" are never mixed.

**A JSON failure of the workbench's own server is a phrase and its values, not a sentence:**
`{"error":"<phrase>","params":{…}}`. The phrases are `ERROR_PHRASES` in `src/lib.mjs`. The page
turns a phrase into a sentence in its own language with its dictionary (the key
`workbench.error.<phrase>`, see [Development](/development/#the-text-on-the-screen)), so the
sentence that says how to fix it is in the dictionary too. A refusal the ledger wrote itself is
passed on with the ledger's body, and the page reads it with the same dictionary (the keys
`ledger.error.<phrase>` and `ledger.hint.<key>`); a phrase or a reason the dictionary does not
have is shown as it arrived. A crawl's `error` is not read with the dictionary: a ledger that
looks at the language returns it in the language the request asked for (above). An answer that the browser shows
without the page (`/login`, `/callback`, and the 405 text) cannot choose a language, so it is
written in English and Japanese side by side, separated by ` / ` or on two lines.

| Status | When | Body |
| --- | --- | --- |
| 400 | an argument of a `/wacz/` route is missing or not a number, or the `locale` or `profile` of a validation is not one the page has; the ledger is not asked | `{"error":"parameter required","params":{"name":"from"}}`, `{"error":"unknown locale","params":{"locale":"fr"}}`, `{"error":"unknown profile","params":{"profile":"lenient"}}` |
| 400 | a read target under `/api/*` of the wrong shape (with `..`, `.`, `%` or an empty segment, and so on; [above](#api--passed-through-to-the-ledger)); the ledger is not asked | `{"error":"bad path"}` (the same as capture-deck) |
| 400 | `/callback` with an unknown or used `state`, or a code the IdP would not turn into tokens | `Could not sign in / サインインできませんでした: …` (text) |
| 401 | `/api/*` or a `/wacz/` route without a session, or the ledger refused the token and the refresh token got nothing | `{"error":"not signed in","params":{},"login":"/login"}` or `sign-in expired`; the page goes to `/login` |
| 403 | the `Host` is not the workbench's (any route); on the route that writes, also when the `Origin` is not the workbench | `{"error":"not the workbench host"}`, `{"error":"not from a workbench page"}` |
| 405 | wrong method: on a `/wacz/` route (validation is POST, the rest GET), or on `/api/*` (GET only, except the route that writes) | `POST only / POST だけ`, `GET only … / GET だけ …`, with an `Allow` header |
| 413 | the body sent to the route that writes is over 1 MiB | `{"error":"body too large","params":{"limit":1048576}}` |
| 415 | the `content-type` sent to the route that writes is not JSON | `{"error":"json only"}` |
| as the ledger said | the ledger refused (such as a 404 for an archive you may not view) | the ledger's body |
| 502 | the ledger or the daemon cannot be reached | `{"error":"ledger unreachable","params":{"url":"…","cause":"…"}}` or `validator unreachable`; the dictionary's sentence names the command that fixes it |
| 502 | the IdP cannot be reached, or its discovery failed | `{"error":"Cannot reach … / … に届かない (…)。…"}`, in English and Japanese, with one sentence on how to fix it |
| 503 | `/login` without `WORKBENCH_OIDC_ISSUER` and `WORKBENCH_OIDC_CLIENT_ID` | `Sign-in is not configured: …` and `サインインの設定が無い —— …` (text) |
| 404 | under `/wacz/`, a shape that is not a WACZ route (an id not shaped as a UUID, or an unknown op; [above](#waczid--routes-into-a-wacz)); goes to neither the ledger nor the daemon | `{"error":"not found"}` (as in capture-deck) |
| 404 | a file that is not in `public/`, or an extension that is not served | `not found` |

If the upstream breaks off while the answer is being streamed, the headers have already been
written, so the server closes the connection.
