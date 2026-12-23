// ゲームの動きの計算。サーバが 1 秒に 30 回 step を呼ぶ。テストでも同じものを使う。
//
// 向きの約束: x = 右、y = 手前（画面の下）。yaw 0 で画面の上（y が小さくなるほう）を向く。
// 進む向きは (sin yaw, -cos yaw)。alt は「だん」（0 = 下層、1 = 中層、2 = 上層。上げ下げのとちゅうは小数）。
import { BOMB, DEFAULT_LOADOUT, SPECIAL, statsOf, type Loadout, type PlaneStats } from './loadout.ts';
import { MAP_H, MAP_W, RADAR_RANGE, SIGHT_RANGE, TARGET_SPECS, ZONES, ZONE_RADIUS, altToZ, isTeamMode, spawnPoint, targetPlaces, type TargetKind } from './map.ts';

export type Mode = 'team' | 'ffa' | 'siege';
export type Action = 'up' | 'down' | 'evL' | 'evR' | 'immel' | 'split' | 'loop' | 'missile' | 'bomb' | 'special';
export const ACTIONS: readonly Action[] = ['up', 'down', 'evL', 'evR', 'immel', 'split', 'loop', 'missile', 'bomb', 'special'];

export interface Input {
  /** -1 = 左、1 = 右 */
  turn: number;
  /** 1 = 加速、-1 = 減速 */
  thr: number;
  fire: boolean;
}

// ===== 数字（遊んでみて直すところ） =====
export const TICK = 1 / 30;
export const GAME_SECONDS = 300;
/** 首都陥落戦の長さ */
export const SIEGE_SECONDS = 600;
export const SIEGE_RESPAWN_SECONDS = 5;
/** 首都陥落戦で、こわれたしせつが直るまで */
export const SIEGE_REPAIR_SECONDS = 120;
/** 制空権を取るのにかかる秒数（相手がいない空に、味方がいつづける） */
export const ZONE_CAPTURE_SECONDS = 8;
/** 前線基地を取られていない国の首都は、守りがかたい（ダメージにかける数） */
export const CAPITAL_SHIELD = 0.2;
export const STEALTH_SECONDS = 6;
export const STEALTH_COOLDOWN = 40;
export const NITRO_SECONDS = 2.5;
export const NITRO_COOLDOWN = 20;
export const NITRO_SPEED = 220;
export const FLARE_MAX = 3;
export const FLARE_RELOAD = 12;
export const FLARE_SECONDS = 3;
export const EXTINGUISHER_USES = 2;
export const EXTINGUISHER_COOLDOWN = 15;
export const EXTINGUISHER_SECONDS = 3;
export const EXTINGUISHER_HEAL = 0.4;
export const CLUSTER_COUNT = 6;
export const CLUSTER_DAMAGE = 35;
export const CLUSTER_RADIUS = 22;
export const AGM_RANGE = 450;
export const AGM_CONE = 0.52;
export const AGM_DAMAGE = 70;
export const AGM_SPEED = 200;
export const FAE_RADIUS = 80;
export const FAE_DAMAGE = 140;
export const FAE_PLANE_DAMAGE = 40;
export const SAM_RANGE = 330;
export const SAM_RELOAD = 5;
export const SAM_DAMAGE = 40;
/** 速さ 1 が、1 秒に進む長さ */
export const SPEED_UNIT = 1.1;
export const CRUISE = 100;
export const SPEED_MAX = 150;
export const SPEED_SLOW = 65;
export const STALL_SPEED = 55;
export const STALL_SECONDS = 2;
/** 1 だん上げ下げしたときの、速さの変わり方 */
export const LAYER_SPEED = 30;
export const LAYER_SECONDS = 0.8;
export const TURN_RATE = 2.1;
export const BOOST_SECONDS = 4;
export const BOOST_REFILL_SECONDS = 10;
export const ITEM_BOOST = 0.25;
export const EVADE_SECONDS = 0.8;
export const EVADE_COOLDOWN = 3;
export const EVADE_SHIFT = 26;
export const MANEUVER_SECONDS = 1.2;
export const MANEUVER_SPEED = 35;
export const LOOP_SECONDS = 1.5;
/** 宙返りで、いちばん高いところ（だん） */
export const LOOP_HEIGHT = 0.8;
export const LOOP_SPEED = 15;
/** 特殊操作にかかる秒数 */
export const maneuverSeconds = (man: number): number => (man === 3 ? LOOP_SECONDS : MANEUVER_SECONDS);
export const PLANE_HP = 100;
export const RESPAWN_SECONDS = 3;
export const GUN_RATE = 8;
export const GUN_DAMAGE = 6;
export const GUN_SPEED = 420;
export const GUN_LIFE = 0.5;
export const GUN_HEAT_SECONDS = 3;
export const GUN_REST_SECONDS = 1.5;
export const MISSILE_MAX = 2;
export const MISSILE_RELOAD = 8;
export const MISSILE_DAMAGE = 45;
export const MISSILE_SPEED = 230;
export const MISSILE_LIFE = 3;
export const MISSILE_TURN = 1.5;
export const BOMB_MAX = 2;
export const BOMB_RELOAD = 6;
export const BOMB_RADIUS = 36;
export const BOMB_DAMAGE = 100;
export const FLAK_DAMAGE = 15;
export const FLAK_RADIUS = 24;
export const FLAK_RANGE = 280;
export const KILL_POINTS = 100;
export const ASSIST_POINTS = 30;
/** 機銃・対空砲が当たる、高さのちがいの上限（だん） */
export const HIT_ALT = 0.35;
const EDGE = 70;

export interface Plane {
  id: number;
  name: string;
  /** チーム戦は 0 / 1。個人戦は、ひとりずつちがう数字 */
  team: number;
  color: number;
  cpu: boolean;
  slot: number;
  loadout: Loadout;
  /** 機種と部品で決まる性能 */
  st: PlaneStats;
  /** 次に出撃する場所（首都陥落戦。ZONES の id） */
  spawnZone: number;
  /** 特殊装備: 効いている、のこり秒数（ステルス・ナイトロ・消火器） */
  spT: number;
  /** 特殊装備: 次に使えるまでの秒数 */
  spCd: number;
  /** 特殊装備: のこりの数（フレアの数、消火器の回数） */
  spN: number;
  spRe: number;
  x: number;
  y: number;
  alt: number;
  /** めざしているだん（0〜2） */
  layer: number;
  yaw: number;
  /** 見た目のかたむき（機首を上げるとプラス） */
  pitch: number;
  /** 見た目のかたむき（右に回るとプラス） */
  roll: number;
  bank: number;
  speed: number;
  boost: number;
  hp: number;
  alive: boolean;
  respawnIn: number;
  invuln: number;
  evadeT: number;
  evadeDir: number;
  evadeCd: number;
  /** 0 = なし、1 = インメルマンターン、2 = スプリット S、3 = 宙返り */
  man: 0 | 1 | 2 | 3;
  manT: number;
  manYaw: number;
  manAlt: number;
  stallT: number;
  stallSafe: number;
  climbAge: number;
  lastClimb: number;
  gunCd: number;
  heat: number;
  gunRest: number;
  firing: boolean;
  missiles: number;
  missileRe: number;
  bombs: number;
  bombRe: number;
  sinceHit: number;
  /** だれに、いつ当てられたか（てつだいの点に使う） */
  hitters: Map<number, number>;
  score: number;
  kills: number;
  deaths: number;
  assists: number;
  ground: number;
  stalls: number;
  evades: number;
  input: Input;
  acts: Action[];
}

