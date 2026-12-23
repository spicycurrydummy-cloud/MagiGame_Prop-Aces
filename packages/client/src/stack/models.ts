// 積みかさね絵（sprite stacking）の模型。絵のファイルは使わず、箱・球・円柱を置いて作る。
//
// 向きの約束: x = 右、y = 手前（画面の下）、z = 上。模型の「前」は y = 0 の側（yaw 0 で画面の上を向く）。
import { createVolume, MAT_GLASS, type Volume } from 'ply2d';
import type { TargetKind } from '@prop-aces/shared';

type Rgb = [number, number, number];

/** 場所から決まる、いつも同じ乱数（0〜1）。まだら模様などに使う */
function hash(x: number, y: number, z: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 機体の色（ロビーでえらぶ 8 色） */
export const PLANE_COLORS: Rgb[] = [
  [214, 60, 52],
  [52, 110, 214],
  [236, 190, 50],
  [70, 160, 84],
  [236, 130, 50],
  [150, 90, 200],
  [236, 236, 228],
  [70, 190, 200],
];
export const TEAM_COLORS: Rgb[] = [
  [200, 62, 56],
  [58, 108, 206],
];
const NEUTRAL: Rgb = [200, 176, 96];
const CREAM: Rgb = [240, 232, 210];
const STEEL: Rgb = [120, 128, 136];
const DARK: Rgb = [58, 62, 70];
const OLIVE: Rgb = [108, 124, 72];
const WHITE: Rgb = [255, 255, 255];

export const css = (c: Rgb): string => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
export const teamColor = (team: number): Rgb => TEAM_COLORS[team] ?? NEUTRAL;

/**
 * プロペラの戦闘機（13 × 16 × 7）。prop でプロペラの向きを変えた 2 まいを作り、かわるがわる出して回っているように見せる。
 * flash は、きりもみ回避の白い点滅用（まっ白に光る）。
 */
function plane(body: Rgb, accent: Rgb, prop: 0 | 1, flash = false): Volume {
  const b = createVolume(13, 16, 7)
    .fillBox(5, 1, 2, 7, 12, 4, body) // 胴体
    .fillBox(6, 13, 2, 6, 15, 3, body) // しっぽ
    .fillBox(5, 1, 2, 7, 2, 4, accent) // 機首
    .fillBox(0, 5, 2, 12, 8, 2, body) // 主翼
    .fillBox(0, 5, 2, 1, 8, 2, accent)
    .fillBox(11, 5, 2, 12, 8, 2, accent)
    .fillBox(3, 13, 3, 9, 15, 3, body) // 水平尾翼
    .fillBox(6, 12, 4, 6, 15, 6, accent) // 垂直尾翼
    .fillBox(6, 6, 5, 6, 8, 5, [150, 206, 236], MAT_GLASS) // 風防
    .set(6, 0, 3, DARK);
  if (prop === 0) b.fillBox(4, 0, 3, 8, 0, 3, [220, 220, 210]);
  else b.fillBox(6, 0, 1, 6, 0, 5, [220, 220, 210]);
  if (flash) b.recolor(() => ({ color: WHITE, emissive: true }));
  return b.build({ normals: true, name: 'plane', pivot: [6.5, 8, 3.5] });
}

/** 軽戦闘機（11 × 14 × 6）。小さくて、翼が低い */
function lightPlane(body: Rgb, accent: Rgb, prop: 0 | 1, flash = false): Volume {
  const b = createVolume(11, 14, 6)
    .fillBox(4, 1, 1, 6, 9, 3, body)
    .fillBox(5, 10, 2, 5, 13, 2, body)
    .fillBox(4, 1, 1, 6, 2, 3, accent)
    .fillBox(0, 4, 1, 10, 6, 1, body)
    .fillBox(0, 4, 1, 1, 6, 1, accent)
    .fillBox(9, 4, 1, 10, 6, 1, accent)
    .fillBox(3, 12, 2, 7, 13, 2, body)
    .fillBox(5, 11, 3, 5, 13, 5, accent)
    .fillBox(5, 5, 4, 5, 6, 4, [150, 206, 236], MAT_GLASS)
    .set(5, 0, 2, DARK);
  if (prop === 0) b.fillBox(3, 0, 2, 7, 0, 2, [220, 220, 210]);
  else b.fillBox(5, 0, 0, 5, 0, 4, [220, 220, 210]);
  if (flash) b.recolor(() => ({ color: WHITE, emissive: true }));
  return b.build({ normals: true, name: 'light', pivot: [5.5, 7, 3] });
}

/** 攻撃機（17 × 18 × 7）。大きくて、翼にエンジンが 2 つ */
function attackPlane(body: Rgb, accent: Rgb, prop: 0 | 1, flash = false): Volume {
  const b = createVolume(17, 18, 7)
    .fillBox(7, 0, 2, 9, 13, 4, body)
    .fillBox(8, 14, 2, 8, 17, 3, body)
    .fillBox(7, 0, 3, 9, 1, 4, [150, 206, 236], MAT_GLASS)
    .fillBox(0, 5, 2, 16, 9, 2, body)
    .fillBox(0, 5, 2, 1, 9, 2, accent)
    .fillBox(15, 5, 2, 16, 9, 2, accent)
    .fillBox(4, 15, 3, 12, 17, 3, body)
    .fillBox(8, 13, 4, 8, 17, 6, accent)
    .fillBox(8, 5, 5, 8, 8, 5, [150, 206, 236], MAT_GLASS);
  for (const x of [3, 12]) {
    b.fillBox(x, 3, 1, x + 1, 9, 3, accent).fillBox(x, 3, 1, x + 1, 3, 3, DARK);
    if (prop === 0) b.fillBox(x - 1, 2, 2, x + 2, 2, 2, [220, 220, 210]);
    else b.fillBox(x, 2, 0, x + 1, 2, 4, [220, 220, 210]);
  }
  if (flash) b.recolor(() => ({ color: WHITE, emissive: true }));
  return b.build({ normals: true, name: 'attacker', pivot: [8.5, 9, 3.5] });
}

const FRAMES = [plane, lightPlane, attackPlane];

export interface PlaneModels {
  frames: [Volume, Volume];
  flash: Volume;
}

const planeCache = new Map<string, PlaneModels>();

/** チーム戦は、胴体がチームの色で、機首と翼のはしが自分の色。個人戦は、胴体が自分の色 */
export function planeModels(team: number, color: number, frame = 0): PlaneModels {
  const key = `${team}:${color}:${frame}`;
  const make = FRAMES[frame] ?? plane;
  let m = planeCache.get(key);
  if (m) return m;
  const mine = PLANE_COLORS[color % PLANE_COLORS.length]!;
  const teamed = team === 0 || team === 1;
  const body = teamed ? TEAM_COLORS[team]! : mine;
  const accent = teamed ? mine : CREAM;
  m = { frames: [make(body, accent, 0), make(body, accent, 1)], flash: make(body, accent, 0, true) };
  planeCache.set(key, m);
  return m;
}

function truck(paint: Rgb): Volume {
  return createVolume(7, 12, 7)
    .fillBox(1, 0, 1, 5, 3, 4, paint)
    .fillBox(1, 0, 3, 5, 0, 3, [150, 206, 236], MAT_GLASS)
    .fillBox(0, 4, 1, 6, 11, 2, DARK)
    .fillBox(0, 4, 3, 6, 11, 5, OLIVE)
    .fillBox(0, 1, 0, 0, 2, 0, DARK)
    .fillBox(6, 1, 0, 6, 2, 0, DARK)
    .fillBox(0, 8, 0, 0, 10, 0, DARK)
    .fillBox(6, 8, 0, 6, 10, 0, DARK)
    .build({ normals: true, name: 'truck' });
}

function tank(paint: Rgb): Volume {
  return createVolume(11, 14, 8)
    .fillBox(0, 1, 0, 2, 13, 2, DARK)
    .fillBox(8, 1, 0, 10, 13, 2, DARK)
    .fillBox(1, 2, 1, 9, 12, 3, OLIVE)
    .fillCylinder(5, 7, 4, 6, 3.2, OLIVE)
    .fillBox(4, 5, 6, 6, 8, 6, paint)
    .fillBox(5, 0, 5, 5, 4, 5, DARK)
    .build({ normals: true, name: 'tank' });
}

function aa(paint: Rgb): Volume {
  const b = createVolume(11, 11, 9);
  // 土のうの輪
  for (let x = 0; x < 11; x++)
    for (let y = 0; y < 11; y++) {
      const d = Math.hypot(x - 5, y - 5);
      if (d > 3.6 && d < 5.4) b.fillBox(x, y, 0, x, y, 1 + ((x + y) & 1), [196, 176, 128]);
    }
  return b
    .fillCylinder(5, 5, 0, 3, 1.6, STEEL)
    .fillBox(4, 4, 4, 6, 6, 4, paint)
    .fillBox(4, 2, 5, 4, 4, 5, DARK)
    .fillBox(6, 2, 5, 6, 4, 5, DARK)
    .fillBox(4, 0, 6, 4, 2, 6, DARK)
    .fillBox(6, 0, 6, 6, 2, 6, DARK)
    .build({ normals: true, name: 'aa' });
}

function depot(paint: Rgb): Volume {
  const b = createVolume(24, 20, 13).fillBox(0, 0, 0, 23, 19, 6, [214, 206, 188]).fillBox(9, 19, 0, 14, 19, 5, [112, 84, 60]);
  // かまぼこ形の屋根
  for (let x = 0; x < 24; x++) {
    const h = Math.round(Math.sqrt(Math.max(0, 1 - ((x - 11.5) / 12.5) ** 2)) * 6);
    b.fillBox(x, 0, 7, x, 19, 6 + h, x % 6 < 3 ? STEEL : [136, 144, 152]);
  }
  return b.fillBox(0, 8, 7, 23, 11, 12, paint).build({ normals: true, name: 'depot' });
}

function hq(paint: Rgb): Volume {
  const b = createVolume(30, 26, 22)
    .fillBox(0, 4, 0, 29, 25, 9, [226, 218, 200])
    .fillBox(0, 4, 10, 29, 25, 10, paint)
    .fillBox(9, 0, 0, 20, 12, 15, [236, 228, 210])
    .fillBox(9, 0, 16, 20, 12, 16, paint)
    .fillBox(13, 25, 0, 16, 25, 6, [112, 84, 60])
    .fillBox(14, 5, 17, 14, 5, 21, DARK)
    .fillBox(15, 5, 19, 18, 5, 21, paint);
  for (let x = 2; x < 28; x += 5) b.fillBox(x, 25, 4, x + 2, 25, 7, [140, 200, 232], MAT_GLASS);
  for (let x = 11; x < 20; x += 3) b.fillBox(x, 12, 11, x + 1, 12, 13, [140, 200, 232], MAT_GLASS);
  return b.build({ normals: true, name: 'hq' });
}

function ship(paint: Rgb): Volume {
  const b = createVolume(13, 40, 13);
  for (let y = 0; y < 40; y++) {
    // 船首（y = 0）と船尾を細くする
    const half = y < 10 ? 1 + (y / 10) * 5 : y > 35 ? 6 - (y - 35) * 0.6 : 6;
    b.fillBox(Math.round(6 - half), y, 0, Math.round(6 + half), y, 3, y % 2 ? STEEL : [128, 136, 144]);
    b.fillBox(Math.round(6 - half), y, 0, Math.round(6 + half), y, 0, [150, 60, 52]);
  }
  return b
    .fillBox(3, 16, 4, 9, 26, 7, [226, 226, 220])
    .fillBox(4, 17, 8, 8, 22, 9, [226, 226, 220])
    .fillBox(4, 16, 8, 8, 16, 8, [140, 200, 232], MAT_GLASS)
    .fillBox(3, 16, 7, 9, 26, 7, paint)
    .fillCylinder(6, 24, 8, 12, 1.5, DARK)
    .fillCylinder(6, 8, 4, 5, 2, DARK)
    .fillBox(6, 3, 5, 6, 7, 5, DARK)
    .fillCylinder(6, 32, 4, 5, 2, DARK)
    .fillBox(6, 33, 5, 6, 37, 5, DARK)
    .build({ normals: true, name: 'ship' });
}

/** AA ミサイル: 台の上に、ななめに立てた白いミサイル */
function sam(paint: Rgb): Volume {
  const b = createVolume(9, 11, 10).fillBox(1, 2, 0, 7, 9, 1, STEEL).fillBox(3, 4, 2, 5, 7, 3, paint);
  for (const x of [2, 6])
    for (let i = 0; i < 6; i++) b.fillBox(x, 8 - i, 3 + i, x, 9 - i, 4 + i, i === 5 ? [214, 60, 52] : [236, 236, 228]);
  return b.build({ normals: true, name: 'sam' });
}

/** レーダー: 小屋の上に、柱と丸いおさら */
function radar(paint: Rgb): Volume {
  const b = createVolume(13, 11, 15).fillBox(3, 3, 0, 9, 8, 4, [214, 206, 188]).fillBox(3, 3, 5, 9, 8, 5, paint).fillCylinder(6, 5, 6, 9, 1, STEEL);
  for (let x = 0; x < 13; x++)
    for (let z = 8; z < 15; z++) {
      const d = Math.hypot(x - 6, z - 11);
      if (d < 3.6) b.fillBox(x, d < 1.2 ? 3 : 4, z, x, 4, z, d < 1.2 ? [214, 60, 52] : [226, 230, 236]);
    }
  return b.build({ normals: true, name: 'radar' });
}

/** 首都: 丸屋根の大きな建物と、国の色の旗 */
function capital(paint: Rgb): Volume {
  const b = createVolume(38, 30, 30)
    .fillBox(0, 6, 0, 37, 29, 10, [232, 224, 204])
    .fillBox(0, 6, 11, 37, 29, 11, paint)
    .fillBox(11, 2, 0, 26, 20, 16, [240, 234, 216])
    .fillSphere(18.5, 11, 16, 8, paint)
    .fillBox(18, 11, 24, 18, 11, 29, DARK)
    .fillBox(19, 11, 26, 23, 11, 29, paint)
    .fillBox(16, 29, 0, 21, 29, 7, [112, 84, 60]);
  for (let x = 2; x < 36; x += 5) b.fillBox(x, 29, 4, x + 2, 29, 8, [140, 200, 232], MAT_GLASS);
  for (let x = 1; x < 38; x += 6) b.fillBox(x, 5, 0, x, 5, 9, [250, 246, 234]);
  return b.build({ normals: true, name: 'capital' });
}

function fuel(): Volume {
  return createVolume(7, 7, 9)
    .fillCylinder(3, 3, 0, 7, 3, [236, 150, 40])
    .fillCylinder(3, 3, 3, 4, 3.2, [250, 240, 200], undefined, true)
    .fillBox(3, 3, 8, 3, 3, 8, DARK)
    .build({ normals: true, name: 'fuel', pivot: [3.5, 3.5, 4] });
}

function missile(): Volume {
  return createVolume(3, 8, 3)
    .fillBox(1, 1, 1, 1, 6, 1, [236, 236, 228])
    .set(1, 0, 1, [214, 60, 52])
    .fillBox(0, 6, 1, 2, 7, 1, STEEL)
    .fillBox(1, 6, 0, 1, 7, 2, STEEL)
    .build({ normals: true, name: 'missile', pivot: [1.5, 4, 1.5] });
}

function bomb(): Volume {
  return createVolume(3, 5, 3)
    .fillBox(1, 0, 1, 1, 3, 1, DARK)
    .fillBox(0, 1, 0, 2, 2, 2, DARK)
    .fillBox(0, 4, 1, 2, 4, 1, STEEL)
    .build({ normals: true, name: 'bomb', pivot: [1.5, 2.5, 1.5] });
}

function tree(): Volume {
  return createVolume(9, 9, 12)
    .fillCylinder(4, 4, 0, 4, 1.2, [122, 86, 58])
    .fillSphere(4, 4, 7, 4.2, [64, 132, 70])
    .recolor((x, y, z, s) => (s.color[1] > 120 && hash(x, y, z) > 0.75 ? { color: [86, 156, 82] } : undefined))
    .build({ normals: true, name: 'tree' });
}

function wreck(size: number): Volume {
  const b = createVolume(size, size, 5);
  for (let x = 0; x < size; x++)
    for (let y = 0; y < size; y++) {
      const d = Math.hypot(x - size / 2, y - size / 2) / (size / 2);
      const h = hash(x, y, size);
      if (d < 1 && h > 0.35 + d * 0.4) b.fillBox(x, y, 0, x, y, Math.floor(h * 3 * (1.2 - d)), h > 0.8 ? [92, 84, 76] : [52, 48, 46]);
    }
  return b.build({ normals: true, name: 'wreck' });
}

const BUILDERS: Record<TargetKind, (paint: Rgb) => Volume> = { truck, tank, aa, depot, ship, hq, sam, radar, capital };
const cache = new Map<string, Volume>();
function once(key: string, make: () => Volume): Volume {
  let v = cache.get(key);
  if (!v) cache.set(key, (v = make()));
  return v;
}

export const targetModel = (kind: TargetKind, team: number): Volume => once(`${kind}:${team}`, () => BUILDERS[kind](teamColor(team)));
export const wreckModel = (kind: TargetKind): Volume => once(`wreck:${kind}`, () => wreck(kind === 'capital' ? 34 : kind === 'hq' ? 26 : kind === 'depot' || kind === 'ship' ? 20 : 10));
export const fuelModel = (): Volume => once('fuel', fuel);
export const missileModel = (): Volume => once('missile', missile);
export const bombModel = (): Volume => once('bomb', bomb);
export const treeModel = (): Volume => once('tree', tree);
