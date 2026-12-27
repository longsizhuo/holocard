/**
 * 页头和个人中心的界面（web/site/account-ui.ts）：
 *   - 页头「文档」跟着界面语言指到 /docs/、/docs/en/、/docs/ja/，切语言跟着变
 *   - 没登录：个人中心有登录入口和本机卡册
 *   - 分享页登录后收藏、换语言、刷新后从卡册打开并取消收藏，收藏者没有管理权
 *   - 登录后（假登录）：额度一行、申请两个 key（新 key 只显示一次、列表两行）、吊销一个剩一行
 * 接口本身（额度、吊销生效、管理员）在 verify-auth 里测，这里只看界面。没开登录时按钮直接开卡册，verify-pack 走的就是那条。
 *
 * 用法（要 Node 22）：先 pnpm build && pnpm build:server，再
 *   /opt/holocard/node22/bin/node scripts/verify-account.mjs
 * 浏览器同 verify-pack：HOLOCARD_BROWSER_CHANNEL，或 Playwright 自带的 Chromium（PLAYWRIGHT_BROWSERS_PATH）
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 18000 + Math.floor(Math.random() * 1000);
const BASE = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const work = mkdtempSync(join(tmpdir(), 'holocard-account-'));
const server = spawn(process.execPath, [join(ROOT, 'dist-server', 'holocard-server.mjs')], {
  env: {
    ...process.env,
    HOLOCARD_PORT: String(PORT),
    HOLOCARD_PUBLIC_ORIGIN: BASE,
    HOLOCARD_WEB_DIR: join(ROOT, 'dist'),
    HOLOCARD_OUT_DIR: join(work, 'layers'),
    HOLOCARD_DB: join(work, 'holocard.db'),
    HOLOCARD_MODEL_DIR: join(work, 'models'),
    HOLOCARD_AUTH_FAKE: '1',
    HOLOCARD_CONCURRENCY: '1',
    HOLOCARD_SSO_SECRET: '',
  },
  stdio: 'ignore',
});
process.on('exit', () => {
  server.kill();
  rmSync(work, { recursive: true, force: true });
});
for (let i = 0; !(await fetch(`${BASE}/api/health`).then((r) => r.ok, () => false)); i++) {
  if (i > 60) throw new Error('服务端没起来');
  await sleep(1000);
}

const channel = process.env.HOLOCARD_BROWSER_CHANNEL ?? '';
const browser = await chromium.launch({ ...(channel ? { channel } : {}), args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 400, height: 820 }, reducedMotion: 'reduce' });
// 即便构建时配置了其他服务，浏览器也只允许访问这个临时站点。
await page.route('**/*', (route) =>
  new URL(route.request().url()).origin === BASE ? route.continue() : route.abort(),
);
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('dialog', (d) => void d.accept()); // 吊销要确认
const panel = () => page.locator('#account .albums__body').innerText();

// ---------- 页头的文档入口跟着语言 ----------
await page.goto(`${BASE}/?lang=en`);
const docs = page.locator('#docs-link');
await page.waitForFunction(() => document.querySelector('#docs-link')?.getAttribute('href') === '/docs/en/');
for (const [lang, href] of [['ja', '/docs/ja/'], ['zh', '/docs/'], ['en', '/docs/en/']]) {
  await page.click(`[data-lang="${lang}"]`);
  assert.equal(await docs.getAttribute('href'), href, `切到 ${lang}`);
}

// ---------- 没登录 ----------
await page.waitForSelector('#account-open:not([hidden])');
await page.click('#account-open');
await page.waitForSelector('#account[open]');
const out = await panel();
assert.match(out, /Sign in with involutionhell/, '有登录入口');
assert.match(out, /0 cards on this device/, '有本机卡册');
await page.click('#account .albums__close');