export interface Bullet {
  id: number;
  owner: number;
  team: number;
  x: number;
  y: number;
  alt: number;
  vx: number;
  vy: number;
  life: number;
  damage: number;
}

export interface Missile {
  id: number;
  owner: number;
  team: number;
  x: number;
  y: number;
  alt: number;
  yaw: number;
  life: number;
  /** いま追いかけている飛行機（いなければ -1） */
  target: number;
  damage: number;
  /** 高さを合わせる速さ（だん / 秒） */
  climb: number;
  /** フレアにだまされている、のこり秒数と、その場所 */
  decoyT: number;
  decoyX: number;
  decoyY: number;
  /** 対地ミサイルが追っている地上の的（ふつうのミサイルは -1） */
  ground: number;
}

export interface Flare {
  id: number;
  x: number;
  y: number;
  alt: number;
  ttl: number;
}

export interface Bomb {
  id: number;
  owner: number;
  team: number;
  x: number;
  y: number;
  z: number;
  z0: number;
  vx: number;
  vy: number;
  t: number;
  fall: number;
  radius: number;
  damage: number;
  /** 燃料気化爆弾（下層の飛行機にも当たる） */
  fae: boolean;
}

export interface Flak {
  id: number;
  team: number;
  x: number;
  y: number;
  alt: number;
  ttl: number;
}

export interface Target {
  id: number;
  kind: TargetKind;
  team: number;
  x: number;
  y: number;
  yaw: number;
  hp: number;
  alive: boolean;
  respawnIn: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** 1 = b に向かっている、-1 = a に帰っている */
  dir: number;
  aaCd: number;
}

export interface Item {
  id: number;
  x: number;
  y: number;
  layer: number;
  alive: boolean;
  respawnIn: number;
}

export type GameEvent =
  | { e: 'boom'; x: number; y: number; z: number; size: number }
  | { e: 'spark'; x: number; y: number; z: number }
  | { e: 'down'; plane: number; by: number }
  | { e: 'tdown'; target: number; by: number }
  | { e: 'evade'; plane: number }
  | { e: 'stall'; plane: number }
  | { e: 'man'; plane: number; kind: 1 | 2 | 3 }
  | { e: 'item'; plane: number }
  | { e: 'launch'; plane: number }
  | { e: 'drop'; plane: number }
  | { e: 'respawn'; plane: number }
  | { e: 'zone'; zone: number; owner: number }
  | { e: 'special'; plane: number; kind: number }
  | { e: 'tteam'; target: number; team: number }
  | { e: 'repair'; target: number };

export interface World {
  mode: Mode;
  time: number;
  duration: number;
  planes: Plane[];
  bullets: Bullet[];
  missiles: Missile[];
  bombs: Bomb[];
  flaks: Flak[];
  flares: Flare[];
  targets: Target[];
  items: Item[];
  events: GameEvent[];
  nextId: number;
  random: () => number;
  over: boolean;
  /** 司令部・首都をこわされたチーム（なければ -1） */
  hqDown: number;
  /** 出撃できる場所（首都陥落戦だけ） */
  zones: Zone[];
}

export interface Zone {
  id: number;
  x: number;
  y: number;
  base: boolean;
  /** -1 = だれのものでもない */
  owner: number;
  /** -1 = 赤のもの 〜 1 = 青のもの。はしまで行って、はじめて持ち主が変わる */
  gauge: number;
  /** いま、その空に赤・青の飛行機がいるか */
  red: boolean;
  blue: boolean;
}

