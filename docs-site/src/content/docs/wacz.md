---
title: WACZ validation and contents
description: From an archive row, check whether the capture conforms to WACZ 1.1.1 and open its contents — without adding a key anywhere
---

An archive row offers two things. **Validate** (検証) opens a view that checks, rule by rule,
whether the capture conforms to WACZ (Web Archive Collection Zipped) 1.1.1, and **Open** (開く) takes
you inside the WACZ. Both are answered by the daemon of
[wacz-validator](https://github.com/uraitakahito/wacz-validator) (the validator that checks a
WACZ rule by rule). capture-workbench only hands the daemon a URL that the ledger has signed.

## Ask the ledger first

<figure data-archify="wacz-ledger-first-en"></figure>

<p class="sr-only">Figure: the order of calls between five parties, from left to right: the browser, the workbench (holds no key), capture-ledger (authorization and signing), the wacz-validator daemon and the seaweedfs store. The browser calls a <code>/wacz/:id/…</code> route on the workbench. The workbench checks the arguments and answers 400 if any is missing. It then asks capture-ledger for a signature (<code>POST /api/archives/:id/url</code>). For an archive you may not view, capture-ledger answers 404 and the workbench answers 404 to the browser; the daemon is never called. For an archive you may view, capture-ledger returns a signed URL and the workbench hands it to the daemon. The daemon reads the seaweedfs store with Range and answers the workbench, with the identity without the query as the source. The workbench answers the browser with no signature in it.</p>

Every route takes the same two steps: get a signature from the ledger, then hand that URL to
the daemon (the routes are listed in [How the server works](/routes/)).

- **No key is added anywhere.** What is handed over is one URL signed by the ledger; the daemon
  holds no credentials for the store.
- **The order matters.** Because the ledger is asked first, an archive you may not view ends in a
  404 and never reaches the daemon. The narrowing is done by the side that owns authorization.
- **The signed URL never leaves this server.** It is not in the response, not in the logs and not
  in an error message (if the daemon throws an error containing the URL, it is masked as
  `(signed URL)`). Exposing it would undo what authorization closed: until it expires, anyone
  holding the URL can read the archive. The `source` in the report is the identity the daemon
  derived by dropping the query, so it is safe to return.
- **The signature is fetched again for every call.** Keeping it would mean the workbench holds a
  valid key for as long as it lives.

## The validation view

**Validate** (検証) on an archive row enters the validation view for that archive. The URL is
`/check/<archiveId>`, or `/check/<archiveId>/browserhive` for the other profile, so a result can be
handed to someone as a link. Entering the view validates once; going back to the same archive and
profile shows the answer already fetched, and **Validate again** (検証し直す) fetches it again.

- **The verdict counts rules.** Rules failed (落ちた rule N), rules that only warned (警告の rule N),
  or no problems (問題なし). A rule that raised only `info`, and a rule that did not run, do not
  turn it red or yellow. The band next to it counts every rule by its outcome: failed, warned,
  info only, passed, not run, and the total. The report's own `summary` is not read: its `passed`
  counts rules and its `failed` counts findings, so the two do not add up.
- Which build of the validator looked at it and with which profile (`wacz-validator <version>` /
  `profile <name>`), and how long it took. The count of WARC records (WARC is the file that records the captured
  requests and responses in order) and the hosts appear only when the
  report has statistics (they are best-effort and can be missing for a broken WACZ).
- **One row per rule, grouped by area** (`wacz/`, `datapackage/`, `cdxj/`, `pages/`, `warc/`,
  `browserhive/`, in the order the validator registers them). Inside an area, failed rules come
  first, then warned, info only and passed. A row shows the mark (✕ ! i ✓), the rule name,
  whether the spec says MUST or SHOULD, what the rule checks, and how many findings it raised.
  Failed and warned rules are open from the start; click any row to open it.
