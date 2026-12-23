// 地面（海・浅瀬・砂・草・滑走路）を塗る。形は shared の landValue で決まり、最初に 1 回だけ表にしておく。
import { packRgba } from 'ply2d';
import { MAP_H, MAP_W, landValue } from '@prop-aces/shared';
import type { Painter } from '../stack/view.ts';

const CELL = 2;
const GW = MAP_W / CELL;
const GH = MAP_H / CELL;
const DEEP = 0;
const SHALLOW = 1;
const SAND = 2;
const GRASS = 3;
const RUNWAY = 4;

function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

export interface Terrain {
  grid: Uint8Array;
  /** 木を植える場所 */
  trees: { x: number; y: number }[];
}

export function buildTerrain(): Terrain {
  const grid = new Uint8Array(GW * GH);
  for (let gy = 0; gy < GH; gy++)
    for (let gx = 0; gx < GW; gx++) {
      const x = gx * CELL;
      const y = gy * CELL;
      const v = landValue(x, y);
      let k = v > 0.05 ? GRASS : v > 0 ? SAND : v > -0.09 ? SHALLOW : DEEP;
      // 基地の滑走路（かざり）
      const fx = x > MAP_W / 2 ? MAP_W - x : x;
      if (k === GRASS && fx > 170 && fx < 430 && y > 880 && y < 902) k = RUNWAY;
      grid[gy * GW + gx] = k;
    }
  const trees: { x: number; y: number }[] = [];
  for (let i = 0; trees.length < 150 && i < 4000; i++) {
    const x = (hash2(i, 11) % MAP_W) | 0;
    const y = (hash2(i, 29) % MAP_H) | 0;
    const fx = x > MAP_W / 2 ? MAP_W - x : x;
    // 島のふちと、基地のまわりはあけておく
    if (landValue(x, y) < 0.18 || (fx > 200 && fx < 720 && y > 380 && y < 1220)) continue;
    trees.push({ x, y });
  }
  return { grid, trees };
}

const deepA = packRgba(44, 112, 176);
const deepB = packRgba(52, 122, 186);
const foam = packRgba(130, 190, 226);
const shallowA = packRgba(84, 168, 200);
const shallowB = packRgba(98, 180, 208);
const sandA = packRgba(228, 210, 152);
const sandB = packRgba(216, 196, 138);
const grassA = packRgba(122, 174, 92);
const grassB = packRgba(110, 162, 84);
const tuft = packRgba(94, 146, 74);
const runwayA = packRgba(150, 150, 150);
const runwayB = packRgba(232, 232, 224);
const outside = packRgba(36, 92, 150);

export function paintGround(p: Painter, t: Terrain, time: number): void {
  const { stage } = p;
  const wave = Math.floor(time * 6);
  for (let ay = 0; ay < stage.ah; ay++) {
    const o = p.toWorld(0, ay);
    const wy = Math.floor(o.y);
    const wx0 = Math.floor(o.x);
    const row = ay * stage.aw;
    const inY = wy >= 0 && wy < MAP_H;
    const gRow = ((wy / CELL) | 0) * GW;
    for (let ax = 0; ax < stage.aw; ax++) {
      const wx = wx0 + ax;
      let c: number;
      if (!inY || wx < 0 || wx >= MAP_W) c = outside;
      else {
        const k = t.grid[gRow + ((wx / CELL) | 0)]!;
        if (k === DEEP) {
          // 波がしら: ところどころ、ゆっくり流れる短い線
          const h = hash2((wx + wave) >> 3, wy >> 1) & 127;
          c = h === 0 ? foam : (hash2(wx >> 5, wy >> 4) & 1) === 0 ? deepA : deepB;
        } else if (k === SHALLOW) c = ((wx + wy * 2 + wave) >> 3) & 1 ? shallowA : shallowB;
        else if (k === SAND) c = (hash2(wx, wy) & 7) === 0 ? sandB : sandA;
        else if (k === GRASS) {
          const h = hash2(wx, wy) & 255;
          c = h < 7 ? tuft : (hash2(wx >> 4, wy >> 4) & 1) === 0 ? grassA : grassB;
        } else c = ((wy % 22) + 22) % 22 > 9 && ((wy % 22) + 22) % 22 < 12 && ((wx >> 3) & 1) === 0 ? runwayB : runwayA;
      }
      stage.buf32[row + ax] = c;
    }
  }
}

/** 小さな地図（左下）に使う絵を作る */
export function minimapImage(t: Terrain, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const cols = [[44, 112, 176], [84, 168, 200], [228, 210, 152], [122, 174, 92], [150, 150, 150]];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = t.grid[Math.floor((y / h) * GH) * GW + Math.floor((x / w) * GW)]!;
      const i = (y * w + x) * 4;
      img.data[i] = cols[k]![0]!;
      img.data[i + 1] = cols[k]![1]!;
      img.data[i + 2] = cols[k]![2]!;
      img.data[i + 3] = 230;
    }
  ctx.putImageData(img, 0, 0);
  return c;
}