export interface PlaneSeed {
  name: string;
  team: number;
  color: number;
  cpu: boolean;
  loadout?: Loadout;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hostile = (teamA: number, teamB: number): boolean => teamA !== teamB;

export const wrapAngle = (a: number): number => {
  a = (a + Math.PI) % (Math.PI * 2);
  return (a < 0 ? a + Math.PI * 2 : a) - Math.PI;
};
const toward = (v: number, target: number, step: number): number => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export function createWorld(mode: Mode, seeds: PlaneSeed[], seed = 1, duration = mode === 'siege' ? SIEGE_SECONDS : GAME_SECONDS): World {
  const random = mulberry32(seed);
  const w: World = { mode, time: 0, duration, planes: [], bullets: [], missiles: [], bombs: [], flaks: [], flares: [], targets: [], items: [], events: [], nextId: 1, random, over: false, hqDown: -1, zones: [] };
  if (mode === 'siege') w.zones = ZONES.map((z) => ({ id: z.id, x: z.x, y: z.y, base: z.base, owner: z.owner, gauge: z.owner === 0 ? -1 : z.owner === 1 ? 1 : 0, red: false, blue: false }));
  const perTeam = [0, 0];
  seeds.forEach((s, i) => {
    const team = isTeamMode(mode) ? (s.team === 1 ? 1 : 0) : 10 + i;
    const slot = isTeamMode(mode) ? perTeam[team]!++ : i;
    const loadout = s.loadout ?? DEFAULT_LOADOUT;
    const st = statsOf(loadout);
    const p: Plane = {
      id: i, name: s.name, team, color: s.color, cpu: s.cpu, slot, loadout, st, spawnZone: team === 1 ? 5 : 0, spT: 0, spCd: 0, spN: 0, spRe: 0,
      x: 0, y: 0, alt: 1, layer: 1, yaw: 0, pitch: 0, roll: 0, bank: 0, speed: st.cruise, boost: 1, hp: st.hp, alive: true, respawnIn: 0, invuln: 0,
      evadeT: 0, evadeDir: 1, evadeCd: 0, man: 0, manT: 0, manYaw: 0, manAlt: 0, stallT: 0, stallSafe: 0, climbAge: 9, lastClimb: 0,
      gunCd: 0, heat: 0, gunRest: 0, firing: false, missiles: st.missiles, missileRe: 0, bombs: st.bombs, bombRe: 0, sinceHit: 99, hitters: new Map(),
      score: 0, kills: 0, deaths: 0, assists: 0, ground: 0, stalls: 0, evades: 0, input: { turn: 0, thr: 0, fire: false }, acts: [],
    };
    w.planes.push(p);
    spawn(w, p, false);
  });
  targetPlaces(mode).forEach((t, i) => {
    w.targets.push({
      id: i, kind: t.kind, team: t.team, x: t.x, y: t.y, yaw: t.bx === undefined ? 0 : Math.atan2(t.bx - t.x, -(t.by! - t.y)), hp: TARGET_SPECS[t.kind].hp, alive: true, respawnIn: 0,
      ax: t.x, ay: t.y, bx: t.bx ?? t.x, by: t.by ?? t.y, dir: 1, aaCd: 1 + random() * 2,
    });
  });
  for (let i = 0; i < 6; i++) {
    const it: Item = { id: i, x: 0, y: 0, layer: 0, alive: true, respawnIn: 0 };
    placeItem(w, it);
    w.items.push(it);
  }
  return w;
}

function placeItem(w: World, it: Item): void {
  it.x = 250 + w.random() * (MAP_W - 500);
  it.y = 200 + w.random() * (MAP_H - 400);
  it.layer = Math.floor(w.random() * 3);
  it.alive = true;
}

function spawn(w: World, p: Plane, announce = true): void {
  const s = spawnPoint(w.mode, p.team, p.slot);
  // 首都陥落戦: えらんだ場所が自分たちのものなら、そこから出る（取られていたら首都から）
  const zone = w.zones[p.spawnZone];
  if (zone && !zone.base && canSpawnAt(zone, p.team)) {
    s.x += zone.x - (p.team === 1 ? MAP_W - 260 : 260);
    s.y += zone.y - 800;
  }
  Object.assign(p, {
    x: s.x, y: s.y, yaw: s.yaw, alt: 1, layer: 1, pitch: 0, roll: 0, bank: 0, speed: p.st.cruise, boost: 1, hp: p.st.hp, alive: true, respawnIn: 0,
    invuln: announce ? 2 : 0, evadeT: 0, evadeCd: 0, man: 0, manT: 0, stallT: 0, stallSafe: 0, climbAge: 9, heat: 0, gunRest: 0, gunCd: 0, firing: false,
    missiles: p.st.missiles, missileRe: 0, bombs: p.st.bombs, bombRe: 0, sinceHit: 99,
    spT: 0, spCd: 0, spRe: 0, spN: p.st.special === SPECIAL.flare ? FLARE_MAX : p.st.special === SPECIAL.extinguisher ? EXTINGUISHER_USES : 0,
  });
  p.hitters.clear();
  if (announce) w.events.push({ e: 'respawn', plane: p.id });
}

/** 飛行機の、地面にそった速さ（x, y） */
export function planeVelocity(p: Plane): { vx: number; vy: number } {
  let f = 1;
  let yaw = p.yaw;
  if (p.man) {
    yaw = p.manYaw;
    f = maneuverShape(p.man, Math.min(1, p.manT / maneuverSeconds(p.man))).forward;
  }
  const v = p.speed * SPEED_UNIT * f;
  return { vx: Math.sin(yaw) * v, vy: -Math.cos(yaw) * v };
}

/** ステルスで、相手から見えなくなっているか */
export const isStealth = (p: Plane): boolean => p.alive && p.st.special === SPECIAL.stealth && p.spT > 0;
const isNitro = (p: Plane): boolean => p.st.special === SPECIAL.nitro && p.spT > 0;
/** 撃つ・落とすと、ステルスはその場でとける */
function breakStealth(p: Plane): void {
  if (p.st.special === SPECIAL.stealth) p.spT = 0;
}
/** 燃料気化爆弾は、ゆっくり落ちる */
export const FAE_FALL = 1.5;

/** 対地ミサイルがロックオンしている的（前方の、いちばん近い相手の的。なければ -1） */
export function agmLock(w: World, p: Plane): number {
  let best = -1;
  let near = AGM_RANGE;
  for (const t of w.targets) {
    if (!t.alive || !hostile(t.team, p.team)) continue;
    const dx = t.x - p.x;
    const dy = t.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d >= near || Math.abs(wrapAngle(Math.atan2(dx, -dy) - p.yaw)) > AGM_CONE) continue;
    near = d;
    best = t.id;
  }
  return best;
}

/** 爆弾が落ちるまでの秒数（高いほど長い） */
export const bombFallSeconds = (alt: number): number => 0.6 + 0.6 * alt;

/**
 * 特殊操作のとちゅうの形。k は 0〜1。
 * インメルマンターン: 前半 7 割で半分の宙返り（上がる）、のこりで背面から水平にもどる。
 * スプリット S: はじめの 3 割で背面になり、のこりで半分の宙返り（下がる）。
 * 宙返り: ぐるっと 1 回転して、もとの高さ・もとの向きにもどる（前にはほとんど進まない）。
 */
export function maneuverShape(man: 1 | 2 | 3, k: number): { forward: number; dAlt: number; pitch: number; roll: number; flipped: boolean } {
  if (man === 3) {
    const th = Math.PI * 2 * k;
    return { forward: Math.cos(th), dAlt: ((1 - Math.cos(th)) / 2) * LOOP_HEIGHT, pitch: th, roll: 0, flipped: false };
  }
  if (man === 1) {
    if (k < 0.7) {
      const th = (Math.PI * k) / 0.7;
      return { forward: Math.cos(th), dAlt: (1 - Math.cos(th)) / 2, pitch: th, roll: 0, flipped: false };
    }
    return { forward: -1, dAlt: 1, pitch: 0, roll: Math.PI * (1 - (k - 0.7) / 0.3), flipped: true };
  }
  if (k < 0.3) return { forward: 1, dAlt: 0, pitch: 0, roll: (Math.PI * k) / 0.3, flipped: false };
  const th = (Math.PI * (k - 0.3)) / 0.7;
  return { forward: Math.cos(th), dAlt: -(1 - Math.cos(th)) / 2, pitch: -th, roll: Math.PI, flipped: false };
}


