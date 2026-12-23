import crypto from 'node:crypto';
import {
  COLOR_COUNT, CPU_LOADOUTS, DEFAULT_LOADOUT, FLAG, MAX_PLAYERS, TICK, agmLock, capitalHp, chooseSpawn, isStealth, BOMB, cleanLoadout, cpuControl, createMind, createWorld, isSeen, isTeamMode, step, teamScores, winner,
  type Action, type ClientMessage, type Loadout, type CpuMind, type GameStatic, type MeSnap, type Phase, type Plane, type ResultView, type RoomView,
  type ServerMessage, type Settings, type Skill, type Snap, type World, ACTIONS,
} from '@prop-aces/shared';
import type { Commenter } from '../comment.ts';
import type { Db } from '../db.ts';

/** 接続が切れた人の席を残しておく時間 */
export const DISCONNECT_GRACE_MS = 60_000;
const COUNTDOWN_SECONDS = 3;
/** 画面に送るのは、計算 3 回につき 2 回（1 秒に 20 回） */
const SEND_EVERY = 1.5;

export interface Socket {
  send(msg: ServerMessage): void;
  close(): void;
}

interface Player {
  id: string;
  key: string;
  name: string;
  /** ゲームラボのプレイヤー ID。ポータル経由でなければ null */
  uid: string | null;
  team: number;
  color: number;
  loadout: Loadout;
  sockets: Set<Socket>;
  leaveTimer: ReturnType<typeof setTimeout> | null;
  /** 対戦中の、自分の飛行機（なければ -1） */
  plane: number;
}

export interface RoomDeps {
  onEmpty: (room: Room) => void;
  commenter: Commenter;
  db?: Db;
  random?: () => number;
  /** 対戦の長さ（秒）。テストで短くする */
  duration?: number;
  /** テストでは自分でコマを進めるので、タイマーを回さない */
  manualClock?: boolean;
}

const newId = () => crypto.randomBytes(6).toString('base64url');
const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;

export class Room {
  readonly players: Player[] = [];
  hostId = '';
  settings: Settings = { mode: 'team', cpus: 3, skill: 1 };
  phase: Phase = 'lobby';
  world: World | null = null;

  private minds = new Map<number, CpuMind>();
  private gameStatic: Omit<GameStatic, 'you'> | null = null;
  private result: ResultView | null = null;
  private countdownEnd = 0;
  private loop: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;
  private acc = 0;
  private sendAcc = 0;
  private tick = 0;
  private emptyTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  private readonly random: () => number;

  constructor(
    readonly code: string,
    private readonly deps: RoomDeps,
  ) {
    this.random = deps.random ?? Math.random;
  }

  // ===== 参加・接続 =====

  private uniqueName(name: string): string {
    const taken = (n: string) => this.players.some((p) => p.name === n) || n.startsWith('れんしゅう機');
    if (!taken(name)) return name;
    for (let i = 2; ; i++) if (!taken(`${name}${i}`)) return `${name}${i}`;
  }

  private freeColor(): number {
    for (let c = 0; c < COLOR_COUNT; c++) if (!this.players.some((p) => p.color === c)) return c;
    return 0;
  }

  /** 席を取る。入れなければ理由の文を投げる。 */
  addPlayer(name: string, uid: string | null = null): { playerId: string; key: string } {
    if (this.closed) throw new Error('この部屋はもうありません');
    if (this.phase !== 'lobby') throw new Error('この部屋は対戦中です。終わるまで待ってください');
    if (this.players.length >= MAX_PLAYERS) throw new Error(`この部屋は満員です（${MAX_PLAYERS} 人まで）`);
    const reds = this.players.filter((p) => p.team === 0).length;
    const p: Player = {
      id: newId(), key: newId() + newId(), name: this.uniqueName(name), uid, team: reds * 2 > this.players.length ? 1 : 0, color: this.freeColor(), loadout: { ...DEFAULT_LOADOUT },
      sockets: new Set(), leaveTimer: null, plane: -1,
    };
    this.players.push(p);
    if (!this.hostId) this.hostId = p.id;
    this.settings.cpus = Math.min(this.settings.cpus, MAX_PLAYERS - this.players.length);
    // 接続してこないまま放置された席も、猶予のあと外す
    this.armLeave(p);
    this.broadcast();
    return { playerId: p.id, key: p.key };
  }

