---
title: Routes
description: What capture-workbench's server answers — /healthz, signing in, the pass-through to the ledger, the routes that write (starting a crawl, asking how to fix an inline script, creating and operating a schedule, closing a crawl left running, asking Claude to summarize a diff, registering and revoking a robots.txt exemption), the route that asks what an inline script declares, and the /wacz/ routes into a WACZ. The Host check, which headers pass, and what failures look like
---

capture-workbench's server only relays. The workbench's logic lives in the browser (`public/`); all the
server does is provide a way to the ledger and the daemon, and serve the workbench's files. The
moment logic lived on the server, there would be a copy of what the ledger knows, so it does
not.

| Route | Answered by |
| --- | --- |
| `GET /healthz` | the server itself (liveness, and the settings the workbench needs) |
| `GET /login`, `GET /callback`, `GET /logout` | the server itself (signing in on the IdP, and signing out) |
| `POST /api/crawls` | the ledger (writes: starts a crawl) |
| `POST /api/crawls/:id/inline/:name/fix` | the ledger (writes: asks how to fix an inline script's type errors) |
| `POST /api/schedules` | the ledger (writes: makes a schedule) |
| `POST /api/schedules/:id/<action>` | the ledger (writes: `pause`, `resume`, `run`, `repin`, `delete`) |
| `POST /api/crawls/:id/failed` | the ledger (writes: closes a crawl left running) |
| `POST /api/archives/:id/changes/summary` | the ledger (writes: has Claude summarize the diff of the two captures picked) |
| `POST /api/robots-exemptions` | the ledger (writes: registers a robots.txt exemption) |
| `POST /api/robots-exemptions/:id/revoke` | the ledger (writes: revokes a robots.txt exemption) |
| `POST /api/capture-scripts/check` | the ledger (asks what an inline script declares; writes nothing, and goes through the same checks because the source travels in the body) |
| `GET /api/archives/:id/screenshots/:stage` | passed through to the ledger (a stage screenshot; passes as WebP bytes, not as text) |
| `/api/*` (the rest) | passed through to the ledger (GET only) |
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

```json
{
  "ok": true,
  "signedIn": { "user": "alice", "groups": ["acme"] },
  "replaywebPlayerOrigin": "http://127.0.0.1:8899",
  "capturePlayerOrigin": "http://127.0.0.1:8897",
  "windmillOrigin": "http://127.0.0.1:8000",
  "windmillWorkspace": "crawler",
  "authzdeskOrigin": "http://127.0.0.1:8805",
  "writeLimit": 1048576
}
```

The workbench reads it when it opens, to learn who is signed in and where the deep links go.
`signedIn` comes from the access token's `username` and `cognito:groups`, read without checking the
signature (the ledger is the one that checks it). It is `null` without a session.
`writeLimit` is the largest body, in bytes, the route that writes accepts; the new crawl view stops
before sending a bigger one.
It does not live under `/api/`: that is where the ledger is passed through, and mixing this
server's answers in would make it unclear who answered.

## /login, /callback, /logout — signing in

You sign in on the IdP (identity provider: Amazon Cognito in production, locally
[Floci](https://github.com/floci-io/floci), the compose service `idp` of capture-ledger). The flow is
authorization code with PKCE (Proof Key for Code Exchange). The code is in `src/auth.mjs`.

- `GET /login` reads the IdP's discovery (`<WORKBENCH_OIDC_ISSUER>/.well-known/openid-configuration`)
  once, remembers a fresh `state` and PKCE verifier, and redirects to the IdP's sign-in page. With
  `?back=<path>` it also remembers, with the `state`, the view to return to after signing in (only a
  view's path such as `/crawls/<id>`, up to 2,000 characters; anything else returns to `/`). Without
  `WORKBENCH_OIDC_ISSUER` and `WORKBENCH_OIDC_CLIENT_ID` it answers a 503 that names them.
- `GET /callback` is where the IdP sends you back. **It checks the `state`**, and each one works
  once: a callback another page made, one that took too long, or a second use is a 400. It turns the
  code into tokens at the IdP's token endpoint, keeps them in a session in memory, sets the cookie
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
  valid until they expire; the workbench drops them from memory and never gave them to the browser).
- Without a session (when the sign-in is configured), a view's path redirects to `/login?back=<that
  path>`, and `/` answers a small page that turns an old `/#…` address into a path and goes to
  `/login?back=…` (the server cannot see the part after `#`).

The callback is `http://127.0.0.1:<WORKBENCH_PORT>/callback` and the sign-out URL is
`http://127.0.0.1:<WORKBENCH_PORT>/login`; both must match what the IdP's app client has registered
exactly (even an added query is refused). Locally, capture-ledger's `pnpm run idp:bootstrap`
registers them on Floci (`dev:up` runs it every time). **On production Cognito, register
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
  write are the `POST` routes below).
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
- **The one exception is the stage screenshot, `GET /api/archives/:id/screenshots/:stage`.** Its
  answer is WebP bytes, so it is not read as text: the status, the headers (the allowlist in
  [Headers that pass](#headers-that-pass)) and the bytes of the body stream through as they are.
  Read as text, the bytes that are not valid UTF-8 would be replaced and the picture broken. The
  shape is `isScreenshotRoute` in `src/lib.mjs`: a 36-character id of hex digits and hyphens, and
  only the stages `after-load` and `after-capture-scripts` (capture-ledger v0.120.0 or later, which answers with
  these names for older captures too), with no query, nothing after it and no `%`
  (anything else passes through as text, like the rest). The **Look** (見た目) of the archives
  list and of the pages table ([Screens](/screens/)) loads it with an `<img>`.

Which ledger routes are read is decided by the workbench (`public/app.js`); the server does not
choose. It keeps no list of allowed routes. So the ledger's `GET /api/crawl-rules/check` (the new
crawl view checking its rules as you write them), `GET /api/crawls/:id/decisions` (what an
opened crawl's rules decided), `GET /api/crawls/:id/pages` (an opened crawl's pages table),
`GET /api/crawls/:id/pages/:page/log` (one page's log), `GET /api/crawls/:id/pages/:page/trace`
(the trace of one page's capture) and `GET /api/crawls/:id/pages/:page/trace/failure-screenshot`
(the screenshot at that capture's failure), `GET /api/crawls/:id/diagnostics` (the type
errors of a crawl that failed the type check), `GET /api/search` (the search view's full-text
search), `GET /api/history` (the captures of one URL, which the history lists),
`GET /api/archives/:id/changes` (the diff of the two captures picked there), `GET /api/robots-exemptions` (the rows the robots.txt exemptions view lists) and `GET /api/archives/:id/screenshots/:stage` (the picture as captured; only how it is
returned is the exception above) need nothing here: they are reads, and pass through like the lists. The ledger says where the pages table continues in the body (`next`),
since the relay returns only the status, `content-type` and body, and drops the other headers.

## POST /api/crawls — the route that starts a crawl

This is one of the routes of the workbench's server that write. The form on the new crawl view
([Screens](/screens/)) uses it. The server does not check the contents: it hands the body that
passed the checks below to the ledger's `POST /api/crawls` as it is, and returns the answer as
it is. The ledger is the one that checks and decides the seed URLs, the policy (depth, page
limit, which capture scripts run), the `userAgent` and the per-crawl variables (`variables`: the spelling and number of the
names, the length and shape of the values, and whether a capture script that runs declared each name). Whether a
declared secret exists in Windmill is also the ledger's check; the workbench never touches a
secret's value (it lives in a Windmill variable, and is neither in the form nor in the body).

- **Only JSON from the workbench's own page gets through.** If the `Origin` is not the workbench it
  is a 403, if the `content-type` is not JSON it is a 415, and a body over 1 MiB (seed URLs and any
  script written in the form, together; the same limit as the ledger's `POST /api/crawls`) is a 413. This
  stops a page from another site from making your browser send the POST (CSRF). It does not
  rely on Chrome's Private Network Access.
- The access token is attached, and a 401 retried, the same way as for `/api/*` above.
- **The page puts a key (`Idempotency-Key`) on Start (始める), and the server carries that header
  to capture-ledger.** The browser makes the key when you press the button
  (`crypto.randomUUID()`). While no answer has arrived (no connection, or a 5xx), pressing again
  with the same body sends the same key. capture-ledger remembers the first answer for each key, so
  pressing again after a dropped response returns the first crawl instead of starting a second one.
  Editing the form changes the body, so the key is made again; after a 202 or a 4xx the next press
  gets a new key. The only other header carried is the language of the request (see `/api/*`
  above), and the other write routes get no key.

| The ledger's answer | When |
| --- | --- |
| 202 `{"crawlId": …}` | accepted (it does not wait for the crawl to finish) |
| 400 `{"error": …}` | a seed URL that cannot be read, no registered capture scripts (with a `hint`), an unknown capture script id or the same id twice (with `ids`), a required variable missing or a variable no capture script declared (with `names`), a declared secret that is missing from Windmill or is not a secret there (with `secrets`: name and path), a hidden secret sent while the deployment's formats cannot have its value replaced (with `names` and a `hint`), and so on. From capture-ledger v0.102.0, an answer with a `hint` also carries `hints`: the same reasons as a list of `{ key?, params?, text }`, which the page reads to show them in its language |
| 404 | the identity may not start crawls (`{"error":"not found"}`), or the ledger has nowhere to send crawls configured and does not serve the route at all |
| 409 `{"error": …, "crawlId": …}` | a crawl is already running (one at a time, overall); `crawlId` is the one in the way |
| 503 `{"error": "windmill unreachable"}` | the ledger could not ask Windmill whether a declared secret exists (the flow would not run either, so it does not start the crawl) |

The checks are `writeRefusal` in `src/lib.mjs`, which the tests call directly.

## POST /api/capture-scripts/check — asking what an inline script declares

This path exists from capture-ledger v0.120.0. The new crawl view calls this once the box has stopped changing for 800 ms, with one request at a
time, and draws a field for each variable declared by `defineParams` ([Screens](/screens/)). The body
is `{ source, phase }`. The ledger creates no row: it asks ts-compile-service and returns
`{ params, diagnostics }`. The workbench's server passes the body and the answer through.

- It writes nothing, but it goes through the same checks as `POST /api/crawls` (`Origin`, JSON, 1 MiB) and
  gets the same token: the source travels in the body, and a page from another site must not be able to put
  ts-compile-service to work. The shapes are `isWriteRoute` in `src/lib.mjs`, with no query and nothing after `/check`.

| The ledger's answer | When |
| --- | --- |
| 200 `{ params, diagnostics }` | it could ask. `diagnostics` has the errors of the source except a missing required variable (`BH0001`), which is what the fields are for; the view shows `BH0002` and `BH0004` only |
| 400 | the body has another shape (Fastify's `message`) |
| 404 | the identity may not start crawls (`{"error":"not found"}`), or the ledger has no ts-compile-service configured and does not serve the route at all |
| 503 `{"error": "ts-compile unreachable"}` | ts-compile-service did not answer |

## POST /api/schedules — the routes for schedules

The schedules view ([Screens](/screens/)) and **Make a schedule** (定期にする) on the new crawl view use these. There are
three shapes: `POST /api/schedules` makes a schedule, `POST /api/schedules/:id/<action>` acts on one,
and `POST /api/crawls/:id/failed` closes a crawl left running. Reading is `GET /api/schedules`, passed
through like any other read.

- The checks and the access token are the same as `POST /api/crawls` (`Origin`, JSON, 1 MiB). An action
  with no body still sends `{}`.
- **Only exactly these shapes are relayed.** The actions are `pause`, `resume`, `run`, `repin` and
  `delete`, and the id is hex digits and hyphens. The shapes are in `isWriteRoute` in `src/lib.mjs`.
- **Deleting is a POST too.** The relay only writes with POST, so the ledger's route has that shape.
- The ledger decides. For the cron expression and the request alike, the refusal is the ledger's: the
  page shows its phrase and its reasons in the screen's language when its dictionary has them
  (`ledger.error.<phrase>`, `ledger.hint.<key>`), and as they arrived when it does not.

## POST /api/crawls/:id/inline/:name/fix — asking how to fix an inline script

This is also a route that writes. **Ask for a fix** (直し方を訊く), on an opened crawl that failed the type
check, uses it for an inline script with type errors ([Screens](/screens/)). The body is `{}`. The ledger asks
Claude, and returns **only a fix that passes the same type check** the crawl failed, with the reasons,
the replaced lines, the rounds and the cost; the workbench only draws the answer.

- The same checks as `POST /api/crawls` (`Origin`, JSON, 1 MiB), and the same token.
- **Only this exact shape is relayed:** the id is hex digits and hyphens, the name lowercase letters,
  digits and hyphens, and nothing follows `/fix`. No `%` and no `.` get through, because `fetch` folds
  `..` (and `%2e%2e`) out of a URL, which would land the POST on another of the ledger's routes. The
  shapes are `isWriteRoute` in `src/lib.mjs`.

| The ledger's answer | When |
| --- | --- |
| 200 `{ rounds, source, edits, notes, compiled, usage }` | a fix passed the check (`edits`: each replaced range with `before` and `after`; `usage.usd`: the cost) |
| 409 `scripts compile` | the capture scripts type-check now; there is nothing to fix |
| 422 | a required variable is missing from the crawl (`missing variables`; Claude is not called, and the view says to start again with the value), the errors are not in this script, two rounds did not pass (with the rounds and the cost), or Claude declined |
| 429 `claude budget exhausted` | the organization reached this month's limit (with `spentUsd` and `budgetUsd`); Claude is not called |
| 502 / 503 | Claude or ts-compile-service did not answer |
| 404 | the identity may not start crawls, the crawl or the inline script does not exist, or the ledger has no API key and does not serve the route |

## POST /api/archives/:id/changes/summary — the route that asks for a summary of a diff

This is also a route that writes. **Have Claude summarize** (Claude に要約させる), under the diff of the two captures
picked in the [history](/screens/#history), uses it. `:id` is the After capture, and the body is
`{ "since": "<id of the Before capture>" }`. The ledger has Claude summarize the same diff that
`GET /api/archives/:id/changes` reads, and returns that diff's answer with the summary filled in (`summary`: the
model, the prompt version and the cost; and the weight, Claude's line and the quotes) and `reused` added. The
workbench only draws the answer.

- The same checks as `POST /api/crawls` (`Origin`, JSON, 1 MiB), and the same token.
- **Only this exact shape is relayed:** the id has the shape of a UUID, and nothing follows `/summary`, not even a
  query. The shapes are `isWriteRoute` in `src/lib.mjs`.
- **The same diff is not paid for twice.** When a summary of the same diff exists, the ledger returns it without
  calling Claude (`reused: true`). The GET that reads the diff returns the summary too when there is one, so opening
  the view again shows it without pressing.

| The ledger's answer | When |
| --- | --- |
| 200 | summarized, or a summary made earlier was found (the diff's answer, plus `reused`) |
| 404 | the identity may not start crawls, one of the two captures does not exist or may not be viewed (`{"error":"not found"}`), or the ledger has no API key and does not serve the route |
| 422 | the two captures are of different URLs (`different url`), there is no diff (`nothing to summarize`), the After capture is not tied to a crawl so there is no organization to charge (`no organization`), or Claude declined (`claude refused`) |
| 429 `claude budget exhausted` | the organization reached this month's limit (with `spentUsd` and `budgetUsd`); Claude is not called |
| 502 | Claude did not answer (`claude failed`), or the store did not answer (`storage unreachable`) |

## POST /api/robots-exemptions — registering and revoking a robots.txt exemption

These write too. The robots.txt exemptions view ([Screens](/screens/)) uses them. There are two shapes:
`POST /api/robots-exemptions` registers a row and `POST /api/robots-exemptions/:id/revoke` revokes one.
Reading is `GET /api/robots-exemptions`, passed through like any other read. The ledger has these routes
from v0.116.0. `GET /api/me` is passed through the same way; the view reads its per-organization view
and edit permissions (`robotsExemptions`) to hide buttons that cannot work, and the Capture scripts screen
reads `canSubmit` to say you may not see capture scripts instead of saying none are registered (the ledger
answers the list as if nothing were there; CAPTURE-524). `robotsExemptions` comes with
capture-ledger v0.122.0 (CAPTURE-509); without it the view behaves as before. The per-organization
`manage` (whether you manage the authzdesk area) and the area name `area` come with v0.124.0 (CAPTURE-522);
the view joins them with `authzdeskOrigin` from `/healthz` into a link to authzdesk's area page, and shows no
link without them.

- The checks and the access token are the same as `POST /api/crawls` (`Origin`, JSON, 1 MiB). A revoke
  has no body and still sends `{}`.
- **Only exactly these shapes are relayed.** The id is the ledger's serial number, and only 1 to 18
  digits pass; nothing follows `/revoke` (no query either). The shapes are in `isWriteRoute` in
  `src/lib.mjs`.
- **Revoking is a POST too.** The relay only writes with POST, so the ledger's route has that shape.
- The body that registers is
  `{ orgId, host, pathPattern?, scope, appliesTo?, userAgent, reason, expiresAt, dailyLimit?, linkLimit? }`.
  `expiresAt` is ISO 8601 with an offset: the workbench sends the end of the chosen day (23:59:59 in the
  device's time) as UTC (`…Z`). Empty fields (the path pattern, the limits) are not sent, so the ledger's
  defaults apply (`/`, 100 and 20).
- The ledger decides (it asks authzdesk for the permissions). The workbench does not check the fields,
  nor who may register (`/api/me` only hides buttons that cannot work). The page shows the
  ledger's phrase in the screen's language when its dictionary has it (`ledger.error.<phrase>`), and as
  it arrived when it does not.

| The ledger's answer | When |
| --- | --- |
| 201 (register), 200 (revoke) | the row registered, or the row revoked |
| 400 `{ "error": "<phrase>", "field": "<field>" }` | a field does not follow the rules (the first one found; the workbench shows the sentence under the field named). Unknown keys and wrong types in the body are Fastify's own 400 (`message`) |
| 403 | no permission to edit (`no permission to edit robots exemptions`; ledgers before v0.122.0 say `not an organization admin`), a machine identity (`machine identities cannot manage robots exemptions`), or a ledger that takes identities from headers (`robots exemptions are not available with header identities`) |
| 404 `{"error":"not found"}` | no such row to revoke, or the row is not of one of the identity's organizations |
| 409 | registering: an active row already covers the same organization, host and path pattern (with its `id`), or active rows for the host use a different User-Agent (with that `userAgent`). Revoking: already revoked, or already expired |
| 503 `{ "error": "<phrase>", "code": "<code>" }` | the permission could not be decided (list, register or revoke). `code` is `authzUnavailable` (authzdesk unreachable), `authzOverloaded` (busy; `Retry-After: 1`) or `authzUnconfigured` (not configured). The workbench picks its sentence by `code`, and never shows a 503 list as "no exemptions yet" |

## /wacz/:id/… — routes into a WACZ

These routes validate a WACZ (the archive format that packs captured pages into one ZIP) and
read inside it. The WARC files in it (which record the captured requests and responses in order)
and its indexes are read one window at a time.

| The workbench calls | Sent to the daemon | Returns |
| --- | --- | --- |
| `POST /wacz/:id/validate?locale=&profile=` | `POST /validate` | the validation report, in the page's language, under the profile (`spec` or `browserhive`; the daemon's default `spec` when not sent) |
| `GET /wacz/:id/lines?path=&from=&count=` | `POST /lines` | a window of lines |
| `GET /wacz/:id/line?path=&n=` | `POST /line` | one whole line, and its fields |
| `GET /wacz/:id/records?path=&from=&count=` | `POST /records` | the records, walking the WARC from the start |
| `GET /wacz/:id/record?path=&offset=&length=` | `POST /record` | one record (WARC headers, HTTP, body) |
| `GET /wacz/:id/record/body?path=&offset=&length=` | `POST /record/body` | the image itself; raster only, with `nosniff` and `sandbox`, 415 otherwise |

This table is checked against `OPS` in `src/wacz.mjs` (`npm run site:check`). To add a route,
change `OPS`, `paramsFor` and this table.

- **Every route takes the same two steps.** Get a signature from the ledger's
  `POST /api/archives/:id/url`, then hand that URL to the daemon (why in that order is in
  [Inspecting a WACZ](/wacz/)).
- **The workbench calls GET; the daemon gets POST.** `<img src>` is a GET too, so the image itself
  can be fetched with a GET. Only validation is a POST from the workbench as well (it runs only when
  you press it).
- The body sent to the daemon is `{ "source": { "kind": "uri", "uri": "<signed URL>" }, …arguments }`.
  Validation's only argument is `locale`: `ja` or `en`, the language of the page (`ja` when the
  query has none). Any other value is a 400; it is not quietly turned into another language.

## Headers that pass

Which headers of the upstream answer (the ledger's or the daemon's) pass through is an
allowlist, `PASS_HEADERS` in `src/lib.mjs` (`content-type`, `content-length`,
`x-content-type-options`, `content-security-policy`, `cache-control`). The daemon's `date` and
`connection` are not mixed into the workbench's response. The image itself (`/wacz/:id/record/body`)
passes as bytes, together with the marks the daemon put on it (`nosniff`, `sandbox`, `no-store`).
A stage screenshot (`GET /api/archives/:id/screenshots/:stage`) also passes as bytes, with the marks
the ledger put on it (`nosniff`, `sandbox`, `private, max-age=300, immutable`). From the other
`/api/*` answers only `content-type` passes.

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
| 404 | a file that is not in `public/`, or an extension that is not served | `not found` |

If the upstream breaks off while the answer is being streamed, the headers have already been
written, so the server closes the connection.