function doAction(w: World, p: Plane, a: Action): void {
  const busy = p.man !== 0 || p.evadeT > 0;
  const stalled = p.stallT > 0;
  const settled = Math.abs(p.alt - p.layer) < 0.5;
  switch (a) {
    case 'up':
    case 'down': {
      const d = a === 'up' ? 1 : -1;
      const next = p.layer + d;
      if (busy || stalled || !settled || next < 0 || next > 2) return;
      p.layer = next;
      p.climbAge = 0;
      p.lastClimb = d;
      return;
    }
    case 'immel':
    case 'split': {
      const d = a === 'immel' ? 1 : -1;
      if (busy || stalled) return;
      // 2 回押しの 1 回めで始まった上げ下げは、なかったことにして特殊操作に切りかえる
      if (p.climbAge < 0.4 && p.lastClimb === d) p.layer -= d;
      if (p.layer + d < 0 || p.layer + d > 2 || Math.abs(p.alt - p.layer) > 0.45) return;
      p.man = d === 1 ? 1 : 2;
      p.manT = 0;
      p.manYaw = p.yaw;
      p.manAlt = p.alt;
      p.layer += d;
      p.climbAge = 9;
      w.events.push({ e: 'man', plane: p.id, kind: p.man });
      return;
    }
    case 'loop': {
      if (busy || stalled) return;
      // 下 → 上（上 → 下）の 1 回めで始まった上げ下げは、なかったことにする
      if (p.climbAge < 0.4 && p.lastClimb !== 0) p.layer -= p.lastClimb;
      if (Math.abs(p.alt - p.layer) > 0.45) return;
      p.man = 3;
      p.manT = 0;
      p.manYaw = p.yaw;
      p.manAlt = p.alt;
      p.climbAge = 9;
      w.events.push({ e: 'man', plane: p.id, kind: 3 });
      return;
    }
    case 'evL':
    case 'evR':
      if (busy || stalled || p.evadeCd > 0) return;
      p.evadeT = EVADE_SECONDS;
      p.evadeDir = a === 'evL' ? -1 : 1;
      p.evadeCd = EVADE_SECONDS + EVADE_COOLDOWN;
      p.invuln = Math.max(p.invuln, EVADE_SECONDS);
      p.evades++;
      w.events.push({ e: 'evade', plane: p.id });
      return;
    case 'missile': {
      if (busy || p.missiles <= 0) return;
      p.missiles--;
      if (p.missileRe <= 0) p.missileRe = MISSILE_RELOAD;
      w.missiles.push({ id: w.nextId++, owner: p.id, team: p.team, x: p.x + Math.sin(p.yaw) * 10, y: p.y - Math.cos(p.yaw) * 10, alt: p.alt, yaw: p.yaw, life: MISSILE_LIFE, target: -1, damage: MISSILE_DAMAGE, climb: 0.6, decoyT: 0, decoyX: 0, decoyY: 0, ground: -1 });
      breakStealth(p);
      w.events.push({ e: 'launch', plane: p.id });
      return;
    }
    case 'bomb': {
      if (busy || p.bombs <= 0) return;
      const type = p.st.bombType;
      if (type === BOMB.agm) {
        // 対地ミサイル: ロックオンした的がなければ撃てない
        const lock = agmLock(w, p);
        if (lock < 0) return;
        w.missiles.push({ id: w.nextId++, owner: p.id, team: p.team, x: p.x, y: p.y, alt: p.alt, yaw: p.yaw, life: 4, target: -1, damage: AGM_DAMAGE, climb: 0, decoyT: 0, decoyX: 0, decoyY: 0, ground: lock });
        w.events.push({ e: 'launch', plane: p.id });
      } else {
        const v = planeVelocity(p);
        const z0 = altToZ(p.alt);
        const fall = bombFallSeconds(p.alt);
        const base = { owner: p.id, team: p.team, x: p.x, y: p.y, z: z0, z0, t: 0 };
        if (type === BOMB.cluster) {
          // 6 つに分かれて、進む向きにそって広くちらばる
          for (let i = 0; i < CLUSTER_COUNT; i++) {
            const f = 0.45 + (i / (CLUSTER_COUNT - 1)) * 0.9;
            const side = (w.random() - 0.5) * 30;
            w.bombs.push({ ...base, id: w.nextId++, vx: v.vx * 0.85 * f + Math.cos(p.yaw) * side, vy: v.vy * 0.85 * f + Math.sin(p.yaw) * side, fall, radius: CLUSTER_RADIUS, damage: CLUSTER_DAMAGE, fae: false });
          }
        } else if (type === BOMB.fae) {
          w.bombs.push({ ...base, id: w.nextId++, vx: v.vx * 0.85, vy: v.vy * 0.85, fall: fall * FAE_FALL, radius: FAE_RADIUS, damage: FAE_DAMAGE, fae: true });
        } else {
          w.bombs.push({ ...base, id: w.nextId++, vx: v.vx * 0.85, vy: v.vy * 0.85, fall, radius: BOMB_RADIUS, damage: BOMB_DAMAGE, fae: false });
        }
        w.events.push({ e: 'drop', plane: p.id });
      }
      p.bombs--;
      if (p.bombRe <= 0) p.bombRe = p.st.bombReload;
      breakStealth(p);
      return;
    }
    case 'special': {
      const kind = p.st.special;
      if (kind === SPECIAL.none || p.spCd > 0) return;
      if (kind === SPECIAL.stealth) {
        p.spT = STEALTH_SECONDS;
        p.spCd = STEALTH_SECONDS + STEALTH_COOLDOWN;
      } else if (kind === SPECIAL.nitro) {
        if (busy || stalled) return;
        p.spT = NITRO_SECONDS;
        p.spCd = NITRO_SECONDS + NITRO_COOLDOWN;
      } else if (kind === SPECIAL.flare) {
        if (p.spN <= 0) return;
        p.spN--;
        p.spCd = 0.5;
        if (p.spRe <= 0) p.spRe = FLARE_RELOAD;
        const fx = p.x - Math.sin(p.yaw) * 12;
        const fy = p.y + Math.cos(p.yaw) * 12;
        w.flares.push({ id: w.nextId++, x: fx, y: fy, alt: p.alt, ttl: FLARE_SECONDS });
        // 自分を追っているミサイルは、しばらくフレアのほうを追う
        for (const m of w.missiles) {
          if (m.target !== p.id || m.ground >= 0) continue;
          m.decoyT = FLARE_SECONDS;
          m.decoyX = fx;
          m.decoyY = fy;
          m.target = -1;
        }
      } else if (kind === SPECIAL.extinguisher) {
        // 体力が半分以下のときだけ使える
        if (p.spN <= 0 || p.hp > p.st.hp * 0.5) return;
        p.spN--;
        p.spT = EXTINGUISHER_SECONDS;
        p.spCd = EXTINGUISHER_SECONDS + EXTINGUISHER_COOLDOWN;
      }
      w.events.push({ e: 'special', plane: p.id, kind });
      return;
    }
  }
}

function startStall(w: World, p: Plane): void {
  p.stallT = STALL_SECONDS;
  if (p.layer > 0) p.layer--;
  p.stalls++;
  w.events.push({ e: 'stall', plane: p.id });
}

