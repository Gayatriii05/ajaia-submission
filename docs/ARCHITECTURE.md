# Architecture note

## Shape of the thing

One Node process serves a JSON API and the static frontend. SQLite holds everything. There is no build step, so reviewers can clone, `npm install` and run.

| Layer | Choice | Why |
|---|---|---|
| Server | Express 4 | Small and familiar; the API is about a dozen routes. |
| Storage | `node:sqlite` (built into Node 22) | Real relational data (users, documents, shares) with zero native dependencies or services to pay for. |
| Editor | Quill 2, vendored locally | Gives the required formatting with a working toolbar in minutes, and no CDN dependency at review time. |
| Frontend | Vanilla JS, hash routing | Three screens do not justify a framework or a build pipeline. |

## Data model

- `users(id, email, name, password_hash)`, seeded with three demo users (scrypt hashes).
- `documents(id, owner_id, title, content, created_at, updated_at)`. `content` is sanitized HTML.
- `shares(document_id, user_id, role)` with role `viewer` or `editor`. Primary key on the pair, so re-sharing updates the role.
- `sessions(token, user_id)` for cookie login.

## Access logic

Every document route goes through one function, `getAccess`, which returns the document plus the caller's role (`owner`, `editor`, `viewer`) or throws. Routes then check the role: edit needs owner or editor; share, unshare and delete need owner. A user with no access gets a 404, not a 403, so document IDs cannot be probed. The same role is sent to the client, which disables the editor and hides buttons, but the server is the real gate and the tests cover it.

## Decisions and tradeoffs

- **Store HTML, not Quill Delta.** HTML is readable in the database, easy to import into from .md/.docx, and easy to export later. The cost is that it must be sanitized, so every write goes through an allow-list (`sanitize-html`), and tests check that scripts are stripped.
- **Autosave with debounce instead of a Save button.** It matches how people expect a doc tool to behave. On failure the editor keeps the text, shows the state and retries.
- **Last write wins.** Real-time collaboration was the obvious stretch goal, but it would have eaten the time needed to get the core flows reliable. Sharing with edit/view roles shows the access model without it.
- **Import converts server-side.** `.txt` is escaped into paragraphs, `.md` goes through `marked`, `.docx` through `mammoth`; all output is sanitized. Type and size are checked before parsing.
- **Seeded users and a simple login** rather than signup. The assignment allows it and the time is better spent on documents and sharing.
- **Dependencies stay few** (express, multer, mammoth, marked, sanitize-html, quill) and all free.

## Testing

`npm test` runs API tests against an in-memory database: auth, create/rename/edit/reopen with formatting preserved, sanitization, title validation, the full share lifecycle (private by default, viewer read-only, editor can edit, revoke, unknown user), and file import including rejected types. The editor UI was checked separately in a headless browser: type, bold, autosave, reload, share.
