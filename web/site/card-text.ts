/** 卡面文字只属于这次打开的卡带，不进 manifest、作者配置或分享链接。 */
import type { LayerSet } from '../../src/format/types';
import { t } from '../../src/i18n';
import { blockingInAppBrowser, download } from './export';
import { clearText, need, setText } from './text';

const panel = need<HTMLDetailsElement>('#card-text');
const name = need<HTMLInputElement>('#card-name');
const hp = need<HTMLInputElement>('#card-hp');
const move = need<HTMLInputElement>('#card-move');
const description = need<HTMLInputElement>('#card-description');
const save = need<HTMLButtonElement>('#card-png');
const clear = need<HTMLButtonElement>('#card-clear');
const error = need<HTMLElement>('#card-text-error');
const fields = [name, hp, move, description];
// 示例卡和浏览器分层的卡都没有 id，按卡带持有的层集合区分。
const drafts = new WeakMap<LayerSet, string[]>();
let active: { set: LayerSet; stack: HTMLElement } | null = null;
let revision = 0;

const lettering = document.createElement('canvas');
lettering.className = 'card-lettering';
lettering.setAttribute('aria-hidden', 'true');

export function showCardText(set: LayerSet, root: HTMLElement): void {
  const stack = root.querySelector<HTMLElement>('.hc__stack');
  if (!stack) return hideCardText();
  active = { set, stack };
  const values = drafts.get(set);
  fields.forEach((field, i) => { field.value = values?.[i] ?? ''; });
  panel.hidden = false;
  redraw();
}

export function hideCardText(): void {
  active = null;
  revision++;
  lettering.remove();
  panel.hidden = true;
  for (const field of fields) field.value = '';
}

function redraw(): void {
  if (!active) return;
  revision++;
  clearText(error);
  save.disabled = !hp.validity.valid;
  if (save.disabled) setText(error, 'cardText.invalid');
  const values = fields.map((field) => field.value);
  clear.disabled = !values.some(Boolean);
  drafts.set(active.set, values);
  if (!values.some((value) => value.trim())) {
    lettering.remove();
    return;
  }
  try {
    sizeCanvas(lettering, active.set);
    drawLettering(lettering);
    if (lettering.parentElement !== active.stack) active.stack.append(lettering);
  } catch {
    lettering.remove();
    save.disabled = true;
    setText(error, 'cardText.failed');
  }
}

panel.addEventListener('input', redraw);
clear.addEventListener('click', () => {
  for (const field of fields) field.value = '';
  redraw();
  name.focus();
});

// 按原图比例排版。小图也留够文字分辨率，长边封顶以控制手机的画布内存。
function sizeCanvas(canvas: HTMLCanvasElement, set: LayerSet): void {
  const { width, height } = set.manifest.source;
  const longest = Math.max(width, height);
  const scale = Math.min(2048, Math.max(1280, longest)) / longest;
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
}