function stepPlane(w: World, p: Plane, dt: number): void {
  if (!p.alive) {
    p.respawnIn -= dt;
    if (p.respawnIn <= 0) spawn(w, p);
    p.acts.length = 0;
    return;
  }
  p.invuln = Math.max(0, p.invuln - dt);
  p.evadeCd = Math.max(0, p.evadeCd - dt);
  p.stallSafe = Math.max(0, p.stallSafe - dt);
  p.sinceHit += dt;
  p.climbAge += dt;
  p.spCd = Math.max(0, p.spCd - dt);
  if (p.spT > 0) {
    p.spT = Math.max(0, p.spT - dt);
    // 消火器: 3 秒かけて、満タンの 40% ぶん直す
    if (p.st.special === SPECIAL.extinguisher) p.hp = Math.min(p.st.hp, p.hp + ((p.st.hp * EXTINGUISHER_HEAL) / EXTINGUISHER_SECONDS) * dt);
  }
  if (p.st.special === SPECIAL.flare && p.spN < FLARE_MAX) {
    p.spRe -= dt;
    if (p.spRe <= 0) {
      p.spN++;
      p.spRe = p.spN < FLARE_MAX ? FLARE_RELOAD : 0;
    }
  }
  for (const a of p.acts) doAction(w, p, a);
  p.acts.length = 0;

  const inp = p.input;
  if (p.man) {
    const total = maneuverSeconds(p.man);
    const k0 = Math.min(1, p.manT / total);
    p.manT += dt;
    const k = Math.min(1, p.manT / total);
    p.speed += (p.man === 1 ? -MANEUVER_SPEED : p.man === 2 ? MANEUVER_SPEED : -LOOP_SPEED) * (k - k0);
    const s = maneuverShape(p.man, k);
    const v = p.speed * SPEED_UNIT * s.forward;
    p.x += Math.sin(p.manYaw) * v * dt;
    p.y -= Math.cos(p.manYaw) * v * dt;
    p.alt = clamp(p.manAlt + s.dAlt * (p.man === 3 ? 1 : Math.abs(p.layer - p.manAlt)), 0, 2 + LOOP_HEIGHT);
    p.yaw = s.flipped ? wrapAngle(p.manYaw + Math.PI) : p.manYaw;
    p.pitch = s.pitch;
    p.roll = s.roll;
    p.bank = 0;
    if (k >= 1) {
      p.yaw = p.man === 3 ? p.manYaw : wrapAngle(p.manYaw + Math.PI);
      p.man = 0;
      p.alt = p.layer;
      p.pitch = 0;
      p.roll = 0;
    }
  } else {
    const stalled = p.stallT > 0;
    let turn = clamp(inp.turn, -1, 1);
    // 地図のはしでは、かってにまん中へ向きを変える
    if (p.x < EDGE || p.x > MAP_W - EDGE || p.y < EDGE || p.y > MAP_H - EDGE) {
      const want = Math.atan2(MAP_W / 2 - p.x, -(MAP_H / 2 - p.y));
      const d = wrapAngle(want - p.yaw);
      if (Math.abs(d) > 0.5) turn = Math.sign(d);
    }
    let rate = TURN_RATE * p.st.turn * clamp(CRUISE / p.speed, 0.7, 1.45);
    if (stalled) rate *= 0.5;
    if (p.evadeT > 0) rate *= 0.5;
    if (isNitro(p)) rate *= 0.5;
    p.yaw += turn * rate * dt;
    let wobble = 0;
    if (stalled) {
      wobble = Math.sin(p.stallT * 11) * 0.9 + Math.sin(p.stallT * 4.3 + p.id) * 0.5;
      p.yaw += wobble * dt;
    }
    p.yaw = wrapAngle(p.yaw);

    // 高さ: 上げるとおそく、下げると速くなる
    const next = toward(p.alt, p.layer, (stalled ? 0.5 : 1 / LAYER_SECONDS) * dt);
    // 上げたときに下がる速さは、エンジンと重さで変わる。下げたときに上がる速さは、どの機体も同じ
    p.speed -= (next > p.alt ? p.st.layerLoss : LAYER_SPEED) * (next - p.alt);
    p.alt = next;

    // 速さ: ふつうの速さにゆっくりもどる。加速・減速はブースト燃料を使う
    const thr = stalled ? 0 : Math.sign(inp.thr);
    if (isNitro(p) && !stalled) {
      // ナイトロ: 燃料を使わずに、いっきに加速する
      p.speed = Math.min(NITRO_SPEED, p.speed + 220 * dt);
    } else if (thr !== 0 && p.boost > 0) {
      p.boost = Math.max(0, p.boost - dt / p.st.boostSeconds);
      // 押しているほうにだけ速さを変える（減速しながら上がると、そのぶんおそくなって失速する）
      if (thr > 0 && p.speed < p.st.maxSpeed) p.speed = Math.min(p.st.maxSpeed, p.speed + 70 * dt);
      if (thr < 0 && p.speed > SPEED_SLOW) p.speed = Math.max(SPEED_SLOW, p.speed - 70 * dt);
    } else {
      if (thr === 0) p.boost = Math.min(1, p.boost + dt / p.st.boostRefill);
      // 加速の上限をこえているぶん（ナイトロのあと）は、はやくもどる
      p.speed = toward(p.speed, p.st.cruise, (p.speed > p.st.maxSpeed ? 45 : stalled ? 18 : 12) * dt);
    }

    const v = p.speed * SPEED_UNIT;
    p.x += Math.sin(p.yaw) * v * dt;
    p.y -= Math.cos(p.yaw) * v * dt;
    p.bank = toward(p.bank, turn * 0.7, 3.5 * dt);
    p.roll = p.bank + wobble * 0.35;
    p.pitch = clamp((p.layer - p.alt) * 0.9, -0.45, 0.45);
    if (p.evadeT > 0) {
      p.evadeT = Math.max(0, p.evadeT - dt);
      const side = (EVADE_SHIFT / EVADE_SECONDS) * p.evadeDir;
      p.x += Math.cos(p.yaw) * side * dt;
      p.y += Math.sin(p.yaw) * side * dt;
      p.roll = p.evadeDir * Math.PI * 2 * (1 - p.evadeT / EVADE_SECONDS);
    }
    if (stalled) {
      p.stallT -= dt;
      if (p.stallT <= 0) {
        p.stallT = 0;
        p.speed = Math.max(p.speed, 70);
        p.stallSafe = 1.5;
      }
    }
  }
  p.speed = clamp(p.speed, 30, NITRO_SPEED);
  p.x = clamp(p.x, 0, MAP_W);
  p.y = clamp(p.y, 0, MAP_H);
  if (!p.man && p.stallT <= 0 && p.stallSafe <= 0 && p.speed < STALL_SPEED) startStall(w, p);

  // 機銃
  p.gunCd = Math.max(0, p.gunCd - dt);
  const canFire = !p.man && p.evadeT <= 0 && p.gunRest <= 0;
  p.firing = inp.fire && canFire;
  if (p.gunRest > 0) {
    p.gunRest -= dt;
    if (p.gunRest <= 0) p.heat = 0;
  } else if (p.firing) {
    breakStealth(p);
    if (p.gunCd <= 0) {
      p.gunCd = 1 / p.st.gunRate;
      const spread = (w.random() - 0.5) * (p.stallT > 0 ? 0.3 : 0.04);
      const yaw = p.yaw + spread;
      w.bullets.push({ id: w.nextId++, owner: p.id, team: p.team, x: p.x + Math.sin(yaw) * 9, y: p.y - Math.cos(yaw) * 9, alt: p.alt, vx: Math.sin(yaw) * GUN_SPEED, vy: -Math.cos(yaw) * GUN_SPEED, life: GUN_LIFE, damage: p.st.gunDamage });
    }
    p.heat += dt / p.st.gunHeatSeconds;
    if (p.heat >= 1) {
      p.heat = 1;
      p.gunRest = GUN_REST_SECONDS;
    }
  } else p.heat = Math.max(0, p.heat - dt / 2);

  // ミサイルと爆弾は、時間でもどる
  if (p.missiles < p.st.missiles) {
    p.missileRe -= dt;
    if (p.missileRe <= 0) {
      p.missiles++;
      p.missileRe = p.missiles < p.st.missiles ? MISSILE_RELOAD : 0;
    }
  }
  if (p.bombs < p.st.bombs) {
    p.bombRe -= dt;
    if (p.bombRe <= 0) {
      p.bombs++;
      p.bombRe = p.bombs < p.st.bombs ? p.st.bombReload : 0;
    }
  }
  // しばらく撃たれないと、体力がもどる
  if (p.sinceHit > 6 && p.hp < p.st.hp) p.hp = Math.min(p.st.hp, p.hp + 8 * dt);
}

