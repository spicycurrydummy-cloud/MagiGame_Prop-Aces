// 機種と改造。強い部品は重く、重さがそのまま弱点になる（速さ・小回り・上がりやすさ）。
// 部品は場所ごとに 1 つ（エンジン・装甲・燃料タンク・兵装・特殊装備・爆弾）。機種ごとに、積める重さの上限がある。

export interface Loadout {
  frame: number;
  engine: number;
  armor: number;
  tank: number;
  weapon: number;
  /** 特殊装備（L キーで使う） */
  special: number;
  /** 爆弾の種類 */
  bomb: number;
}

export const DEFAULT_LOADOUT: Loadout = { frame: 0, engine: 0, armor: 0, tank: 0, weapon: 0, special: 0, bomb: 0 };

export const AIRFRAMES = [
  { name: '戦闘機', note: 'くせのない、ふつうの機体', hp: 100, turn: 1, cruise: 100, bombs: 2, maxWeight: 6 },
  { name: '軽戦闘機', note: '小回りがきく。撃たれ弱く、あまり積めない', hp: 75, turn: 1.15, cruise: 105, bombs: 1, maxWeight: 4 },
  { name: '攻撃機', note: 'がんじょうで爆弾が多い。小回りは苦手', hp: 140, turn: 0.82, cruise: 96, bombs: 4, maxWeight: 8 },
] as const;

export const ENGINES = [
  { name: '標準', note: '', weight: 0, max: 150, loss: 30, turn: 1 },
  { name: '高出力', note: '加速が速い。上げても速さが下がりにくい', weight: 2, max: 165, loss: 20, turn: 1 },
  { name: '軽量', note: '小回りがよくなる。加速はひかえめ', weight: -1, max: 140, loss: 30, turn: 1.05 },
] as const;

export const ARMORS = [
  { name: 'なし', note: '', weight: 0, hp: 0, flak: 1 },
  { name: '防弾板', note: '体力 +30', weight: 2, hp: 30, flak: 1 },
  { name: '重装甲', note: '体力 +60。対空砲のダメージ半分', weight: 4, hp: 60, flak: 0.5 },
] as const;

export const TANKS = [
  { name: '標準', note: 'ブースト 4 秒', weight: 0, seconds: 4, refill: 10 },
  { name: '増槽', note: 'ブースト 6 秒', weight: 1, seconds: 6, refill: 12 },
  { name: '大型', note: 'ブースト 8 秒。もどるのも速い', weight: 2, seconds: 8, refill: 11 },
] as const;

export const WEAPONS = [
  { name: '標準', note: '', weight: 0, gunDamage: 6, gunRate: 8, heat: 3, missiles: 2, bombs: 0 },
  { name: '機関砲', note: '機銃が強い。数は少なく、熱くなりやすい', weight: 1, gunDamage: 9, gunRate: 5, heat: 2.4, missiles: 2, bombs: 0 },
  { name: 'ミサイル多め', note: 'ミサイル 4 発', weight: 1, gunDamage: 6, gunRate: 8, heat: 3, missiles: 4, bombs: 0 },
  { name: '爆弾多め', note: '爆弾 +2', weight: 2, gunDamage: 6, gunRate: 8, heat: 3, missiles: 2, bombs: 2 },
] as const;

export const SPECIAL = { none: 0, stealth: 1, nitro: 2, flare: 3, extinguisher: 4 } as const;
export const SPECIALS = [
  { name: 'なし', short: '', note: '', weight: 0 },
  { name: 'ステルス', short: 'ステルス', note: '6 秒、相手の画面と地図から消える。撃つととける。使ったあと 40 秒', weight: 2 },
  { name: 'ナイトロ', short: 'ナイトロ', note: '2.5 秒、いっきに加速する。そのあいだ小回りは半分。使ったあと 20 秒', weight: 1 },
  { name: 'フレア', short: 'フレア', note: '追ってくるミサイルを 3 秒そらす。3 こ', weight: 1 },
  { name: '消火器', short: '消火器', note: '体力が半分以下のとき、40% ぶん直す。1 回の出撃で 2 回', weight: 1 },
] as const;

export const BOMB = { normal: 0, cluster: 1, agm: 2, fae: 3 } as const;
export const BOMBS = [
  { name: '通常爆弾', short: '爆弾', note: '', weight: 0, reload: 6 },
  { name: 'クラスター爆弾', short: 'クラスタ', note: '6 つに分かれて、進む向きに広くばらまく', weight: 1, reload: 6 },
  { name: '対地ミサイル', short: '対地弾', note: '前方の地上の的をロックオンして追いかける。どの高さからでも撃てる', weight: 2, reload: 8 },
  { name: '燃料気化爆弾', short: '気化弾', note: 'とても大きなばくはつ。下層の飛行機にも当たる。1 発', weight: 3, reload: 20 },
] as const;

