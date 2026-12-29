/* global document, window */
// Optional smoke test against the site build. All requests are intercepted
// locally. The clipboard is a test double. Downloads are real browser files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, firefox } = require('playwright-core');

const root = path.resolve(__dirname, '../..');
const dist = path.join(root, 'website', 'dist');
const policy = fs.readFileSync(path.join(root, 'netlify.toml'), 'utf8').match(/Content-Security-Policy = "([^"]+)"/)[1];
const origin = 'https://promptpolish.test';

async function check(page) {
  const errors = [];
  const unexpected = [];
  const downloads = [];
  const pages = new Set(['/']);
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('download', (file) => downloads.push(file.suggestedFilename()));
  await page.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const asset = /^\/assets\/(?:fonts\/)?[\w.-]+\.(js|css|woff2|svg|png)$/.test(url.pathname);
    if (url.origin !== origin || req.method() !== 'GET' || req.postData() || url.search || (!asset && !pages.has(url.pathname))) {
      unexpected.push(req.method());
      return route.abort();
    }
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    await route.fulfill({ path: path.join(dist, file), headers: { 'Content-Security-Policy': policy } });
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: (text) => new Promise((done) => { window.copied = text; window.finishCopy = done; }) },
    });
  });
  await page.goto(origin);
  const $ = (id) => page.locator('#try-' + id);
  const sample = (label) => page.getByRole('button', { name: label, exact: true }).click();
  const polish = async () => {
    await $('run').click();
    await page.waitForSelector('#try-copy:enabled');
  };
  const draft = 'Review src/app.ts for NEXUS_TEST.\nKeep {{file}} exactly.';
  await $('input').fill(draft);
  await $('mode').selectOption('detailed');
  await $('format').selectOption('xml');
  await $('input').evaluate((el) => el.setSelectionRange(3, 12));
  await sample('Grammar');
  await $('input').press('End');
  await $('input').press('Enter');
  await sample('Steps');
  await $('restore-draft').click();
  assert.equal(await $('input').inputValue(), draft);
  assert.deepEqual(await $('input').evaluate((el) => [el.selectionStart, el.selectionEnd]), [3, 12]);
  assert.equal(await $('mode').inputValue(), 'detailed');
  assert.equal(await $('format').inputValue(), 'xml');
  assert(await $('copy').isDisabled());

  await sample('Grammar');
  await polish();
  const suggested = await $('output').textContent();
  await $('diff').click();
  assert.equal(await $('position').textContent(), 'Edit 1 of 7');
  await $('next').click();
  assert.equal(await $('from').textContent(), 'english');
  await $('accept').press('ArrowLeft');
  const mixed = suggested.replace('English', 'english');
  assert.equal(await $('output').textContent(), mixed);
  await $('diff').click();
  assert.equal(await $('output').textContent(), mixed);
  await $('diff').click();
  assert(await $('keep').isChecked());
  await $('copy').click();
  assert.equal(await page.evaluate(() => window.copied), mixed);
  await $('save').click();
  await $('name').fill('Mixed wording');
  const [file] = await Promise.all([page.waitForEvent('download'), $('name').press('Enter')]);
  const json = JSON.parse(fs.readFileSync(await file.path(), 'utf8'));
  assert.equal(json.prompts[0].text, mixed);
  assert.deepEqual(downloads, ['promptpolish.json']);
  await $('reset').click();
  await page.evaluate(() => window.finishCopy());
  assert.equal(await $('status').textContent(), '');
  assert.equal(await $('save-note').textContent(), '');
  assert.equal(await $('output').textContent(), suggested);
  assert(await $('accept').evaluate((el) => document.activeElement === el));

  for (const width of [320, 375, 768, 800, 801, 1024, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'overflow at ' + width);
    assert(await $('choices').evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'clipped choices at ' + width);
  }
  await sample('Steps');
  await polish();
  const xml = await $('output').textContent();
  assert.match(xml, /<steps>[\s\S]*<\/steps>/);
  await $('diff').click();
  assert(await $('next').isHidden());
  await $('keep').check();
  assert.equal(await $('output').textContent(), await $('input').inputValue());
  await $('accept').check();
  assert.equal(await $('output').textContent(), xml);
  await $('clear').click();
  assert(await $('restore-draft').isHidden());
  assert(await $('choices').isHidden());
  assert(await $('save').isDisabled());
  assert.equal(await $('from').textContent(), '');
  assert.equal(await $('original').textContent(), '');
  assert.equal(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, document.cookie]).includes('NEXUS_TEST')), false);
  assert.equal(await page.locator('input[type="password"], input[type="email"]').count(), 0);
  pages.add('/faq.html');
  pages.add('/get-started.html');
  await page.goto(origin + '/faq.html');
  await page.getByText('Do I need to sign in or create an account?', { exact: true }).click();
  assert(await page.getByText(/The playground never asks for credentials/).isVisible());
  await page.getByText('How do I disconnect a model or replace a lost key?', { exact: true }).click();
  await page.getByRole('link', { name: 'account and key guide' }).click();
  await page.waitForSelector('#access-title[open]');
  assert.match(await page.locator('#access-title').innerText(), /Remove API Key/);
  assert.equal(await page.locator('input[type="password"], input[type="email"]').count(), 0);
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
}

async function main() {
  const browser = process.argv[2] === 'firefox' ? await firefox.launch() : await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce', acceptDownloads: true });
    page.setDefaultTimeout(45000);
    await check(page);
    console.log(browser.browserType().name(), browser.version(), 'playground review, restore, copy, download, XML and account help passed');
  } finally {
    await browser.close();
  }
}

main().catch((err) => { console.error(err); process.exitCode = 1; });
