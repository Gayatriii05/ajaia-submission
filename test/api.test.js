const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { createApp } = require('../src/server');

let server, base;
before(async () => {
  server = createApp(':memory:').listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const CSRF = { 'X-Requested-With': 'AjaiaDocs' };

async function login(email) {
  const res = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...CSRF },
    body: JSON.stringify({ email, password: 'password123' }),
  });
  assert.equal(res.status, 200);
  const cookie = res.headers.get('set-cookie').split(';')[0];
  return (path, opts = {}) => {
    const method = opts.method || 'GET';
    const mutating = method !== 'GET' && method !== 'HEAD';
    return fetch(base + path, {
      ...opts,
      headers: {
        ...(mutating ? CSRF : {}),
        ...(opts.json ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.headers || {}),
        cookie,
      },
      body: opts.json ? JSON.stringify(opts.json) : opts.body,
    });
  };
}

test('requires login and rejects bad credentials', async () => {
  assert.equal((await fetch(`${base}/api/docs`)).status, 401);
  const bad = await fetch(`${base}/api/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...CSRF },
    body: JSON.stringify({ email: 'alice@ajaia.test', password: 'nope' }),
  });
  assert.equal(bad.status, 401);
});

test('create, rename, edit and reopen a document with formatting preserved and scripts stripped', async () => {
  const alice = await login('alice@ajaia.test');
  const { id } = await (await alice('/api/docs', { method: 'POST', json: { title: 'Plan' } })).json();
  const html = '<h1>Hi</h1><p><strong>bold</strong> <em>it</em> <u>un</u></p><ul><li>a</li></ul><script>alert(1)</script>';
  const patch = await alice(`/api/docs/${id}`, { method: 'PATCH', json: { title: 'Plan v2', content: html } });
  assert.equal(patch.status, 200);
  const doc = await (await alice(`/api/docs/${id}`)).json();
  assert.equal(doc.title, 'Plan v2');
  assert.match(doc.content, /<h1>Hi<\/h1>/);
  assert.match(doc.content, /<strong>bold<\/strong>/);
  assert.match(doc.content, /<u>un<\/u>/);
  assert.match(doc.content, /<ul><li>a<\/li><\/ul>/);
  assert.doesNotMatch(doc.content, /script/);
});

test('validates titles', async () => {
  const alice = await login('alice@ajaia.test');
  const { id } = await (await alice('/api/docs', { method: 'POST', json: {} })).json();
  const res = await alice(`/api/docs/${id}`, { method: 'PATCH', json: { title: '   ' } });
  assert.equal(res.status, 400);
});

test('sharing: private by default, viewer is read-only, editor can edit, revoke removes access', async () => {
  const alice = await login('alice@ajaia.test');
  const bob = await login('bob@ajaia.test');
  const carol = await login('carol@ajaia.test');
  const { id } = await (await alice('/api/docs', { method: 'POST', json: { title: 'Secret' } })).json();

  assert.equal((await bob(`/api/docs/${id}`)).status, 404);

  assert.equal((await alice(`/api/docs/${id}/share`, { method: 'POST', json: { email: 'bob@ajaia.test', role: 'viewer' } })).status, 200);
  const list = await (await bob('/api/docs')).json();
  const entry = list.shared.find((d) => d.id === id);
  assert.equal(entry.role, 'viewer');
  assert.equal(entry.ownerName, 'Alice Johnson');
  assert.ok(!list.owned.some((d) => d.id === id));

  assert.equal((await bob(`/api/docs/${id}`, { method: 'PATCH', json: { content: '<p>x</p>' } })).status, 403);
  assert.equal((await bob(`/api/docs/${id}/share`, { method: 'POST', json: { email: 'carol@ajaia.test' } })).status, 403);
  assert.equal((await bob(`/api/docs/${id}`, { method: 'DELETE' })).status, 403);

  await alice(`/api/docs/${id}/share`, { method: 'POST', json: { email: 'bob@ajaia.test', role: 'editor' } });
  assert.equal((await bob(`/api/docs/${id}`, { method: 'PATCH', json: { content: '<p>from bob</p>' } })).status, 200);
  assert.match((await (await alice(`/api/docs/${id}`)).json()).content, /from bob/);

  assert.equal((await carol(`/api/docs/${id}`)).status, 404);

  const bobId = (await (await alice(`/api/docs/${id}`)).json()).shares[0].id;
  await alice(`/api/docs/${id}/share/${bobId}`, { method: 'DELETE' });
  assert.equal((await bob(`/api/docs/${id}`)).status, 404);

  const bad = await alice(`/api/docs/${id}/share`, { method: 'POST', json: { email: 'nobody@x.test' } });
  assert.equal(bad.status, 404);
});

function upload(name, content) {
  const form = new FormData();
  form.append('file', new Blob([content]), name);
  return form;
}

test('file import: .txt and .md become documents; unsupported types rejected', async () => {
  const alice = await login('alice@ajaia.test');

  let res = await alice('/api/import', { method: 'POST', body: upload('notes.txt', 'First para\n\nSecond <b>para</b>') });
  assert.equal(res.status, 201);
  let doc = await (await alice(`/api/docs/${(await res.json()).id}`)).json();
  assert.equal(doc.title, 'notes');
  assert.match(doc.content, /<p>First para<\/p><p>Second &lt;b&gt;para&lt;\/b&gt;<\/p>/);

  res = await alice('/api/import', { method: 'POST', body: upload('readme.md', '# Title\n\n- one\n- **two**') });
  assert.equal(res.status, 201);
  doc = await (await alice(`/api/docs/${(await res.json()).id}`)).json();
  assert.match(doc.content, /<h1>Title<\/h1>/);
  assert.match(doc.content, /<li><strong>two<\/strong><\/li>/);

  res = await alice('/api/import', { method: 'POST', body: upload('evil.exe', 'x') });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /Unsupported file type/);

  res = await alice('/api/import', { method: 'POST', body: upload('bad.docx', 'not a real docx') });
  assert.equal(res.status, 400);
});

test('security: headers, CSRF, sanitizer classes/links, session expiry, cookie edge cases, rate limit', async () => {
  // Security headers
  const root = await fetch(`${base}/`);
  assert.match(root.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(root.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(root.headers.get('x-frame-options'), 'DENY');
  assert.equal(root.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');

  // CSRF: missing header & bad Origin blocked
  const noCsrf = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'alice@ajaia.test', password: 'password123' }),
  });
  assert.equal(noCsrf.status, 403);

  const badOrigin = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...CSRF, Origin: 'https://evil.example' },
    body: JSON.stringify({ email: 'alice@ajaia.test', password: 'password123' }),
  });
  assert.equal(badOrigin.status, 403);

  // Sanitizer: strip unsafe classes/attrs, preserve ql-* classes, add rel=noopener noreferrer
  const alice = await login('alice@ajaia.test');
  const { id } = await (await alice('/api/docs', { method: 'POST', json: { title: 'Sec' } })).json();
  const dirtyHtml = '<p class="hidden ql-align-center">hi</p><a href="https://example.com">link</a><a href="javascript:alert(1)">bad</a><img src=x onerror=alert(1)>';
  await alice(`/api/docs/${id}`, { method: 'PATCH', json: { content: dirtyHtml } });
  const doc = await (await alice(`/api/docs/${id}`)).json();
  assert.match(doc.content, /class="ql-align-center"/);
  assert.doesNotMatch(doc.content, /hidden/);
  assert.match(doc.content, /rel="noopener noreferrer"/);
  assert.doesNotMatch(doc.content, /javascript:/);
  assert.doesNotMatch(doc.content, /onerror/);

  // Cookie parser tolerates malformed percent-encoding and "=" in unrelated cookie
  const tricky = await fetch(`${base}/api/me`, { headers: { cookie: 'bad=%E0%A4%A; foo=a=b=c' } });
  assert.equal(tricky.status, 401);

  // Invalid userId on unshare returns 400
  const badDel = await alice(`/api/docs/${id}/share/notanumber`, { method: 'DELETE' });
  assert.equal(badDel.status, 400);

  // Overlong password rejected before scrypt
  const longPw = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...CSRF },
    body: JSON.stringify({ email: 'alice@ajaia.test', password: 'x'.repeat(200) }),
  });
  assert.equal(longPw.status, 400);

  // Rate limit + expired session + Secure cookie in production on isolated app
  const prodApp = createApp(':memory:', { env: 'production', maxLoginAttempts: 2 });
  const prodServer = prodApp.listen(0);
  await new Promise((r) => prodServer.once('listening', r));
  const prodBase = `http://127.0.0.1:${prodServer.address().port}`;
  try {
    const okLogin = await fetch(`${prodBase}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...CSRF },
      body: JSON.stringify({ email: 'carol@ajaia.test', password: 'password123' }),
    });
    assert.equal(okLogin.status, 200);
    assert.match(okLogin.headers.get('set-cookie'), /; Secure/);

    // Force session expiry in DB
    const token = okLogin.headers.get('set-cookie').split(';')[0].split('=')[1];
    prodApp.db.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?').run('2000-01-01T00:00:00.000Z', token);
    const expiredRes = await fetch(`${prodBase}/api/me`, { headers: { cookie: `session=${token}` } });
    assert.equal(expiredRes.status, 401);

    // Rate limit triggers 429 on 3rd attempt
    for (let i = 0; i < 2; i++) {
      await fetch(`${prodBase}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...CSRF },
        body: JSON.stringify({ email: 'bob@ajaia.test', password: 'wrong' }),
      });
    }
    const limited = await fetch(`${prodBase}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...CSRF },
      body: JSON.stringify({ email: 'bob@ajaia.test', password: 'password123' }),
    });
    assert.equal(limited.status, 429);
  } finally {
    prodServer.close();
  }
});

test('export: Markdown and standalone HTML, invalid format 400, role enforcement', async () => {
  const alice = await login('alice@ajaia.test');
  const bob = await login('bob@ajaia.test');
  const carol = await login('carol@ajaia.test');
  const { id } = await (await alice('/api/docs', { method: 'POST', json: { title: 'Export <Demo>!' } })).json();
  const html = '<h2>Section</h2><p><strong>Bold</strong>, <em>italic</em>, <s>old</s>, and <a href="https://example.com">link</a>.</p><ul><li>One</li><li>Two</li></ul><ol><li>First</li></ol><blockquote>Quote line</blockquote><pre><code>const x = 1 &lt; 2;</code></pre>';
  await alice(`/api/docs/${id}`, { method: 'PATCH', json: { content: html } });

  // Unauthenticated & unauthorized
  assert.equal((await fetch(`${base}/api/docs/${id}/export?format=md`)).status, 401);
  assert.equal((await carol(`/api/docs/${id}/export?format=md`)).status, 404);
  assert.equal((await alice(`/api/docs/${id}/export?format=pdf`)).status, 400);

  // Share to Bob as viewer -> viewer CAN export
  await alice(`/api/docs/${id}/share`, { method: 'POST', json: { email: 'bob@ajaia.test', role: 'viewer' } });
  const mdRes = await bob(`/api/docs/${id}/export?format=md`);
  assert.equal(mdRes.status, 200);
  assert.match(mdRes.headers.get('content-disposition'), /attachment; filename="export-demo\.md"/);
  const md = await mdRes.text();
  assert.match(md, /^# Export <Demo>!/m);
  assert.match(md, /## Section/);
  assert.match(md, /\*\*Bold\*\*, \*italic\*, ~~old~~, and \[link\]\(https:\/\/example\.com\)\./);
  assert.match(md, /- One\n- Two/);
  assert.match(md, /1\. First/);
  assert.match(md, /> Quote line/);
  assert.match(md, /```\nconst x = 1 < 2;\n```/);

  const htmlRes = await alice(`/api/docs/${id}/export?format=html`);
  assert.equal(htmlRes.status, 200);
  assert.match(htmlRes.headers.get('content-disposition'), /attachment; filename="export-demo\.html"/);
  const exportedHtml = await htmlRes.text();
  assert.match(exportedHtml, /<!DOCTYPE html>/);
  assert.match(exportedHtml, /<title>Export &lt;Demo&gt;!<\/title>/);
  assert.match(exportedHtml, /<h2>Section<\/h2>/);
  assert.match(exportedHtml, /rel="noopener noreferrer"/);
});

test('conflict safety: stale updatedAt returns 409 with latest content; force save overwrites', async () => {
  const alice = await login('alice@ajaia.test');
  const bob = await login('bob@ajaia.test');
  const { id } = await (await alice('/api/docs', { method: 'POST', json: { title: 'Shared Draft' } })).json();
  await alice(`/api/docs/${id}/share`, { method: 'POST', json: { email: 'bob@ajaia.test', role: 'editor' } });

  const initial = await (await alice(`/api/docs/${id}`)).json();
  const bobView = await (await bob(`/api/docs/${id}`)).json();
  assert.equal(initial.updatedAt, bobView.updatedAt);

  // Alice saves with matching updatedAt -> 200 and strictly newer timestamp
  const aliceSave = await alice(`/api/docs/${id}`, {
    method: 'PATCH',
    json: { content: '<p>Alice edit</p>', updatedAt: initial.updatedAt },
  });
  assert.equal(aliceSave.status, 200);
  const { updatedAt: aliceTs } = await aliceSave.json();
  assert.notEqual(aliceTs, initial.updatedAt);

  // Bob saves with stale updatedAt -> 409 and Alice's content is preserved
  const stale = await bob(`/api/docs/${id}`, {
    method: 'PATCH',
    json: { content: '<p>Bob stale edit</p>', updatedAt: bobView.updatedAt },
  });
  assert.equal(stale.status, 409);
  const conflict = await stale.json();
  assert.equal(conflict.updatedAt, aliceTs);
  assert.match(conflict.content, /Alice edit/);
  assert.match((await (await alice(`/api/docs/${id}`)).json()).content, /Alice edit/);

  // Force save without updatedAt ("Keep mine") -> 200
  const force = await bob(`/api/docs/${id}`, {
    method: 'PATCH',
    json: { content: '<p>Bob kept edit</p>' },
  });
  assert.equal(force.status, 200);
  assert.match((await (await alice(`/api/docs/${id}`)).json()).content, /Bob kept edit/);
});

// Minimal valid ZIP writer (STORE method, Node 22 built-in zlib.crc32) for OOXML .docx test fixture.
function makeZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const dataBuf = Buffer.from(text, 'utf8');
    const crc = zlib.crc32(dataBuf) >>> 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8); // STORE
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    localParts.push(local, nameBuf, dataBuf);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + dataBuf.length;
  }
  const cdSize = centralParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(entries).length, 8);
  eocd.writeUInt16LE(Object.keys(entries).length, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function makeSampleDocx() {
  return makeZip({
    '[Content_Types].xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '</Types>',
    '_rels/.rels':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>',
    'word/_rels/document.xml.rels':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>',
    'word/styles.xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>' +
      '</w:styles>',
    'word/document.xml':
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Quarterly Report</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t xml:space="preserve">Revenue is </w:t></w:r>' +
      '<w:r><w:rPr><w:b/></w:rPr><w:t>up</w:t></w:r>' +
      '<w:r><w:t xml:space="preserve"> and </w:t></w:r>' +
      '<w:r><w:rPr><w:i/></w:rPr><w:t>steady</w:t></w:r><w:r><w:t>.</w:t></w:r></w:p>' +
      '</w:body></w:document>',
  });
}

test('file import: real .docx fixture converts heading and inline formatting; append respects roles', async () => {
  const alice = await login('alice@ajaia.test');
  const bob = await login('bob@ajaia.test');
  const docxBuf = makeSampleDocx();

  const res = await alice('/api/import', { method: 'POST', body: upload('report.docx', docxBuf) });
  assert.equal(res.status, 201);
  const { id, title } = await res.json();
  assert.equal(title, 'report');

  const doc = await (await alice(`/api/docs/${id}`)).json();
  assert.match(doc.content, /<h1>Quarterly Report<\/h1>/);
  assert.match(doc.content, /<strong>up<\/strong>/);
  assert.match(doc.content, /<em>steady<\/em>/);

  // Append returns appendedHtml + updatedAt; viewer cannot append (403)
  await alice(`/api/docs/${id}/share`, { method: 'POST', json: { email: 'bob@ajaia.test', role: 'viewer' } });
  const denied = await bob(`/api/docs/${id}/import`, { method: 'POST', body: upload('extra.txt', 'Nope') });
  assert.equal(denied.status, 403);

  const appended = await alice(`/api/docs/${id}/import`, { method: 'POST', body: upload('extra.txt', 'Appended line') });
  assert.equal(appended.status, 200);
  const appData = await appended.json();
  assert.match(appData.appendedHtml, /<p>Appended line<\/p>/);
  assert.ok(appData.updatedAt && appData.updatedAt !== doc.updatedAt);
});
