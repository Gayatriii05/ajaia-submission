const express = require('express');
const multer = require('multer');
const mammoth = require('mammoth');
const { marked } = require('marked');
const sanitizeHtml = require('sanitize-html');
const crypto = require('node:crypto');
const path = require('node:path');
const { openDb, verifyPassword } = require('./db');
const { htmlToMarkdown, htmlToStandaloneDocument, safeFilename } = require('./export');

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const SUPPORTED_EXT = ['.txt', '.md', '.docx'];
const MAX_TITLE = 200;
const MAX_CONTENT = 2 * 1024 * 1024;
const MAX_PASSWORD = 128;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;
const CSRF_HEADER = 'x-requested-with';
const CSRF_VALUE = 'AjaiaDocs';
const STATE_CHANGING = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

const QL_CLASS_RE = /^ql-(indent-[1-9]|align-(center|right|justify)|direction-rtl|syntax|code-block|code-block-container)$/;

const SANITIZE = {
  allowedTags: ['h1', 'h2', 'h3', 'p', 'br', 'strong', 'em', 'u', 's', 'ul', 'ol', 'li', 'blockquote', 'a', 'pre', 'code', 'span'],
  allowedAttributes: {
    a: ['href', 'rel', 'target'],
    li: ['data-list'],
  },
  allowedClasses: {
    '*': [QL_CLASS_RE],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  transformTags: {
    a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer', target: '_blank' }, true),
  },
};
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const clean = (html) => sanitizeHtml(html, SANITIZE);
const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const raw = trimmed.slice(eq + 1);
    try {
      out[key] = decodeURIComponent(raw);
    } catch {
      // Ignore malformed percent-encoding instead of failing the request.
    }
  }
  return out;
}

// Guarantees strictly advancing ISO-8601 millisecond timestamps even for sub-ms edits.
function nextUpdatedAt(prev) {
  const nowMs = Date.now();
  const prevMs = prev ? Date.parse(prev) : 0;
  return new Date(Number.isFinite(prevMs) && prevMs >= nowMs ? prevMs + 1 : nowMs).toISOString();
}

async function fileToHtml(file) {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!SUPPORTED_EXT.includes(ext)) {
    throw new HttpError(400, `Unsupported file type "${ext || 'unknown'}". Supported: ${SUPPORTED_EXT.join(', ')}`);
  }
  let html;
  if (ext === '.docx') {
    try {
      html = (await mammoth.convertToHtml({ buffer: file.buffer })).value;
    } catch {
      throw new HttpError(400, 'Could not read this .docx file. Is it a valid Word document?');
    }
  } else if (ext === '.md') {
    html = marked.parse(file.buffer.toString('utf8'));
  } else {
    html = file.buffer
      .toString('utf8')
      .split(/\r?\n\r?\n/)
      .filter((p) => p.trim())
      .map((p) => `<p>${escapeHtml(p).replace(/\r?\n/g, '<br>')}</p>`)
      .join('');
  }
  html = clean(html);
  if (!html.trim()) throw new HttpError(400, 'The file appears to be empty.');
  return html;
}

