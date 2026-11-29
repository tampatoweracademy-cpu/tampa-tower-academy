// Build all three crest images from the Tampa Tower Curriculum artwork
// (incoming/curriculum-crest.webp, a 2000px crest on a pale lavender background):
//   public/images/logo.png       transparent, for the light header
//   public/images/logo-dark.png  transparent with a cream outline, so the black
//                                "CURRICULUM" lettering stays readable on navy
//   public/images/og-banner.jpg  1200x1200 social preview, crest on navy
import sharp from 'sharp';

const SRC = 'incoming/curriculum-crest.webp';
const BG = [239, 240, 251]; // the artwork's lavender background
const NAVY = { r: 20, g: 38, b: 61 };
const CREAM = [248, 244, 232];

const dist = (d, i) => Math.hypot(d[i] - BG[0], d[i + 1] - BG[1], d[i + 2] - BG[2]);

// Remove the background: every connected background-coloured region that touches
// the border, plus enclosed ones that are essentially background (letter counters
// in "CURRICULUM"). The cream banner and the T/A letters differ enough to survive.
async function cutout() {
  const { data, info } = await sharp(SRC).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const N = W * H;
  const near = new Uint8Array(N);
  for (let p = 0; p < N; p++) near[p] = dist(data, p * 4) < 34 ? 1 : 0;

  const seen = new Uint8Array(N);
  const stack = new Int32Array(N);
  for (let s = 0; s < N; s++) {
    if (!near[s] || seen[s]) continue;
    let top = 0, edge = false, sum = 0;
    const members = [];
    stack[top++] = s; seen[s] = 1;
    while (top) {
      const p = stack[--top];
      members.push(p);
      const x = p % W, y = (p / W) | 0;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) edge = true;
      sum += dist(data, p * 4);
      for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) {
        if (q < 0 || q >= N || seen[q] || !near[q]) continue;
        seen[q] = 1; stack[top++] = q;
      }
    }
    if (edge || sum / members.length < 10) for (const p of members) data[p * 4 + 3] = 0;
  }

  // Fade the pale fringe left along the crest's outer edge.
  const alpha = Buffer.alloc(N);
  for (let p = 0; p < N; p++) alpha[p] = data[p * 4 + 3];
  for (let p = 0; p < N; p++) {
    if (!alpha[p]) continue;
    const x = p % W;
    const touchesClear = [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W].some((q) => q >= 0 && q < N && !alpha[q]);
    const d = dist(data, p * 4);
    if (touchesClear && d < 90) data[p * 4 + 3] = Math.round(255 * Math.max(0, (d - 34) / 56));
  }
  return sharp(data, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
}

// Put a solid cream outline (pad px wide) behind the crest.
async function withOutline(png, pad) {
  const crest = await sharp(png).trim()
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png().toBuffer();
  const { width, height } = await sharp(crest).metadata();
  const N = width * height;
  // sharp returns blurred single-channel data as RGB, so read channel 0 by stride.
  const grown = await sharp(crest).extractChannel('alpha').blur(pad / 2).raw().toBuffer({ resolveWithObject: true });
  const solid = Buffer.alloc(N);
  for (let p = 0; p < N; p++) solid[p] = grown.data[p * grown.info.channels] > 6 ? 255 : 0;
  const edge = await sharp(solid, { raw: { width, height, channels: 1 } }).blur(1.2).raw().toBuffer({ resolveWithObject: true });
  const plate = Buffer.alloc(N * 4);
  for (let p = 0; p < N; p++) plate.set([...CREAM, edge.data[p * edge.info.channels]], p * 4);
  const platePng = await sharp(plate, { raw: { width, height, channels: 4 } }).png().toBuffer();
  return sharp(platePng).composite([{ input: crest }]).png().toBuffer();
}

const cut = await cutout();
await sharp(cut).trim().resize({ height: 800 })
  .png({ compressionLevel: 9, palette: true }).toFile('public/images/logo.png');

const outlined = await withOutline(cut, 36);
await sharp(outlined).resize({ height: 512 })
  .png({ compressionLevel: 9, palette: true }).toFile('public/images/logo-dark.png');

const banner = await sharp(outlined).resize({ height: 960 }).png().toBuffer();
await sharp({ create: { width: 1200, height: 1200, channels: 3, background: NAVY } })
  .composite([{ input: banner, gravity: 'center' }])
  .jpeg({ quality: 84, mozjpeg: true }).toFile('public/images/og-banner.jpg');

console.log('wrote logo.png, logo-dark.png, og-banner.jpg');
