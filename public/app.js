(() => {
  const $ = (id) => document.getElementById(id);
  const views = ['login', 'list', 'editor'];
  let me = null;
  let quill = null;
  let current = null; // { id, role, title }
  let saveTimer = null;
  let dirty = false;
  let saving = false;
  let loadingContent = false;

  // ---------- helpers ----------
  async function api(path, opts = {}) {
    const init = { method: opts.method || 'GET', headers: {}, credentials: 'same-origin' };
    if (opts.json !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.json);
    }
    if (opts.form) init.body = opts.form;
    let res;
    try {
      res = await fetch(path, init);
    } catch {
      throw new Error('Network problem. Check your connection and try again.');
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== '/api/login') {
      me = null;
      location.hash = '#/login';
    }
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  let toastTimer;
  function toast(msg, bad = false) {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.className = ''), 3500);
  }

  function show(name) {
    views.forEach((v) => $('view-' + v).classList.toggle('hidden', v !== name));
  }

  const fmtDate = (s) => new Date(s.replace(' ', 'T') + 'Z').toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

  // ---------- routing ----------
  async function route() {
    await flushSave();
    const hash = location.hash || '#/';
    if (!me) {
      try { me = await api('/api/me'); } catch { me = null; }
    }
    if (!me) {
      if (hash !== '#/login') location.hash = '#/login';
      show('login');
      return;
    }
    const m = hash.match(/^#\/doc\/(\d+)$/);
    if (m) return openDoc(Number(m[1]));
    if (hash === '#/login') { location.hash = '#/'; return; }
    return renderList();
  }
  window.addEventListener('hashchange', route);

  // ---------- login ----------
  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('login-error').textContent = '';
    try {
      me = await api('/api/login', { method: 'POST', json: { email: $('login-email').value, password: $('login-password').value } });
      location.hash = '#/';
      route();
    } catch (err) {
      $('login-error').textContent = err.message;
    }
  });
  $('logout').addEventListener('click', async () => {
    await api('/api/logout', { method: 'POST' }).catch(() => {});
    me = null;
    location.hash = '#/login';
  });

  // ---------- list ----------
  function docRow(d, withDelete) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = `#/doc/${d.id}`;
    a.textContent = d.title;
    const meta = document.createElement('span');
    meta.className = 'muted small';
    meta.textContent = (d.role === 'owner' ? '' : `from ${d.ownerName} · `) + fmtDate(d.updatedAt);
    const badge = document.createElement('span');
    badge.className = 'badge' + (d.role === 'owner' ? '' : ' shared');
    badge.textContent = d.role === 'owner' ? 'Owner' : d.role === 'editor' ? 'Shared · can edit' : 'Shared · view only';
    li.append(a, meta, badge);
    if (withDelete) {
      const del = document.createElement('button');
      del.className = 'del';
      del.textContent = 'Delete';
      del.addEventListener('click', async () => {
        if (!confirm(`Delete "${d.title}"? This also removes it for anyone it is shared with.`)) return;
        try { await api(`/api/docs/${d.id}`, { method: 'DELETE' }); renderList(); } catch (err) { toast(err.message, true); }
      });
      li.append(del);
    }
    return li;
  }

  function fill(ul, docs, emptyText, withDelete) {
    ul.replaceChildren();
    if (!docs.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = emptyText;
      ul.append(li);
    }
    docs.forEach((d) => ul.append(docRow(d, withDelete)));
  }

  async function renderList() {
    show('list');
    $('who').textContent = `${me.name} (${me.email})`;
    try {
      const { owned, shared } = await api('/api/docs');
      fill($('owned'), owned, 'No documents yet. Create one or import a file.', true);
      fill($('shared'), shared, 'Nothing has been shared with you yet.', false);
    } catch (err) { toast(err.message, true); }
  }

  $('new-doc').addEventListener('click', async () => {
    try {
      const d = await api('/api/docs', { method: 'POST', json: {} });
      location.hash = `#/doc/${d.id}`;
    } catch (err) { toast(err.message, true); }
  });

  async function uploadTo(url, input) {
    const file = input.files[0];
    input.value = '';
    if (!file) return null;
    const form = new FormData();
    form.append('file', file);
    try { return await api(url, { method: 'POST', form }); } catch (err) { toast(err.message, true); return null; }
  }

  $('import-file').addEventListener('change', async (e) => {
    const d = await uploadTo('/api/import', e.target);
    if (d) { toast(`Imported "${d.title}"`); location.hash = `#/doc/${d.id}`; }
  });

  // ---------- editor ----------
  function ensureQuill() {
    if (quill) return;
    quill = new Quill('#editor', {
      theme: 'snow',
      modules: { toolbar: '#toolbar' },
      formats: ['header', 'bold', 'italic', 'underline', 'list'],
      placeholder: 'Start typing…',
    });
    quill.on('text-change', (_d, _o, source) => {
      if (loadingContent || source !== 'user') return;
      markDirty();
    });
  }

  function setStatus(s) { $('save-status').textContent = s; }

  function markDirty() {
    dirty = true;
    setStatus('Unsaved changes…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 800);
  }

  async function save() {
    if (!current || !dirty || saving || current.role === 'viewer') return;
    saving = true;
    let failed = false;
    clearTimeout(saveTimer);
    const payload = { content: quill.getSemanticHTML().replace(/&nbsp;/g, ' ') };
    dirty = false;
    setStatus('Saving…');
    try {
      await api(`/api/docs/${current.id}`, { method: 'PATCH', json: payload });
      setStatus(dirty ? 'Unsaved changes…' : 'All changes saved');
    } catch (err) {
      dirty = true;
      failed = true;
      setStatus('Not saved. Retrying…');
      toast(err.message, true);
    } finally {
      saving = false;
      if (dirty) saveTimer = setTimeout(save, failed ? 4000 : 800);
    }
  }

  async function flushSave() {
    if (current && dirty) { clearTimeout(saveTimer); await save(); }
    if (location.hash.indexOf('#/doc/') !== 0) current = null;
  }
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  async function openDoc(id) {
    ensureQuill();
    let d;
    try { d = await api(`/api/docs/${id}`); } catch (err) {
      toast(err.message, true);
      location.hash = '#/';
      return;
    }
    current = { id: d.id, role: d.role, title: d.title, shares: d.shares };
    show('editor');
    loadingContent = true;
    quill.setContents(quill.clipboard.convert({ html: d.content || '' }), 'silent');
    loadingContent = false;
    dirty = false;
    const editable = d.role !== 'viewer';
    quill.enable(editable);
    $('title').value = d.title;
    $('title').disabled = !editable;
    $('share-btn').classList.toggle('hidden', d.role !== 'owner');
    $('append-btn').classList.toggle('hidden', !editable);
    const badge = $('role-badge');
    badge.textContent = d.role === 'owner' ? 'Owner' : d.role === 'editor' ? `Shared by ${d.ownerName} · can edit` : `Shared by ${d.ownerName} · view only`;
    badge.className = 'badge' + (d.role === 'owner' ? '' : ' shared');
    setStatus(editable ? 'All changes saved' : 'View only');
    document.title = `${d.title} – Ajaia Docs`;
  }

  async function renameDoc() {
    const title = $('title').value.trim();
    if (!title) { $('title').value = current.title; toast('Title cannot be empty.', true); return; }
    if (title === current.title) return;
    try {
      await api(`/api/docs/${current.id}`, { method: 'PATCH', json: { title } });
      current.title = title;
      document.title = `${title} – Ajaia Docs`;
      setStatus('All changes saved');
    } catch (err) { toast(err.message, true); $('title').value = current.title; }
  }
  $('title').addEventListener('change', renameDoc);
  $('title').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });

  $('append-file').addEventListener('change', async (e) => {
    await flushSave();
    const r = await uploadTo(`/api/docs/${current.id}/import`, e.target);
    if (r) {
      loadingContent = true;
      quill.setContents(quill.clipboard.convert({ html: r.content }), 'silent');
      loadingContent = false;
      toast('File content added to the end of the document.');
    }
  });

  // ---------- sharing ----------
  function renderShares() {
    const ul = $('share-list');
    ul.replaceChildren();
    if (!current.shares.length) {
      const li = document.createElement('li');
      li.className = 'muted';
      li.textContent = 'Not shared with anyone yet.';
      ul.append(li);
    }
    current.shares.forEach((s) => {
      const li = document.createElement('li');
      const who = document.createElement('span');
      who.className = 'who';
      who.textContent = `${s.name} (${s.email})`;
      const sel = document.createElement('select');
      sel.setAttribute('aria-label', `Access for ${s.name}`);
      [['editor', 'Can edit'], ['viewer', 'Can view']].forEach(([v, l]) => {
        const o = new Option(l, v, false, v === s.role);
        sel.add(o);
      });
      sel.addEventListener('change', () => addShare(s.email, sel.value));
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'del';
      rm.textContent = 'Remove';
      rm.addEventListener('click', async () => {
        try {
          await api(`/api/docs/${current.id}/share/${s.id}`, { method: 'DELETE' });
          current.shares = current.shares.filter((x) => x.id !== s.id);
          renderShares();
        } catch (err) { $('share-error').textContent = err.message; }
      });
      li.append(who, sel, rm);
      ul.append(li);
    });
  }

  async function addShare(email, role) {
    $('share-error').textContent = '';
    try {
      const s = await api(`/api/docs/${current.id}/share`, { method: 'POST', json: { email, role } });
      const i = current.shares.findIndex((x) => x.id === s.id);
      if (i >= 0) current.shares[i] = s; else current.shares.push(s);
      renderShares();
      $('share-email').value = '';
    } catch (err) { $('share-error').textContent = err.message; }
  }

  $('share-btn').addEventListener('click', async () => {
    $('share-error').textContent = '';
    try {
      const users = await api('/api/users');
      $('user-options').replaceChildren(...users.map((u) => { const o = document.createElement('option'); o.value = u.email; o.label = u.name; return o; }));
    } catch { /* suggestions are optional */ }
    renderShares();
    $('share-dialog').showModal();
  });
  $('share-add').addEventListener('click', () => addShare($('share-email').value, $('share-role').value));

  route();
})();