- **An open row shows the findings.** Severity, message, where it is, a link to the spec
  section (**spec ↗**; 仕様 ↗), the details as JSON when the rule gives any, and the rule's sources.
  A place with an entry and a line links to that line in the [WACZ view](#the-wacz-view); a
  byte position in a WARC is only written, because the WACZ view has no URL for it.
- **Rules that did not run are folded at the bottom** (見なかった rule): the ones the profile
  leaves out, and the ones skipped, each with why: the producer's version is outside the rule's range, the WACZ
  does not declare BrowserHive (a BrowserHive rule on another producer's WACZ, from wacz-validator v0.59.0), or it is
  a wrapped package (`multi-wacz-package`; each inner WACZ is checked instead).
- **The files inside are folded below that**, with the missing ones and the ones with findings
  marked. **Open in the WACZ view** (WACZ の画面で開く) shows them as a tree.

The verdict also stays in the archive row's **Conforms?** (仕様どおりか) cell, as a link back to the
view, until you reload the page. A verdict for `browserhive` carries the profile's name.

**The workbench owns no wording of the report.** What a rule checks, the messages and the spec
links all come back from the daemon already resolved (the report's `rules` and `issues`), and are
shown as they are. If the workbench rephrased a rule, it would quietly drift from what the
validator has started to say. All the workbench sends is `locale`, the language of the page (`ja`
or `en`), and `profile`; the daemon answers in that language.

### Choosing a profile

The view has two buttons, `spec` and `browserhive`. `spec` (the default, and the daemon's
default) checks what the specifications ask for. `browserhive` adds what the
[BrowserHive WACZ Profile](https://uraitakahito.github.io/browserhive-specs/wacz-profile/1.28.0/)
asks for. Under `spec`, the BrowserHive rules are listed as not run. The workbench does not
send the version of BrowserHive that made the WACZ, so under `browserhive` an archive from an
older BrowserHive can fail a rule added after it.

### A report without per-rule results

The per-rule results (`rules`) are in reports from wacz-validator v0.52.0. A daemon older than
that answers without them, and the view says so (daemon が古い) instead of drawing the report
another way, with the command to rebuild it (below).

### The daemon does not rebuild itself

Releasing wacz-validator does not change the daemon that is running: it keeps running the build
it was started with. If it is out of date, the version in the report shows it.
`pnpm run dev:status` in [capture-ledger](https://github.com/uraitakahito/capture-ledger) (the
ledger that starts crawls and records what came back) also compares the running build with the
checkout. To restart it, run `pnpm run dev:up --from validator` in capture-ledger.

## The WACZ view

**Open** on an archive row enters the view for that archive. The URL is `/archive/<archiveId>`, and
the selected entry and line are part of it too, so you can point at
`/archive/<archiveId>/indexes%2Findex.cdxj:66`.

Opening it runs a validation (with the `spec` profile), and the tree on the left is built from the
report's entries. The bar at the top gives the verdict, counted in rules as in the validation view,
and a link to that view (検証の画面で見る). It
uses the same input and the same box-drawing lines as wacz-validator's terminal UI (`@wacz-validator/tui`). On
the right are the details of the selected entry (size, STORE or DEFLATE, which part of the spec
asks for it, the findings on that entry) and its contents.

- **Lines**: a window of 200 lines at a time. Long lines are cut horizontally. If there is more,
  a button reads the next window.
- **One line**: click a line to read all of it (a line that is too long is cut by the daemon, and
  the workbench says it was cut at 4 MiB). CDXJ (the index format for WARC) and JSONL (one JSON per
  line) lines come back split into fields by the daemon; the workbench does not know how to split them. For an index line, a button opens the
  record it points to.
- **Record list**: this is what you get for a `.warc.gz`. One row per record, walking the WARC
  from the start, 200 at a time, filterable by type. ▪ marks a record the index (CDXJ) points
  to, ▫ one the index does not. The records BrowserHive leaves for what it did not or could not
  capture (`WARC-Type: metadata`) are only visible here. A [BrowserHive WARC](https://uraitakahito.github.io/browserhive-specs/wacz-profile/1.28.0/#archive-files) has three kinds of
  `WARC-Type: resource` record, and the list names them by the start of the URI. A record of type
  **snapshot** (写し; the URI starts with `urn:browserhive:snapshot:`) is a copy BrowserHive made of
  the captured page's DOM, after the page loaded and after the capture scripts ran, not a server
  response; the paired **metadata** (記録) record says so. A record of type **frame snapshot** (枠の写し;
  the URI starts with `urn:browserhive:frame-snapshot:`, from BrowserHive v31.2.0) is a copy of the
  document of a same-origin child frame (`<iframe>`, `<frame>`) of the captured page, taken at the same
  stage. Its URI has the form `urn:browserhive:frame-snapshot:<stage>:<number>:<child document URL>`,
  where the number is the frame's place in the order of that stage
  ([BrowserHive WARC Profile 1.5.0](https://uraitakahito.github.io/browserhive-warc-spec/1.5.0/#frame-snapshots)).
  A record of type **screenshot** (節目の絵;
  the URI starts with `urn:browserhive:screenshot:`, from BrowserHive v30.2.0) is a stage screenshot,
  a picture of the viewport at the same two stages. A resource record whose URI starts with none of these
  is shown as **resource**, the WARC-Type's own name. The type filter counts each of the four
  apart. Above the list, the
  WARC's warcinfo (the record in which a WARC describes itself) is shown field by field, in the
  order written. When a field's name is a Dublin Core term or a WARC 1.1 warcinfo field, the
  third column says so (`Dublin Core term` or `WARC 1.1 warcinfo field`, the daemon's words in the
  screen's language; Dublin Core の語 and WARC 1.1 の warcinfo の欄 on the Japanese screen) and links to its
  definition; a name that is neither (one the producer chose) leaves it empty. wacz-validator
  tells them apart; the workbench only draws the `warcinfo` of the validation report.
- **One record**: the WARC headers, the HTTP status line and headers, and the body. The body is
  shown as text, as a raster image, or as its size only.

Selecting an entry or a line inside the view only rewrites the URL; it does not validate again.
Only opening a different archive validates again and rebuilds the tree.

## Captured content was written by someone else

What is inside a WACZ was written by the authors of the captured pages. The workbench inserts text
with `textContent` and shows images only as raster images in `<img>`. The daemon marks images
with `nosniff` and `sandbox`, and refuses SVG and HTML with 415. The workbench has no API that
inserts raw HTML, and `npm run check` makes sure there is no `innerHTML` in the JavaScript under
`public/`.
