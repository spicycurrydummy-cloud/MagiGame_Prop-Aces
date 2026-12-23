// 地図。陸と海の形、地上の的の置き場所、出発する場所。左右対称（西が赤、東が青）。

export const MAP_W = 2400;
export const MAP_H = 1600;

/** 3 つのだんの、絵の中での高さ（下層・中層・上層） */
export const LAYER_Z = [22, 58, 94] as const;

/** だんの数字（0〜2。とちゅうは小数）を、絵の中の高さにする */
export function altToZ(alt: number): number {
  // 宙返りのてっぺんでは、上層より少し高くなる
  const a = Math.max(0, Math.min(3, alt));
  return LAYER_Z[0] + (LAYER_Z[2] - LAYER_Z[0]) * (a / 2);
}

interface Island {
  x: number;
  y: number;
  rx: number;
  ry: number;
  seed: number;
}

// 西の大きな島と、まん中の小島 2 つ。東の島は、西を写したもの
const ISLANDS: Island[] = [
  { x: 450, y: 800, rx: 340, ry: 520, seed: 1.3 },
  { x: 1200, y: 380, rx: 170, ry: 150, seed: 4.1 },
  { x: 1200, y: 1220, rx: 190, ry: 160, seed: 2.2 },
];

/** 0 より大きければ陸（大きいほど島のまん中）。0 に近い負の数は浅瀬 */
export function landValue(x: number, y: number): number {
  const fx = x > MAP_W / 2 ? MAP_W - x : x;
  let best = -9;
  for (const i of ISLANDS) {
    const dx = (fx - i.x) / i.rx;
    const dy = (y - i.y) / i.ry;
    const ang = Math.atan2(dy, dx);
    const edge = 1 + 0.07 * Math.sin(ang * 5 + i.seed) + 0.04 * Math.sin(ang * 9 + i.seed * 2.7);
    const v = edge - Math.hypot(dx, dy);
    if (v > best) best = v;
  }
  return best;
}

export type TargetKind = 'truck' | 'tank' | 'aa' | 'depot' | 'ship' | 'hq' | 'sam' | 'radar' | 'capital';
export type MapMode = 'team' | 'ffa' | 'siege';
/** 赤と青に分かれる遊び方か */
export const isTeamMode = (mode: MapMode): boolean => mode !== 'ffa';

export interface TargetSpec {
  hp: number;
  points: number;
  /** 当たり判定の半径 */
  radius: number;
  /** 動く速さ（0 なら動かない） */
  speed: number;
  /** 対空砲を持っているか */
  aa: boolean;
  label: string;
}

export const TARGET_SPECS: Record<TargetKind, TargetSpec> = {
  truck: { hp: 30, points: 20, radius: 9, speed: 22, aa: false, label: 'トラック' },
  tank: { hp: 80, points: 40, radius: 10, speed: 10, aa: false, label: '戦車' },
  aa: { hp: 60, points: 50, radius: 9, speed: 0, aa: true, label: 'AA ガン' },
  depot: { hp: 120, points: 60, radius: 15, speed: 0, aa: false, label: '倉庫' },
  ship: { hp: 150, points: 80, radius: 16, speed: 9, aa: true, label: '船' },
  hq: { hp: 400, points: 300, radius: 19, speed: 0, aa: false, label: '司令部' },
  sam: { hp: 80, points: 50, radius: 9, speed: 0, aa: false, label: 'AA ミサイル' },
  radar: { hp: 100, points: 60, radius: 10, speed: 0, aa: false, label: 'レーダー' },
  capital: { hp: 1000, points: 500, radius: 22, speed: 0, aa: false, label: '首都' },
};

export interface TargetPlace {
  kind: TargetKind;
  /** 0 = 西（赤）、1 = 東（青）、-1 = だれのものでもない */
  team: number;
  x: number;
  y: number;
  /** 動くものは、ここまで行って帰ってくる */
  bx?: number;
  by?: number;
}

const WEST: Omit<TargetPlace, 'team'>[] = [
  { kind: 'hq', x: 300, y: 800 },
  { kind: 'aa', x: 520, y: 560 },
  { kind: 'aa', x: 520, y: 1040 },
  { kind: 'aa', x: 640, y: 800 },
  { kind: 'depot', x: 360, y: 600 },
  { kind: 'depot', x: 360, y: 1000 },
  { kind: 'depot', x: 480, y: 800 },
  { kind: 'tank', x: 600, y: 650, bx: 600, by: 950 },
  { kind: 'tank', x: 420, y: 420, bx: 560, by: 420 },
  { kind: 'tank', x: 420, y: 1180, bx: 560, by: 1180 },
  { kind: 'truck', x: 250, y: 560, bx: 250, by: 1040 },
  { kind: 'truck', x: 700, y: 700, bx: 700, by: 900 },
  { kind: 'ship', x: 930, y: 420, bx: 930, by: 1180 },
];

