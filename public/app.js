(() => {
  const $ = (id) => document.getElementById(id);
  const views = ['login', 'list', 'editor'];
  let me = null;
  let quill = null;
  let current = null; // { id, role, title, shares, updatedAt }
  let saveTimer = null;
  let dirty = false;
  let saving = false;
  let inFlightSave = null;
  let loadingContent = false;
  let navSeq = 0;

  // ---------- helpers ----------
  function clearEditorState() {
    clearTimeout(saveTimer);
    saveTimer = null;
    dirty = false;
    current = null;
    document.title = 'Ajaia Docs';
  }

  async function api(path, opts = {}) {
    const method = opts.method || 'GET';
    const headers = {};
    if (method !== 'GET' && method !== 'HEAD') headers['X-Requested-With'] = 'AjaiaDocs';
    const init = { method, headers, credentials: 'same-origin' };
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
      clearEditorState();
      if (location.hash !== '#/login') location.hash = '#/login';
    }
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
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

  const fmtDate = (s) => {
    if (!s) return '';
    const iso = s.includes('T') ? (s.endsWith('Z') ? s : s + 'Z') : s.replace(' ', 'T') + 'Z';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? s : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  };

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
      if (location.hash === '#/' || !location.hash) {
        route();
      } else {
        location.hash = '#/';
      }
    } catch (err) {
      $('login-error').textContent = err.message;
    }
  });
  $('logout').addEventListener('click', async () => {
    clearEditorState();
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
      formats: ['header', 'bold', 'italic', 'underline', 'strike', 'list', 'link', 'blockquote', 'code', 'code-block'],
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

  function save() {
    if (inFlightSave) return inFlightSave;
    if (!current || !dirty || current.role === 'viewer') return Promise.resolve();
    const docRef = current;
    saving = true;
    let failed = false;
    let retryable = true;
    clearTimeout(saveTimer);
    saveTimer = null;
    const rawHtml = quill.getSemanticHTML();
    // Preserve &nbsp; inside code blocks while normalizing regular spacing.
    const payload = {
      content: rawHtml.replace(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>)|&nbsp;/g, (m, code) => code || ' '),
    };
    dirty = false;
    setStatus('Saving…');
    inFlightSave = api(`/api/docs/${docRef.id}`, { method: 'PATCH', json: payload })
      .then((res) => {
        if (current === docRef && res?.updatedAt) current.updatedAt = res.updatedAt;
        if (current === docRef) setStatus(dirty ? 'Unsaved changes…' : 'All changes saved');
      })
      .catch((err) => {
        failed = true;
        if (current !== docRef) return;
        if (err.status === 401) {
          retryable = false;
          return;
        }
        if (err.status === 403 || err.status === 404) {
          retryable = false;
          dirty = false;
          const msg = err.status === 403
            ? 'Access revoked — changes cannot be saved.'
            : 'Document no longer exists — changes cannot be saved.';
          setStatus(err.status === 403 ? 'Access denied' : 'Document removed');
          toast(msg, true);
          return;
        }
        dirty = true;
        setStatus('Not saved. Retrying…');
        toast(err.message, true);
      })
      .finally(() => {
        saving = false;
        inFlightSave = null;
        if (current === docRef && dirty && retryable) {
          saveTimer = setTimeout(save, failed ? 4000 : 800);
        }
      });
    return inFlightSave;
  }

  async function flushSave() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (inFlightSave) await inFlightSave;
    if (current && dirty && current.role !== 'viewer') {
      await save();
    }
    if (location.hash.indexOf('#/doc/') !== 0) current = null;
  }
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  async function openDoc(id) {
    ensureQuill();
    clearTimeout(saveTimer);
    saveTimer = null;
    const seq = ++navSeq;
    let d;
    try { d = await api(`/api/docs/${id}`); } catch (err) {
      if (seq !== navSeq) return;
      toast(err.message, true);
      if (me) location.hash = '#/';
      return;
    }
    if (seq !== navSeq) return;
    current = { id: d.id, role: d.role, title: d.title, shares: d.shares, updatedAt: d.updatedAt };
    show('editor');
    loadingContent = true;
    quill.setContents(quill.clipboard.convert({ html: d.content || '' }), 'silent');
    quill.history.clear();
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
    if ($('share-dialog').open) $('share-dialog').close();
  }

  async function renameDoc() {
    if (!current) return;
    const docRef = current;
    const title = $('title').value.trim();
    if (!title) { $('title').value = docRef.title; toast('Title cannot be empty.', true); return; }
    if (title === docRef.title) return;
    try {
      const r = await api(`/api/docs/${docRef.id}`, { method: 'PATCH', json: { title } });
      if (current === docRef) {
        current.title = title;
        if (r?.updatedAt) current.updatedAt = r.updatedAt;
        document.title = `${title} – Ajaia Docs`;
        setStatus(dirty ? 'Unsaved changes…' : 'All changes saved');
      }
    } catch (err) {
      toast(err.message, true);
      if (current === docRef) $('title').value = current.title;
    }
  }
  $('title').addEventListener('change', renameDoc);
  $('title').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });

  $('append-file').addEventListener('change', async (e) => {
    if (!current) return;
    const docRef = current;
    await flushSave();
    const r = await uploadTo(`/api/docs/${docRef.id}/import`, e.target);
    if (r && current === docRef) {
      if (r.updatedAt) current.updatedAt = r.updatedAt;
      const Delta = Quill.import('delta');
      const end = Math.max(0, quill.getLength() - 1);
      const inserted = quill.clipboard.convert({ html: r.appendedHtml || r.content });
      const patch = new Delta().retain(end);
      if (end > 0) patch.insert('\n');
      quill.updateContents(patch.concat(inserted), 'user');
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
      sel.addEventListener('change', async () => {
        const ok = await addShare(s.email, sel.value);
        if (!ok) sel.value = s.role;
      });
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
      return true;
    } catch (err) {
      $('share-error').textContent = err.message;
      return false;
    }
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
  $('share-form').addEventListener('submit', (e) => {
    e.preventDefault();
    addShare($('share-email').value, $('share-role').value);
  });
  $('share-done').addEventListener('click', () => $('share-dialog').close());

  route();
})();
