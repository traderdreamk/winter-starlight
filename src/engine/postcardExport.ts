import type { ThemePalette } from '../config/themes';

export interface PostcardOptions {
  treeImageDataUrl: string;
  theme: ThemePalette;
  quote: string;
  signature: string;
  footer: string;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const chars = Array.from(text.trim());
  const lines: string[] = [];
  let current = '';

  for (const ch of chars) {
    if (ch === '\n') {
      lines.push(current);
      current = '';
      if (lines.length >= maxLines) break;
      continue;
    }
    const test = current + ch;
    if (ctx.measureText(test).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = ch;
      if (lines.length >= maxLines) break;
    } else {
      current = test;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

/**
 * Generates an editorial gallery-style 1080x1440 PNG keepsake postcard
 * combining the live 3D tree snapshot with a warm cotton-paper typography mat.
 */
export async function exportKeepsakePostcard(
  options: PostcardOptions
): Promise<void> {
  const W = 1080;
  const H = 1440;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // 1. Warm alabaster cotton-paper mat
  ctx.fillStyle = '#f7f2e8';
  ctx.fillRect(0, 0, W, H);

  // Subtle double hairline gold border
  ctx.strokeStyle = 'rgba(186, 146, 78, 0.42)';
  ctx.lineWidth = 2;
  ctx.strokeRect(32, 32, W - 64, H - 64);

  // 2. Artwork frame (upper 70%)
  const frameX = 64;
  const frameY = 64;
  const frameW = W - 128;
  const frameH = 970;

  // Midnight gradient backdrop inside artwork window
  const bgGrad = ctx.createLinearGradient(0, frameY, 0, frameY + frameH);
  bgGrad.addColorStop(0, options.theme.bgTop);
  bgGrad.addColorStop(1, options.theme.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(frameX, frameY, frameW, frameH);

  // Draw live WebGL snapshot centered & cover-fitted without distortion
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = options.treeImageDataUrl;
  });

  const imgRatio = img.width / Math.max(1, img.height);
  const boxRatio = frameW / frameH;
  let drawW = frameW;
  let drawH = frameH;
  let offsetX = frameX;
  let offsetY = frameY;

  if (imgRatio > boxRatio) {
    drawH = frameH;
    drawW = frameH * imgRatio;
    offsetX = frameX - (drawW - frameW) / 2;
  } else {
    drawW = frameW;
    drawH = frameW / imgRatio;
    offsetY = frameY - (drawH - frameH) / 2;
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(frameX, frameY, frameW, frameH);
  ctx.clip();
  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
  ctx.restore();

  // Inner champagne hairline around artwork
  ctx.strokeStyle = 'rgba(232, 207, 160, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(frameX + 10, frameY + 10, frameW - 20, frameH - 20);

  // 3. Editorial typography section (lower 30%)
  ctx.fillStyle = '#a47c3b';
  ctx.font = '500 22px "Cormorant Garamond", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('✦   MERRY CHRISTMAS   ✦', W / 2, 1100);

  ctx.fillStyle = '#2d2419';
  ctx.font = '400 32px "Noto Serif TC", Georgia, serif';
  const lines = wrapLines(ctx, options.quote, frameW - 80, 3);
  lines.forEach((line, idx) => {
    ctx.fillText(line, W / 2, 1168 + idx * 54);
  });

  if (options.signature.trim()) {
    ctx.fillStyle = '#756248';
    ctx.font = '400 24px "Noto Serif TC", Georgia, serif';
    ctx.fillText(`— ${options.signature.trim()}`, W / 2, 1326);
  }

  ctx.fillStyle = 'rgba(130, 108, 76, 0.72)';
  ctx.font = '400 18px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(options.footer, W / 2, 1380);

  // Trigger download
  const link = document.createElement('a');
  link.download = `winter-starlight-2026.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