  /** WebSocket をつなぐ（リロード後の再接続も同じ）。鍵が合わなければ false。 */
  attach(playerId: string, key: string, socket: Socket): boolean {
    const p = this.players.find((x) => x.id === playerId);
    if (!p || p.key !== key || this.closed) return false;
    p.sockets.add(socket);
    if (p.leaveTimer) clearTimeout(p.leaveTimer);
    p.leaveTimer = null;
    if (this.emptyTimer) clearTimeout(this.emptyTimer);
    this.emptyTimer = null;
    if (!this.isConnected(this.hostId)) this.hostId = p.id;
    this.broadcast();
    return true;
  }

  detach(playerId: string, socket: Socket): void {
    const p = this.players.find((x) => x.id === playerId);
    if (!p || !p.sockets.delete(socket) || p.sockets.size > 0) return;
    this.armLeave(p);
    if (this.hostId === p.id) this.hostId = this.players.find((x) => x.sockets.size > 0)?.id ?? this.hostId;
    if (!this.players.some((x) => x.sockets.size > 0) && !this.emptyTimer) {
      this.emptyTimer = setTimeout(() => this.close('だれもいなくなりました'), DISCONNECT_GRACE_MS);
    }
    this.broadcast();
  }

  private armLeave(p: Player): void {
    if (p.leaveTimer) clearTimeout(p.leaveTimer);
    p.leaveTimer = setTimeout(() => {
      p.leaveTimer = null;
      // 対戦中は席を残す（飛行機は CPU が飛ばしている）。終わってからロビーにもどるときに外す
      if (p.sockets.size === 0 && this.phase !== 'playing') this.removePlayer(p.id);
    }, DISCONNECT_GRACE_MS);
  }

  private isConnected(id: string): boolean {
    return (this.players.find((p) => p.id === id)?.sockets.size ?? 0) > 0;
  }

  removePlayer(id: string): void {
    const i = this.players.findIndex((p) => p.id === id);
    if (i < 0) return;
    const [p] = this.players.splice(i, 1);
    if (p!.leaveTimer) clearTimeout(p!.leaveTimer);
    for (const s of p!.sockets) s.close();
    if (this.players.length === 0) return this.close('だれもいなくなりました');
    if (this.hostId === id) this.hostId = (this.players.find((x) => x.sockets.size > 0) ?? this.players[0]!).id;
    this.broadcast();
  }

  close(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.stopLoop();
    if (this.emptyTimer) clearTimeout(this.emptyTimer);
    for (const p of this.players) {
      if (p.leaveTimer) clearTimeout(p.leaveTimer);
      for (const s of p.sockets) {
        s.send({ t: 'closed', reason });
        s.close();
      }
    }
    this.players.length = 0;
    this.deps.onEmpty(this);
  }

  summary(): { code: string; players: number; phase: Phase } {
    return { code: this.code, players: this.players.length, phase: this.phase };
  }

  // ===== 画面からの知らせ =====

