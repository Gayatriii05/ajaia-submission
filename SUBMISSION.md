# Submission

## Links
- Live product: _(paste URL after deploying)_
- Walkthrough video: _(paste URL; also put it in `video-url.txt`)_

## Test accounts
- `alice@ajaia.test` / `password123` (owns sample document)
- `bob@ajaia.test` / `password123`
- `carol@ajaia.test` / `password123`

One-click demo chips on the login screen fill and sign in automatically.

## Included in this repository

| Path | What it is |
|---|---|
| `src/db.js` | SQLite schema, migrations, seed users, guarded scrypt helpers |
| `src/server.js` | Express app: security headers, CSRF, rate limit, auth, CRUD, `409` conflicts, sharing, import, export |
| `src/export.js` | Zero-dependency HTML → Markdown and standalone HTML converters |
| `public/index.html` | App shell (login, dashboard, editor, share/delete/conflict/command-palette dialogs) |
| `public/theme-init.js` | CSP-safe synchronous light/dark theme initializer |
| `public/style.css` | Atelier Editorial design system (tokens, light/dark, motion, responsive 375–1440px) |
| `public/app.js` | Vanilla JS client (routing, autosave + conflicts, outline, Cmd+K, drag-drop import, undo delete, export menu) |
| `public/vendor/quill.js`, `public/vendor/quill.snow.css` | Vendored Quill 2.0.3 |
| `public/vendor/fonts/inter-latin.woff2` | Self-hosted Inter variable font |
| `public/vendor/fonts/newsreader-latin.woff2`, `newsreader-italic-latin.woff2` | Self-hosted Newsreader variable fonts |
| `test/api.test.js` | 9 `node:test` API tests (auth, CRUD, sharing, real `.docx` import, security, export, `409` conflict) |
| `scripts/verify-e2e.js` | Playwright E2E flow + responsive screenshot script |
| `package.json`, `package-lock.json` | Dependencies (`multer` 2.x, `playwright` devDependency) and scripts |
| `Dockerfile`, `render.yaml` | Deployment configuration |
| `.gitignore` | Ignores `node_modules`, `data.sqlite*`, `*.log` |
| `README.md` | Setup, features, known limitations, next steps, deploy guide |
| `docs/ARCHITECTURE.md` | Architecture decisions and tradeoffs |
| `docs/AI_WORKFLOW.md` | Prior AI workflow draft (left untouched for you to write in your voice) |
| `docs/ai-session-log.md` | Running log of Phase 1–2 prompts, changes, fixes, and deferred scope |
| `docs/screenshot-editor-share.png` | Original baseline screenshot (before Phase 2 UI overhaul) |
| `docs/screenshots/*.png` | 16 Playwright screenshots (1440px & 375px, light & dark) |
| `video-url.txt` | Walkthrough video URL placeholder |
| `SUBMISSION.md` | This file |

## Status
- **Tests:** `npm test` passes (9/9).
- **E2E:** `node --experimental-sqlite scripts/verify-e2e.js` passes (0 console/page errors, 0 horizontal overflow across 1440px & 375px, 16 screenshots saved).
- **Deferred (documented as Next steps in README):** version history, presence indicators, `.docx` table/image import + append preview, slash menu, floating selection toolbar, real-time co-editing.
