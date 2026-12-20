# AI Session Log

> Running record of prompts, changes, issues caught, and deferred items during this audit & improvement session (to help you write `docs/AI_WORKFLOW.md` in your own voice).

## Prompt 1 — Phase 1 Audit Only
- **Asked:** Inspect every file in the project, run `npm test` and start the app without editing files, and produce a structured audit (architecture, checklist vs brief, bugs/security, UX, ranked improvements).
- **Found:**
  - `node_modules` was missing; ran `npm ci` (flagged deprecated `multer` 1.x).
  - Local Node is `v22.12.0`, where `node:sqlite` requires `--experimental-sqlite`; `npm test` and `npm start` failed without it even though `package.json` declared `>=22.5`.
  - With `--experimental-sqlite`, all 5 baseline API tests passed and the server started cleanly on `:memory:`.
  - Identified 13 runtime/edge-case bugs (including `quill.history.clear()` missing across doc switches, share `<form method="dialog">` dismissing on Enter, save races on doc switch, infinite retry on 403/404, logout/401 autosave triggers, Quill `formats` stripping sanitizer-allowed tags, `parseCookies` crash on invalid `%`, 1s SQLite timestamps), security gaps (CSRF, rate limit, session expiry, CSP, overly broad `class` sanitizer, `Secure` cookie flag), and UX/mobile issues (`top: 53px` hardcoded toolbar offset).
  - Noted no `.git` repository existed yet.

## Prompt 2 — Approved Scoped Phase 2 Plan
- **Asked:** `git init` + baseline commit, fix compat with `--experimental-sqlite`, self-host fonts if reachable, run steps 1–8 in order committing and testing after each, skip version history / presence / extra import polish, leave `docs/AI_WORKFLOW.md` untouched, keep this log, and report after steps 2, 3, and the end.
- **Changes by commit:**
  1. `4e50d16` — Baseline snapshot commit before any edits.
  2. `08c92a6` — **Step 1 (Bugs & Node compat):** Added `--experimental-sqlite` to `package.json` scripts and `Dockerfile`; guarded `verifyPassword`; added monotonic ISO-ms `updated_at`; hardened `parseCookies`; validated `userId` on unshare; fixed `validateTitle`; returned `appendedHtml` + `updatedAt` on append import; added graceful shutdown; fixed `quill.history.clear()`, share Enter submit, save race/retry handling, logout/401 reset, single login `route()`, Quill format alignment, role dropdown error revert, non-destructive append. (`npm test`: 5/5 passed.)
  3. `0ffc635` — **Step 2 (Security):** Upgraded `multer` to `2.x`; added in-memory per-`IP|email` login rate limiter (`429`) + 128-char password limit; enforced `sessions.expires_at` server-side with migration; enabled `trust proxy` and `Secure` cookie when `NODE_ENV=production`; added CSP, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`; enforced CSRF via `X-Requested-With: AjaiaDocs` header + `Origin` check; restricted sanitizer classes to `ql-*` and added `rel="noopener noreferrer"` on links. Left `/api/users` as-is (documented tradeoff). (`npm test`: 6/6 passed.)
  4. `1560968` — **Step 3 (Premium UI):** Downloaded & self-hosted variable WOFF2 fonts (`Inter`, `Newsreader`, `Newsreader Italic`) in `public/vendor/fonts/` (317 KB total); built "Atelier Editorial" design system in `public/style.css` + CSP-safe `public/theme-init.js` with light/dark mode; animated split login with Alice/Bob/Carol one-click chips; dashboard with sanitized mini-paper preview snippets (`src/server.js`), search, sort, grid/list toggle, avatars, skeletons, staggered animations, drag-and-drop import zone with XHR progress, SVG empty states; editor with paper page, sticky toolbar synced via `ResizeObserver` (`--topbar-h`), undo/redo buttons, word/char/reading-time stats, collapsible outline sidebar, animated save pill; redesigned Share dialog with owner row, avatars, copy-link, backdrop close; delete modal + 6s Undo toast; Command Palette (`Ctrl/Cmd+K`); responsive 375–1440px & `prefers-reduced-motion`. (`npm test`: 6/6 passed.)
  5. `d8304e9` — **Step 4 (Export):** Added zero-dependency `src/export.js` (`htmlToMarkdown`, `htmlToStandaloneDocument`, `safeFilename`), `GET /api/docs/:id/export?format=md|html`, editor Export dropdown, and tests covering formatting, invalid format `400`, and role enforcement. (`npm test`: 7/7 passed.)
  6. `1d6ad66` — **Step 5 (Conflict safety):** Atomic `updated_at` check on `PATCH /api/docs/:id` returning `409 Conflict` with latest server state; friendly **Reload latest / Keep mine** modal in editor; tests for stale `409` and force-save overwrite. (`npm test`: 8/8 passed.)
  7. `c96680e` — **Step 6 (Real `.docx` test):** Added a pure-Node ZIP/OOXML fixture builder (`zlib.crc32`) in `test/api.test.js` testing real `.docx` heading + bold + italic import and viewer `403` on append. (`npm test`: 9/9 passed.)
  8. `a99d249` — **Step 7 (Playwright E2E + visual audit fixes):** Installed `playwright` as a `devDependency` and wrote `scripts/verify-e2e.js` (using local Microsoft Edge). Visual inspection of the first screenshot batch caught:
     - Mobile editor (`375px`): Outline sidebar remained open and overlapped the paper when resizing from desktop, and the single-row topbar squished the title and wrapped `Saved ✓` onto two lines. Fixed by auto-closing outline on resize below `980px`, using `height: calc(100dvh - var(--topbar-h))`, switching `.editor-topbar` to a clean 2-row flex-wrap layout on `<=640px`, and adding `white-space: nowrap` to `.save-pill`.
     - Minor polish: added custom chevron SVG padding on `<select>`, synced login demo-chip avatar colors with `avatarColor()`, and updated `setTheme` in the E2E script to click `.theme-toggle` instead of mutating `dataset.theme` directly.
     - Re-ran Playwright: 16 screenshots saved in `docs/screenshots/`, 0 console errors, 0 page errors, 0 horizontal overflow at 1440px and 375px; `npm test`: 9/9 passed.
  9. *(This commit)* — **Step 8 (Docs):** Updated `README.md`, `docs/ARCHITECTURE.md`, `SUBMISSION.md`, and this `docs/ai-session-log.md`. `docs/AI_WORKFLOW.md` left untouched.

## Minor mistakes caught during the run
- Initial security test passed Alice's valid cookie alongside a malformed cookie header via the helper, returning `200` instead of `401`; switched that assertion to raw `fetch`.
- Initial Playwright `setTheme` attempted a pointer click on `.theme-toggle` while `#share-dialog` backdrop blocked it; updated helper to trigger click via DOM when inside modal capture steps.
- `scripts/verify-e2e.js` initially imported a file named `tmp-sample.docx`, which appears in dashboard screenshots as `"Imported tmp-sample"`.

## Deferred / out of scope
- Version history, presence indicators, `.docx` tables/images + append preview summary, slash menu, floating selection toolbar, real-time co-editing, SHA-256 hashed session tokens, self-serve signup, live deployment URL, walkthrough video.
