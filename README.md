# Ajaia Docs

A lightweight collaborative document editor with an editorial UI, autosave, optimistic conflict safety, Markdown/HTML export, file import, and role-based sharing. Built for the Ajaia AI-Native Full Stack assignment.

**Live URL:** _(add after deploying, see "Deploy" below)_

## Demo accounts

| Email | Password | Quick-login chip |
|---|---|---|
| alice@ajaia.test | password123 | Alice (Owner demo) |
| bob@ajaia.test | password123 | Bob (Collaborator) |
| carol@ajaia.test | password123 | Carol (Collaborator) |

Alice starts with a sample document (**Welcome to Ajaia Docs**). Use the one-click demo chips on the sign-in screen to jump straight in, share a document with `bob@ajaia.test` (Can edit or Can view), then open a private window and sign in as Bob to see it under **Shared with me**.

## Run locally

Requires Node **22.5 or newer** (`node:sqlite` is built in, so there is nothing native to compile). Scripts pass `--experimental-sqlite` so the app works cleanly on Node 22.5–22.12 as well as 22.13+.

```bash
npm install
npm start          # http://localhost:3000
npm test           # 9 automated API tests (node:test)
```

Optional browser verification (uses Playwright devDependency with local Microsoft Edge):

```bash
node --experimental-sqlite scripts/verify-e2e.js
```

Optional env vars: `PORT` (default `3000`), `DB_PATH` (default `./data.sqlite`), `NODE_ENV=production` (enables `trust proxy` and `Secure` cookie flag). The SQLite file and seed users are created on first start.

## What works

- **Editorial UI & theming:** Self-hosted variable fonts (`Inter` + `Newsreader` in `public/vendor/fonts/`, zero CDN), light and dark mode with `localStorage` persistence and `prefers-color-scheme` support, responsive from 375px mobile to 1440px desktop, `prefers-reduced-motion` support.
- **Documents & formatting:** Create, rename, edit, autosave (debounced 0.8s with animated save pill), reopen, and undoable soft-delete (confirmation modal + 6s Undo toast). Formatting: H1–H3, bold, italic, underline, strikethrough, ordered & bulleted lists, blockquote, code block, link, clear formatting, undo/redo buttons, live word/character count & reading time, and a collapsible heading outline sidebar.
- **Dashboard & navigation:** Mini-paper preview cards with sanitized HTML snippets, collaborator avatar stacks, search filter, sort (updated / title / words), grid/list toggle, skeleton loaders, inline SVG empty states, and a **Command Palette (`Ctrl/Cmd+K`)** for creating docs, jumping between docs, importing, toggling theme, or signing out.
- **File import:** `.txt`, `.md`, and `.docx` (max 5 MB) via button or drag-and-drop zone with upload progress. From the dashboard it creates a new document; inside the editor (**Append**) it inserts converted content at the end without wiping existing typing or undo history.
- **Export:** Download any accessible document as **Markdown (`.md`)** or standalone **HTML (`.html`)** via the editor's Export menu.
- **Sharing & access control:** Owner shares by email with **Can edit** or **Can view** (Enter submits), upgrades/downgrades roles, removes access, or copies a share link (enforced server-side). Owned vs shared documents are clearly separated with role badges. Unauthorized users receive `404` so document IDs cannot be probed.
- **Conflict safety:** Saves and renames send the document's millisecond ISO `updatedAt`. Stale writes return `409 Conflict` and prompt a **Reload latest / Keep mine** dialog instead of silently overwriting another collaborator's work.
- **Security baseline:** `multer` 2.x, in-memory login rate limiting (`429`) + max password length, server-enforced `sessions.expires_at` (7-day TTL), `Secure` cookie + `trust proxy` when `NODE_ENV=production`, strict CSP (`script-src 'self'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, CSRF protection via required `X-Requested-With: AjaiaDocs` header + `Origin` check on mutating API routes, `ql-*`-only sanitizer class allow-list, and `rel="noopener noreferrer"` on links.
- **Verification:** 9 `node:test` API tests (including a pure-Node valid OOXML `.docx` import fixture, Markdown/HTML export, `409` conflicts, CSRF, rate limiting, and session expiry) plus an end-to-end Playwright script covering Alice → Bob → Carol flows and 16 responsive screenshots in `docs/screenshots/`.

## Known limitations & tradeoffs

- **No live co-editing.** Conflict safety (`409`) prevents silent overwrites, but there is no CRDT/WebSocket real-time cursor syncing.
- **`GET /api/users` is available to any signed-in user** (including viewers) to keep demo email autocomplete simple.
- **Session tokens are stored raw in SQLite** (expiry is enforced server-side, tokens are not SHA-256 hashed).
- **No self-serve signup.** Users are seeded with demo passwords.
- **`.docx` import drops images and tables** because the HTML sanitizer allow-list omits `<img>` and `<table>`.

## Next steps

1. **Version history** — periodic snapshots on idle saves with side-panel preview and restore (owner/editor).
2. **Presence indicators** — polling heartbeat showing active collaborators as avatars in the editor header.
3. **Import polish** — preserve sanitized `.docx` tables/images and show a preview summary before appending.
4. **Editor ergonomics** — slash command menu (`/`) and floating selection formatting bar.
5. **Real-time collaboration** — Yjs + WebSocket bindings for simultaneous editing.
6. **Hardening for production** — persistent disk volume, SHA-256 hashed session tokens, signup flow, and scoped user directory.

## Deploy

A `Dockerfile` and `render.yaml` are included. On Render: **New → Blueprint → connect the repo**. Any Docker host works the same way (Fly.io, Railway).

Note: free hosts usually have an ephemeral disk, so the SQLite file resets on redeploy and seed data comes back. For persistent storage, mount a volume at `/data` and set `NODE_ENV=production`.

## Layout

```
src/db.js              SQLite schema, migrations, seed users, guarded password hashing
src/server.js          Express API: security headers, CSRF, rate limit, auth, CRUD, conflict 409, sharing, import, export
src/export.js          Zero-dependency HTML → Markdown and standalone HTML converters
public/                Vanilla JS SPA, Atelier Editorial CSS system, self-hosted fonts & Quill 2
public/theme-init.js   CSP-safe synchronous theme initializer
test/api.test.js       node:test API tests (includes valid .docx fixture, export, 409, security)
scripts/verify-e2e.js  Playwright E2E flow and responsive screenshot generator
docs/                  Architecture note, AI session log, AI workflow draft, screenshots/
```