const CENTER: Omit<TargetPlace, 'team'>[] = [
  { kind: 'depot', x: 1200, y: 350 },
  { kind: 'aa', x: 1200, y: 430 },
  { kind: 'depot', x: 1200, y: 1250 },
  { kind: 'aa', x: 1200, y: 1170 },
];

// 首都陥落戦: 海ぞいの「外の守り」と、首都のまわりの「内の守り」
const WEST_SIEGE: Omit<TargetPlace, 'team'>[] = [
  { kind: 'capital', x: 260, y: 800 },
  { kind: 'radar', x: 300, y: 650 },
  { kind: 'aa', x: 400, y: 700 },
  { kind: 'aa', x: 400, y: 900 },
  { kind: 'sam', x: 430, y: 800 },
  { kind: 'radar', x: 540, y: 470 },
  { kind: 'radar', x: 540, y: 1130 },
  { kind: 'aa', x: 660, y: 640 },
  { kind: 'aa', x: 660, y: 960 },
  { kind: 'sam', x: 600, y: 800 },
  { kind: 'depot', x: 360, y: 1000 },
  { kind: 'depot', x: 480, y: 560 },
  { kind: 'ship', x: 930, y: 420, bx: 930, by: 1180 },
];

/** レーダーがとどくきょり */
export const RADAR_RANGE = 420;
/** 味方の近くにいる相手は、レーダーがなくても見える */
export const SIGHT_RANGE = 330;
export const ZONE_RADIUS = 200;

export interface ZonePlace {
  id: number;
  name: string;
  x: number;
  y: number;
  /** はじめの持ち主（-1 = だれのものでもない） */
  owner: number;
  /** 首都（取られない。いつでも出撃できる） */
  base: boolean;
}

/** 首都陥落戦の、出撃できる場所。前線基地と小島は、制空権を取ったほうのものになる */
export const ZONES: ZonePlace[] = [
  { id: 0, name: '赤の首都', x: 260, y: 800, owner: 0, base: true },
  { id: 1, name: '赤の前線基地', x: 720, y: 800, owner: 0, base: false },
  { id: 2, name: '北の島', x: 1200, y: 380, owner: -1, base: false },
  { id: 3, name: '南の島', x: 1200, y: 1220, owner: -1, base: false },
  { id: 4, name: '青の前線基地', x: MAP_W - 720, y: 800, owner: 1, base: false },
  { id: 5, name: '青の首都', x: MAP_W - 260, y: 800, owner: 1, base: true },
];

/** 的の置き場所。個人戦では、どれもだれのものでもなく、司令部は倉庫になる */
export function targetPlaces(mode: MapMode): TargetPlace[] {
  const out: TargetPlace[] = [];
  for (const side of [0, 1]) {
    for (const t of mode === 'siege' ? WEST_SIEGE : WEST) {
      const mx = (v: number) => (side === 0 ? v : MAP_W - v);
      const kind = mode === 'ffa' && t.kind === 'hq' ? 'depot' : t.kind;
      out.push({ kind, team: mode !== 'ffa' ? side : -1, x: mx(t.x), y: t.y, bx: t.bx === undefined ? undefined : mx(t.bx), by: t.by });
    }
  }
  for (const t of CENTER) out.push({ ...t, team: -1 });
  return out;
}

/** 出発する場所と向き。チーム戦は自分の基地の上、個人戦は地図をかこむ輪の上（まん中を向く） */
export function spawnPoint(mode: MapMode, team: number, slot: number): { x: number; y: number; yaw: number } {
  if (mode !== 'ffa') {
    const row = (slot % 4) - 1.5;
    const x = 260 + (slot >> 2) * 50;
    return team === 0 ? { x, y: 800 + row * 70, yaw: Math.PI / 2 } : { x: MAP_W - x, y: 800 + row * 70, yaw: -Math.PI / 2 };
  }
  const a = (slot / 8) * Math.PI * 2 + 0.4;
  const x = MAP_W / 2 + Math.cos(a) * 900;
  const y = MAP_H / 2 + Math.sin(a) * 560;
  return { x, y, yaw: Math.atan2(MAP_W / 2 - x, -(MAP_H / 2 - y)) };
}
