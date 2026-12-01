export const GALLERY_LIFETIME = 100;

export function galleryFrameIndex(tick: number, frameCount: number) {
  // The game looks up frames over [0, frameCount - 1], including the end tick.
  return Math.floor(Math.max(0, Math.min(tick, GALLERY_LIFETIME)) / GALLERY_LIFETIME * Math.max(0, frameCount - 1));
}

type Blend = 'hidden' | 'replace' | 'add' | 'screen' | 'over';

export function renderTypeSample(type: string): { blend: Blend; depthWrite: boolean; useParticleAlpha: boolean } | null {
  if (type === 'CUSTOM') return null;
  if (type === 'NO_RENDER') return { blend: 'hidden', depthWrite: false, useParticleAlpha: false };
  const depthWrite = !type.endsWith('_NO_DEPTH_WRITE');
  if (type.startsWith('ADDITION_BLEND')) {
    return { depthWrite, blend: type.includes('_NOT_HDR') ? 'screen' : 'add', useParticleAlpha: type.includes('_TRANSLUCENT') };
  }
  if (['OPAQUE', 'PARTICLE_SHEET_OPAQUE', 'PARTICLE_SHEET_LIT', 'TERRAIN_SHEET'].includes(type)) {
    return { depthWrite, blend: 'replace', useParticleAlpha: false };
  }
  return { depthWrite, blend: 'over', useParticleAlpha: true };
}

export function blendSampleChannel(blend: Blend, source: number, destination: number, alpha: number) {
  if (blend === 'replace') return source;
  if (blend === 'add') return Math.min(1, source * alpha + destination);
  if (blend === 'screen') return source * alpha + destination * (1 - source * alpha);
  return source * alpha + destination * (1 - alpha);
}

const WIDTH = 176;
const HEIGHT = 104;

export function createRenderTypeSampler(image: HTMLImageElement) {
  const layer = document.createElement('canvas');
  layer.width = WIDTH;
  layer.height = HEIGHT;
  const ctx = layer.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = false;

  const sprites = [42, 58].map((x, i) => {
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.drawImage(image, x, 8 + i * 8, 76, 76);
    return ctx.getImageData(0, 0, WIDTH, HEIGHT).data;
  });
  const colors = [[0.26, 0.84, 1], [1, 0.4, 0.56]];

  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  ctx.save();
  ctx.translate(106, 56);
  ctx.rotate(-Math.PI / 10);
  const glass = ctx.createLinearGradient(-36, -24, 44, 24);
  glass.addColorStop(0, 'rgba(203, 240, 255, 0.32)');
  glass.addColorStop(0.48, 'rgba(143, 205, 225, 0.12)');
  glass.addColorStop(1, 'rgba(198, 230, 247, 0.24)');
  ctx.fillStyle = glass;
  ctx.fillRect(-36, -24, 80, 48);
  ctx.strokeStyle = 'rgba(211, 244, 255, 0.54)';
  ctx.strokeRect(-35.5, -23.5, 79, 47);
  ctx.restore();
  const foreground = ctx.getImageData(0, 0, WIDTH, HEIGHT).data;

  return (canvas: HTMLCanvasElement, type: string) => {
    const mode = renderTypeSample(type);
    if (!mode) return;
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const target = canvas.getContext('2d');
    if (!target) return;
    const output = target.createImageData(WIDTH, HEIGHT);
    const data = output.data;
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) {
        const i = (y * WIDTH + x) * 4;
        const grid = x % 16 === 0 || y % 16 === 0 ? 8 : 0;
        data[i] = 19 + grid;
        data[i + 1] = 24 + grid;
        data[i + 2] = 31 + grid;
        data[i + 3] = 255;
        let depthWritten = false;
        if (mode.blend !== 'hidden') {
          // The tilted glass crosses the near particle's depth halfway down the sample.
          for (let j = 0; j < sprites.length; j++) {
            const sprite = sprites[j];
            const alpha = sprite[i + 3] / 255;
            if (alpha < 0.1) continue;
            for (let channel = 0; channel < 3; channel++) {
              const source = colors[j][channel] * sprite[i + channel] / 255;
              const opacity = mode.useParticleAlpha ? alpha * 0.64 : 1;
              data[i + channel] = 255 * blendSampleChannel(mode.blend, source, data[i + channel] / 255, opacity);
            }
            if (j === 1 && mode.depthWrite) depthWritten = true;
          }
        }
        if ((depthWritten && y > HEIGHT / 2) || !foreground[i + 3]) continue;
        for (let channel = 0; channel < 3; channel++) {
          data[i + channel] = 255 * blendSampleChannel('over', foreground[i + channel] / 255, data[i + channel] / 255, foreground[i + 3] / 255);
        }
      }
    }
    target.putImageData(output, 0, 0);
  };
}