/** 飛行機にダメージ。by は撃った飛行機（対空砲なら -1）。当たったら true */
export function damagePlane(w: World, p: Plane, dmg: number, by: number): boolean {
  if (!p.alive || p.invuln > 0) return false;
  p.hp -= dmg;
  p.sinceHit = 0;
  if (by >= 0) p.hitters.set(by, w.time);
  if (p.hp > 0) return true;
  p.hp = 0;
  p.alive = false;
  p.respawnIn = w.mode === 'siege' ? SIEGE_RESPAWN_SECONDS : RESPAWN_SECONDS;
  p.deaths++;
  p.man = 0;
  p.evadeT = 0;
  p.stallT = 0;
  // 対空砲で落ちたときは、少し前に当てていた人のてがらにする
  let killer = by;
  if (killer < 0) {
    let latest = -1;
    for (const [id, at] of p.hitters) if (w.time - at < 5 && at > latest) (latest = at), (killer = id);
  }
  for (const [id, at] of p.hitters) {
    const q = w.planes[id];
    if (!q || id === killer || w.time - at > 5) continue;
    q.assists++;
    q.score += ASSIST_POINTS;
  }
  const k = w.planes[killer];
  if (k) {
    k.kills++;
    k.score += KILL_POINTS;
  }
  w.events.push({ e: 'down', plane: p.id, by: killer });
  w.events.push({ e: 'boom', x: p.x, y: p.y, z: altToZ(p.alt), size: 2 });
  return true;
}

export function damageTarget(w: World, t: Target, dmg: number, by: number, bomb = false): void {
  // 首都は、爆弾でしかこわせない
  if (!t.alive || (t.kind === 'capital' && !bomb)) return;
  // 前線基地を取られるまでは、首都にはほとんどきかない
  if (t.kind === 'capital' && !capitalOpen(w, t.team)) dmg *= CAPITAL_SHIELD;
  t.hp -= dmg;
  if (t.hp > 0) return;
  t.hp = 0;
  t.alive = false;
  t.respawnIn = t.kind === 'hq' || t.kind === 'capital' ? Infinity : w.mode === 'siege' ? SIEGE_REPAIR_SECONDS : 60;
  const p = w.planes[by];
  if (p) {
    p.score += TARGET_SPECS[t.kind].points;
    p.ground++;
  }
  w.events.push({ e: 'tdown', target: t.id, by });
  w.events.push({ e: 'boom', x: t.x, y: t.y, z: 4, size: t.kind === 'hq' ? 4 : 3 });
  if (t.kind === 'hq' || t.kind === 'capital') {
    w.hqDown = t.team;
    w.over = true;
  }
}

function stepBullets(w: World, dt: number): void {
  // 速いので、すりぬけないよう 2 回に分けて動かす
  const h = dt / 2;
  for (let n = 0; n < 2; n++) {
    for (const b of w.bullets) {
      if (b.life <= 0) continue;
      b.x += b.vx * h;
      b.y += b.vy * h;
      b.life -= h;
      for (const p of w.planes) {
        if (!p.alive || !hostile(p.team, b.team) || Math.abs(p.alt - b.alt) > HIT_ALT) continue;
        if ((p.x - b.x) ** 2 + (p.y - b.y) ** 2 > 81) continue;
        b.life = 0;
        if (damagePlane(w, p, b.damage, b.owner)) w.events.push({ e: 'spark', x: b.x, y: b.y, z: altToZ(b.alt) });
        break;
      }
      // 下層からは、地上の的にも当たる
      if (b.life > 0 && b.alt < HIT_ALT) {
        for (const t of w.targets) {
          if (!t.alive || !hostile(t.team, b.team)) continue;
          const r = TARGET_SPECS[t.kind].radius;
          if ((t.x - b.x) ** 2 + (t.y - b.y) ** 2 > r * r) continue;
          b.life = 0;
          w.events.push({ e: 'spark', x: b.x, y: b.y, z: 6 });
          damageTarget(w, t, b.damage, b.owner);
          break;
        }
      }
    }
  }
  w.bullets = w.bullets.filter((b) => b.life > 0);
}

/** 対地ミサイル: ロックオンした的まで、下りながら追いかける */
function stepAgm(w: World, m: Missile, dt: number): void {
  const t = w.targets[m.ground];
  if (t && t.alive) {
    const dist = Math.hypot(t.x - m.x, t.y - m.y);
    const want = Math.atan2(t.x - m.x, -(t.y - m.y));
    m.yaw = wrapAngle(m.yaw + clamp(wrapAngle(want - m.yaw), -3 * dt, 3 * dt));
    m.alt = Math.max(0, m.alt - (m.alt * dt) / Math.max(0.15, dist / AGM_SPEED));
    if (dist < TARGET_SPECS[t.kind].radius + 5) {
      m.life = 0;
      w.events.push({ e: 'boom', x: m.x, y: m.y, z: 4, size: 1 });
      damageTarget(w, t, m.damage, m.owner, true);
      return;
    }
  }
  m.x += Math.sin(m.yaw) * AGM_SPEED * dt;
  m.y -= Math.cos(m.yaw) * AGM_SPEED * dt;
}