function drawLettering(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法绘制卡面文字');
  const { width: w, height: h } = canvas;
  ctx.clearRect(0, 0, w, h);
  // 横图按高度限制字号，竖图按宽度排。上下两片墨色渐隐，中间留给照片。
  const unit = Math.min(w, h * 1.25) / 100;
  const left = w * 0.055;
  const right = w - left;
  const ink = '#171a32';
  const mint = '#adf7e4';
  const font = (size: number, weight: number) => {
    ctx.font = weight + ' ' + size * unit + 'px system-ui, sans-serif';
  };
  const fade = (edge: number, depth: number) => {
    const wash = ctx.createLinearGradient(0, edge, 0, edge + depth);
    wash.addColorStop(0, '#101128f2');
    wash.addColorStop(0.65, '#101128c9');
    wash.addColorStop(1, '#10112800');
    ctx.fillStyle = wash;
    ctx.fillRect(0, edge, w, depth);
    ctx.fillStyle = '#fbfafc';
  };
  ctx.textBaseline = 'middle';
  const title = name.value.trim();
  const points = hp.validity.valid && hp.value;
  if (title || points) {
    const y = 9 * unit;
    fade(0, 21 * unit);
    font(7, 800);
    ctx.fillText(title, left, y, right - left - (points ? 27 * unit : 0));
    if (points) {
      const x = right - 23 * unit;
      ctx.fillStyle = mint;
      ctx.beginPath();
      ctx.moveTo(x + 3 * unit, y - 4 * unit);
      ctx.lineTo(w, y - 4 * unit);
      ctx.lineTo(w, y + 4 * unit);
      ctx.lineTo(x, y + 4 * unit);
      ctx.fill();
      ctx.fillStyle = ink;
      font(3.4, 800);
      ctx.fillText('HP', x + 4 * unit, y);
      font(5.8, 800);
      ctx.textAlign = 'right';
      ctx.fillText(points, right, y, 12 * unit);
      ctx.textAlign = 'left';
    }
  }

  const skill = move.value.trim();
  const sentence = description.value.trim();
  if (!skill && !sentence) return;
  // 按字素换行，避免把组合字符或家庭表情拆到两行。末行用 maxWidth 兜住宽字形。
  font(3.9, 500);
  const lines: string[] = [];
  let line = '';
  const parts = typeof Intl.Segmenter === 'function'
    ? Array.from(new Intl.Segmenter().segment(sentence), (part) => part.segment)
    : Array.from(sentence);
  for (const segment of parts) {
    if (lines.length < 2 && ctx.measureText(line + segment).width > right - left) {
      lines.push(line);
      line = '';
    }
    line += segment;
  }
  if (line) lines.push(line);
  const y = h - (8 + lines.length * 5.4) * unit;
  fade(h, -(h - y + (skill ? 11 : 3) * unit));
  lines.forEach((text, i) => ctx.fillText(text, left, y + (i + 1) * 5.4 * unit, right - left));
  if (skill) {
    ctx.fillStyle = mint;
    ctx.save();
    ctx.translate(left + 2 * unit, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-1.5 * unit, -1.5 * unit, 3 * unit, 3 * unit);
    ctx.restore();
    font(5.6, 750);
    ctx.fillStyle = '#fbfafc';
    ctx.fillText(skill, left + 6 * unit, y, right - left - 6 * unit);
  }
}

// 正面静帧直接复用浏览器已加载的各层和预览文字。CSS 箔光、倾斜留给交互预览。
save.addEventListener('click', async () => {
  if (!active || save.disabled) return;
  const app = blockingInAppBrowser();
  if (app) {
    setText(error, 'export.inApp', { app: t(app) });
    return;
  }
  const { set, stack } = active;
  const snapshot = revision;
  save.disabled = true;
  clearText(error);
  try {
    const layers = [...stack.querySelectorAll<HTMLImageElement>('.hc__art')];
    await Promise.all(layers.map((layer) => layer.decode()));
    if (snapshot !== revision) return;
    const canvas = document.createElement('canvas');
    sizeCanvas(canvas, set);
    const ctx = canvas.getContext('2d');
    if (!ctx || !layers.length || layers.length !== set.images.length) throw new Error('卡面未就绪');
    const { width, height } = canvas;
    // 与渲染器回正时的圆角、视差补边倍率一致，文字本身不随景深层放大。
    ctx.beginPath();
    ctx.roundRect(0, 0, width, height, { x: width * 0.0455, y: height * 0.035 });
    ctx.clip();
    ctx.fillStyle = '#0b0d16';
    ctx.fillRect(0, 0, width, height);
    const scale = Number(getComputedStyle(stack).getPropertyValue('--hc-scale')) || 1;
    const dx = width * (1 - scale) / 2;
    const dy = height * (1 - scale) / 2;
    for (const layer of layers) ctx.drawImage(layer, dx, dy, width * scale, height * scale);
    if (stack.contains(lettering)) ctx.drawImage(lettering, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    // 等解码或编码时发生了切卡、清空或修改，丢弃过期截图。
    if (snapshot !== revision) return;
    if (!blob) throw new Error('PNG 编码失败');
    const url = URL.createObjectURL(blob);
    download({ url, name: 'holocard.png', type: blob.type });
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  } catch {
    if (snapshot === revision) setText(error, 'cardText.failed');
  } finally {
    if (snapshot === revision) save.disabled = false;
  }
});