// 分享页使用临时库和本地示例图，不依赖分层服务或真实用户。
const id = '00000000-0000-4000-8000-000000000001';
const layers = join(work, 'layers', id);
cpSync(join(ROOT, 'web/public/samples/demo'), layers, { recursive: true });
for (const file of ['thumb.jpg', 'preview.jpg']) copyFileSync(join(ROOT, 'scripts/fixtures/og-test.jpg'), join(layers, file));
const db = new DatabaseSync(join(work, 'holocard.db'));
db.prepare(`INSERT INTO cards (id, status, created_at, updated_at, shared, delete_token, user_id)
  VALUES (?, 'done', ?, ?, 1, 'unused', 'other')`).run(id, Date.now(), Date.now());
db.close();
await page.goto(`${BASE}/c/${id}?lang=zh`);
await page.getByRole('button', { name: '登录后收藏' }).click();
const add = page.getByRole('button', { name: '收藏到卡册' });
await add.waitFor();
assert.equal(page.url(), `${BASE}/c/${id}?lang=zh`, '登录后回到原卡，尚未收藏');
assert.equal(await page.evaluate(() => localStorage.getItem('holocard:owned')), null);
await add.click();
await page.getByRole('button', { name: '取消收藏' }).waitFor();
await page.click('[data-lang="ja"]');
assert.equal(await page.locator('#save-card-btn').textContent(), '保存を解除');
await page.click('[data-lang="zh"]');
await page.click('#account-open');
assert.match(await panel(), /账号里有 0 张卡/);
assert.match(await panel(), /收藏了 1 张卡/);
await page.goto(`${BASE}/?lang=zh#albums`);
await page.waitForSelector('#albums[open] .acard');
assert.equal(await page.locator('#albums .acard').count(), 1);
assert.match(await page.locator('#albums').innerText(), /我的收藏/);
assert.equal(await page.locator('#albums .claim').count(), 0);
await page.emulateMedia({ reducedMotion: 'no-preference' });
await page.click('#albums .acard a');
await page.getByRole('button', { name: '取消收藏' }).waitFor();
assert.equal(await page.locator('.deck__pack').count(), 0, '收藏过的卡直接显示');
assert.equal(await page.evaluate(() => localStorage.getItem('holocard:owned')), null, '收藏不生成本机口令');
assert.ok(await page.locator('#owner').isHidden());
assert.ok(await page.locator('#share').isHidden());
// 取消收藏失败时保留原状态，允许重试。
await page.route(`**/api/me/saved/${id}`, (route) => route.fulfill({
  status: 401, json: { code: 'login_required' },
}), { times: 1 });
await page.click('#save-card-btn');
await page.getByText('操作失败：要先登录').waitFor();
await page.getByRole('button', { name: '取消收藏' }).click();
await page.getByRole('button', { name: '收藏到卡册' }).waitFor();
await page.goto(`${BASE}/?lang=zh#albums`);
await page.waitForSelector('#albums[open]');
assert.equal(await page.locator('#albums .acard').count(), 0);

// ---------- 登录后：申请两个、吊销一个 ----------
await page.goto(`${BASE}/auth/login?next=${encodeURIComponent('/?lang=zh#account')}`);
await page.waitForSelector('#account[open] .api__button--primary');
assert.match(await panel(), /24 小时内用了 0\/20 张（所有 key 共用）/);
const rows = page.locator('#account .api .api__row:has(.api__info)');
assert.equal(await rows.count(), 0);
for (let n = 1; n <= 2; n++) {
  await page.click('#account .api__button--primary');
  await page.waitForFunction((n) => document.querySelectorAll('#account .api .api__row .api__info').length === n, n);
  assert.match(await page.locator('#account .api__key').inputValue(), /^hc_/, '新 key 显示出来');
}
assert.equal(await page.locator('#account .api__key').count(), 1, '只显示最新的那个 key');
await rows.last().locator('button').click();
await page.waitForFunction(() => document.querySelectorAll('#account .api .api__row .api__info').length === 1);
assert.equal(await page.locator('#account .api__key').count(), 1, '吊销旧的，新 key 还在');
assert.match(await panel(), /接口文档/);
assert.deepEqual(errors, []);

await browser.close();
console.log('account ui ok');
process.exit(0);
