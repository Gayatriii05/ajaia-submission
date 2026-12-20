const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { createApp } = require('../src/server');

const SHOT_DIR = path.join(__dirname, '..', 'docs', 'screenshots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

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
      '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Product Brief</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t xml:space="preserve">Imported from Word with </w:t></w:r>' +
      '<w:r><w:rPr><w:b/></w:rPr><w:t>bold</w:t></w:r>' +
      '<w:r><w:t xml:space="preserve"> and </w:t></w:r>' +
      '<w:r><w:rPr><w:i/></w:rPr><w:t>italic</w:t></w:r><w:r><w:t> formatting intact.</w:t></w:r></w:p>' +
      '</w:body></w:document>',
  });
}

async function setTheme(page, theme) {
  const cur = await page.evaluate(() => document.documentElement.dataset.theme);
  if (cur !== theme) {
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('.theme-toggle')].find((el) => el.offsetParent !== null);
      if (btn) btn.click();
    });
    await page.waitForTimeout(200);
  }
}

async function checkOverflow(page, label) {
  const info = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
  }));
  if (info.scrollW > info.innerW + 1) {
    throw new Error(`Horizontal overflow at ${label}: scrollWidth=${info.scrollW} > innerWidth=${info.innerW}`);
  }
}

async function shot(page, name) {
  await page.waitForTimeout(260);
  await checkOverflow(page, name);
  await page.screenshot({ path: path.join(SHOT_DIR, name), fullPage: false });
  console.log(`  📸 ${name}`);
}

