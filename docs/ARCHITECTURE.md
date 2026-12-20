# Architecture note

## Shape of the system

One Node process serves both the `/api/*` JSON API and the static vanilla-JS frontend. SQLite (`node:sqlite`, `DatabaseSync`) stores all state. There is no build step or CDN runtime dependency: Quill `2.0.3` and the `Inter` + `Newsreader` variable WOFF2 fonts are vendored under `public/vendor/`.

| Layer | Choice | Why |
|---|---|---|
| Server | Express 4 + `multer` 2.x | Small, familiar, zero extra framework overhead for ~14 routes. |
| Storage | `node:sqlite` (built into Node 22) | Real relational integrity (FK cascades, WAL mode) with zero native builds or paid services. `--experimental-sqlite` in scripts keeps Node 22.5–22.12 compatible. |
| Editor | Quill 2, vendored locally | Rich formatting (`header`, `bold`, `italic`, `underline`, `strike`, `list`, `link`, `blockquote`, `code`, `code-block`) aligned with the server sanitizer. |
| Frontend | Vanilla JS, hash routing, CSS custom properties | Three views do not justify React or a bundler. External `theme-init.js` prevents flash-of-wrong-theme under `script-src 'self'`. |
| Export | Hand-written `src/export.js` | Zero-dependency HTML → Markdown and standalone HTML converters operating on already-sanitized HTML. |

## Data model

- `users(id, email UNIQUE, name, password_hash)` — seeded with Alice, Bob, Carol (`scrypt` + 16-byte random salt, guarded `timingSafeEqual`).
- `sessions(token PRIMARY KEY, user_id FK CASCADE, created_at, expires_at)` — 7-day TTL enforced server-side on every request (with safe `ALTER TABLE` migration for older DBs).
- `documents(id, owner_id FK CASCADE, title, content, created_at, updated_at)` — `content` is allow-list sanitized HTML; timestamps are strictly monotonic ISO-8601 millisecond strings (`nextUpdatedAt`).
- `shares(document_id FK CASCADE, user_id FK CASCADE, role CHECK('viewer'|'editor'), PK(document_id, user_id))`.

## Access control & security

- Every document route resolves access through `getAccess(docId, user)`, returning `{ doc, role }` (`owner` | `editor` | `viewer`) or throwing **`404`** (avoiding ID enumeration).
  - Read & export: `owner`, `editor`, `viewer`.
  - Edit & append import: `owner`, `editor` (`403` for `viewer`).
  - Delete, share, unshare: `owner` only (`403` otherwise).
- **CSP & headers:** `default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'` (Quill positioning), `img-src 'self' data: https:`, `font-src 'self'`, `frame-ancestors 'none'`, plus `nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy`.
- **CSRF:** Mutating `/api/*` requests (`POST`/`PATCH`/`PUT`/`DELETE`) require `X-Requested-With: AjaiaDocs` and validate `Origin` host against `Host` when present.
- **Auth hardening:** In-memory per-`IP|email` login rate limiter (10 attempts / 15 min → `429`), 128-char password cap before `scrypt`, `Secure` cookie + `trust proxy` when `NODE_ENV=production`.
- **Sanitization:** `sanitize-html` allow-list strips scripts, event handlers, and `javascript:` URLs, restricts classes to `ql-*` patterns Quill emits, and transforms `<a>` tags to add `rel="noopener noreferrer" target="_blank"`.
- **Tradeoff — `/api/users`:** Left readable by any authenticated user (including viewers) to keep email autocomplete frictionless in the demo. In production this should be restricted to owners or prefix-searched server-side.
- **Tradeoff — raw session tokens:** `sessions.token` is not SHA-256 hashed in SQLite; acceptable for a take-home demo, noted as a production hardening step.

## Key engineering decisions

- **Optimistic concurrency (`409`):** `PATCH /api/docs/:id` accepts optional `updatedAt`. An atomic `UPDATE ... WHERE id = ? AND updated_at = ?` rejects stale writes with `409 Conflict` plus the latest server copy. The UI opens a **Reload latest / Keep mine** modal instead of silently clobbering edits.
- **HTML storage + safe dashboard snippets:** Storing sanitized HTML keeps imports/exports direct. `GET /api/docs` derives complete top-level blocks (`previewHtml`) and plain `wordCount` so cards show rich previews without mid-tag truncation.
- **Non-destructive append import:** `POST /api/docs/:id/import` returns `appendedHtml` and `updatedAt`; the editor inserts the delta at the end via `quill.updateContents` so undo history and concurrent typing survive.
- **UI resilience:** Sticky toolbar offset is synced dynamically via `ResizeObserver` (`--topbar-h`) rather than a hardcoded pixel height, preventing header/toolbar overlap on 375px viewports.

## Verification

- `npm test` — 9 API tests on in-memory SQLite: auth, CRUD + formatting + script stripping, validation, full share lifecycle, `.txt`/`.md`/real OOXML `.docx` import + append role checks, security headers/CSRF/sanitizer/expiry/cookie-edge/rate-limit, Markdown & HTML export, and `409` conflict handling.
- `node --experimental-sqlite scripts/verify-e2e.js` — Playwright end-to-end check against local Microsoft Edge verifying fonts, zero console/page errors, zero horizontal overflow at `1440px` and `375px` (light & dark), full Alice → Bob → Carol sharing lifecycle, `.docx` upload, delete+undo, command palette, and `409` conflict dialog.
