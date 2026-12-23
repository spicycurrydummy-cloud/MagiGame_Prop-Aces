// サーバと画面のあいだで送り合うもの。
import type { Loadout } from './loadout.ts';
import type { TargetKind } from './map.ts';
import type { Action, GameEvent, Mode } from './sim.ts';

export const NAME_MAX_LENGTH = 12;
export const MAX_PLAYERS = 8;
/** 機体の色の数 */
export const COLOR_COUNT = 8;

export type Phase = 'lobby' | 'playing' | 'result';

export interface Settings {
  mode: Mode;
  /** CPU の数 */
  cpus: number;
  /** CPU の強さ（0 = よわい、1 = ふつう、2 = つよい） */
  skill: number;
}

export interface PlayerView {
  id: string;
  name: string;
  team: number;
  color: number;
  connected: boolean;
  loadout: Loadout;
}

/** 対戦のあいだ変わらないもの（始まるときに 1 回だけ送る） */
export interface GameStatic {
  mode: Mode;
  duration: number;
  /** 自分の飛行機の id */
  you: number;
  planes: { id: number; name: string; team: number; color: number; cpu: boolean; frame: number }[];
  targets: { id: number; kind: TargetKind; team: number }[];
}

export interface ResultRow {
  plane: number;
  name: string;
  team: number;
  color: number;
  cpu: boolean;
  score: number;
  kills: number;
  deaths: number;
  assists: number;
  ground: number;
  stalls: number;
  evades: number;
}

export interface ResultView {
  mode: Mode;
  /** チーム戦: 勝ったチーム（引き分けは -1）。個人戦: 勝った飛行機の id（引き分けは -1） */
  winner: number;
  teamScores: [number, number];
  /** 司令部・首都をこわして終わったか */
  hqDown: boolean;
  /** 首都の体力（0〜1。首都陥落戦だけ） */
  capitalHp: [number, number] | null;
  rows: ResultRow[];
  awards: { title: string; name: string; note: string }[];
  /** 司令部からのひとこと（まだなら空） */
  comment: string;
}

export interface RoomView {
  code: string;
  phase: Phase;
  you: string;
  hostId: string;
  players: PlayerView[];
  settings: Settings;
  /** はじまるまでの秒数（対戦の最初だけ） */
  countdown: number;
  game: GameStatic | null;
  result: ResultView | null;
}

/**
 * 1 秒に 20 回送る、いまの様子。小さくするために数字のならびで送る。
 * p: [id, x, y, alt, yaw, pitch, roll, speed, hp（0〜100。その機体の満タンを 100 として）, flags, score, kills, deaths]
 *    首都陥落戦では、見えていない相手は入れない
 * z（出撃できる場所）: [id, gauge, owner, 上空にいる国（1 = 赤、2 = 青、3 = 両方）] … / c: 首都の体力 [赤, 青]（0〜1）
 * b: [id, x, y, alt] … / m: [id, x, y, alt, yaw] … / o（爆弾）: [id, x, y, z] … / f（対空砲のたま）: [id, x, y, alt, ttl] …
 * fl（フレア）: [id, x, y, alt] …
 * g（地上の的）: [id, x, y, yaw, hp（0〜1。こわれていたら -1）] … / i（燃料かん）: [id, x, y, layer] …
 */
export interface Snap {
  t: 's';
  n: number;
  left: number;
  p: number[][];
  b: number[];
  m: number[];
  o: number[];
  f: number[];
  g: number[];
  i: number[];
  z: number[];
  fl: number[];
  c: [number, number] | null;
  ev: GameEvent[];
  me: MeSnap | null;
}

export const FLAG = { alive: 1, invuln: 2, stall: 4, evade: 8, man: 16, firing: 32, stealth: 64 } as const;

/** 自分だけに送る、くわしい様子 */
export interface MeSnap {
  boost: number;
  heat: number;
  /** 機銃が休んでいる、のこり秒数 */
  rest: number;
  missiles: number;
  maxMissiles: number;
  missileRe: number;
  bombs: number;
  maxBombs: number;
  spawnZone: number;
  /** 爆弾の種類（BOMBS の番号） */
  bombType: number;
  /** 対地ミサイルがロックオンしている的（なければ -1） */
  lock: number;
  /** 特殊装備（SPECIALS の番号）と、効いているのこり秒数・次に使えるまで・のこりの数 */
  special: number;
  spT: number;
  spCd: number;
  spN: number;
  bombRe: number;
  evadeCd: number;
  layer: number;
  respawnIn: number;
}

export type ServerMessage = { t: 'room'; view: RoomView } | Snap | { t: 'closed'; reason: string };

export type ClientMessage =
  | { t: 'set'; mode?: Mode; cpus?: number; skill?: number }
  | { t: 'me'; team?: number; color?: number; loadout?: Loadout }
  | { t: 'spawn'; zone: number }
  | { t: 'start' }
  | { t: 'in'; turn: number; thr: number; fire: boolean }
  | { t: 'act'; a: Action }
  | { t: 'again' }
  | { t: 'leave' };

export const CLIENT_TYPES = ['set', 'me', 'start', 'in', 'act', 'spawn', 'again', 'leave'] as const;

export interface JoinResult {
  code: string;
  playerId: string;
  key: string;
}

/** GET /api/records — 戦績 */
export interface RecordRow {
  name: string;
  games: number;
  wins: number;
  kills: number;
  deaths: number;
  ground: number;
  best: number;
}
export interface Records {
  me: RecordRow | null;
  top: RecordRow[];
}