(async () => {
  const app = createApp(':memory:');
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: 'msedge', headless: true });

  const consoleErrors = [];
  const pageErrors = [];
  const attachListeners = (page, who) => {
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Ignore expected 401/404/409 network logs when intentionally testing negative flows
        if (!text.includes('status of 401') && !text.includes('status of 404') && !text.includes('status of 409')) {
          consoleErrors.push(`[${who}] ${text}`);
        }
      }
    });
    page.on('pageerror', (err) => pageErrors.push(`[${who}] ${err.message}`));
  };

  try {
    // 1. Alice context
    const aliceCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const alice = await aliceCtx.newPage();
    attachListeners(alice, 'alice');

    await alice.goto(base, { waitUntil: 'networkidle' });
    await alice.waitForSelector('#view-login:not(.hidden)');

    // Check self-hosted fonts loaded
    const loadedFonts = await alice.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family);
    });
    console.log('Loaded fonts:', [...new Set(loadedFonts)]);

    // Login screenshots
    await setTheme(alice, 'light');
    await shot(alice, 'login-1440-light.png');
    await setTheme(alice, 'dark');
    await shot(alice, 'login-1440-dark.png');
    await alice.setViewportSize({ width: 375, height: 812 });
    await setTheme(alice, 'light');
    await shot(alice, 'login-375-light.png');
    await alice.setViewportSize({ width: 1440, height: 900 });

    // One-click demo chip login for Alice
    await alice.click('[data-demo-email="alice@ajaia.test"]');
    await alice.waitForSelector('#view-list:not(.hidden)');
    await alice.waitForSelector('.doc-card');

    // Import real .docx via UI
    const tmpDocx = path.join(SHOT_DIR, '..', 'tmp-sample.docx');
    fs.writeFileSync(tmpDocx, makeSampleDocx());
    await alice.setInputFiles('#import-file', tmpDocx);
    await alice.waitForSelector('#view-editor:not(.hidden)');
    await alice.waitForFunction(() => document.querySelector('#editor .ql-editor')?.textContent.includes('Product Brief'));
    fs.unlinkSync(tmpDocx);
    console.log('✅ Alice imported real .docx via UI');

    // Rename & add more formatted content
    await alice.fill('#title', 'Q4 Launch Plan');
    await alice.press('#title', 'Enter');
    await alice.waitForTimeout(300);

    // Go back to dashboard to verify 2 cards + preview snippets + take dashboard screenshots
    await alice.click('.back-btn');
    await alice.waitForSelector('#view-list:not(.hidden)');
    await alice.waitForSelector('.doc-card');
    await alice.waitForTimeout(450);

    await setTheme(alice, 'light');
    await shot(alice, 'dashboard-1440-light.png');
    await setTheme(alice, 'dark');
    await shot(alice, 'dashboard-1440-dark.png');
    await alice.setViewportSize({ width: 375, height: 812 });
    await setTheme(alice, 'light');
    await shot(alice, 'dashboard-375-light.png');
    await setTheme(alice, 'dark');
    await shot(alice, 'dashboard-375-dark.png');
    await alice.setViewportSize({ width: 1440, height: 900 });

    // Command palette screenshot
    await alice.keyboard.press('Control+k');
    await alice.waitForSelector('#cmd-dialog[open]');
    await shot(alice, 'command-palette-1440-dark.png');
    await alice.keyboard.press('Escape');

    // Delete modal + Undo toast check
    await alice.click('.doc-card .doc-del-btn');
    await alice.waitForSelector('#delete-dialog[open]');
    await alice.click('#delete-confirm');
    await alice.waitForSelector('.toast-undo');
    await alice.click('.toast-undo');
    await alice.waitForTimeout(200);
    const cardCountAfterUndo = await alice.locator('#owned .doc-card').count();
    assert.equal(cardCountAfterUndo, 2, 'Undo should restore deleted doc card');
    console.log('✅ Delete modal + Undo toast restored document');

    // Open Q4 Launch Plan, add heading + formatting, verify autosave & outline
    await alice.click('#owned .doc-card-link:has-text("Q4 Launch Plan")');
    await alice.waitForSelector('#view-editor:not(.hidden)');
    await alice.click('#editor .ql-editor');
    await alice.keyboard.press('End');
    await alice.keyboard.press('Enter');
    await alice.keyboard.type('Launch Checklist');
    await alice.keyboard.press('Enter');
    await alice.keyboard.type('Finalize messaging and publish docs.');
    await alice.waitForFunction(() => document.querySelector('#save-pill')?.dataset.state === 'saved' && document.querySelector('#save-status')?.textContent.includes('Saved'), { timeout: 6000 });
    const docUrl = alice.url();
    const docId = Number(docUrl.match(/#\/doc\/(\d+)/)[1]);

    // Reload and verify persistence
    await alice.reload({ waitUntil: 'networkidle' });
    await alice.waitForSelector('#view-editor:not(.hidden)');
    assert.equal(await alice.inputValue('#title'), 'Q4 Launch Plan');
    assert.match(await alice.textContent('#editor .ql-editor'), /Finalize messaging/);
    assert.ok((await alice.locator('.outline-item').count()) >= 1, 'Outline should list heading');
    console.log('✅ Editor formatting, rename, outline, and reload persistence verified');

    // Editor screenshots
    await setTheme(alice, 'light');
    await shot(alice, 'editor-1440-light.png');
    await setTheme(alice, 'dark');
    await shot(alice, 'editor-1440-dark.png');
    await alice.setViewportSize({ width: 375, height: 812 });
    await setTheme(alice, 'light');
    await shot(alice, 'editor-375-light.png');
    await setTheme(alice, 'dark');
    await shot(alice, 'editor-375-dark.png');
    await alice.setViewportSize({ width: 1440, height: 900 });

    // Share dialog: add Bob as Viewer using Enter key!
    await alice.click('#share-btn');
    await alice.waitForSelector('#share-dialog[open]');
    await alice.selectOption('#share-role', 'viewer');
    await alice.fill('#share-email', 'bob@ajaia.test');
    await alice.press('#share-email', 'Enter');
    await alice.waitForSelector('#share-list li:has-text("Bob Martinez")');
    await setTheme(alice, 'light');
    await shot(alice, 'share-1440-light.png');
    await setTheme(alice, 'dark');
    await shot(alice, 'share-1440-dark.png');
    await alice.setViewportSize({ width: 375, height: 812 });
    await setTheme(alice, 'light');
    await shot(alice, 'share-375-light.png');
    await alice.setViewportSize({ width: 1440, height: 900 });
    await alice.click('#share-done');
    console.log('✅ Alice shared doc with Bob as viewer via Enter key');

    // 2. Bob context: verify viewer is read-only
    const bobCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const bob = await bobCtx.newPage();
    attachListeners(bob, 'bob');
    await bob.goto(base, { waitUntil: 'networkidle' });
    await bob.click('[data-demo-email="bob@ajaia.test"]');
    await bob.waitForSelector('#view-list:not(.hidden)');
    await bob.waitForSelector('#shared .doc-card-link:has-text("Q4 Launch Plan")');
    await bob.click('#shared .doc-card-link:has-text("Q4 Launch Plan")');
    await bob.waitForSelector('#view-editor:not(.hidden)');
    assert.equal(await bob.getAttribute('#editor .ql-editor', 'contenteditable'), 'false');
    assert.equal(await bob.isDisabled('#title'), true);
    assert.equal(await bob.isHidden('#share-btn'), true);
    assert.equal(await bob.isHidden('#toolbar'), true);
    console.log('✅ Bob verified read-only as viewer');

    // 3. Carol context: cannot see or open Alice's doc
    const carolCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const carol = await carolCtx.newPage();
    attachListeners(carol, 'carol');
    await carol.goto(base, { waitUntil: 'networkidle' });
    await carol.click('[data-demo-email="carol@ajaia.test"]');
    await carol.waitForSelector('#view-list:not(.hidden)');
    assert.equal(await carol.locator('.doc-card-link:has-text("Q4 Launch Plan")').count(), 0);
    await carol.goto(`${base}/#/doc/${docId}`);
    await carol.waitForSelector('#view-list:not(.hidden)');
    console.log('✅ Carol verified no access to private/Bob-shared doc');

    // 4. Alice upgrades Bob to Editor
    await alice.click('#share-btn');
    await alice.waitForSelector('#share-dialog[open]');
    await alice.selectOption('#share-list select', 'editor');
    await alice.waitForTimeout(300);
    await alice.click('#share-done');

    await bob.reload({ waitUntil: 'networkidle' });
    await bob.waitForSelector('#view-editor:not(.hidden)');
    assert.equal(await bob.getAttribute('#editor .ql-editor', 'contenteditable'), 'true');
    assert.equal(await bob.isDisabled('#title'), false);
    await bob.click('#editor .ql-editor');
    await bob.keyboard.press('End');
    await bob.keyboard.type(' (Bob edited)');
    await bob.waitForFunction(() => document.querySelector('#save-pill')?.dataset.state === 'saved' && document.querySelector('#save-status')?.textContent.includes('Saved'), { timeout: 6000 });
    await alice.reload({ waitUntil: 'networkidle' });
    await alice.waitForSelector('#view-editor:not(.hidden)');
    assert.match(await alice.textContent('#editor .ql-editor'), /Bob edited/);
    console.log('✅ Alice upgraded Bob to editor; Bob edited and Alice saw changes');

    // 5. Conflict dialog screenshot + Reload flow
    // Alice edits behind Bob's back via API
    await alice.evaluate(async (id) => {
      await window.Ajaia.api(`/api/docs/${id}`, {
        method: 'PATCH',
        json: { content: '<h1>Product Brief</h1><p>Updated remotely by Alice!</p>' },
      });
    }, docId);
    // Bob types with stale updatedAt -> 409 conflict dialog opens
    await bob.click('#editor .ql-editor');
    await bob.keyboard.type(' stale');
    await bob.waitForSelector('#conflict-dialog[open]', { timeout: 6000 });
    await setTheme(bob, 'light');
    await shot(bob, 'conflict-dialog-1440-light.png');
    await bob.click('#conflict-reload');
    await bob.waitForFunction(() => document.querySelector('#editor .ql-editor')?.textContent.includes('Updated remotely by Alice'));
    console.log('✅ Conflict dialog appeared on 409 and Reload latest recovered server version');

    // 6. Alice revokes Bob
    await alice.click('#share-btn');
    await alice.waitForSelector('#share-dialog[open]');
    await alice.click('#share-list .doc-del-btn');
    await alice.waitForSelector('#share-list .empty-share');
    await alice.click('#share-done');
    await bob.reload({ waitUntil: 'networkidle' });
    await bob.waitForSelector('#view-list:not(.hidden)');
    console.log('✅ Alice revoked Bob; Bob lost access');

    assert.equal(consoleErrors.length, 0, `Console errors:\n${consoleErrors.join('\n')}`);
    assert.equal(pageErrors.length, 0, `Page errors:\n${pageErrors.join('\n')}`);
    console.log('\n🎉 All Playwright E2E checks & screenshots passed with 0 errors!');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((err) => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