function stepMissiles(w: World, dt: number): void {
  for (const m of w.missiles) {
    m.life -= dt;
    if (m.ground >= 0) {
      stepAgm(w, m, dt);
      continue;
    }
    if (m.decoyT > 0) {
      // フレアにだまされているあいだは、フレアのほうへ曲がる
      m.decoyT -= dt;
      const want = Math.atan2(m.decoyX - m.x, -(m.decoyY - m.y));
      m.yaw = wrapAngle(m.yaw + clamp(wrapAngle(want - m.yaw), -MISSILE_TURN * dt, MISSILE_TURN * dt));
      m.x += Math.sin(m.yaw) * MISSILE_SPEED * dt;
      m.y -= Math.cos(m.yaw) * MISSILE_SPEED * dt;
      continue;
    }
    // 前のほうにいる相手を、ゆるく追いかける。きりもみ回避中・ステルス中の相手は見うしなう
    let best: Plane | null = null;
    let bestScore = Infinity;
    for (const p of w.planes) {
      if (!p.alive || !hostile(p.team, m.team) || p.evadeT > 0 || isStealth(p)) continue;
      const dx = p.x - m.x;
      const dy = p.y - m.y;
      const dist = Math.hypot(dx, dy);
      const off = Math.abs(wrapAngle(Math.atan2(dx, -dy) - m.yaw));
      if (dist > 520 || off > 1.0) continue;
      const score = off + dist / 600 + (p.id === m.target ? -0.3 : 0);
      if (score < bestScore) (bestScore = score), (best = p);
    }
    m.target = best ? best.id : -1;
    if (best) {
      const want = Math.atan2(best.x - m.x, -(best.y - m.y));
      m.yaw = wrapAngle(m.yaw + clamp(wrapAngle(want - m.yaw), -MISSILE_TURN * dt, MISSILE_TURN * dt));
      m.alt = toward(m.alt, best.alt, m.climb * dt);
    }
    m.x += Math.sin(m.yaw) * MISSILE_SPEED * dt;
    m.y -= Math.cos(m.yaw) * MISSILE_SPEED * dt;
    for (const p of w.planes) {
      if (!p.alive || !hostile(p.team, m.team) || Math.abs(p.alt - m.alt) > 0.3) continue;
      if ((p.x - m.x) ** 2 + (p.y - m.y) ** 2 > 121) continue;
      if (p.invuln > 0) continue;
      m.life = 0;
      w.events.push({ e: 'boom', x: m.x, y: m.y, z: altToZ(m.alt), size: 1 });
      damagePlane(w, p, m.damage, m.owner);
      break;
    }
  }
  w.missiles = w.missiles.filter((m) => m.life > 0 && m.x > -50 && m.x < MAP_W + 50 && m.y > -50 && m.y < MAP_H + 50);
}

function stepBombs(w: World, dt: number): void {
  for (const b of w.bombs) {
    b.t += dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    const k = Math.min(1, b.t / b.fall);
    b.z = b.z0 * (1 - k * k);
    if (k < 1) continue;
    w.events.push({ e: 'boom', x: b.x, y: b.y, z: 2, size: b.fae ? 4 : b.radius < 30 ? 2 : 3 });
    for (const t of w.targets) {
      if (!t.alive || !hostile(t.team, b.team)) continue;
      const d = Math.max(0, Math.hypot(t.x - b.x, t.y - b.y) - TARGET_SPECS[t.kind].radius);
      if (d < b.radius) damageTarget(w, t, b.damage * (1 - d / b.radius), b.owner, true);
    }
    // 燃料気化爆弾は、下層にいる相手の飛行機にも当たる
    if (b.fae) for (const p of w.planes) if (hostile(p.team, b.team) && p.alt < 0.5 && Math.hypot(p.x - b.x, p.y - b.y) < b.radius) damagePlane(w, p, FAE_PLANE_DAMAGE, b.owner);
  }
  w.bombs = w.bombs.filter((b) => b.t < b.fall);
}

function stepTargets(w: World, dt: number): void {
  for (const t of w.targets) {
    if (!t.alive) {
      t.respawnIn -= dt;
      if (t.respawnIn <= 0) {
        t.alive = true;
        t.hp = TARGET_SPECS[t.kind].hp;
        t.x = t.ax;
        t.y = t.ay;
        t.dir = 1;
        if (w.mode === 'siege') w.events.push({ e: 'repair', target: t.id });
      }
      continue;
    }
    if (t.kind === 'sam') {
      stepSam(w, t, dt);
      continue;
    }
    const spec = TARGET_SPECS[t.kind];
    if (spec.speed > 0) {
      const gx = t.dir > 0 ? t.bx : t.ax;
      const gy = t.dir > 0 ? t.by : t.ay;
      const d = Math.hypot(gx - t.x, gy - t.y);
      if (d < 2) t.dir = -t.dir;
      else {
        t.yaw = Math.atan2(gx - t.x, -(gy - t.y));
        t.x += ((gx - t.x) / d) * spec.speed * dt;
        t.y += ((gy - t.y) / d) * spec.speed * dt;
      }
    }
    if (!spec.aa) continue;
    t.aaCd -= dt;
    if (t.aaCd > 0) continue;
    // 上層にはとどかない。中層は、ねらいがあまい
    let aim: Plane | null = null;
    let near = FLAK_RANGE;
    for (const p of w.planes) {
      if (!p.alive || !hostile(p.team, t.team) || p.alt > 1.3 || isStealth(p)) continue;
      const d = Math.hypot(p.x - t.x, p.y - t.y);
      if (d < near) (near = d), (aim = p);
    }
    if (!aim) {
      t.aaCd = 0.3;
      continue;
    }
    t.aaCd = 2 + w.random() * 0.6;
    const v = planeVelocity(aim);
    // レーダーがとどいていないと、ねらいがあまくなる（首都陥落戦）
    const err = (aim.alt < 0.5 ? 8 : 24) * (w.mode === 'siege' && !radarCovers(w, t.team, t.x, t.y) ? 2 : 1);
    w.flaks.push({ id: w.nextId++, team: t.team, x: aim.x + v.vx + (w.random() - 0.5) * 2 * err, y: aim.y + v.vy + (w.random() - 0.5) * 2 * err, alt: aim.alt, ttl: 1 });
  }
}

/** その場所に、そのチームの生きているレーダーがとどいているか */
export function radarCovers(w: World, team: number, x: number, y: number): boolean {
  for (const t of w.targets) {
    if (t.kind === 'radar' && t.alive && t.team === team && (t.x - x) ** 2 + (t.y - y) ** 2 < RADAR_RANGE * RADAR_RANGE) return true;
  }
  return false;
}

/**
 * そのチームから、相手の飛行機が見えているか（首都陥落戦）。
 * 自分の国のレーダーの丸の中にいるか、味方のだれかの近くにいれば見える。ほかの遊び方では、いつも見える。
 */
export function isSeen(w: World, team: number, p: Plane): boolean {
  if (p.team === team) return true;
  // ステルス中の相手は、どの遊び方でも見えない
  if (isStealth(p)) return false;
  if (w.mode !== 'siege') return true;
  if (radarCovers(w, team, p.x, p.y)) return true;
  for (const q of w.planes) if (q.team === team && q.alive && (q.x - p.x) ** 2 + (q.y - p.y) ** 2 < SIGHT_RANGE * SIGHT_RANGE) return true;
  return false;
}