  handle(playerId: string, msg: ClientMessage): void {
    const p = this.players.find((x) => x.id === playerId);
    if (!p || this.closed) return;
    const host = p.id === this.hostId;
    switch (msg.t) {
      case 'set': {
        if (!host || this.phase !== 'lobby') return;
        if (msg.mode === 'team' || msg.mode === 'ffa' || msg.mode === 'siege') this.settings.mode = msg.mode;
        if (Number.isInteger(msg.cpus)) this.settings.cpus = Math.max(0, Math.min(MAX_PLAYERS - this.players.length, msg.cpus!));
        if (msg.skill === 0 || msg.skill === 1 || msg.skill === 2) this.settings.skill = msg.skill;
        return this.broadcast();
      }
      case 'me': {
        if (this.phase !== 'lobby') return;
        if (msg.team === 0 || msg.team === 1) p.team = msg.team;
        if (Number.isInteger(msg.color) && msg.color! >= 0 && msg.color! < COLOR_COUNT && !this.players.some((x) => x !== p && x.color === msg.color)) p.color = msg.color!;
        if (msg.loadout !== undefined) p.loadout = cleanLoadout(msg.loadout);
        return this.broadcast();
      }
      case 'spawn': {
        const plane = this.world?.planes[p.plane];
        if (plane && this.phase === 'playing') chooseSpawn(this.world!, plane, Number(msg.zone));
        return;
      }
      case 'start':
        if (host && this.phase === 'lobby') this.start();
        return;
      case 'in': {
        const plane = this.world?.planes[p.plane];
        if (!plane || this.phase !== 'playing') return;
        plane.input = { turn: Math.max(-1, Math.min(1, Number(msg.turn) || 0)), thr: Math.sign(Number(msg.thr) || 0), fire: msg.fire === true };
        return;
      }
      case 'act': {
        const plane = this.world?.planes[p.plane];
        if (!plane || this.phase !== 'playing' || !ACTIONS.includes(msg.a) || plane.acts.length >= 4 || Date.now() < this.countdownEnd) return;
        plane.acts.push(msg.a as Action);
        return;
      }
      case 'again':
        if (host && this.phase === 'result') this.toLobby();
        return;
      case 'leave':
        return this.removePlayer(p.id);
    }
  }

  // ===== 対戦 =====

  start(): void {
    const { mode, cpus, skill } = this.settings;
    const used = new Set(this.players.map((p) => p.color));
    const count = [0, 0];
    for (const p of this.players) count[p.team]!++;
    const seeds = this.players.map((p) => ({ name: p.name, team: p.team, color: p.color, cpu: false, loadout: p.loadout }));
    const bombers = new Set<number>();
    for (let i = 0; i < Math.min(cpus, MAX_PLAYERS - this.players.length); i++) {
      let color = 0;
      while (used.has(color) && color < COLOR_COUNT - 1) color++;
      used.add(color);
      // CPU は、少ないほうのチームに入れる
      const team = count[0]! <= count[1]! ? 0 : 1;
      count[team]!++;
      // CPU は、空中戦向き・爆撃向き・ふつうの形をまぜる（首都陥落戦では、半分が爆撃向き）
      const bomber = mode === 'siege' ? i % 2 === 0 : i % 3 === 2;
      if (bomber) bombers.add(seeds.length);
      seeds.push({ name: `れんしゅう機 ${i + 1} 号`, team, color, cpu: true, loadout: CPU_LOADOUTS[bomber ? (i % 4 === 2 ? 3 : 2) : i % 4 === 1 ? 1 : 0]! });
    }
    const w = createWorld(mode, seeds, Math.floor(this.random() * 2 ** 31), this.deps.duration);
    this.world = w;
    this.minds.clear();
    // 人の飛行機にも、席を外したとき用の動かし方を持たせておく
    for (const pl of w.planes) this.minds.set(pl.id, createMind(pl.cpu ? (skill as Skill) : 1, bombers.has(pl.id)));
    this.players.forEach((p, i) => (p.plane = i));
    this.gameStatic = {
      mode,
      duration: w.duration,
      planes: w.planes.map((pl) => ({ id: pl.id, name: pl.name, team: pl.team, color: pl.color, cpu: pl.cpu, frame: pl.loadout.frame })),
      targets: w.targets.map((t) => ({ id: t.id, kind: t.kind, team: t.team })),
    };
    this.result = null;
    this.phase = 'playing';
    this.countdownEnd = Date.now() + COUNTDOWN_SECONDS * 1000;
    this.tick = 0;
    this.acc = 0;
    this.sendAcc = 0;
    this.lastTick = Date.now();
    this.broadcast();
    this.sendSnaps();
    if (!this.deps.manualClock) this.loop = setInterval(() => this.onTimer(), 1000 / 60);
  }

  private stopLoop(): void {
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
  }

  private onTimer(): void {
    const now = Date.now();
    if (now < this.countdownEnd) {
      this.lastTick = now;
      return;
    }
    // 実際にたった時間のぶんだけ進める（おくれても、まとめて進めるのは 5 コマまで）
    this.acc = Math.min(this.acc + (now - this.lastTick) / 1000, TICK * 5);
    this.lastTick = now;
    while (this.acc >= TICK && this.phase === 'playing') {
      this.acc -= TICK;
      this.advance();
    }
  }

