(() => {
  const $ = (id) => document.getElementById(id);
  const views = ['login', 'list', 'editor'];

  // ---------- state ----------
  let me = null;
  let quill = null;
  let current = null; // { id, role, title, ownerId, ownerName, shares, updatedAt }
  let allDocs = { owned: [], shared: [] };
  let saveTimer = null;
  let dirty = false;
  let saving = false;
  let inFlightSave = null;
  let loadingContent = false;
  let navSeq = 0;
  let lastSavedAt = null;
  let relTimeTimer = null;
  let pendingDeletes = new Map(); // docId -> { timer, doc }
  let deleteTarget = null;
  let cmdItems = [];
  let cmdIndex = 0;
  let dashLayout = (() => {
    try { return localStorage.getItem('ajaia-layout') === 'list' ? 'list' : 'grid'; } catch { return 'grid'; }
  })();
  let outlineOpen = window.innerWidth > 980;

  // ---------- SVG icons ----------
  const ICON = {
    sun: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="4.2" y1="4.2" x2="6.3" y2="6.3"/><line x1="17.7" y1="17.7" x2="19.8" y2="19.8"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/><line x1="4.2" y1="19.8" x2="6.3" y2="17.7"/><line x1="17.7" y1="6.3" x2="19.8" y2="4.2"/></svg>',
    moon: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
    trash: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    alert: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
    emptyDocs: '<svg viewBox="0 0 96 72" width="84" height="64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="18" y="8" width="48" height="58" rx="6" fill="currentColor" fill-opacity="0.06"/><line x1="28" y1="22" x2="54" y2="22"/><line x1="28" y1="32" x2="56" y2="32" opacity="0.65"/><line x1="28" y1="41" x2="48" y2="41" opacity="0.5"/><circle cx="70" cy="48" r="14" fill="var(--surface)" stroke="currentColor"/><line x1="70" y1="42" x2="70" y2="54"/><line x1="64" y1="48" x2="76" y2="48"/></svg>',
    emptyShared: '<svg viewBox="0 0 96 72" width="84" height="64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="36" cy="30" r="11" fill="currentColor" fill-opacity="0.08"/><path d="M18 56c0-9 8-15 18-15s18 6 18 15"/><circle cx="64" cy="32" r="8" opacity="0.7"/><path d="M56 54c1-6 6-10 12-10 5 0 9 3 10 9" opacity="0.7"/></svg>',
    emptySearch: '<svg viewBox="0 0 96 72" width="84" height="64" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="44" cy="32" r="16" fill="currentColor" fill-opacity="0.06"/><line x1="56" y1="44" x2="68" y2="56"/><line x1="39" y1="32" x2="49" y2="32" opacity="0.6"/></svg>',
    docIcon: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
    plus: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
    upload: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
    logout: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
  };

  // ---------- theme ----------
  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('ajaia-theme', theme); } catch { /* ignore */ }
    const icon = theme === 'dark' ? ICON.sun : ICON.moon;
    const label = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
    document.querySelectorAll('.theme-toggle').forEach((btn) => {
      btn.innerHTML = icon;
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    });
  }
  function toggleTheme() {
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  }
  document.querySelectorAll('.theme-toggle').forEach((btn) => btn.addEventListener('click', toggleTheme));
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

  // Keep sticky editor toolbar flush below the topbar at all viewport widths.
  function observeTopbars() {
    const sync = () => {
      const visible = document.querySelector('#view-editor .editor-topbar');
      if (visible && visible.offsetHeight > 0) {
        document.documentElement.style.setProperty('--topbar-h', `${visible.offsetHeight}px`);
      }
    };
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(sync);
      document.querySelectorAll('[data-topbar]').forEach((el) => ro.observe(el));
    }
    window.addEventListener('resize', () => {
      sync();
      if (window.innerWidth <= 980 && outlineOpen && document.querySelector('.editor-workspace')) {
        setOutlineOpen(false);
      }
    });
  }
  observeTopbars();

  // ---------- deterministic avatars ----------
  const AVATAR_COLORS = ['indigo', 'emerald', 'amber', 'rose', 'sky', 'slate'];
  function avatarColor(seed = '') {
    let h = 0;
    for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
    return AVATAR_COLORS[h % AVATAR_COLORS.length];
  }
  function initials(name = '?') {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    return parts.length === 1 ? parts[0].slice(0, 2).toUpperCase() : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  function makeAvatar(name, sizeClass = 'sm', colorSeed) {
    const el = document.createElement('span');
    el.className = `avatar ${sizeClass}`;
    el.dataset.color = avatarColor(colorSeed || name);
    el.textContent = initials(name);
    el.title = name;
    el.setAttribute('aria-hidden', 'true');
    return el;
  }

  // ---------- helpers ----------
  function clearEditorState() {
    clearTimeout(saveTimer);
    saveTimer = null;
    clearInterval(relTimeTimer);
    relTimeTimer = null;
    dirty = false;
    conflictPaused = false;
    current = null;
    lastSavedAt = null;
    if ($('conflict-dialog')?.open) $('conflict-dialog').close();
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
      err.data = data;
      throw err;
    }
    return data;
  }

  function uploadWithProgress(url, file, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url, true);
      xhr.withCredentials = true;
      xhr.setRequestHeader('X-Requested-With', 'AjaiaDocs');
      if (xhr.upload && onProgress) {
        xhr.upload.addEventListener('progress', (e) => {
          if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
        });
      }
      xhr.addEventListener('load', () => {
        let data = {};
        try { data = JSON.parse(xhr.responseText || '{}'); } catch { /* ignore */ }
        if (xhr.status === 401) {
          me = null;
          clearEditorState();
          if (location.hash !== '#/login') location.hash = '#/login';
        }
        if (xhr.status >= 200 && xhr.status < 300) resolve(data);
        else {
          const err = new Error(data.error || `Upload failed (${xhr.status})`);
          err.status = xhr.status;
          reject(err);
        }
      });
      xhr.addEventListener('error', () => reject(new Error('Network problem during upload.')));
      const form = new FormData();
      form.append('file', file);
      xhr.send(form);
    });
  }

  function toast(msg, opts = {}) {
    const isBad = typeof opts === 'boolean' ? opts : Boolean(opts.bad);
    const region = $('toast-region');
    const el = document.createElement('div');
    el.className = 'toast ' + (isBad ? 'bad' : 'ok');
    el.setAttribute('role', isBad ? 'alert' : 'status');
    const icon = document.createElement('span');
    icon.className = 'toast-icon';
    icon.innerHTML = isBad ? ICON.alert : ICON.check;
    const text = document.createElement('span');
    text.className = 'toast-msg';
    text.textContent = msg;
    el.append(icon, text);
    let undoBtn = null;
    if (opts && typeof opts === 'object' && typeof opts.onUndo === 'function') {
      undoBtn = document.createElement('button');
      undoBtn.type = 'button';
      undoBtn.className = 'toast-undo';
      undoBtn.textContent = 'Undo';
      undoBtn.addEventListener('click', () => {
        opts.onUndo();
        el.remove();
      });
      el.append(undoBtn);
    }
    region.append(el);
    const ttl = undoBtn ? 6000 : isBad ? 4500 : 3200;
    setTimeout(() => el.remove(), ttl);
    return el;
  }

  function show(name) {
    views.forEach((v) => $('view-' + v).classList.toggle('hidden', v !== name));
    if (name === 'editor') {
      const bar = document.querySelector('#view-editor .editor-topbar');
      if (bar) document.documentElement.style.setProperty('--topbar-h', `${bar.offsetHeight}px`);
    }
  }

  function parseDate(s) {
    if (!s) return null;
    const iso = s.includes('T') ? (s.endsWith('Z') ? s : s + 'Z') : s.replace(' ', 'T') + 'Z';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  function fmtDate(s) {
    const d = parseDate(s);
    if (!d) return s || '';
    const diffSec = Math.round((Date.now() - d.getTime()) / 1000);
    if (diffSec < 45) return 'Just now';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)}d ago`;
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  function greeting() {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  }

  // Close dialogs on backdrop click.
  ['share-dialog', 'delete-dialog', 'cmd-dialog'].forEach((id) => {
    const dlg = $(id);
    if (!dlg) return;
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
  });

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
      document.title = 'Sign in – Ajaia Docs';
      return;
    }
    const m = hash.match(/^#\/doc\/(\d+)$/);
    if (m) return openDoc(Number(m[1]));
    if (hash === '#/login') { location.hash = '#/'; return; }
    return renderList();
  }
  window.addEventListener('hashchange', route);

  // ---------- login ----------
  async function performLogin(email, password) {
    $('login-error').textContent = '';
    const btn = $('login-submit');
    btn.disabled = true;
    btn.textContent = 'Signing in…';
    try {
      me = await api('/api/login', { method: 'POST', json: { email, password } });
      if (location.hash === '#/' || !location.hash) {
        route();
      } else {
        location.hash = '#/';
      }
    } catch (err) {
      $('login-error').textContent = err.message;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sign in';
    }
  }

  $('login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    performLogin($('login-email').value, $('login-password').value);
  });
  document.querySelectorAll('[data-demo-email]').forEach((chip) => {
    const email = chip.dataset.demoEmail;
    const av = chip.querySelector('.avatar');
    const nameMap = {
      'alice@ajaia.test': 'Alice Johnson',
      'bob@ajaia.test': 'Bob Martinez',
      'carol@ajaia.test': 'Carol Singh',
    };
    if (av && nameMap[email]) av.dataset.color = avatarColor(nameMap[email]);
    chip.addEventListener('click', () => {
      $('login-email').value = email;
      $('login-password').value = 'password123';
      performLogin(email, 'password123');
    });
  });

  async function doLogout() {
    flushPendingDeletes();
    clearEditorState();
    await api('/api/logout', { method: 'POST' }).catch(() => {});
    me = null;
    allDocs = { owned: [], shared: [] };
    location.hash = '#/login';
  }
  $('logout').addEventListener('click', doLogout);

  // ---------- dashboard ----------
  function showSkeletons(container, count = 3) {
    container.className = `doc-grid${dashLayout === 'list' ? ' is-list' : ''}`;
    container.replaceChildren();
    for (let i = 0; i < count; i++) {
      const card = document.createElement('div');
      card.className = 'skeleton-card';
      card.setAttribute('aria-hidden', 'true');
      card.innerHTML = '<div class="skel skel-top"></div><div class="skel-lines"><div class="skel skel-line"></div><div class="skel skel-line short"></div></div>';
      container.append(card);
    }
  }

  function filterAndSort(docs) {
    const q = $('doc-search').value.trim().toLowerCase();
    const sortBy = $('doc-sort').value;
    let out = docs.filter((d) => !pendingDeletes.has(d.id));
    if (q) {
      out = out.filter((d) =>
        d.title.toLowerCase().includes(q) ||
        (d.excerpt || '').toLowerCase().includes(q) ||
        (d.ownerName || '').toLowerCase().includes(q)
      );
    }
    const copy = [...out];
    if (sortBy === 'title') copy.sort((a, b) => a.title.localeCompare(b.title));
    else if (sortBy === 'words') copy.sort((a, b) => (b.wordCount || 0) - (a.wordCount || 0));
    else copy.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    return copy;
  }

  function makeEmptyState(kind) {
    const div = document.createElement('div');
    div.className = 'empty-state';
    if (kind === 'search') {
      div.innerHTML = `${ICON.emptySearch}<strong>No matching documents</strong><p class="muted small">Try a different search keyword or clear the filter.</p>`;
    } else if (kind === 'shared') {
      div.innerHTML = `${ICON.emptyShared}<strong>Nothing shared with you yet</strong><p class="muted small">When a teammate shares a document with you, it will appear here with your access role.</p>`;
    } else {
      div.innerHTML = `${ICON.emptyDocs}<strong>Your workspace is ready</strong><p class="muted small">Create your first document or drop a .txt, .md, or .docx file above.</p>`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn primary sm';
      btn.textContent = '+ New document';
      btn.addEventListener('click', createNewDoc);
      div.append(btn);
    }
    return div;
  }

  function buildDocCard(d, index, withDelete) {
    const card = document.createElement('article');
    card.className = 'doc-card';
    card.style.setProperty('--i', Math.min(index, 12));

    const link = document.createElement('a');
    link.className = 'doc-card-link';
    link.href = `#/doc/${d.id}`;

    // Preview box (strips any nested links so clicking always opens the editor).
    const preview = document.createElement('div');
    preview.className = 'doc-preview';
    preview.setAttribute('aria-hidden', 'true');
    if (d.previewHtml && d.previewHtml.trim()) {
      const tpl = document.createElement('template');
      tpl.innerHTML = d.previewHtml;
      tpl.content.querySelectorAll('a').forEach((a) => {
        const span = document.createElement('span');
        span.textContent = a.textContent;
        a.replaceWith(span);
      });
      preview.append(tpl.content);
    } else {
      const empty = document.createElement('span');
      empty.className = 'doc-preview-empty';
      empty.textContent = 'Empty document';
      preview.append(empty);
    }

    const body = document.createElement('div');
    body.className = 'doc-card-body';
    const top = document.createElement('div');
    top.className = 'doc-card-top';
    const title = document.createElement('h3');
    title.className = 'doc-card-title';
    title.textContent = d.title;
    const badge = document.createElement('span');
    badge.className = 'badge' + (d.role === 'owner' ? '' : d.role === 'editor' ? ' shared' : ' viewer');
    badge.textContent = d.role === 'owner' ? 'Owner' : d.role === 'editor' ? 'Can edit' : 'View only';
    top.append(title, badge);
    body.append(top);

    link.append(preview, body);

    const foot = document.createElement('div');
    foot.className = 'doc-card-foot';
    const stack = document.createElement('div');
    stack.className = 'avatar-stack';
    stack.append(makeAvatar(d.ownerName || me.name, 'xs'));
    if (d.role === 'owner' && Array.isArray(d.sharedWith)) {
      d.sharedWith.slice(0, 2).forEach((person) => stack.append(makeAvatar(person.name, 'xs')));
    }
    const meta = document.createElement('span');
    const words = d.wordCount ? ` · ${d.wordCount}w` : '';
    const from = d.role === 'owner' ? '' : `${d.ownerName.split(' ')[0]} · `;
    meta.textContent = `${from}${fmtDate(d.updatedAt)}${words}`;
    foot.append(stack, meta);

    if (withDelete) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'icon-btn doc-del-btn';
      del.innerHTML = ICON.trash;
      del.setAttribute('aria-label', `Delete ${d.title}`);
      del.title = 'Delete document';
      del.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        promptDelete(d);
      });
      foot.append(del);
    }

    card.append(link, foot);
    return card;
  }

  function renderDocLists() {
    const q = $('doc-search').value.trim();
    const owned = filterAndSort(allDocs.owned);
    const shared = filterAndSort(allDocs.shared);
    $('owned-count').textContent = String(owned.length);
    $('shared-count').textContent = String(shared.length);
    const total = owned.length + shared.length;
    $('dash-summary').textContent = total === 0 && !q
      ? 'Create, import, and collaborate in one quiet place.'
      : `${allDocs.owned.filter((d) => !pendingDeletes.has(d.id)).length} owned · ${allDocs.shared.length} shared with you`;

    const ownedEl = $('owned');
    const sharedEl = $('shared');
    ownedEl.className = `doc-grid${dashLayout === 'list' ? ' is-list' : ''}`;
    sharedEl.className = `doc-grid${dashLayout === 'list' ? ' is-list' : ''}`;
    ownedEl.replaceChildren(...(owned.length ? owned.map((d, i) => buildDocCard(d, i, true)) : [makeEmptyState(q ? 'search' : 'owned')]));
    sharedEl.replaceChildren(...(shared.length ? shared.map((d, i) => buildDocCard(d, i, false)) : [makeEmptyState(q ? 'search' : 'shared')]));
  }

  async function renderList() {
    show('list');
    const firstName = (me.name || '').split(' ')[0] || 'there';
    $('dash-greeting').textContent = `${greeting()}, ${firstName}`;
    $('who').textContent = me.name;
    const ua = $('user-avatar');
    ua.textContent = initials(me.name);
    ua.dataset.color = avatarColor(me.name);
    ua.title = `${me.name} (${me.email})`;
    document.title = 'Ajaia Docs';
    syncLayoutButtons();
    showSkeletons($('owned'), 3);
    showSkeletons($('shared'), 2);
    try {
      allDocs = await api('/api/docs');
      renderDocLists();
    } catch (err) {
      toast(err.message, true);
    }
  }

  function syncLayoutButtons() {
    document.querySelectorAll('[data-layout]').forEach((btn) => {
      const active = btn.dataset.layout === dashLayout;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }
  document.querySelectorAll('[data-layout]').forEach((btn) => {
    btn.addEventListener('click', () => {
      dashLayout = btn.dataset.layout;
      try { localStorage.setItem('ajaia-layout', dashLayout); } catch { /* ignore */ }
      syncLayoutButtons();
      renderDocLists();
    });
  });
  $('doc-search').addEventListener('input', renderDocLists);
  $('doc-sort').addEventListener('change', renderDocLists);

  async function createNewDoc() {
    try {
      const d = await api('/api/docs', { method: 'POST', json: {} });
      location.hash = `#/doc/${d.id}`;
    } catch (err) { toast(err.message, true); }
  }
  $('new-doc').addEventListener('click', createNewDoc);
  $('import-trigger').addEventListener('click', () => $('import-file').click());

  // ---------- delete modal + undo toast ----------
  function promptDelete(doc) {
    deleteTarget = doc;
    $('delete-desc').textContent = `"${doc.title}" will be deleted, including access for anyone it is shared with. You'll have 6 seconds to undo.`;
    $('delete-dialog').showModal();
  }
  function closeDeleteDialog() {
    deleteTarget = null;
    if ($('delete-dialog').open) $('delete-dialog').close();
  }
  $('delete-cancel').addEventListener('click', closeDeleteDialog);
  $('delete-close-x').addEventListener('click', closeDeleteDialog);
  $('delete-confirm').addEventListener('click', () => {
    const doc = deleteTarget;
    closeDeleteDialog();
    if (!doc) return;
    if (pendingDeletes.has(doc.id)) return;
    const timer = setTimeout(() => commitDelete(doc.id), 6000);
    pendingDeletes.set(doc.id, { timer, doc });
    renderDocLists();
    toast(`Deleted "${doc.title}"`, {
      onUndo: () => {
        const p = pendingDeletes.get(doc.id);
        if (!p) return;
        clearTimeout(p.timer);
        pendingDeletes.delete(doc.id);
        renderDocLists();
        toast(`Restored "${doc.title}"`);
      },
    });
  });

  async function commitDelete(id) {
    const p = pendingDeletes.get(id);
    if (!p) return;
    pendingDeletes.delete(id);
    try {
      await api(`/api/docs/${id}`, { method: 'DELETE' });
      allDocs.owned = allDocs.owned.filter((d) => d.id !== id);
    } catch (err) {
      toast(err.message, true);
      renderDocLists();
    }
  }
  function flushPendingDeletes() {
    for (const [id, p] of pendingDeletes) {
      clearTimeout(p.timer);
      pendingDeletes.delete(id);
      fetch(`/api/docs/${id}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'AjaiaDocs' },
        keepalive: true,
      }).catch(() => {});
    }
  }

  // ---------- import (button + drag & drop with progress) ----------
  async function importNewFile(file) {
    if (!file) return;
    const ext = (file.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
    if (!['.txt', '.md', '.docx'].includes(ext)) {
      toast(`Unsupported file type "${ext || 'unknown'}". Supported: .txt, .md, .docx`, true);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast('File is too large (max 5 MB).', true);
      return;
    }
    const prog = $('import-progress');
    const bar = $('import-progress-bar');
    const label = $('import-progress-label');
    prog.classList.remove('hidden');
    bar.style.width = '10%';
    label.textContent = `Importing ${file.name}…`;
    try {
      const d = await uploadWithProgress('/api/import', file, (pct) => {
        bar.style.width = `${Math.max(12, pct)}%`;
        label.textContent = pct < 100 ? `Uploading ${pct}%…` : 'Processing…';
      });
      bar.style.width = '100%';
      toast(`Imported "${d.title}"`);
      location.hash = `#/doc/${d.id}`;
    } catch (err) {
      toast(err.message, true);
    } finally {
      setTimeout(() => {
        prog.classList.add('hidden');
        bar.style.width = '0%';
      }, 400);
    }
  }

  $('import-file').addEventListener('change', (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    importNewFile(file);
  });

  const dropZone = $('drop-zone');
  dropZone.addEventListener('click', () => $('import-file').click());
  dropZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('import-file').click(); }
  });
  ['dragenter', 'dragover'].forEach((ev) => {
    dropZone.addEventListener(ev, (e) => {
      e.preventDefault();
      dropZone.classList.add('dragover');
    });
  });
  ['dragleave', 'drop'].forEach((ev) => {
    dropZone.addEventListener(ev, (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
    });
  });
  dropZone.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) importNewFile(file);
  });

  // ---------- editor ----------
  function ensureQuill() {
    if (quill) return;
    quill = new Quill('#editor', {
      theme: 'snow',
      modules: { toolbar: '#toolbar' },
      formats: ['header', 'bold', 'italic', 'underline', 'strike', 'list', 'link', 'blockquote', 'code', 'code-block'],
      placeholder: 'Start writing something memorable…',
    });
    quill.on('text-change', (_d, _o, source) => {
      updateStatsAndOutline();
      if (loadingContent || source !== 'user') return;
      markDirty();
    });
    $('tb-undo').addEventListener('click', () => quill.history.undo());
    $('tb-redo').addEventListener('click', () => quill.history.redo());
  }

  function setSaveState(state, text) {
    const pill = $('save-pill');
    pill.dataset.state = state;
    $('save-status').textContent = text;
  }

  function refreshRelativeSaveLabel() {
    if (!current || current.role === 'viewer' || dirty || saving || !lastSavedAt) return;
    const sec = Math.round((Date.now() - lastSavedAt) / 1000);
    if (sec < 10) setSaveState('saved', 'Saved ✓');
    else if (sec < 60) setSaveState('saved', `Saved ${sec}s ago`);
    else setSaveState('saved', `Saved ${Math.floor(sec / 60)}m ago`);
  }

  function updateStatsAndOutline() {
    if (!quill) return;
    const plain = quill.getText().replace(/\s+/g, ' ').trim();
    const words = plain ? plain.split(' ').length : 0;
    const chars = quill.getText().replace(/\n$/, '').length;
    const mins = words === 0 ? 0 : Math.max(1, Math.ceil(words / 220));
    $('stat-words').textContent = `${words} ${words === 1 ? 'word' : 'words'}`;
    $('stat-chars').textContent = `${chars} ${chars === 1 ? 'char' : 'chars'}`;
    $('stat-read').textContent = `${mins} min read`;

    // Build outline from headings inside Quill root.
    const list = $('outline-list');
    const headings = Array.from(quill.root.querySelectorAll('h1, h2, h3'));
    if (!headings.length) {
      const empty = document.createElement('div');
      empty.className = 'outline-empty';
      empty.textContent = 'Add headings (H1–H3) to build an outline.';
      list.replaceChildren(empty);
      return;
    }
    list.replaceChildren(...headings.map((h) => {
      const lvl = Number(h.tagName[1]);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `outline-item lvl-${lvl}`;
      btn.textContent = h.textContent.trim() || `Untitled H${lvl}`;
      btn.title = btn.textContent;
      btn.addEventListener('click', () => {
        h.scrollIntoView({ behavior: 'smooth', block: 'center' });
        list.querySelectorAll('.outline-item').forEach((el) => el.classList.remove('active'));
        btn.classList.add('active');
        if (window.innerWidth <= 980) setOutlineOpen(false);
      });
      return btn;
    }));
  }

  function setOutlineOpen(open) {
    outlineOpen = open;
    const ws = document.querySelector('.editor-workspace');
    ws.classList.toggle('outline-closed', !open);
    $('outline-toggle').setAttribute('aria-expanded', String(open));
  }
  $('outline-toggle').addEventListener('click', () => setOutlineOpen(!outlineOpen));

  function markDirty() {
    dirty = true;
    setSaveState('dirty', 'Unsaved changes');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 800);
  }

  function currentEditorHtml() {
    const rawHtml = quill.getSemanticHTML();
    return rawHtml.replace(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>)|&nbsp;/g, (m, code) => code || ' ');
  }

  let conflictPaused = false;

  function showConflictDialog(docRef) {
    conflictPaused = true;
    clearTimeout(saveTimer);
    saveTimer = null;
    setSaveState('error', 'Conflict');
    if (current === docRef && !$('conflict-dialog').open) {
      $('conflict-dialog').showModal();
    }
  }

  $('conflict-reload').addEventListener('click', () => {
    $('conflict-dialog').close();
    conflictPaused = false;
    dirty = false;
    if (current) openDoc(current.id);
  });

  $('conflict-keep').addEventListener('click', async () => {
    $('conflict-dialog').close();
    conflictPaused = false;
    if (!current) return;
    dirty = true;
    await save({ force: true, includeTitle: true });
  });

  function save(opts = {}) {
    if (inFlightSave) return inFlightSave;
    if (!current || !dirty || current.role === 'viewer') return Promise.resolve();
    if (conflictPaused && !opts.force) return Promise.resolve();
    const docRef = current;
    saving = true;
    let failed = false;
    let retryable = true;
    clearTimeout(saveTimer);
    saveTimer = null;
    const payload = { content: currentEditorHtml() };
    if (opts.includeTitle && $('title').value.trim()) payload.title = $('title').value.trim();
    if (!opts.force && docRef.updatedAt) payload.updatedAt = docRef.updatedAt;
    dirty = false;
    setSaveState('saving', 'Saving…');
    inFlightSave = api(`/api/docs/${docRef.id}`, { method: 'PATCH', json: payload })
      .then((res) => {
        if (current === docRef) {
          if (res?.updatedAt) current.updatedAt = res.updatedAt;
          if (res?.title) {
            current.title = res.title;
            document.title = `${res.title} – Ajaia Docs`;
          }
          lastSavedAt = Date.now();
          if (!dirty) setSaveState('saved', 'Saved ✓');
        }
      })
      .catch((err) => {
        failed = true;
        if (current !== docRef) return;
        if (err.status === 409) {
          dirty = true;
          retryable = false;
          showConflictDialog(docRef);
          return;
        }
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
          setSaveState('error', err.status === 403 ? 'Access denied' : 'Removed');
          toast(msg, true);
          return;
        }
        dirty = true;
        setSaveState('error', 'Retrying…');
        toast(err.message, true);
      })
      .finally(() => {
        saving = false;
        inFlightSave = null;
        if (current === docRef && dirty && retryable && !conflictPaused) {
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

  window.addEventListener('beforeunload', (e) => {
    flushPendingDeletes();
    if (dirty) { e.preventDefault(); e.returnValue = ''; }
  });

  async function openDoc(id) {
    ensureQuill();
    clearTimeout(saveTimer);
    saveTimer = null;
    clearInterval(relTimeTimer);
    const seq = ++navSeq;
    let d;
    try { d = await api(`/api/docs/${id}`); } catch (err) {
      if (seq !== navSeq) return;
      toast(err.message, true);
      if (me) location.hash = '#/';
      return;
    }
    if (seq !== navSeq) return;
    current = {
      id: d.id,
      role: d.role,
      title: d.title,
      ownerId: d.ownerId,
      ownerName: d.ownerName,
      shares: d.shares || [],
      updatedAt: d.updatedAt,
    };
    show('editor');
    setOutlineOpen(window.innerWidth > 980);
    loadingContent = true;
    quill.setContents(quill.clipboard.convert({ html: d.content || '' }), 'silent');
    quill.history.clear();
    loadingContent = false;
    dirty = false;
    conflictPaused = false;
    lastSavedAt = Date.now();
    const editable = d.role !== 'viewer';
    quill.enable(editable);
    $('title').value = d.title;
    $('title').disabled = !editable;
    $('share-btn').classList.toggle('hidden', d.role !== 'owner');
    $('append-trigger').classList.toggle('hidden', !editable);
    $('toolbar').classList.toggle('hidden', !editable);
    const badge = $('role-badge');
    badge.textContent = d.role === 'owner' ? 'Owner' : d.role === 'editor' ? `Shared by ${d.ownerName} · can edit` : `Shared by ${d.ownerName} · view only`;
    badge.className = 'badge' + (d.role === 'owner' ? '' : d.role === 'editor' ? ' shared' : ' viewer');
    setSaveState(editable ? 'saved' : 'saved', editable ? 'Saved ✓' : 'View only');
    document.title = `${d.title} – Ajaia Docs`;
    if ($('share-dialog').open) $('share-dialog').close();
    if ($('conflict-dialog').open) $('conflict-dialog').close();
    updateStatsAndOutline();
    relTimeTimer = setInterval(refreshRelativeSaveLabel, 15000);
  }

  async function renameDoc() {
    if (!current) return;
    const docRef = current;
    const title = $('title').value.trim();
    if (!title) { $('title').value = docRef.title; toast('Title cannot be empty.', true); return; }
    if (title === docRef.title) return;
    try {
      const payload = { title };
      if (docRef.updatedAt) payload.updatedAt = docRef.updatedAt;
      const r = await api(`/api/docs/${docRef.id}`, { method: 'PATCH', json: payload });
      if (current === docRef) {
        current.title = title;
        if (r?.updatedAt) current.updatedAt = r.updatedAt;
        lastSavedAt = Date.now();
        document.title = `${title} – Ajaia Docs`;
        if (!dirty) setSaveState('saved', 'Saved ✓');
      }
    } catch (err) {
      if (err.status === 409 && current === docRef) {
        dirty = true;
        showConflictDialog(docRef);
        return;
      }
      toast(err.message, true);
      if (current === docRef) $('title').value = current.title;
    }
  }
  $('title').addEventListener('change', renameDoc);
  $('title').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });

  $('append-trigger').addEventListener('click', () => $('append-file').click());
  $('append-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file || !current) return;
    const docRef = current;
    await flushSave();
    try {
      const r = await uploadWithProgress(`/api/docs/${docRef.id}/import`, file);
      if (r && current === docRef) {
        if (r.updatedAt) current.updatedAt = r.updatedAt;
        const Delta = Quill.import('delta');
        const end = Math.max(0, quill.getLength() - 1);
        const inserted = quill.clipboard.convert({ html: r.appendedHtml || r.content });
        const patch = new Delta().retain(end);
        if (end > 0) patch.insert('\n');
        quill.updateContents(patch.concat(inserted), 'user');
        updateStatsAndOutline();
        toast(`Appended "${file.name}"`);
      }
    } catch (err) {
      toast(err.message, true);
    }
  });

  // ---------- sharing ----------
  function renderShares() {
    const ownerRow = $('share-owner-row');
    ownerRow.replaceChildren(makeAvatar(me.name, 'sm'));
    const ownerInfo = document.createElement('div');
    ownerInfo.className = 'share-person-info';
    const oname = document.createElement('strong');
    oname.textContent = `${me.name} (you)`;
    const oemail = document.createElement('span');
    oemail.textContent = me.email;
    ownerInfo.append(oname, oemail);
    const obadge = document.createElement('span');
    obadge.className = 'badge';
    obadge.textContent = 'Owner';
    ownerRow.append(ownerInfo, obadge);

    const ul = $('share-list');
    ul.replaceChildren();
    if (!current.shares.length) {
      const li = document.createElement('li');
      li.className = 'empty-share';
      li.textContent = 'Not shared with anyone yet.';
      ul.append(li);
      return;
    }
    current.shares.forEach((s) => {
      const li = document.createElement('li');
      const info = document.createElement('div');
      info.className = 'share-person-info';
      const nm = document.createElement('strong');
      nm.textContent = s.name;
      const em = document.createElement('span');
      em.textContent = s.email;
      info.append(nm, em);

      const sel = document.createElement('select');
      sel.setAttribute('aria-label', `Access for ${s.name}`);
      [['editor', 'Can edit'], ['viewer', 'Can view']].forEach(([v, l]) => {
        sel.add(new Option(l, v, false, v === s.role));
      });
      sel.addEventListener('change', async () => {
        const ok = await addShare(s.email, sel.value);
        if (!ok) sel.value = s.role;
      });
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'icon-btn doc-del-btn';
      rm.innerHTML = ICON.trash;
      rm.setAttribute('aria-label', `Remove ${s.name}`);
      rm.title = 'Remove access';
      rm.addEventListener('click', async () => {
        try {
          await api(`/api/docs/${current.id}/share/${s.id}`, { method: 'DELETE' });
          current.shares = current.shares.filter((x) => x.id !== s.id);
          renderShares();
          toast(`Removed ${s.name}`);
        } catch (err) { $('share-error').textContent = err.message; }
      });
      li.append(makeAvatar(s.name, 'sm'), info, sel, rm);
      ul.append(li);
    });
  }

  async function addShare(email, role) {
    $('share-error').textContent = '';
    try {
      const s = await api(`/api/docs/${current.id}/share`, { method: 'POST', json: { email, role } });
      const i = current.shares.findIndex((x) => x.id === s.id);
      if (i >= 0) {
        current.shares[i] = s;
        toast(`Updated ${s.name} to ${role === 'editor' ? 'Can edit' : 'Can view'}`);
      } else {
        current.shares.push(s);
        toast(`Shared with ${s.name}`);
      }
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
      $('user-options').replaceChildren(...users.map((u) => {
        const o = document.createElement('option');
        o.value = u.email;
        o.label = u.name;
        return o;
      }));
    } catch { /* suggestions optional */ }
    renderShares();
    $('share-dialog').showModal();
  });
  $('share-form').addEventListener('submit', (e) => {
    e.preventDefault();
    addShare($('share-email').value, $('share-role').value);
  });
  $('share-done').addEventListener('click', () => $('share-dialog').close());
  $('share-close-x').addEventListener('click', () => $('share-dialog').close());
  $('share-copy-link').addEventListener('click', async () => {
    if (!current) return;
    const url = `${location.origin}/#/doc/${current.id}`;
    try {
      await navigator.clipboard.writeText(url);
      toast('Link copied — only people with access can open it.');
    } catch {
      toast(url);
    }
  });

  // ---------- command palette (Ctrl/Cmd + K) ----------
  async function openCmdPalette() {
    if (!me) return;
    try {
      if (!allDocs.owned.length && !allDocs.shared.length) {
        allDocs = await api('/api/docs');
      }
    } catch { /* ignore */ }
    $('cmd-input').value = '';
    cmdIndex = 0;
    renderCmdResults('');
    $('cmd-dialog').showModal();
    $('cmd-input').focus();
  }

  function renderCmdResults(query) {
    const q = query.trim().toLowerCase();
    const isDark = document.documentElement.dataset.theme === 'dark';
    const actions = [
      { group: 'Actions', label: 'New document', meta: 'Create', icon: ICON.plus, run: createNewDoc },
      { group: 'Actions', label: 'Import file (.txt, .md, .docx)', meta: 'Upload', icon: ICON.upload, run: () => $('import-file').click() },
      { group: 'Actions', label: `Switch to ${isDark ? 'light' : 'dark'} theme`, meta: 'Theme', icon: isDark ? ICON.sun : ICON.moon, run: toggleTheme },
      { group: 'Actions', label: 'Go to dashboard', meta: 'Nav', icon: ICON.docIcon, run: () => { location.hash = '#/'; } },
      { group: 'Actions', label: 'Sign out', meta: 'Account', icon: ICON.logout, run: doLogout },
    ];
    const docs = [...allDocs.owned, ...allDocs.shared]
      .filter((d) => !pendingDeletes.has(d.id))
      .map((d) => ({
        group: 'Documents',
        label: d.title,
        meta: d.role === 'owner' ? 'Owner' : d.role === 'editor' ? 'Shared · edit' : 'Shared · view',
        icon: ICON.docIcon,
        run: () => { location.hash = `#/doc/${d.id}`; },
      }));
    cmdItems = [...actions, ...docs].filter((it) => !q || it.label.toLowerCase().includes(q) || it.meta.toLowerCase().includes(q));
    if (cmdIndex >= cmdItems.length) cmdIndex = 0;

    const ul = $('cmd-results');
    ul.replaceChildren();
    let lastGroup = null;
    cmdItems.forEach((item, idx) => {
      if (item.group !== lastGroup) {
        lastGroup = item.group;
        const gl = document.createElement('li');
        gl.className = 'cmd-group-label';
        gl.textContent = item.group;
        gl.setAttribute('role', 'presentation');
        ul.append(gl);
      }
      const li = document.createElement('li');
      li.className = 'cmd-item' + (idx === cmdIndex ? ' selected' : '');
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(idx === cmdIndex));
      li.innerHTML = item.icon;
      const lbl = document.createElement('span');
      lbl.textContent = item.label;
      const meta = document.createElement('span');
      meta.className = 'cmd-meta';
      meta.textContent = item.meta;
      li.append(lbl, meta);
      li.addEventListener('click', () => { $('cmd-dialog').close(); item.run(); });
      ul.append(li);
    });
    if (!cmdItems.length) {
      const li = document.createElement('li');
      li.className = 'cmd-item muted';
      li.textContent = 'No matching commands or documents.';
      ul.append(li);
    }
  }

  $('cmd-input').addEventListener('input', (e) => { cmdIndex = 0; renderCmdResults(e.target.value); });
  $('cmd-input').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (cmdItems.length) { cmdIndex = (cmdIndex + 1) % cmdItems.length; renderCmdResults($('cmd-input').value); }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cmdItems.length) { cmdIndex = (cmdIndex - 1 + cmdItems.length) % cmdItems.length; renderCmdResults($('cmd-input').value); }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const item = cmdItems[cmdIndex];
      if (item) { $('cmd-dialog').close(); item.run(); }
    }
  });
  $('cmd-trigger-list').addEventListener('click', openCmdPalette);
  $('cmd-trigger-editor').addEventListener('click', openCmdPalette);

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      if (!me) return;
      e.preventDefault();
      if ($('cmd-dialog').open) $('cmd-dialog').close();
      else openCmdPalette();
    }
  });

  // Expose minimal hooks for modular feature extensions (export, conflict handling).
  window.Ajaia = {
    getCurrent: () => current,
    getQuill: () => quill,
    api,
    toast,
    setSaveState,
    openDoc,
    flushSave,
    currentEditorHtml,
    reloadCurrent: () => current && openDoc(current.id),
  };

  // ---------- export dropdown ----------
  (function initExportMenu() {
    const slot = $('export-slot');
    if (!slot) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'export-btn';
    btn.className = 'btn sm';
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg><span class="hide-sm">Export</span>';

    const menu = document.createElement('div');
    menu.className = 'dropdown-menu hidden';
    menu.setAttribute('role', 'menu');

    const closeMenu = () => {
      menu.classList.add('hidden');
      btn.setAttribute('aria-expanded', 'false');
    };

    const doExport = async (format) => {
      closeMenu();
      const doc = current;
      if (!doc) return;
      await flushSave();
      try {
        const res = await fetch(`/api/docs/${doc.id}/export?format=${format}`, { credentials: 'same-origin' });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || `Export failed (${res.status})`);
        }
        const blob = await res.blob();
        const cd = res.headers.get('content-disposition') || '';
        const fnMatch = cd.match(/filename="([^"]+)"/);
        const filename = fnMatch ? fnMatch[1] : `document.${format}`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast(`Exported ${filename}`);
      } catch (err) {
        toast(err.message, true);
      }
    };

    [
      { label: 'Export Markdown (.md)', format: 'md' },
      { label: 'Export HTML (.html)', format: 'html' },
    ].forEach((opt) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.setAttribute('role', 'menuitem');
      item.textContent = opt.label;
      item.addEventListener('click', () => doExport(opt.format));
      menu.append(item);
    });

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = menu.classList.toggle('hidden');
      btn.setAttribute('aria-expanded', String(!open));
    });
    document.addEventListener('click', (e) => {
      if (!slot.contains(e.target)) closeMenu();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeMenu();
    });
    slot.append(btn, menu);
  })();

  route();
})();
