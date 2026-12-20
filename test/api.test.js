const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/server');

let server, base;
before(async () => {
  server = createApp(':memory:').listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function login(email) {
  const res = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'password123' }),
  });
  assert.equal(res.status, 200);
  const cookie = res.headers.get('set-cookie').split(';')[0];
  return (path, opts = {}) =>
    fetch(base + path, {
      ...opts,
      headers: { ...(opts.json ? { 'Content-Type': 'application/json' } : {}), cookie },
      body: opts.json ? JSON.stringify(opts.json) : opts.body,
    });
}

test('requires login and rejects bad credentials', async () => {
  assert.equal((await fetch(`${base}/api/docs`)).status, 401);
  const bad = await fetch(`${base}/api/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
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