  /** 1 コマ進める */
  advance(): void {
    const w = this.world;
    if (!w || this.phase !== 'playing') return;
    for (const pl of w.planes) {
      const owner = this.players.find((p) => p.plane === pl.id);
      if (owner && owner.sockets.size > 0) continue;
      const c = cpuControl(w, pl, this.minds.get(pl.id)!, TICK);
      pl.input = c.input;
      pl.acts.push(...c.acts);
    }
    step(w, TICK);
    this.tick++;
    this.sendAcc += 1;
    if (this.sendAcc >= SEND_EVERY || w.over) {
      this.sendAcc -= SEND_EVERY;
      this.sendSnaps();
    }
    if (w.over) this.finish();
  }

  private sendSnaps(): void {
    const w = this.world;
    if (!w) return;
    const base: Omit<Snap, 'me'> = {
      t: 's',
      n: this.tick,
      left: Math.max(0, Math.ceil(w.duration - w.time)),
      p: w.planes.map((p) => [
        p.id, r1(p.x), r1(p.y), r2(p.alt), r2(p.yaw), r2(p.pitch), r2(p.roll), Math.round(p.speed), Math.ceil((p.hp / p.st.hp) * 100),
        (p.alive ? FLAG.alive : 0) | (p.invuln > 0 ? FLAG.invuln : 0) | (p.stallT > 0 ? FLAG.stall : 0) | (p.evadeT > 0 ? FLAG.evade : 0) | (p.man ? FLAG.man : 0) | (p.firing ? FLAG.firing : 0) | (isStealth(p) ? FLAG.stealth : 0),
        p.score, p.kills, p.deaths,
      ]),
      b: w.bullets.flatMap((b) => [b.id, r1(b.x), r1(b.y), r2(b.alt)]),
      m: w.missiles.flatMap((m) => [m.id, r1(m.x), r1(m.y), r2(m.alt), r2(m.yaw)]),
      o: w.bombs.flatMap((b) => [b.id, r1(b.x), r1(b.y), r1(b.z)]),
      f: w.flaks.flatMap((f) => [f.id, r1(f.x), r1(f.y), r2(f.alt), r2(f.ttl)]),
      g: w.targets.flatMap((t) => [t.id, r1(t.x), r1(t.y), r2(t.yaw), t.alive ? r2(t.hp / maxHp(t.kind)) : -1]),
      i: w.items.flatMap((it) => (it.alive ? [it.id, r1(it.x), r1(it.y), it.layer] : [])),
      z: w.zones.flatMap((z) => [z.id, r2(z.gauge), z.owner, (z.red ? 1 : 0) | (z.blue ? 2 : 0)]),
      fl: w.flares.flatMap((f) => [f.id, r1(f.x), r1(f.y), r2(f.alt)]),
      c: w.mode === 'siege' ? [r2(capitalHp(w)[0]), r2(capitalHp(w)[1])] : null,
      ev: w.events,
    };
    for (const pl of this.players) {
      if (pl.sockets.size === 0) continue;
      const mine = w.planes[pl.plane];
      // 見えていない相手（ステルス中。首都陥落戦では、レーダーにも味方の目にも入っていない相手）は、送らない
      const p = mine ? base.p.filter((_, i) => isSeen(w, mine.team, w.planes[i]!)) : base.p;
      const msg: Snap = { ...base, p, me: meSnap(w, mine) };
      for (const s of pl.sockets) s.send(msg);
    }
    w.events = [];
  }

