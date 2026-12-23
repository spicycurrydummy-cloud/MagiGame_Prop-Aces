// 積みかさね絵（ply2d）で場面を描く土台。ゲームの中身は知らない。
//
// ・世界の 1 = 絵の 1 ドット。絵は小さく描いて、scale 倍に引きのばして画面に出す
// ・回るだけのもの（地面にいる動物など）は、角度ごとの絵を作りおきして貼る（cache）。かたむくものは毎回描く
// ・地面と光は、模型より先に塗る（ground）。けむりなどは後から重ねる（after）
import { drawVolumeInverse, packRgba, rotZXY, type Stage, type Volume } from 'ply2d';
import { createTurntableCache } from 'ply2d/cache';
import { createScene, type Scene, type SceneEntity } from 'ply2d/scene';
import type { TurntableCache } from 'ply2d';

/** 画面のふちで絵が欠けないための、はみ出し分（絵のドット） */
const PAD = 2;

export interface StackViewOptions {
  /** 絵の 1 ドットを、画面の何ピクセルにするか */
  scale?: number;
  /** 奥行きのつぶし具合（1 で真上から、小さいほど横から） */
  squash?: number;
  background?: number;
}

export interface Painter {
  stage: Stage;
  /** 世界の (x, y, z) が、絵のどこに来るか */
  toArt(wx: number, wy: number, wz?: number): { x: number; y: number };
  /** 絵の (x, y) が、地面のどこか */
  toWorld(ax: number, ay: number): { x: number; y: number };
  squash: number;
}

export interface StackView {
  scene: Scene;
  /** 絵の大きさ（ドット） */
  readonly artW: number;
  readonly artH: number;
  /** 模型の、角度ごとの作りおき。同じ模型には同じものを返す */
  cacheOf(volume: Volume): TurntableCache;
  /** 模型を場面に置く。cached を true にすると、かたむいていないあいだは作りおきの絵を使う */
  add(id: string, volume: Volume, opts?: { cached?: boolean; shadow?: boolean }): SceneEntity;
  /** 画面の大きさが変わったら呼ぶ */
  resize(cssW: number, cssH: number): void;
  /** 描く。返ってくる関数で、世界の (x, y, z) が画面のどこ（ピクセル）に出たかが分かる（名前などを上に重ねるときに使う） */
  render(hooks?: { ground?: (p: Painter) => void; after?: (p: Painter) => void }): (wx: number, wy: number, wz?: number) => { x: number; y: number };
}