export const SLOTS = [
  { key: 'engine', label: 'エンジン', options: ENGINES },
  { key: 'armor', label: '装甲', options: ARMORS },
  { key: 'tank', label: '燃料タンク', options: TANKS },
  { key: 'weapon', label: '兵装', options: WEAPONS },
  { key: 'special', label: '特殊装備', options: SPECIALS },
  { key: 'bomb', label: '爆弾', options: BOMBS },
] as const;

export interface PlaneStats {
  hp: number;
  /** ふつうの速さ */
  cruise: number;
  /** 加速したときの速さ */
  maxSpeed: number;
  /** 小回り（1 がふつう） */
  turn: number;
  /** 1 だん上げたときに下がる速さ */
  layerLoss: number;
  boostSeconds: number;
  boostRefill: number;
  gunDamage: number;
  gunRate: number;
  gunHeatSeconds: number;
  missiles: number;
  bombs: number;
  bombType: number;
  bombReload: number;
  special: number;
  /** 対空砲のダメージにかける数 */
  flak: number;
  weight: number;
  maxWeight: number;
}

/** 重さ 1 につき: ふつうの速さ −1、小回り −3%、上げたときに下がる速さ +0.6 */
export function statsOf(l: Loadout): PlaneStats {
  const f = AIRFRAMES[l.frame]!;
  const e = ENGINES[l.engine]!;
  const a = ARMORS[l.armor]!;
  const t = TANKS[l.tank]!;
  const wp = WEAPONS[l.weapon]!;
  const sp = SPECIALS[l.special]!;
  const bm = BOMBS[l.bomb]!;
  const weight = e.weight + a.weight + t.weight + wp.weight + sp.weight + bm.weight;
  // 「爆弾多め」は、えらんだ種類の数をふやす（対地ミサイルは半分、燃料気化爆弾は 1 発が元）
  const more = wp.bombs > 0;
  const bombs = l.bomb === BOMB.agm ? Math.ceil(f.bombs / 2) + (more ? 1 : 0) : l.bomb === BOMB.fae ? 1 + (more ? 1 : 0) : f.bombs + wp.bombs;
  return {
    hp: f.hp + a.hp,
    cruise: f.cruise - weight,
    maxSpeed: e.max + (f.cruise - 100) - weight,
    turn: f.turn * e.turn * (1 - 0.03 * weight),
    layerLoss: e.loss + 0.6 * Math.max(0, weight),
    boostSeconds: t.seconds,
    boostRefill: t.refill,
    gunDamage: wp.gunDamage,
    gunRate: wp.gunRate,
    gunHeatSeconds: wp.heat,
    missiles: wp.missiles,
    bombs,
    bombType: l.bomb,
    bombReload: bm.reload,
    special: l.special,
    flak: a.flak,
    weight,
    maxWeight: f.maxWeight,
  };
}

/** とどいた形を確かめる。おかしな番号や、重すぎる組み合わせは、はじめの形にもどす */
export function cleanLoadout(raw: unknown): Loadout {
  const r = (raw ?? {}) as Partial<Record<keyof Loadout, unknown>>;
  const pick = (v: unknown, n: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < n ? (v as number) : 0);
  const l: Loadout = {
    frame: pick(r.frame, AIRFRAMES.length), engine: pick(r.engine, ENGINES.length), armor: pick(r.armor, ARMORS.length),
    tank: pick(r.tank, TANKS.length), weapon: pick(r.weapon, WEAPONS.length), special: pick(r.special, SPECIALS.length), bomb: pick(r.bomb, BOMBS.length),
  };
  const s = statsOf(l);
  return s.weight > s.maxWeight ? { ...DEFAULT_LOADOUT, frame: l.frame } : l;
}

/** CPU の形: 0 = ふつう、1 = 空中戦向き、2 = 爆撃向き、3 = 対地ミサイルの爆撃向き */
export const CPU_LOADOUTS: Loadout[] = [
  { frame: 0, engine: 0, armor: 1, tank: 0, weapon: 0, special: 4, bomb: 1 },
  { frame: 1, engine: 0, armor: 0, tank: 1, weapon: 2, special: 3, bomb: 0 },
  { frame: 2, engine: 1, armor: 1, tank: 0, weapon: 3, special: 3, bomb: 0 },
  { frame: 2, engine: 0, armor: 1, tank: 0, weapon: 0, special: 1, bomb: 2 },
];