  private finish(): void {
    const w = this.world!;
    this.stopLoop();
    const win = winner(w);
    const rows = w.planes.map((p) => ({
      plane: p.id, name: p.name, team: p.team, color: p.color, cpu: p.cpu, score: p.score, kills: p.kills, deaths: p.deaths, assists: p.assists,
      ground: p.ground, stalls: p.stalls, evades: p.evades,
    }));
    const award = (title: string, key: 'kills' | 'ground' | 'stalls' | 'evades' | 'deaths', note: (n: number) => string) => {
      const top = [...rows].sort((a, b) => b[key] - a[key])[0];
      return top && top[key] > 0 ? [{ title, name: top.name, note: note(top[key]) }] : [];
    };
    this.result = {
      mode: w.mode,
      winner: win,
      teamScores: teamScores(w),
      hqDown: w.hqDown >= 0,
      capitalHp: w.mode === 'siege' ? capitalHp(w) : null,
      rows: rows.sort((a, b) => b.score - a.score),
      awards: [
        ...award('撃墜王', 'kills', (n) => `${n} 機を落とした`),
        ...award('爆撃王', 'ground', (n) => `地上の的を ${n} こ、こわした`),
        ...award('きりもみ名人', 'evades', (n) => `${n} 回、ひらりとかわした`),
        ...award('失速王', 'stalls', (n) => `${n} 回、フラフラした`),
        ...award('よく落ちたで賞', 'deaths', (n) => `${n} 回、落とされた`),
      ],
      comment: '',
    };
    this.phase = 'result';
    try {
      this.deps.db?.saveMatch(
        this.players.flatMap((p) => {
          const pl = w.planes[p.plane];
          if (!p.uid || !pl) return [];
          return [{ uid: p.uid, name: p.name, win: isTeamMode(w.mode) ? pl.team === win : pl.id === win, kills: pl.kills, deaths: pl.deaths, ground: pl.ground, score: pl.score }];
        }),
      );
    } catch {
      // 戦績を残せなくても、結果の画面は出す
    }
    this.broadcast();
    const result = this.result;
    void this.deps.commenter(result).then((comment) => {
      if (this.closed || this.result !== result) return;
      result.comment = comment;
      this.broadcast();
    });
  }

  private toLobby(): void {
    this.phase = 'lobby';
    this.world = null;
    this.gameStatic = null;
    this.result = null;
    for (const p of [...this.players]) {
      p.plane = -1;
      if (p.sockets.size === 0 && !p.leaveTimer) this.removePlayer(p.id);
    }
    this.broadcast();
  }

  // ===== 送る =====

  viewFor(p: Player): RoomView {
    return {
      code: this.code,
      phase: this.phase,
      you: p.id,
      hostId: this.hostId,
      players: this.players.map((x) => ({ id: x.id, name: x.name, team: x.team, color: x.color, connected: x.sockets.size > 0, loadout: x.loadout })),
      settings: this.settings,
      countdown: Math.max(0, (this.countdownEnd - Date.now()) / 1000),
      // 的の持ち主は、とちゅうで変わることがある（取られた場所のしせつ）ので、いまの様子から入れる
      game: this.gameStatic && this.phase !== 'lobby' ? { ...this.gameStatic, you: p.plane, targets: this.world ? this.world.targets.map((t) => ({ id: t.id, kind: t.kind, team: t.team })) : this.gameStatic.targets } : null,
      result: this.result,
    };
  }

  broadcast(): void {
    for (const p of this.players) {
      if (p.sockets.size === 0) continue;
      const msg: ServerMessage = { t: 'room', view: this.viewFor(p) };
      for (const s of p.sockets) s.send(msg);
    }
  }
}

import { TARGET_SPECS, type TargetKind } from '@prop-aces/shared';
const maxHp = (kind: TargetKind): number => TARGET_SPECS[kind].hp;

function meSnap(w: World, p: Plane | undefined): MeSnap | null {
  if (!p) return null;
  return {
    bombType: p.st.bombType, lock: p.alive && p.st.bombType === BOMB.agm ? agmLock(w, p) : -1, special: p.st.special, spT: r1(p.spT), spCd: r1(p.spCd), spN: p.spN,
    boost: r2(p.boost), heat: r2(p.heat), rest: r1(Math.max(0, p.gunRest)), missiles: p.missiles, maxMissiles: p.st.missiles, maxBombs: p.st.bombs, spawnZone: p.spawnZone, missileRe: r1(Math.max(0, p.missileRe)), bombs: p.bombs,
    bombRe: r1(Math.max(0, p.bombRe)), evadeCd: r1(p.evadeCd), layer: p.layer, respawnIn: r1(Math.max(0, p.respawnIn)),
  };
}