function createApp(dbPath = ':memory:', opts = {}) {
  const db = openDb(dbPath);
  const app = express();
  const isProd = (opts.env || process.env.NODE_ENV) === 'production';
  const maxLoginAttempts = opts.maxLoginAttempts || LOGIN_MAX_ATTEMPTS;
  const loginAttempts = new Map(); // key: `${ip}|${email}` -> { count, resetAt }

  if (isProd) app.set('trust proxy', 1);

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES } });
  app.use(express.json({ limit: '3mb' }));

  // ---- security headers ----
  app.use((_req, res, next) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // ---- CSRF protection for state-changing API routes ----
  // Requires a custom header (blocks cross-site form submits) and checks Origin when sent.
  app.use('/api', (req, _res, next) => {
    if (!STATE_CHANGING.has(req.method)) return next();
    if (req.get(CSRF_HEADER) !== CSRF_VALUE) {
      return next(new HttpError(403, 'Missing or invalid security header. Please refresh and try again.'));
    }
    const origin = req.get('origin');
    if (origin) {
      try {
        if (new URL(origin).host !== req.get('host')) {
          return next(new HttpError(403, 'Cross-origin request blocked.'));
        }
      } catch {
        return next(new HttpError(403, 'Invalid Origin header.'));
      }
    }
    next();
  });

  // ---- auth ----
  app.use((req, _res, next) => {
    const token = parseCookies(req.headers.cookie).session;
    if (token) {
      const nowIso = new Date().toISOString();
      req.user = db
        .prepare(
          'SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?'
        )
        .get(token, nowIso);
      if (!req.user) {
        db.prepare('DELETE FROM sessions WHERE token = ? AND expires_at <= ?').run(token, nowIso);
      }
    }
    next();
  });
  const requireUser = (req, _res, next) => (req.user ? next() : next(new HttpError(401, 'Please sign in.')));

  const cookieFlags = (maxAge) =>
    `HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${isProd ? '; Secure' : ''}`;

  function checkLoginRateLimit(key) {
    const now = Date.now();
    if (loginAttempts.size > 5000) {
      for (const [k, v] of loginAttempts) if (v.resetAt <= now) loginAttempts.delete(k);
    }
    const entry = loginAttempts.get(key);
    if (!entry || entry.resetAt <= now) return;
    if (entry.count >= maxLoginAttempts) {
      throw new HttpError(429, 'Too many login attempts. Please wait a few minutes and try again.');
    }
  }
  function recordLoginFailure(key) {
    const now = Date.now();
    const entry = loginAttempts.get(key);
    if (!entry || entry.resetAt <= now) {
      loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    } else {
      entry.count += 1;
    }
  }

  app.post('/api/login', (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string') throw new HttpError(400, 'Email and password are required.');
    if (password.length > MAX_PASSWORD) throw new HttpError(400, `Password must be ${MAX_PASSWORD} characters or fewer.`);
    const normalizedEmail = email.trim().toLowerCase();
    const rateKey = `${req.ip || 'unknown'}|${normalizedEmail}`;
    checkLoginRateLimit(rateKey);
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(normalizedEmail);
    if (!user || !verifyPassword(password, user.password_hash)) {
      recordLoginFailure(rateKey);
      throw new HttpError(401, 'Wrong email or password.');
    }
    loginAttempts.delete(rateKey);
    const token = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, user.id, expiresAt);
    res.setHeader('Set-Cookie', `session=${token}; ${cookieFlags(Math.floor(SESSION_TTL_MS / 1000))}`);
    res.json({ id: user.id, email: user.email, name: user.name });
  });

  app.post('/api/logout', (req, res) => {
    const token = parseCookies(req.headers.cookie).session;
    if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    res.setHeader('Set-Cookie', `session=; ${cookieFlags(0)}`);
    res.json({ ok: true });
  });

  app.get('/api/me', requireUser, (req, res) => res.json(req.user));

  // ---- access helper ----
  // Returns { doc, role } where role is 'owner' | 'editor' | 'viewer'; throws 404 if no access.
  function getAccess(docId, user) {
    const id = Number(docId);
    if (!Number.isInteger(id)) throw new HttpError(404, 'Document not found.');
    const doc = db.prepare('SELECT d.*, u.name AS owner_name FROM documents d JOIN users u ON u.id = d.owner_id WHERE d.id = ?').get(id);
    if (!doc) throw new HttpError(404, 'Document not found.');
    if (doc.owner_id === user.id) return { doc, role: 'owner' };
    const share = db.prepare('SELECT role FROM shares WHERE document_id = ? AND user_id = ?').get(id, user.id);
    if (!share) throw new HttpError(404, 'Document not found.'); // 404 rather than 403: don't leak existence
    return { doc, role: share.role };
  }
  const canEdit = (role) => role === 'owner' || role === 'editor';

  function validateTitle(title) {
    if (typeof title !== 'string') throw new HttpError(400, 'Title cannot be empty.');
    const cleaned = title.replace(/[\u0000-\u001F\u007F]/g, '').trim();
    if (!cleaned) throw new HttpError(400, 'Title cannot be empty.');
    if (cleaned.length > MAX_TITLE) throw new HttpError(400, `Title must be ${MAX_TITLE} characters or fewer.`);
    return cleaned;
  }

  function extractSnippet(html = '') {
    const text = html
      .replace(/<\/(p|h[1-6]|li|blockquote|pre)>/gi, ' ')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/\s+/g, ' ')
      .trim();
    const wordCount = text ? text.split(' ').length : 0;
    // Keep only complete top-level blocks so preview HTML never truncates mid-tag.
    const blocks = clean(html).match(/<(h[1-3]|p|ul|ol|blockquote|pre)\b[^>]*>[\s\S]*?<\/\1>/gi) || [];
    let previewHtml = '';
    for (const block of blocks) {
      if (previewHtml.length + block.length > 900 && previewHtml.length > 0) break;
      previewHtml += block;
      if (previewHtml.length >= 600) break;
    }
    return {
      excerpt: text.length > 180 ? text.slice(0, 177) + '…' : text,
      wordCount,
      previewHtml,
    };
  }

  const summary = (d, role, extra = {}) => ({
    id: d.id, title: d.title, updatedAt: d.updated_at, ownerId: d.owner_id, ownerName: d.owner_name, role, ...extra,
  });

  // ---- documents ----
  app.get('/api/docs', requireUser, (req, res) => {
    const owned = db
      .prepare('SELECT d.*, u.name AS owner_name FROM documents d JOIN users u ON u.id = d.owner_id WHERE d.owner_id = ? ORDER BY d.updated_at DESC, d.id DESC')
      .all(req.user.id);
    const shareStmt = db.prepare(
      'SELECT u.id, u.name, s.role FROM shares s JOIN users u ON u.id = s.user_id WHERE s.document_id = ? ORDER BY u.name'
    );
    const shared = db
      .prepare(
        `SELECT d.*, u.name AS owner_name, s.role AS share_role FROM shares s
         JOIN documents d ON d.id = s.document_id JOIN users u ON u.id = d.owner_id
         WHERE s.user_id = ? ORDER BY d.updated_at DESC, d.id DESC`
      )
      .all(req.user.id);
    res.json({
      owned: owned.map((d) => summary(d, 'owner', { ...extractSnippet(d.content), sharedWith: shareStmt.all(d.id) })),
      shared: shared.map((d) => summary(d, d.share_role, extractSnippet(d.content))),
    });
  });

  app.post('/api/docs', requireUser, (req, res) => {
    const title = req.body?.title === undefined ? 'Untitled document' : validateTitle(req.body.title);
    const ts = nextUpdatedAt();
    const r = db.prepare('INSERT INTO documents (owner_id, title, created_at, updated_at) VALUES (?, ?, ?, ?)').run(req.user.id, title, ts, ts);
    res.status(201).json({ id: Number(r.lastInsertRowid), title, updatedAt: ts });
  });

  app.get('/api/docs/:id/export', requireUser, (req, res) => {
    const { doc } = getAccess(req.params.id, req.user);
    const format = String(req.query.format || '').toLowerCase();
    const safeHtml = clean(doc.content);
    if (format === 'md' || format === 'markdown') {
      const md = htmlToMarkdown(doc.title, safeHtml);
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFilename(doc.title, 'md')}"`);
      return res.send(md);
    }
    if (format === 'html') {
      const html = htmlToStandaloneDocument(doc.title, safeHtml);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFilename(doc.title, 'html')}"`);
      return res.send(html);
    }
    throw new HttpError(400, 'Unsupported export format. Use "md" or "html".');
  });

  app.get('/api/docs/:id', requireUser, (req, res) => {
    const { doc, role } = getAccess(req.params.id, req.user);
    const shares =
      role === 'owner'
        ? db
            .prepare('SELECT u.id, u.email, u.name, s.role FROM shares s JOIN users u ON u.id = s.user_id WHERE s.document_id = ? ORDER BY u.name')
            .all(doc.id)
        : undefined;
    res.json({ ...summary(doc, role), content: doc.content, shares });
  });

  app.patch('/api/docs/:id', requireUser, (req, res) => {
    const { doc, role } = getAccess(req.params.id, req.user);
    if (!canEdit(role)) throw new HttpError(403, 'You have view-only access to this document.');
    const { title, content, updatedAt: expectedUpdatedAt } = req.body || {};
    let newTitle = doc.title;
    let newContent = doc.content;
    let changed = false;
    if (title !== undefined) { newTitle = validateTitle(title); changed = true; }
    if (content !== undefined) {
      if (typeof content !== 'string') throw new HttpError(400, 'Content must be a string.');
      if (content.length > MAX_CONTENT) throw new HttpError(413, 'Document is too large to save.');
      newContent = clean(content);
      changed = true;
    }
    if (!changed) return res.json({ ok: true, title: doc.title, updatedAt: doc.updated_at });

    const conflictResponse = (latest) =>
      res.status(409).json({
        error: 'Someone else edited this document.',
        updatedAt: latest.updated_at,
        title: latest.title,
        content: latest.content,
      });

    if (expectedUpdatedAt !== undefined) {
      if (typeof expectedUpdatedAt !== 'string') throw new HttpError(400, 'updatedAt must be a string.');
      if (expectedUpdatedAt !== doc.updated_at) return conflictResponse(doc);
      const updatedAt = nextUpdatedAt(doc.updated_at);
      const info = db
        .prepare('UPDATE documents SET title = ?, content = ?, updated_at = ? WHERE id = ? AND updated_at = ?')
        .run(newTitle, newContent, updatedAt, doc.id, expectedUpdatedAt);
      if (info.changes === 0) {
        const latest = db.prepare('SELECT title, content, updated_at FROM documents WHERE id = ?').get(doc.id);
        return conflictResponse(latest);
      }
      return res.json({ ok: true, title: newTitle, updatedAt });
    }

    const updatedAt = nextUpdatedAt(doc.updated_at);
    db.prepare('UPDATE documents SET title = ?, content = ?, updated_at = ? WHERE id = ?').run(newTitle, newContent, updatedAt, doc.id);
    res.json({ ok: true, title: newTitle, updatedAt });
  });

  app.delete('/api/docs/:id', requireUser, (req, res) => {
    const { doc, role } = getAccess(req.params.id, req.user);
    if (role !== 'owner') throw new HttpError(403, 'Only the owner can delete a document.');
    db.prepare('DELETE FROM documents WHERE id = ?').run(doc.id);
    res.json({ ok: true });
  });

  // ---- sharing ----
  app.get('/api/users', requireUser, (req, res) => {
    res.json(db.prepare('SELECT id, email, name FROM users WHERE id != ? ORDER BY name').all(req.user.id));
  });

  app.post('/api/docs/:id/share', requireUser, (req, res) => {
    const { doc, role } = getAccess(req.params.id, req.user);
    if (role !== 'owner') throw new HttpError(403, 'Only the owner can share this document.');
    const { email, role: newRole = 'editor' } = req.body || {};
    if (typeof email !== 'string' || !email.trim()) throw new HttpError(400, 'Enter an email address.');
    if (!['viewer', 'editor'].includes(newRole)) throw new HttpError(400, 'Role must be viewer or editor.');
    const target = db.prepare('SELECT id, email, name FROM users WHERE email = ?').get(email.trim().toLowerCase());
    if (!target) throw new HttpError(404, 'No user with that email. Try alice@, bob@ or carol@ajaia.test.');
    if (target.id === req.user.id) throw new HttpError(400, 'You already own this document.');
    db.prepare(
      'INSERT INTO shares (document_id, user_id, role) VALUES (?, ?, ?) ON CONFLICT(document_id, user_id) DO UPDATE SET role = excluded.role'
    ).run(doc.id, target.id, newRole);
    res.json({ ...target, role: newRole });
  });

  app.delete('/api/docs/:id/share/:userId', requireUser, (req, res) => {
    const { doc, role } = getAccess(req.params.id, req.user);
    if (role !== 'owner') throw new HttpError(403, 'Only the owner can change sharing.');
    const userId = Number(req.params.userId);
    if (!Number.isInteger(userId) || userId <= 0) throw new HttpError(400, 'Invalid user ID.');
    db.prepare('DELETE FROM shares WHERE document_id = ? AND user_id = ?').run(doc.id, userId);
    res.json({ ok: true });
  });

  // ---- file import ----
  app.post('/api/import', requireUser, upload.single('file'), wrap(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Choose a file to upload.');
    const html = await fileToHtml(req.file);
    const safeName = req.file.originalname.replace(/^.*[\\/]/, '');
    const title = path.basename(safeName, path.extname(safeName)).replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, MAX_TITLE) || 'Imported document';
    const ts = nextUpdatedAt();
    const r = db.prepare('INSERT INTO documents (owner_id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(req.user.id, title, html, ts, ts);
    res.status(201).json({ id: Number(r.lastInsertRowid), title, updatedAt: ts });
  }));

  app.post('/api/docs/:id/import', requireUser, upload.single('file'), wrap(async (req, res) => {
    const { doc, role } = getAccess(req.params.id, req.user);
    if (!canEdit(role)) throw new HttpError(403, 'You have view-only access to this document.');
    if (!req.file) throw new HttpError(400, 'Choose a file to upload.');
    const html = await fileToHtml(req.file);
    const merged = doc.content + html;
    const updatedAt = nextUpdatedAt(doc.updated_at);
    db.prepare('UPDATE documents SET content = ?, updated_at = ? WHERE id = ?').run(merged, updatedAt, doc.id);
    res.json({ ok: true, content: merged, appendedHtml: html, updatedAt });
  }));

  // ---- static + errors ----
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found.')));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof multer.MulterError) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? `File is too large (max ${MAX_UPLOAD_BYTES / 1024 / 1024} MB).` : err.message;
      return res.status(400).json({ error: msg });
    }
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
    if (err instanceof SyntaxError && err.status === 400) return res.status(400).json({ error: 'Invalid JSON body.' });
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on our side.' });
  });

  app.db = db;
  return app;
}

module.exports = { createApp };

if (require.main === module) {
  const dbPath = process.env.DB_PATH || path.join(__dirname, '..', 'data.sqlite');
  const port = process.env.PORT || 3000;
  const app = createApp(dbPath);
  const server = app.listen(port, () => console.log(`Ajaia Docs running on http://localhost:${port}`));
  const shutdown = () => {
    server.close(() => {
      try { app.db.close(); } catch { /* ignore */ }
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
