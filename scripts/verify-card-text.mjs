/**
 * pnpm build 后运行 node scripts/verify-card-text.mjs。单页串行，浏览器只读本地构建产物，
 * 两张色块卡代替分层结果。检查预览、真实下载的 PNG、切卡、过期导出和渲染页隔离。
 */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const origin = 'http://127.0.0.1:5273';
const id = '00000000-0000-4000-8000-000000000027';
const errors = [];
const browser = await chromium.launch({
  ...(process.env.HOLOCARD_BROWSER_CHANNEL ? { channel: process.env.HOLOCARD_BROWSER_CHANNEL } : {}),
  args: ['--disable-gpu', '--in-process-gpu'],
});
try {
  const page = await browser.newPage({
    locale: 'zh-CN', reducedMotion: 'reduce', serviceWorkers: 'block',
    viewport: { width: 1100, height: 800 },
  });
  page.setDefaultTimeout(60_000);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript((id) => sessionStorage.setItem('holocard:session', JSON.stringify([id])), id);
  await page.route('**/*', async (route) => {
    const request = route.request();
    const { origin: host, pathname } = new URL(request.url());
    if (host === origin && !request.postData()?.includes('流星')) {
      if (pathname === '/api/me' || pathname === '/api/perf') return route.fulfill({ json: {} });
      if (pathname === '/' || pathname === '/render/' + id || /^\/assets\/[\w.-]+$/.test(pathname)) {
        const file = pathname.startsWith('/assets/') ? pathname.slice(1) : 'index.html';
        return route.fulfill({ path: fileURLToPath(new URL('../dist/' + file, import.meta.url)) });
      }
      if (request.method() !== 'GET') {
        errors.push(request.method() + ' ' + pathname);
        return route.abort();
      }
      const demo = pathname.startsWith('/samples/demo/');
      if (demo || pathname.startsWith('/api/layers/' + id + '/')) {
        const [width, height] = demo ? [640, 360] : [360, 540];
        if (pathname.endsWith('/manifest.json')) {
          return route.fulfill({ json: {
            version: 1, source: { width, height },
            layers: ['art.png', 'dot.png'].map((file, depth) => ({ file, depth, bbox: [0, 0, width, height] })),
          } });
        }
        if (pathname.endsWith('/dot.png')) {
          const body = await sharp({ create: { width, height, channels: 4, background: '#00000000' } })
            .composite([{ input: { create: { width: 40, height: 40, channels: 4, background: '#ffcc33' } } }])
            .png().toBuffer();
          return route.fulfill({ contentType: 'image/png', body });
        }
        const body = await sharp({ create: { width, height, channels: 3, background: demo ? '#336699' : '#bd694b' } }).png().toBuffer();
        return route.fulfill({ contentType: 'image/png', body });
      }
      if (pathname.startsWith('/favicon')) return route.fulfill({ status: 204 });
    }
    errors.push(request.method() + ' ' + pathname);
    return route.abort();
  });
  await page.goto(origin);
  await page.click('#card-text summary');
  const overlay = page.locator('.hc__stack .card-lettering');
  assert.equal(await overlay.count(), 0);
  await page.fill('#card-name', '流星 <b>✨');
  await page.fill('#card-hp', '1000');
  assert.ok(await page.isDisabled('#card-png'));
  assert.match(await page.textContent('#card-text-error'), /999/);
  await page.fill('#card-hp', '60');
  await page.fill('#card-move', '翻越晚霞');
  await page.fill('#card-description', '把最后一束光送回海面。');
  assert.equal(await overlay.count(), 1);
  await page.click('[data-lang="en"]');
  assert.equal(await page.textContent('#card-text summary'), 'Card text and screenshot');
  assert.equal(await page.inputValue('#card-name'), '流星 <b>✨');
  await page.click('[data-lang="ja"]');
  assert.equal(await page.textContent('#card-clear'), 'クリア');
  await page.click('[data-lang="zh"]');
  console.log('✓ 手填、HP 校验、语言切换和实时预览');

  async function png() {
    const pending = page.waitForEvent('download');
    await page.click('#card-png');
    const file = await pending;
    assert.equal(file.suggestedFilename(), 'holocard.png');
    const image = sharp(await file.path());
    assert.equal((await image.metadata()).format, 'png');
    return image.removeAlpha().raw().toBuffer({ resolveWithObject: true });
  }
  const { data, info } = await png();
  assert.deepEqual([info.width, info.height], [1280, 720]);
  // 色块背景和渐隐都没有白色。四个区域分别找字形，HP 数字是薄荷底上的深色。
  function count(x, y, w, h, test) {
    let n = 0;
    for (let row = y; row < y + h; row++) {
      for (let col = x; col < x + w; col++) {
        if (test(data[(row * info.width + col) * 3])) n++;
      }
    }
    return n;
  }
  const white = (red) => red > 220;
  assert.ok(count(60, 40, 450, 85, white) > 100, '名字');
  assert.ok(count(1120, 62, 85, 40, (red) => red < 45) > 50, 'HP');
  assert.ok(count(125, 565, 420, 60, white) > 100, '招式');
  assert.ok(count(60, 626, 640, 50, white) > 100, '描述');
  assert.deepEqual([...data.subarray(360 * 1280 * 3, 360 * 1280 * 3 + 3)], [51, 102, 153]);
  const center = (360 * 1280 + 640) * 3;
  assert.deepEqual([...data.subarray(center, center + 3)], [255, 204, 51]);
  console.log('✓ 下载的 PNG 有四项文字，中央保留前景和背景');

  await page.setViewportSize({ width: 375, height: 812 });
  await page.click('.deck__nav--next');
  await page.waitForFunction(() => document.querySelector('#card-name').value === '');
  assert.equal(await overlay.count(), 0);
  await page.fill('#card-name', '星'.repeat(16));
  await page.fill('#card-hp', '0');
  await page.fill('#card-move', '波'.repeat(22));
  await page.fill('#card-description', '夜空'.repeat(24));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal((await png()).info.width, 853);
  await page.click('#card-clear');
  assert.equal(await overlay.count(), 0);
  await page.click('.deck__nav--prev');
  assert.equal(await page.inputValue('#card-hp'), '60');
  assert.equal(await overlay.count(), 1);
  console.log('✓ 窄屏、竖图、满长输入、零 HP、切卡恢复与清空');

  // 挂起编码，在结果回来之前修改文字；旧 PNG 不应触发下载。
  const stale = [];
  page.on('download', (file) => stale.push(file.suggestedFilename()));
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (done) {
      HTMLCanvasElement.prototype.toBlob = original;
      window.finishPng = () => done(new Blob(['stale']));
    };
  });
  await page.click('#card-png');
  await page.waitForFunction(() => window.finishPng);
  await page.fill('#card-name', '霜');
  await page.evaluate(() => window.finishPng());
  await page.evaluate(() => {
    HTMLCanvasElement.prototype.toBlob = (done) => done(null);
  });
  await page.click('#card-png');
  await page.waitForSelector('#card-text-error:not(:empty)');
  assert.ok(await page.isEnabled('#card-png'));
  assert.deepEqual(stale, []);
  await page.reload();
  await page.waitForSelector('#card-text');
  assert.equal(await page.inputValue('#card-name'), '');
  await page.goto(origin + '/render/' + id);
  await page.waitForSelector('.hc', { state: 'attached' });
  assert.ok(await page.locator('#card-text').evaluate((panel) => panel.hidden));
  assert.equal(await overlay.count(), 0);
  assert.deepEqual(errors, []);
  console.log('✓ 过期截图丢弃、编码失败可重试、刷新清空、渲染页隔离，无外部请求');
} finally {
  await browser.close();
}
