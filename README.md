# Ajaia Docs

A small collaborative document editor: create and edit rich-text documents, import files, and share with other users. Built for the Ajaia AI-Native Full Stack assignment.

**Live URL:** _(add after deploying, see "Deploy" below)_

## Demo accounts

| Email | Password |
|---|---|
| alice@ajaia.test | password123 |
| bob@ajaia.test | password123 |
| carol@ajaia.test | password123 |

Alice already owns a sample document. To see sharing work: sign in as Alice, open it, click **Share**, add `bob@ajaia.test`, then sign in as Bob (use a private window to keep both sessions open) and look under "Shared with me".

## Run locally

Needs Node 22.5 or newer (the app uses Node's built-in SQLite, so there is nothing native to compile).

```bash
npm install
npm start          # http://localhost:3000
npm test           # automated API tests
```

Optional env vars: `PORT` (default 3000), `DB_PATH` (default `./data.sqlite`). The database file and seed users are created on first start.

## What works

- Create, rename (click the title), edit and reopen documents. Changes autosave about 0.8s after you stop typing; the header shows the save state.
- Formatting: bold, italic, underline, headings 1-3, bulleted and numbered lists, clear formatting.
- File import: **.txt, .md, .docx** (max 5 MB). From the dashboard it creates a new document. Inside a document ("Import into doc") it appends the file's content. Supported types are shown in the UI.
- Sharing: the owner shares by email with **Can edit** or **Can view**. The dashboard separates "My documents" from "Shared with me" and labels each with a badge. Viewers get a read-only editor. Only the owner can share, unshare or delete.
- Persistence: SQLite. Documents are stored as sanitized HTML, so formatting survives refresh and restart.
- Validation and errors: empty or overlong titles, oversize or unsupported files, corrupt .docx, invalid JSON, expired sessions, and failed saves (the editor keeps your text and retries).

## What is not done

- No live co-editing. Two people editing at once means last save wins.
- No signup. Users are seeded, and passwords are demo-only.
- Import keeps text, headings, bold/italic/underline and lists. Images and tables in a .docx are dropped.
- No version history, comments or export.

## With another 2-4 hours

1. Real-time collaboration (Yjs with Quill bindings) plus presence indicators.
2. Version history with restore, and Markdown/PDF export.
3. Proper auth (signup, hashed sessions with CSRF protection) and a "share by link" option.
4. Browser-level tests (Playwright) for the editor flows.

## Deploy

A `Dockerfile` and `render.yaml` are included. On Render: New → Blueprint → connect the repo. Any Docker host works the same way (Fly.io, Railway).

Note: free hosts usually have an ephemeral disk, so the SQLite file resets on redeploy and the seed data comes back. For anything permanent, mount a volume at `/data`.

## Layout

```
src/db.js        schema, seed users, password hashing
src/server.js    Express app: auth, documents, sharing, import
public/          vanilla JS frontend (Quill editor vendored in public/vendor)
test/            node:test API tests
docs/            architecture note, AI workflow note, screenshot
```