export function createStackView(canvas: HTMLCanvasElement, opts: StackViewOptions = {}): StackView {
  const scale = opts.scale ?? 3;
  const squash = opts.squash ?? 0.68;
  const scene = createScene(8, 8, { squash, background: opts.background ?? packRgba(120, 170, 90) });
  const off = document.createElement('canvas');
  const octx = off.getContext('2d')!;
  const dctx = canvas.getContext('2d')!;
  let img: ImageData | null = null;
  let bytes: Uint8ClampedArray | null = null;
  const caches = new Map<Volume, TurntableCache>();

  function cacheOf(volume: Volume): TurntableCache {
    let c = caches.get(volume);
    if (c) return c;
    const size = Math.ceil(Math.hypot(volume.w, volume.l) + volume.h) + 8;
    c = createTurntableCache(
      (stage, angle, ax, ay) => {
        const M = rotZXY(angle, 0, 0);
        const [px, py, pz] = volume.pivot;
        drawVolumeInverse(
          stage,
          volume,
          { M, bx: -(M[0] * px + M[1] * py + M[2] * pz), by: -(M[3] * px + M[4] * py + M[5] * pz), bz: -(M[6] * px + M[7] * py + M[8] * pz) },
          { originX: ax, originY: ay, squash, lift: scene.camera.lift, light: scene.light },
        );
      },
      // 5 度きざみ。背の高いものが上にはみ出さないよう、足もとを下に寄せる
      { steps: 72, size, anchorX: size >> 1, anchorY: size - Math.ceil(Math.hypot(volume.w, volume.l) * 0.5 * squash) - 4 },
    );
    caches.set(volume, c);
    return c;
  }

  function resize(cssW: number, cssH: number): void {
    canvas.width = Math.max(1, Math.floor(cssW));
    canvas.height = Math.max(1, Math.floor(cssH));
    const aw = Math.ceil(canvas.width / scale) + PAD * 2;
    const ah = Math.ceil(canvas.height / scale) + PAD * 2;
    scene.resize(aw, ah);
    off.width = aw;
    off.height = ah;
    img = octx.createImageData(aw, ah);
    bytes = null;
  }

  function painter(stage: Stage, ox: number, oy: number): Painter {
    return {
      stage,
      squash,
      toArt: (wx, wy, wz = 0) => ({ x: ox + wx, y: oy + wy * squash - wz * scene.camera.lift }),
      toWorld: (ax, ay) => ({ x: ax - ox, y: (ay - oy) / squash }),
    };
  }

  return {
    scene,
    get artW() {
      return scene.stage.aw;
    },
    get artH() {
      return scene.stage.ah;
    },
    cacheOf,
    add(id, volume, o = {}) {
      return scene.add({ id, volume, cache: o.cached ? cacheOf(volume) : undefined, shadow: o.shadow ?? true });
    },
    resize,
    render(hooks = {}) {
      if (!img) return () => ({ x: 0, y: 0 });
      const q = scene.render({
        scale,
        onBeforeEntities: hooks.ground ? (stage, ox, oy) => hooks.ground!(painter(stage, ox, oy)) : undefined,
        onAfterOutlines: hooks.after ? (stage, ox, oy) => hooks.after!(painter(stage, ox, oy)) : undefined,
      });
      const stage = scene.stage;
      if (!bytes || bytes.buffer !== stage.buf32.buffer) bytes = new Uint8ClampedArray(stage.buf32.buffer);
      img.data.set(bytes);
      octx.putImageData(img, 0, 0);
      dctx.imageSmoothingEnabled = false;
      const dx = Math.round(-PAD * scale + q.offsetX);
      const dy = Math.round(-PAD * scale + q.offsetY);
      dctx.drawImage(off, 0, 0, off.width, off.height, dx, dy, off.width * scale, off.height * scale);
      return (wx, wy, wz = 0) => ({ x: dx + (q.originX + wx) * scale, y: dy + (q.originY + wy * squash - wz * scene.camera.lift) * scale });
    },
  };
}

/** 絵の 1 点に、色を重ねる（a は 0〜256）。地面の光やかげに使う */
export function blendPixel(stage: Stage, x: number, y: number, r: number, g: number, b: number, a: number): void {
  if (x < 0 || y < 0 || x >= stage.aw || y >= stage.ah) return;
  const i = y * stage.aw + x;
  const c = stage.buf32[i]!;
  const ia = 256 - a;
  const nr = ((c & 255) * ia + r * a) >> 8;
  const ng = (((c >>> 8) & 255) * ia + g * a) >> 8;
  const nb = (((c >>> 16) & 255) * ia + b * a) >> 8;
  stage.buf32[i] = (0xff000000 | (nb << 16) | (ng << 8) | nr) >>> 0;
}

/** 地面に、だ円のかげを落とす（作りおきの絵は自分でかげを落とさないので） */
export function blobShadow(p: Painter, wx: number, wy: number, radius: number, strength = 70): void {
  const c = p.toArt(wx, wy);
  const rx = radius;
  const ry = Math.max(1, radius * p.squash);
  const cx = Math.round(c.x);
  const cy = Math.round(c.y);
  for (let dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy++) {
    const span = Math.sqrt(Math.max(0, 1 - (dy * dy) / (ry * ry))) * rx;
    for (let dx = -Math.round(span); dx <= Math.round(span); dx++) blendPixel(p.stage, cx + dx, cy + dy, 20, 40, 30, strength);
  }
}
