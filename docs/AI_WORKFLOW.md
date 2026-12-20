# AI workflow note

> DRAFT: I (Claude) wrote the build facts below from what actually happened in this session. Please read it, correct anything that doesn't match how you worked, and add your own prompts and decisions before submitting. Reviewers are grading your judgment, so it should be in your voice.

## Tools used

- Claude (chat/agent session) for scoping, writing the code, tests and docs, and running them.
- _Add anything else you used (Copilot, Cursor, ChatGPT, Loom's AI notes, etc.)._

## Where AI sped things up

- Turning the brief into a scoped plan and a data model in the first few minutes.
- Writing the Express API, the SQLite schema and the vanilla JS frontend in one pass.
- Generating the test suite and a headless-browser check of the main flow.
- Drafting the README and architecture note.

## What I changed or rejected

Fill this in honestly. Things that happened in the build you can point to:

- The first test run failed because `node --test test/` didn't pick up the folder; the script was changed to a glob.
- A first browser check failed because my selector clicked the wrong "Sign in" text (a paragraph, not the button). That was a test bug, not an app bug.
- Quill was first loaded from a CDN; it was changed to a vendored local copy so the app doesn't depend on a third party at review time.
- Autosave retry logic was rewritten after review: the first version could leave a stale timer after a failed save.
- _Add your own: anything you cut, simplified, or disagreed with, and why (for example, skipping real-time collaboration)._

## How correctness was verified

- Automated: 5 API tests (auth, edit and persistence with formatting, sanitization, validation, sharing permissions, file import). All pass.
- Manual/headless: typed text, applied bold, waited for autosave, reloaded and confirmed formatting and renamed title persisted, then shared with Bob. No console errors.
- A real .docx (heading, bold text, bullet list) was imported and came through as `h1`, `strong` and `ul`.
- _Add what you checked by hand: viewing as Bob, a viewer trying to edit, a bad file upload, mobile width._