/** AA ミサイル: 中層・上層の相手に、追いかけるミサイルを撃つ。レーダーがとどいていないと撃てない */
function stepSam(w: World, t: Target, dt: number): void {
  t.aaCd -= dt;
  if (t.aaCd > 0) return;
  t.aaCd = 0.4;
  if (!radarCovers(w, t.team, t.x, t.y)) return;
  let aim: Plane | null = null;
  let near = SAM_RANGE;
  for (const p of w.planes) {
    if (!p.alive || !hostile(p.team, t.team) || p.alt < 0.7 || p.evadeT > 0 || isStealth(p)) continue;
    const d = Math.hypot(p.x - t.x, p.y - t.y);
    if (d < near) (near = d), (aim = p);
  }
  if (!aim) return;
  t.aaCd = SAM_RELOAD;
  w.missiles.push({ id: w.nextId++, owner: -1, team: t.team, x: t.x, y: t.y, alt: 0, yaw: Math.atan2(aim.x - t.x, -(aim.y - t.y)), life: 3.5, target: aim.id, damage: SAM_DAMAGE, climb: 1.3, decoyT: 0, decoyX: 0, decoyY: 0, ground: -1 });
  w.events.push({ e: 'launch', plane: -1 });
}

/** その場所から出撃できるか: 自分たちのもので、いま上空に相手がいない */
export function canSpawnAt(z: Zone, team: number): boolean {
  return z.owner === team && !(team === 0 ? z.blue : z.red);
}

/** その国の首都に、爆撃がふつうにきくか（＝その国の前線基地が、相手に取られている） */
export function capitalOpen(w: World, team: number): boolean {
  const forward = w.zones[team === 0 ? 1 : 4];
  return !forward || forward.owner === 1 - team;
}

/**
 * 制空権: 相手がいない空に味方がいつづけると、ゲージが自分たちのほうへ動く。
 * ゲージがはしまで行くと、その場所が自分たちのものになる（そこから出撃できる）。それまでは、もとの持ち主のもの。
 */
function stepZones(w: World, dt: number): void {
  for (const z of w.zones) {
    if (z.base) continue;
    let red = 0;
    let blue = 0;
    for (const p of w.planes) {
      if (!p.alive || (p.x - z.x) ** 2 + (p.y - z.y) ** 2 > ZONE_RADIUS * ZONE_RADIUS) continue;
      if (p.team === 0) red++;
      else if (p.team === 1) blue++;
    }
    z.red = red > 0;
    z.blue = blue > 0;
    if (z.red === z.blue) continue;
    z.gauge = clamp(z.gauge + ((z.blue ? 1 : -1) * dt) / ZONE_CAPTURE_SECONDS, -1, 1);
    // ゲージがはしまで行くまでは、もとの持ち主のもののまま
    const owner = z.gauge <= -1 ? 0 : z.gauge >= 1 ? 1 : z.owner;
    if (owner === z.owner) continue;
    z.owner = owner;
    w.events.push({ e: 'zone', zone: z.id, owner });
    // 取った場所のしせつは、直って、取った国のものになる
    for (const t of w.targets) {
      if (t.kind === 'capital' || TARGET_SPECS[t.kind].speed > 0 || (t.x - z.x) ** 2 + (t.y - z.y) ** 2 > ZONE_RADIUS * ZONE_RADIUS) continue;
      t.team = owner;
      t.alive = true;
      t.hp = TARGET_SPECS[t.kind].hp;
      t.respawnIn = 0;
      t.aaCd = 2;
      w.events.push({ e: 'tteam', target: t.id, team: owner });
    }
  }
}

function stepFlaks(w: World, dt: number): void {
  for (const f of w.flaks) {
    f.ttl -= dt;
    if (f.ttl > 0) continue;
    w.events.push({ e: 'boom', x: f.x, y: f.y, z: altToZ(f.alt), size: 0 });
    for (const p of w.planes) {
      if (!hostile(p.team, f.team) || Math.abs(p.alt - f.alt) > 0.45) continue;
      if (Math.hypot(p.x - f.x, p.y - f.y) < FLAK_RADIUS) damagePlane(w, p, FLAK_DAMAGE * p.st.flak, -1);
    }
  }
  w.flaks = w.flaks.filter((f) => f.ttl > 0);
}

function stepItems(w: World, dt: number): void {
  for (const it of w.items) {
    if (!it.alive) {
      it.respawnIn -= dt;
      if (it.respawnIn <= 0) placeItem(w, it);
      continue;
    }
    for (const p of w.planes) {
      if (!p.alive || Math.abs(p.alt - it.layer) > 0.4 || Math.hypot(p.x - it.x, p.y - it.y) > 16) continue;
      p.boost = Math.min(1, p.boost + ITEM_BOOST);
      it.alive = false;
      it.respawnIn = 20;
      w.events.push({ e: 'item', plane: p.id });
      break;
    }
  }
}

export function step(w: World, dt: number = TICK): void {
  if (w.over) return;
  w.time += dt;
  for (const p of w.planes) stepPlane(w, p, dt);
  stepBullets(w, dt);
  stepMissiles(w, dt);
  stepBombs(w, dt);
  stepFlaks(w, dt);
  for (const f of w.flares) f.ttl -= dt;
  w.flares = w.flares.filter((f) => f.ttl > 0);
  stepTargets(w, dt);
  stepItems(w, dt);
  stepZones(w, dt);
  if (w.time >= w.duration) w.over = true;
}

/** チームの点（チーム戦）。[赤, 青] */
export function teamScores(w: World): [number, number] {
  const s: [number, number] = [0, 0];
  for (const p of w.planes) if (p.team === 0 || p.team === 1) s[p.team] += p.score;
  return s;
}

/** 勝ったチーム（チーム戦。引き分けは -1）。個人戦は、いちばん点の高い飛行機の id */
export function winner(w: World): number {
  if (w.mode === 'siege') {
    if (w.hqDown >= 0) return 1 - w.hqDown;
    // 時間切れ: 首都の体力が多くのこっている国の勝ち
    const hp = capitalHp(w);
    if (hp[0] !== hp[1]) return hp[0] > hp[1] ? 0 : 1;
    // 首都が同じなら、取っている場所の多い国
    const held = [0, 1].map((team) => w.zones.filter((z) => !z.base && z.owner === team).length);
    return held[0] === held[1] ? -1 : held[0]! > held[1]! ? 0 : 1;
  }
  if (w.mode === 'team') {
    if (w.hqDown >= 0) return 1 - w.hqDown;
    const [a, b] = teamScores(w);
    return a === b ? -1 : a > b ? 0 : 1;
  }
  let best = -1;
  let top = -1;
  let tie = false;
  for (const p of w.planes) {
    if (p.score > top) (top = p.score), (best = p.id), (tie = false);
    else if (p.score === top) tie = true;
  }
  return tie ? -1 : best;
}

/** 首都の体力（0〜1）。[赤, 青] */
export function capitalHp(w: World): [number, number] {
  const hp: [number, number] = [0, 0];
  for (const t of w.targets) if (t.kind === 'capital' && (t.team === 0 || t.team === 1)) hp[t.team] = t.alive ? t.hp / TARGET_SPECS.capital.hp : 0;
  return hp;
}

/** 次に出撃する場所をえらぶ（首都陥落戦）。自分たちのものでない場所は、えらべない */
export function chooseSpawn(w: World, p: Plane, zoneId: number): void {
  const z = w.zones[zoneId];
  if (z && z.owner === p.team) p.spawnZone = zoneId;
}
