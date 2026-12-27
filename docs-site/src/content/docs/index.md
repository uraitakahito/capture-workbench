---
title: capture-workbench
description: The web app you open locally while developing Web Capture — one row per crawl. It holds no secrets and no npm dependencies, and only relays the ledger's API
---

capture-workbench is the web app you open locally while developing Web Capture.

Web Capture is the name of a service that saves web pages in archives so you can check their contents later.
The repositories that make up the service are also collectively known as Web Capture.

A crawl is started by [capture-ledger](https://github.com/uraitakahito/capture-ledger) (the ledger
that decides which URLs get captured and records what came back), run by
[capture-scheduler](https://github.com/uraitakahito/capture-scheduler) (which drives crawls with
Windmill flows), stored in [seaweedfs](https://github.com/uraitakahito/seaweedfs) (the
S3-compatible store Web Capture shares) and opened with
two viewers: [replayweb-player](https://github.com/uraitakahito/replayweb-player) (unmodified ReplayWeb.page, which plays a WACZ back in the browser) and [capture-player](https://github.com/uraitakahito/capture-player) (a modified ReplayWeb.page that also shows what a [BrowserHive WACZ](https://uraitakahito.github.io/browserhive-specs/wacz-profile/1.28.0/) adds). A WACZ
(Web Archive Collection Zipped) is the archive format that packs the captured pages into a single
ZIP.

## Architecture

<figure data-archify="architecture-en"></figure>

<p class="sr-only">Figure: four bands. At the top, replayweb-player and capture-player (both play a WACZ) and Windmill (the run page), which are only linked to from a row. Below them, the browser on your machine, which links to those three. The third band is what the browser talks to: the workbench (127.0.0.1:7080) and the IdP (Floci, run by capture-ledger's compose). The browser asks the workbench for the screen, <code>/api/*</code> and <code>/wacz/*</code>, and the IdP only for its sign-in page. The workbench goes to the IdP to turn the code into an access token. The bottom band is behind the workbench: it passes <code>/api/*</code> through to the capture-ledger API and gets signatures there, and hands a signed URL to the wacz-validator daemon, which reads the seaweedfs store with Range.</p>

The browser talks to the workbench (same origin), and to the IdP (identity provider) only for its
sign-in page. Locally the IdP is [Floci](https://github.com/floci-io/floci) (a Cognito emulator),
which capture-ledger's compose runs as the service `idp`. The
workbench turns the code that comes back from the sign-in into an access token (authorization code
with PKCE, Proof Key for Code Exchange) and passes `/api/*` straight through to the ledger with it. The writes
(`POST /api/crawls`, when you start a crawl from the form, and the others in the [API reference](/api-reference/)) are sent the same way. For
validating a WACZ and reading its contents, it asks the ledger to sign a URL and hands that URL to
the daemon of [wacz-validator](https://github.com/uraitakahito/wacz-validator) (the validator that checks a WACZ rule by rule), which reads the archive itself. replayweb-player, capture-player and Windmill are only linked to from the rows.

## Security approach

- **It holds no secrets.** Its app client at the IdP is public, with no secret. The tokens from
  your sign-in live in the server's memory, and the browser holds only a session cookie. `.env`
  only says which IdP and where to look; the repo has nowhere to put a key or a token. The one
  exception is dev: with `WORKBENCH_SESSION_FILE` set and a loopback issuer, the workbench also
  writes its sessions to that file (locally under capture-ledger's `.dev/`), so a restart does not
  sign you out ([Configuration](/configuration/#signing-in)).
- **Locally, the sign-in is not access control.** Floci's admin API accepts its default key, so
  anything that reaches it can make a user and sign in as that user. The sign-in here is a
  convenience, not a security measure, and the workbench stays on loopback
  ([Configuration](/configuration/#signing-in)).

## Not published

The workbench binds to `127.0.0.1` only and is served over plain http. Chrome's Private Network
Access (PNA, which blocks requests from public pages to your local network) stops an https page
from calling `127.0.0.1`. So there is no way to put **the workbench** on GitHub Pages. What lives on
Pages is this documentation only.

## Where to go next

- **[Quickstart](/quickstart/)** — bring the workbench up, sign in and grant your user access, fix things
  from the message you see.
- **[Screens](/screens/)** — what each view shows, how states are worded, how often it polls.
- **[WACZ validation and contents](/wacz/)** — the two steps of validation, the report, the WACZ view.
- **[Configuration](/configuration/)** — the environment variables and the order they are read in.
- **[How the server works](/routes/)** — where the server sends each request, the conditions for
  forwarding, which headers pass, what failures look like.
- **[Development](/development/)** — where the dependencies stop, what the tests do not see,
  editing these docs, releasing.
