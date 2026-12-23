// 対戦の画面。サーバから 1 秒に 20 回とどく様子（Snap）のあいだを、なめらかにつないで描く。動きの計算はしない。
import { useEffect, useRef } from 'react';
import { packRgba } from 'ply2d';
import { compositeFxZ, createFxBuffer, splatFxDiscZ, type FxBuffer } from 'ply2d/fx';
import type { SceneEntity } from 'ply2d/scene';
import {
  BOMB, BOMBS, FAE_FALL, FAE_RADIUS, FLAG, FLAK_RADIUS, SPECIAL, SPECIALS, LAYER_Z, MAP_H, MAP_W, RADAR_RANGE, SPEED_UNIT, STALL_SPEED, TARGET_SPECS, ZONES, ZONE_RADIUS, altToZ, bombFallSeconds, isTeamMode, wrapAngle,
  type ClientMessage, type GameEvent, type GameStatic, type MeSnap, type Snap,
} from '@prop-aces/shared';
import { PLANE_COLORS, TEAM_COLORS, bombModel, css, fuelModel, missileModel, planeModels, targetModel, treeModel, wreckModel } from '../stack/models.ts';
import { blendPixel, blobShadow, createStackView, type Painter } from '../stack/view.ts';
import { startSound } from './audio.ts';
import { startControls } from './input.ts';
import { buildTerrain, minimapImage, paintGround } from './terrain.ts';

const SNAP_MS = 50;
const FONT = '"Noto Sans JP Variable", "Noto Sans JP", sans-serif';
const LAYER_NAME = ['下層', '中層', '上層'];

// けむり・ほのお・雲の色（暗い → 明るい）
const RAMPS = {
  1: [packRgba(96, 96, 100), packRgba(150, 150, 152), packRgba(206, 206, 204)],
  2: [packRgba(196, 70, 40), packRgba(244, 150, 50), packRgba(255, 236, 150)],
  3: [packRgba(196, 212, 232), packRgba(232, 240, 248), packRgba(255, 255, 255)],
  4: [packRgba(40, 40, 46), packRgba(70, 70, 78), packRgba(110, 110, 116)],
};
const CLOUD_Z = (LAYER_Z[1] + LAYER_Z[2]) / 2;

interface Frame {
  recv: number;
  snap: Snap;
  planes: Map<number, number[]>;
  bullets: Map<number, number[]>;
  missiles: Map<number, number[]>;
  bombs: Map<number, number[]>;
  targets: Map<number, number[]>;
}

interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  kind: 1 | 2 | 4;
  r0: number;
  r1: number;
}

function group(arr: number[], n: number): Map<number, number[]> {
  const m = new Map<number, number[]>();
  for (let i = 0; i + n <= arr.length; i += n) m.set(arr[i]!, arr.slice(i, i + n));
  return m;
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpAngle = (a: number, b: number, t: number) => a + wrapAngle(b - a) * t;

export interface GameConn {
  send(msg: ClientMessage): void;
  /** Snap がとどくたびに呼ばれる。返す関数で、やめる */
  onSnap(cb: (s: Snap) => void): () => void;
}

export function Game({ game, conn, startAt }: { game: GameStatic; conn: GameConn; startAt: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hudRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const hud = hudRef.current!;
    const hctx = hud.getContext('2d')!;
    const view = createStackView(canvas, { scale: 3, background: packRgba(44, 112, 176) });
    const terrain = buildTerrain();
    const mini = minimapImage(terrain, 180, 120);
    let fx: FxBuffer = createFxBuffer(8, 8);
    const fit = () => {
      view.resize(canvas.clientWidth, canvas.clientHeight);
      hud.width = canvas.width;
      hud.height = canvas.height;
      fx = createFxBuffer(view.artW, view.artH);
    };
    fit();
    addEventListener('resize', fit);

    const sound = startSound();
    const controls = startControls((a) => conn.send({ t: 'act', a }));
    const meId = game.you;
    const info = new Map(game.planes.map((p) => [p.id, p]));
    const myTeam = info.get(meId)?.team ?? -99;
    const teamed = isTeamMode(game.mode);
    const siege = game.mode === 'siege';
    // 首都陥落戦で、出撃する場所としてえらべるもの（自分の首都から、近い順。相手の首都はえらべない）
    const spawnList = (myTeam === 1 ? [...ZONES].reverse() : ZONES).slice(0, 5);
    // 的の持ち主は、場所を取られると変わるので、写しを持っておく
    const tinfo = new Map(game.targets.map((t) => [t.id, { ...t }]));
    const labelColor = (id: number): string => {
      const p = info.get(id)!;
      return teamed ? css(TEAM_COLORS[p.team] ?? [255, 255, 255]) : css(PLANE_COLORS[p.color % PLANE_COLORS.length]!);
    };

    // 木は動かないので、最初に置いておく
    for (const [i, t] of terrain.trees.entries()) {
      const e = view.add(`tree${i}`, treeModel(), { cached: true });
      e.x = t.x;
      e.y = t.y;
    }
    // 雲: 中層と上層のあいだを、ゆっくり流れる
    const clouds = Array.from({ length: 18 }, (_, i) => ({
      x: (i * 733) % (MAP_W + 400),
      y: ((i * 397) % (MAP_H - 100)) + 50,
      puffs: Array.from({ length: 5 }, (_, j) => ({ dx: (j - 2) * 13 + ((i * 7 + j * 5) % 7), dy: ((i + j * 3) % 5) * 3 - 6, r: 11 + ((i * 3 + j * 7) % 7) })),
    }));

    const ents = new Map<string, SceneEntity>();
    const targetAlive = new Map<number, boolean>();
    const puffs: Puff[] = [];
    const feed: { text: string; at: number }[] = [];
    let prev: Frame | null = null;
    let cur: Frame | null = null;
    let me: MeSnap | null = null;
    let muted = false;
    let lastInput = '';
    let lastInputAt = 0;
    let lastGunAt = 0;
    let lastTrailAt = 0;
    let cameraSet = false;
    let killFlash = 0;

    const puff = (x: number, y: number, z: number, kind: 1 | 2 | 4, r0: number, r1: number, life: number, spread = 0, vz = 6) => {
      if (puffs.length > 260) return;
      puffs.push({ x, y, z, vx: (Math.random() - 0.5) * spread, vy: (Math.random() - 0.5) * spread, vz, age: 0, life, kind, r0, r1 });
    };

    function onEvent(ev: GameEvent, f: Frame): void {
      const mine = f.planes.get(meId);
      const name = (id: number) => info.get(id)?.name ?? '対空砲';
      switch (ev.e) {
        case 'boom': {
          const n = [3, 4, 7, 9, 16][ev.size] ?? 4;
          for (let i = 0; i < n; i++) {
            if (ev.size > 0) puff(ev.x, ev.y, ev.z, 2, 3 + ev.size, 6 + ev.size * 3, 0.35 + Math.random() * 0.3, 20 + ev.size * 14, 14);
            puff(ev.x, ev.y, ev.z, ev.size === 0 ? 4 : 1, 3, 7 + ev.size * 2, 0.8 + Math.random() * 0.8, 14 + ev.size * 10, 10);
          }
          if (mine) sound.boom((0.25 + ev.size * 0.2) / (1 + Math.hypot(ev.x - mine[1]!, ev.y - mine[2]!) / 220));
          return;
        }
        case 'spark':
          puff(ev.x, ev.y, ev.z, 2, 1.5, 3, 0.18, 30, 0);
          return;
        case 'down':
          feed.push({ text: ev.by >= 0 ? `${name(ev.by)} ▶ ${name(ev.plane)}` : `${name(ev.plane)} が対空砲に落とされた`, at: performance.now() });
          if (ev.plane === meId) sound.blip('down');
          else if (ev.by === meId) {
            sound.blip('kill');
            killFlash = performance.now();
          }
          return;
        case 'tdown': {
          const t = tinfo.get(ev.target);
          if (t) feed.push({ text: `${name(ev.by)} が${TARGET_SPECS[t.kind].label}をこわした`, at: performance.now() });
          if (ev.by === meId) sound.blip('kill');
          return;
        }
        case 'special':
          if (ev.plane === meId) ev.kind === SPECIAL.extinguisher ? sound.blip('item') : sound.whoosh();
          return;
        case 'evade':
        case 'man':
        case 'launch':
          if (ev.plane === meId) sound.whoosh();
          return;
        case 'stall':
          if (ev.plane === meId) sound.blip('stall');
          return;
        case 'item':
          if (ev.plane === meId) sound.blip('item');
          return;
        case 'zone': {
          const z = ZONES[ev.zone]!;
          const forward = ev.zone === 1 || ev.zone === 4;
          feed.push({ text: `${ev.owner === 0 ? '赤' : '青'}の国が、${z.name}を取った${forward && ev.owner !== (ev.zone === 1 ? 0 : 1) ? '（首都の守りがくずれた！）' : ''}`, at: performance.now() });
          if (ev.owner === myTeam) sound.blip('kill');
          else sound.blip('down');
          return;
        }
        case 'tteam': {
          // 取られた場所のしせつは、取った国のものになる（色を変えるため、模型を作りなおす）
          const t = tinfo.get(ev.target);
          if (t) t.team = ev.team;
          targetAlive.delete(ev.target);
          return;
        }
        case 'repair': {
          const t = tinfo.get(ev.target);
          if (t && t.team === myTeam) feed.push({ text: `みかたの${TARGET_SPECS[t.kind].label}が直った`, at: performance.now() });
          return;
        }
      }
    }

    const offSnap = conn.onSnap((snap) => {
      const f: Frame = {
        recv: performance.now(),
        snap,
        planes: new Map(snap.p.map((r) => [r[0]!, r])),
        bullets: group(snap.b, 4),
        missiles: group(snap.m, 5),
        bombs: group(snap.o, 4),
        targets: group(snap.g, 5),
      };
      prev = cur;
      cur = f;
      if (snap.me) me = snap.me;
      for (const ev of snap.ev) onEvent(ev, f);
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyM') muted = sound.toggleMute();
      // 数字キー: 次に出撃する場所（首都陥落戦）
      const n = /^Digit([1-5])$/.exec(e.code);
      if (siege && n) conn.send({ t: 'spawn', zone: spawnList[Number(n[1]) - 1]!.id });
    };
    addEventListener('keydown', onKey);

    /** いまと 1 つ前の様子のあいだの場所 */
    const between = (m: 'bullets' | 'missiles' | 'bombs' | 'targets' | 'planes', row: number[], a: number, i: number): number => {
      const p = prev?.[m].get(row[0]!);
      return p ? lerp(p[i]!, row[i]!, a) : row[i]!;
    };

    /** その種類で、もういなくなったものを場面から外す */
    const sweep = (prefix: string, alive: Set<string>) => {
      for (const [id] of ents) {
        if (!id.startsWith(prefix) || alive.has(id)) continue;
        view.scene.remove(id);
        ents.delete(id);
      }
    };
    const ent = (id: string, make: () => SceneEntity): SceneEntity => {
      let e = ents.get(id);
      if (!e) ents.set(id, (e = make()));
      return e;
    };

    function ring(p: Painter, wx: number, wy: number, wz: number, r: number, col: [number, number, number], a: number, dotted = false): void {
      const c = p.toArt(wx, wy, wz);
      const n = Math.max(12, Math.round(r * 5));
      for (let i = 0; i < n; i++) {
        if (dotted && (i & 3) > 1) continue;
        const t = (i / n) * Math.PI * 2;
        blendPixel(p.stage, Math.round(c.x + Math.cos(t) * r), Math.round(c.y + Math.sin(t) * r * p.squash), col[0], col[1], col[2], a);
      }
    }

    interface Shown {
      id: number;
      x: number;
      y: number;
      alt: number;
      yaw: number;
      speed: number;
      hp: number;
      flags: number;
      score: number;
      kills: number;
      deaths: number;
    }

    let raf = 0;
    let last = 0;
    let frameNo = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, last ? (now - last) / 1000 : 1 / 60);
      last = now;
      frameNo++;
      if (!cur) return;
      const f = cur;
      const a = prev ? Math.max(0, Math.min(1, (now - f.recv) / SNAP_MS)) : 1;
      const time = now / 1000;

      // 操作を送る（変わったとき。変わらなくても、ときどき）
      const inp = controls.read();
      const key = `${inp.turn.toFixed(2)},${inp.thr},${inp.fire}`;
      if (key !== lastInput || now - lastInputAt > 250) {
        conn.send({ t: 'in', ...inp });
        lastInput = key;
        lastInputAt = now;
      }

      // ===== 飛行機 =====
      const shown: Shown[] = [];
      // とどかなかった飛行機（首都陥落戦で、見えていない相手）は出さない
      for (const [id, e] of ents) if (id[0] === 'p') e.visible = false;
      for (const c of f.planes.values()) {
        const id = c[0]!;
        let p = prev?.planes.get(id) ?? c;
        const alive = (c[9]! & FLAG.alive) !== 0;
        // やり直した直後・反転した直後は、あいだをつながない
        if (((p[9]! ^ c[9]!) & FLAG.alive) !== 0 || Math.abs(wrapAngle(c[4]! - p[4]!)) > 2) p = c;
        const s: Shown = {
          id, x: lerp(p[1]!, c[1]!, a), y: lerp(p[2]!, c[2]!, a), alt: lerp(p[3]!, c[3]!, a), yaw: lerpAngle(p[4]!, c[4]!, a),
          speed: c[7]!, hp: c[8]!, flags: c[9]!, score: c[10]!, kills: c[11]!, deaths: c[12]!,
        };
        shown.push(s);
        const pi = info.get(id)!;
        const models = planeModels(teamed ? pi.team : -1, pi.color, pi.frame);
        const e = ent(`p${id}`, () => view.add(`p${id}`, models.frames[0], { shadow: false }));
        // ステルス中の自分・味方は、点滅して見える（相手には、そもそもとどかない）
        e.visible = alive && !((c[9]! & FLAG.stealth) !== 0 && frameNo % 6 < 3);
        // 無敵のあいだは、白く点滅する
        const blink = (c[9]! & FLAG.invuln) !== 0 && (frameNo >> 2) % 2 === 0;
        e.volume = blink ? models.flash : models.frames[(frameNo >> 1) & 1];
        e.x = s.x;
        e.y = s.y;
        e.z = altToZ(s.alt);
        e.yaw = s.yaw;
        // 場面の pitch は、機首を下げるほうがプラス
        e.pitch = -lerpAngle(p[5]!, c[5]!, a);
        e.roll = lerpAngle(p[6]!, c[6]!, a);
        // いたんだ機体は、けむりをはく
        if (alive && s.hp < 40 && now - lastTrailAt > 60) puff(s.x, s.y, e.z, s.hp < 20 ? 4 : 1, 1.5, 4, 0.6, 4, 2);
      }
      const mine = shown.find((s) => s.id === meId);
      const mineAlive = !!mine && (mine.flags & FLAG.alive) !== 0;

      // ===== 地上の的 =====
      for (const c of f.targets.values()) {
        const id = c[0]!;
        const ti = tinfo.get(id)!;
        const alive = c[4]! >= 0;
        const e = ent(`g${id}`, () => view.add(`g${id}`, targetModel(ti.kind, ti.team), { cached: true }));
        if (targetAlive.get(id) !== alive) {
          targetAlive.set(id, alive);
          const model = alive ? targetModel(ti.kind, ti.team) : wreckModel(ti.kind);
          e.volume = model;
          e.cache = view.cacheOf(model);
        }
        e.visible = alive || ti.kind !== 'ship';
        e.x = between('targets', c, a, 1);
        e.y = between('targets', c, a, 2);
        e.yaw = alive ? c[3]! : 0;
      }

      // ===== 燃料かん・ミサイル・爆弾 =====
      const items = group(f.snap.i, 4);
      const liveItems = new Set<string>();
      for (const c of items.values()) {
        const id = `i${c[0]}`;
        liveItems.add(id);
        const e = ent(id, () => view.add(id, fuelModel(), { cached: true }));
        e.x = c[1]!;
        e.y = c[2]!;
        e.z = LAYER_Z[c[3]!]! - 3 + Math.sin(time * 3 + c[0]!) * 1.5;
        e.yaw = time * 2;
      }
      sweep('i', liveItems);
      const liveMissiles = new Set<string>();
      for (const c of f.missiles.values()) {
        const id = `m${c[0]}`;
        liveMissiles.add(id);
        const e = ent(id, () => view.add(id, missileModel(), { cached: true }));
        e.x = between('missiles', c, a, 1);
        e.y = between('missiles', c, a, 2);
        e.z = altToZ(between('missiles', c, a, 3));
        e.yaw = c[4]!;
        if (now - lastTrailAt > 60) puff(e.x - Math.sin(e.yaw) * 5, e.y + Math.cos(e.yaw) * 5, e.z, 1, 1.5, 3.5, 0.45, 3, 1);
      }
      sweep('m', liveMissiles);
      const liveBombs = new Set<string>();
      for (const c of f.bombs.values()) {
        const id = `o${c[0]}`;
        liveBombs.add(id);
        const e = ent(id, () => view.add(id, bombModel(), { cached: true }));
        e.x = between('bombs', c, a, 1);
        e.y = between('bombs', c, a, 2);
        e.z = between('bombs', c, a, 3);
      }
      sweep('o', liveBombs);
      if (now - lastTrailAt > 60) lastTrailAt = now;

      for (let i = puffs.length - 1; i >= 0; i--) {
        const q = puffs[i]!;
        q.age += dt;
        q.x += q.vx * dt;
        q.y += q.vy * dt;
        q.z += q.vz * dt;
        if (q.age >= q.life) puffs.splice(i, 1);
      }

      // ===== カメラ: 自分の機体が、まん中より少し手前に来るように（進む先を広く見せる） =====
      if (mine) {
        const z = altToZ(mine.alt);
        const tx = mine.x + Math.sin(mine.yaw) * 36;
        const ty = mine.y - Math.cos(mine.yaw) * 36 - z / 0.68;
        if (!cameraSet) view.scene.camera.snap(tx, ty);
        else view.scene.camera.follow(tx, ty, dt);
        cameraSet = true;
      }

      // ===== 描く =====
      const toScreen = view.render({
        ground: (p) => {
          paintGround(p, terrain, time);
          for (const c of f.targets.values()) if (c[4]! >= 0) blobShadow(p, between('targets', c, a, 1), between('targets', c, a, 2), TARGET_SPECS[tinfo.get(c[0]!)!.kind].radius * 0.9, 60);
          for (const c of items.values()) blobShadow(p, c[1]!, c[2]!, 2, 50);
          for (const c of f.bombs.values()) blobShadow(p, between('bombs', c, a, 1), between('bombs', c, a, 2), 1.5, 90);
          for (const s of shown) if (s.flags & FLAG.alive) blobShadow(p, s.x, s.y, 5.5 - s.alt, s.id === meId ? 90 : 60);
          // 制空権を取り合う場所の丸（持ち主の色）
          for (let i = 0; i + 4 <= f.snap.z.length; i += 4) {
            const z = ZONES[f.snap.z[i]!]!;
            if (z.base) continue;
            const col = TEAM_COLORS[f.snap.z[i + 2]!] ?? [250, 240, 200];
            ring(p, z.x, z.y, 0, ZONE_RADIUS, col as [number, number, number], 170, true);
          }
          // 爆弾が落ちる場所の目じるし
          if (mine && mineAlive && me && me.bombs > 0 && !(mine.flags & FLAG.man)) {
            const type = me.bombType;
            const d = mine.speed * SPEED_UNIT * 0.85 * bombFallSeconds(mine.alt) * (type === BOMB.fae ? FAE_FALL : 1);
            const at = (k: number) => ({ x: mine.x + Math.sin(mine.yaw) * d * k, y: mine.y - Math.cos(mine.yaw) * d * k });
            const white: [number, number, number] = [255, 250, 220];
            if (type === BOMB.cluster) {
              // クラスター: ちらばる長さぶん、小さな丸をならべる
              for (let i = 0; i < 6; i++) ring(p, at(0.45 + i * 0.18).x, at(0.45 + i * 0.18).y, 0, 3, white, 150);
            } else if (type === BOMB.fae) {
              ring(p, at(1).x, at(1).y, 0, FAE_RADIUS, [255, 190, 90], 170, true);
              ring(p, at(1).x, at(1).y, 0, 1, white, 220);
            } else if (type === BOMB.normal) {
              ring(p, at(1).x, at(1).y, 0, 7, white, 150, true);
              ring(p, at(1).x, at(1).y, 0, 1, white, 220);
            }
          }
        },
        after: (p) => {
          // 自分の機体と地面のかげを、点線でつなぐ（高さが分かるように）
          if (mine && mineAlive) {
            const top = p.toArt(mine.x, mine.y, altToZ(mine.alt) - 5);
            const bottom = p.toArt(mine.x, mine.y, 0);
            for (let y = Math.round(top.y); y < bottom.y; y += 3) blendPixel(p.stage, Math.round(top.x), y, 255, 255, 255, 70);
          }
          fx.clear();
          const depth = (y: number, z: number) => view.scene.camera.depthOf(y, z);
          for (const q of puffs) {
            const k = q.age / q.life;
            const c = p.toArt(q.x, q.y, q.z);
            splatFxDiscZ(fx, p.stage, c.x, c.y, lerp(q.r0, q.r1, k), (1 - k) * 230, q.kind, depth(q.y, q.z));
          }
          // フレア: ちらちら光る玉
          for (let i = 0; i + 4 <= f.snap.fl.length; i += 4) {
            const c = p.toArt(f.snap.fl[i + 1]!, f.snap.fl[i + 2]!, altToZ(f.snap.fl[i + 3]!));
            splatFxDiscZ(fx, p.stage, c.x, c.y, 2.5 + (frameNo % 3), 230, 2, depth(f.snap.fl[i + 2]!, altToZ(f.snap.fl[i + 3]!)));
          }
          for (const cl of clouds) {
            const cx = ((cl.x + time * 5) % (MAP_W + 400)) - 200;
            const c = p.toArt(cx, cl.y, CLOUD_Z);
            if (c.x < -60 || c.x > p.stage.aw + 60 || c.y < -40 || c.y > p.stage.ah + 40) continue;
            for (const u of cl.puffs) splatFxDiscZ(fx, p.stage, c.x + u.dx, c.y + u.dy * p.squash, u.r, 200, 3, depth(cl.y + u.dy, CLOUD_Z));
          }
          compositeFxZ(fx, p.stage, RAMPS);
          // 機銃のたま
          for (const c of f.bullets.values()) {
            const q = prev?.bullets.get(c[0]!);
            const x = between('bullets', c, a, 1);
            const y = between('bullets', c, a, 2);
            const z = altToZ(c[3]!);
            const head = p.toArt(x, y, z);
            blendPixel(p.stage, Math.round(head.x), Math.round(head.y), 255, 255, 220, 256);
            if (q) {
              const len = Math.hypot(c[1]! - q[1]!, c[2]! - q[2]!) || 1;
              for (let k = 1; k <= 3; k++) {
                const t = p.toArt(x - ((c[1]! - q[1]!) / len) * k * 1.6, y - ((c[2]! - q[2]!) / len) * k * 1.6, z);
                blendPixel(p.stage, Math.round(t.x), Math.round(t.y), 255, 200, 60, 256 - k * 60);
              }
            }
          }
          // 対空砲のたまが、ばくはつする場所（ばくはつが近いほど、はやく点滅する）
          for (let i = 0; i + 5 <= f.snap.f.length; i += 5) {
            const ttl = f.snap.f[i + 4]!;
            if (Math.floor(time * (ttl < 0.4 ? 16 : 8)) % 2) continue;
            ring(p, f.snap.f[i + 1]!, f.snap.f[i + 2]!, altToZ(f.snap.f[i + 3]!), FLAK_RADIUS * (0.4 + ttl * 0.6), [255, 70, 50], 230, true);
          }
        },
      });

      // ===== 音 =====
      sound.engine(mine?.speed ?? 0, mineAlive);
      if (mine && mine.flags & FLAG.firing && now - lastGunAt > 120) {
        sound.gun();
        lastGunAt = now;
      }

      // ===== 上に重ねる文字とメーター =====
      const W = hud.width;
      const H = hud.height;
      hctx.clearRect(0, 0, W, H);
      hctx.textBaseline = 'middle';
      const text = (s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'center') => {
        hctx.font = `700 ${size}px ${FONT}`;
        hctx.textAlign = align;
        hctx.lineWidth = Math.max(3, size / 4);
        hctx.strokeStyle = 'rgba(16, 24, 40, 0.85)';
        hctx.lineJoin = 'round';
        hctx.strokeText(s, x, y);
        hctx.fillStyle = color;
        hctx.fillText(s, x, y);
      };
      const bar = (x: number, y: number, w: number, h: number, v: number, color: string) => {
        hctx.fillStyle = 'rgba(16, 24, 40, 0.75)';
        hctx.fillRect(x - 2, y - 2, w + 4, h + 4);
        hctx.fillStyle = color;
        hctx.fillRect(x, y, Math.max(0, Math.min(1, v)) * w, h);
      };

      // 高さのはしご: 3 だんのうち、その飛行機がいるだんが白く光る。自分のだんには、左に小さな三角。
      // 自分より上なら ▲、下なら ▼ を上下につける（色や大きさは変えないので、チームや機種は見分けられるまま）
      const ladder = (x: number, y: number, alt: number) => {
        const layer = Math.round(Math.max(0, Math.min(2, alt)));
        const myLayer = mine ? Math.round(Math.max(0, Math.min(2, mine.alt))) : -1;
        hctx.fillStyle = 'rgba(16, 24, 40, 0.75)';
        hctx.fillRect(x - 8, y - 11, 16, 22);
        for (let l = 0; l < 3; l++) {
          const by = y + 4 - l * 6;
          hctx.fillStyle = l === layer ? '#fff' : 'rgba(255, 255, 255, 0.22)';
          hctx.fillRect(x - 5, by, 10, 4);
          if (l === myLayer) {
            hctx.fillStyle = '#ffd24a';
            hctx.beginPath();
            hctx.moveTo(x - 9, by + 2);
            hctx.lineTo(x - 14, by - 2);
            hctx.lineTo(x - 14, by + 6);
            hctx.fill();
          }
        }
        if (myLayer >= 0 && layer !== myLayer) text(layer > myLayer ? '▲' : '▼', x, layer > myLayer ? y - 18 : y + 18, 11, '#ffd24a');
      };

      // 飛行機の名前・高さのしるし・体力
      for (const s of shown) {
        if (!(s.flags & FLAG.alive) || s.id === meId) continue;
        const pi = info.get(s.id)!;
        const c = toScreen(s.x, s.y, altToZ(s.alt));
        const enemy = pi.team !== myTeam;
        const sameLayer = mine ? Math.abs(s.alt - mine.alt) < 0.35 : false;
        const col = labelColor(s.id);
        if (c.x > 20 && c.x < W - 20 && c.y > 50 && c.y < H - 20) {
          text(pi.name, c.x, c.y - 34, 12, col);
          bar(c.x - 16, c.y - 25, 32, 3, s.hp / 100, enemy ? (sameLayer ? '#ff5a4a' : '#b98a84') : '#6fd08c');
          ladder(c.x + 40, c.y - 4, s.alt);
          if (enemy && sameLayer) {
            // 同じ高さの相手（機銃が当たる）は、赤いかどで囲む
            hctx.strokeStyle = '#ff5a4a';
            hctx.lineWidth = 2;
            const r = 20;
            const k = 7;
            hctx.beginPath();
            for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
              hctx.moveTo(c.x + dx * r, c.y + dy * (r - k));
              hctx.lineTo(c.x + dx * r, c.y + dy * r);
              hctx.lineTo(c.x + dx * (r - k), c.y + dy * r);
            }
            hctx.stroke();
          }
        } else if (enemy || teamed) {
          // 画面の外にいる相手は、ふちに矢印で出す
          const cx = W / 2;
          const cy = H / 2;
          const k = Math.min((cx - 26) / Math.abs(c.x - cx || 1), (cy - 60) / Math.abs(c.y - cy || 1));
          const ex = cx + (c.x - cx) * k;
          const ey = cy + (c.y - cy) * k;
          const ang = Math.atan2(c.y - cy, c.x - cx);
          hctx.save();
          hctx.translate(ex, ey);
          hctx.rotate(ang);
          hctx.globalAlpha = enemy ? 0.95 : 0.6;
          hctx.beginPath();
          hctx.moveTo(12, 0);
          hctx.lineTo(-7, -8);
          hctx.lineTo(-7, 8);
          hctx.closePath();
          hctx.fillStyle = col;
          hctx.strokeStyle = 'rgba(16, 24, 40, 0.9)';
          hctx.lineWidth = 2;
          hctx.fill();
          hctx.stroke();
          hctx.restore();
          ladder(ex - Math.cos(ang) * 26, ey - Math.sin(ang) * 26, s.alt);
        }
      }
      // 的の体力（へっているものだけ）と、司令部の名前
      for (const c of f.targets.values()) {
        const ti = tinfo.get(c[0]!)!;
        if (c[4]! < 0) continue;
        const big = ti.kind === 'hq' || ti.kind === 'capital';
        const s = toScreen(c[1]!, c[2]!, ti.kind === 'capital' ? 34 : big ? 26 : 14);
        if (s.x < -40 || s.x > W + 40 || s.y < 0 || s.y > H + 40) continue;
        if (big) text(`${ti.team === myTeam ? 'みかたの' : '相手の'}${TARGET_SPECS[ti.kind].label}`, s.x, s.y - 12, 12, css(TEAM_COLORS[ti.team] ?? [255, 255, 255]));
        if (c[4]! < 1) bar(s.x - 16, s.y, 32, 3, c[4]!, ti.team === myTeam ? '#6fd08c' : '#ffb347');
      }

      // 制空権を取り合う場所の名前と、どちらにかたむいているか
      for (let i = 0; i + 4 <= f.snap.z.length; i += 4) {
        const z = ZONES[f.snap.z[i]!]!;
        if (z.base) continue;
        const s = toScreen(z.x, z.y, 0);
        if (s.x < 60 || s.x > W - 60 || s.y < 80 || s.y > H - 40) continue;
        const g = f.snap.z[i + 1]!;
        text(z.name, s.x, s.y + 30, 12, css(TEAM_COLORS[f.snap.z[i + 2]!] ?? [250, 240, 200]));
        bar(s.x - 30, s.y + 40, 60, 4, 1, '#3a4658');
        hctx.fillStyle = css(TEAM_COLORS[g < 0 ? 0 : 1]!);
        hctx.fillRect(s.x, s.y + 40, g * 30, 4);
      }

      // 対地ミサイルがロックオンしている的に、四角いしるし
      if (me && me.lock >= 0 && mineAlive) {
        const c = f.targets.get(me.lock);
        if (c) {
          const s = toScreen(c[1]!, c[2]!, 6);
          const r = 20 + (frameNo % 20 < 10 ? 2 : 0);
          hctx.strokeStyle = me.bombs > 0 ? '#ff5a4a' : '#8a94a3';
          hctx.lineWidth = 2;
          hctx.strokeRect(s.x - r, s.y - r, r * 2, r * 2);
          text(me.bombs > 0 ? 'ロックオン' : 'ロックオン（弾なし）', s.x, s.y + r + 10, 11, '#fff');
        }
      }

      // 上: のこり時間と点
      const left = f.snap.left;
      text(`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`, W / 2, 26, 26, left <= 30 ? '#ffd24a' : '#fff');
      if (siege && f.snap.c) {
        // 首都陥落戦: 点ではなく、首都の体力を出す
        text('赤の首都', W / 2 - 196, 26, 13, css(TEAM_COLORS[0]!), 'right');
        bar(W / 2 - 188, 20, 120, 12, f.snap.c[0], css(TEAM_COLORS[0]!));
        bar(W / 2 + 68, 20, 120, 12, f.snap.c[1], css(TEAM_COLORS[1]!));
        text('青の首都', W / 2 + 196, 26, 13, css(TEAM_COLORS[1]!), 'left');
        // 前線基地を取られるまでは、首都の守りがかたい
        const zoneOwner = (id: number) => f.snap.z[id * 4 + 2];
        if (zoneOwner(1) !== 1) text('守りがかたい（前線基地が健在）', W / 2 - 128, 44, 10, '#dfe7f2');
        else text('守りがくずれた！', W / 2 - 128, 44, 11, '#ffd24a');
        if (zoneOwner(4) !== 0) text('守りがかたい（前線基地が健在）', W / 2 + 128, 44, 10, '#dfe7f2');
        else text('守りがくずれた！', W / 2 + 128, 44, 11, '#ffd24a');
      } else if (game.mode === 'team') {
        const ts = [0, 0];
        for (const s of shown) {
          const t = info.get(s.id)!.team;
          if (t === 0 || t === 1) ts[t]! += s.score;
        }
        text(`赤 ${ts[0]}`, W / 2 - 70, 26, 18, css(TEAM_COLORS[0]!), 'right');
        text(`${ts[1]} 青`, W / 2 + 70, 26, 18, css(TEAM_COLORS[1]!), 'left');
      } else if (mine) {
        const rank = shown.filter((s) => s.score > mine.score).length + 1;
        text(`${mine.score} 点（${rank} 位）`, W / 2, 54, 15, '#fff');
      }
      if (mine) text(`撃墜 ${mine.kills}　被撃墜 ${mine.deaths}　${mine.score} 点`, 16, 24, 13, '#fff', 'left');
      text(muted ? 'M: 音を出す' : 'M: 音を消す', 16, 46, 11, 'rgba(255,255,255,0.7)', 'left');

      // 右上: できごと
      while (feed.length > 5) feed.shift();
      feed.forEach((m, i) => {
        const age = (now - m.at) / 1000;
        if (age > 6) return;
        hctx.globalAlpha = Math.min(1, 6 - age);
        text(m.text, W - 16, 24 + i * 20, 13, '#fff', 'right');
        hctx.globalAlpha = 1;
      });

      // 左下: 小さな地図
      const mx = 14;
      const my = H - 134;
      hctx.fillStyle = 'rgba(16, 24, 40, 0.8)';
      hctx.fillRect(mx - 3, my - 3, 186, 126);
      hctx.drawImage(mini, mx, my);
      const mp = (x: number, y: number) => ({ x: mx + (x / MAP_W) * 180, y: my + (y / MAP_H) * 120 });
      for (const c of f.targets.values()) {
        if (c[4]! < 0) continue;
        const ti = tinfo.get(c[0]!)!;
        const q = mp(c[1]!, c[2]!);
        hctx.fillStyle = css(TEAM_COLORS[ti.team] ?? [250, 220, 120]);
        const r = ti.kind === 'hq' ? 3 : 1.5;
        hctx.fillRect(q.x - r, q.y - r, r * 2, r * 2);
      }
      if (siege) {
        // みかたのレーダーがとどくはんい（この中の相手は、地図にうつる）
        hctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        hctx.lineWidth = 1;
        for (const c of f.targets.values()) {
          const ti = tinfo.get(c[0]!)!;
          if (ti.kind !== 'radar' || ti.team !== myTeam || c[4]! < 0) continue;
          const q = mp(c[1]!, c[2]!);
          hctx.beginPath();
          hctx.ellipse(q.x, q.y, (RADAR_RANGE / MAP_W) * 180, (RADAR_RANGE / MAP_H) * 120, 0, 0, Math.PI * 2);
          hctx.stroke();
        }
        for (let i = 0; i + 4 <= f.snap.z.length; i += 4) {
          const z = ZONES[f.snap.z[i]!]!;
          if (z.base) continue;
          const q = mp(z.x, z.y);
          hctx.strokeStyle = css(TEAM_COLORS[f.snap.z[i + 2]!] ?? [250, 240, 200]);
          hctx.lineWidth = 2;
          hctx.strokeRect(q.x - 5, q.y - 5, 10, 10);
        }
      }
      for (const c of items.values()) {
        const q = mp(c[1]!, c[2]!);
        hctx.fillStyle = '#ffb030';
        hctx.fillRect(q.x - 1, q.y - 1, 2, 2);
      }
      for (const s of shown) {
        if (!(s.flags & FLAG.alive)) continue;
        const q = mp(s.x, s.y);
        // 相手は、同じだんにいるものだけ、はっきり出す
        const same = mine ? Math.abs(s.alt - mine.alt) < 0.5 : true;
        hctx.globalAlpha = s.id === meId || info.get(s.id)!.team === myTeam || same ? 1 : 0.45;
        hctx.save();
        hctx.translate(q.x, q.y);
        hctx.rotate(s.yaw);
        hctx.beginPath();
        hctx.moveTo(0, -5);
        hctx.lineTo(3.5, 4);
        hctx.lineTo(-3.5, 4);
        hctx.closePath();
        hctx.fillStyle = s.id === meId ? '#fff' : labelColor(s.id);
        hctx.strokeStyle = '#101828';
        hctx.lineWidth = 1;
        hctx.fill();
        hctx.stroke();
        hctx.restore();
        hctx.globalAlpha = 1;
      }

      // 右下: 自分のメーター
      if (mine && me) {
        const px = W - 236;
        const py = H - 196;
        hctx.fillStyle = 'rgba(16, 24, 40, 0.62)';
        hctx.fillRect(px - 10, py - 10, 232, 192);
        const row = (i: number) => py + 8 + i * 24;
        const label = (s: string, i: number) => text(s, px, row(i), 12, '#dfe7f2', 'left');
        // 速さ（赤い線より下で失速）
        label('速さ', 0);
        const danger = mine.speed < STALL_SPEED + 12;
        bar(px + 56, row(0) - 5, 110, 10, mine.speed / 160, danger && frameNo % 12 < 6 ? '#ff5a4a' : mine.speed > 110 ? '#7fe0ff' : '#e8eef6');
        hctx.fillStyle = '#ff5a4a';
        hctx.fillRect(px + 56 + (STALL_SPEED / 160) * 110, row(0) - 8, 2, 16);
        text(String(mine.speed), px + 210, row(0), 12, '#fff', 'right');
        label('燃料', 1);
        bar(px + 56, row(1) - 5, 110, 10, me.boost, me.boost < 0.15 ? '#8a94a3' : '#ffb030');
        label('体力', 2);
        bar(px + 56, row(2) - 5, 110, 10, mine.hp / 100, mine.hp < 35 ? '#ff5a4a' : '#6fd08c');
        label('機銃', 3);
        bar(px + 56, row(3) - 5, 110, 10, me.rest > 0 ? 1 : me.heat, me.rest > 0 ? '#ff5a4a' : '#ffd24a');
        if (me.rest > 0) text('休み', px + 210, row(3), 11, '#ff8a7a', 'right');
        const pips = (i: number, name: string, n: number, max: number, re: number, key: string) => {
          label(name, i);
          for (let k = 0; k < max; k++) {
            hctx.fillStyle = k < n ? '#fff' : 'rgba(255,255,255,0.2)';
            hctx.fillRect(px + 56 + k * 13, row(i) - 6, 9, 12);
          }
          text(n < max ? `${re.toFixed(0)} 秒` : '', px + 60 + max * 13, row(i), 11, '#b8c4d4', 'left');
          text(key, px + 210, row(i), 11, '#b8c4d4', 'right');
        };
        pips(4, 'ミサイル', me.missiles, me.maxMissiles, me.missileRe, 'J');
        pips(5, BOMBS[me.bombType]?.short ?? '爆弾', me.bombs, me.maxBombs, me.bombRe, 'K');
        if (me.special !== SPECIAL.none) {
          // 特殊装備: 効いているあいだは黄色、待ち時間は灰色
          const counted = me.special === SPECIAL.flare || me.special === SPECIAL.extinguisher;
          const state = me.spT > 0 ? `使用中 ${me.spT.toFixed(1)}` : me.spCd > 0.5 ? `あと ${Math.ceil(me.spCd)} 秒` : counted && me.spN <= 0 ? 'なし' : 'OK';
          text(`${SPECIALS[me.special]!.short}${counted ? ` ×${me.spN}` : ''}　${state}`, px, row(7), 12, me.spT > 0 ? '#ffd24a' : state === 'OK' ? '#7fe0ff' : '#8a94a3', 'left');
          text('L', px + 210, row(7), 11, '#b8c4d4', 'right');
        }
        text(me.evadeCd > 0 ? `回避 ${me.evadeCd.toFixed(1)} 秒` : '回避 OK', px, row(6), 12, me.evadeCd > 0 ? '#8a94a3' : '#7fe0ff', 'left');
        // 高さ: 3 だんのしるし
        for (let l = 0; l < 3; l++) {
          const on = me.layer === l;
          const y = py - 22 - l * 22;
          hctx.fillStyle = on ? 'rgba(36, 120, 210, 0.95)' : 'rgba(16, 24, 40, 0.62)';
          hctx.fillRect(W - 86, y - 9, 72, 18);
          text(LAYER_NAME[l]!, W - 50, y, 12, on ? '#fff' : '#b8c4d4');
        }
        const ay = py - 22 - Math.max(0, Math.min(2.4, mine.alt)) * 22;
        text('▶', W - 96, ay, 13, '#fff');
      }

      // まん中: 知らせ
      const wait = (startAt - Date.now()) / 1000;
      if (wait > 0) text(String(Math.ceil(wait)), W / 2, H * 0.3, 96, '#fff');
      else if (wait > -1) text('出撃！', W / 2, H * 0.3, 64, '#ffd24a');
      else if (mine && !mineAlive) {
        text(`撃墜された… あと ${Math.ceil(me?.respawnIn ?? 0)} 秒`, W / 2, H * 0.3, 30, '#ff8a7a');
        if (siege && me) {
          // 次に出撃する場所を、数字キーでえらぶ（制空権を取られた場所からは出られない）
          const owners = new Map<number, number>();
          const enemyOver = new Map<number, boolean>();
          for (let i = 0; i + 4 <= f.snap.z.length; i += 4) {
            owners.set(f.snap.z[i]!, f.snap.z[i + 2]!);
            enemyOver.set(f.snap.z[i]!, (f.snap.z[i + 3]! & (myTeam === 0 ? 2 : 1)) !== 0);
          }
          text('出撃する場所（数字キーでえらぶ）', W / 2, H * 0.3 + 44, 15, '#fff');
          spawnList.forEach((z, i) => {
            const held = owners.get(z.id) === myTeam;
            const ok = held && (z.base || !enemyOver.get(z.id));
            const on = me!.spawnZone === z.id;
            text(`${on ? '▶ ' : ''}${i + 1}  ${z.name}${ok ? '' : held ? '（上空に敵がいる）' : '（自分たちの場所ではない）'}`, W / 2, H * 0.3 + 72 + i * 24, 15, !ok ? '#8a94a3' : on ? '#ffd24a' : '#fff');
          });
        }
      }
      else if (mine && mine.flags & FLAG.stall) text('失速！', W / 2, H * 0.3, 40, frameNo % 16 < 8 ? '#ff5a4a' : '#ffd24a');
      else if (now - killFlash < 1500) text('撃墜！', W / 2, H * 0.3, 40, '#ffd24a');
      text('曲がる A D　高さ W S　加速 Shift　減速 Q　機銃 Space　特殊装備 L　2 回押し: 左右 = きりもみ回避 / 上 = インメルマン / 下 = スプリット S　下→上 = 宙返り', W / 2, H - 12, 11, 'rgba(255,255,255,0.75)');
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('resize', fit);
      removeEventListener('keydown', onKey);
      offSnap();
      controls.stop();
      sound.stop();
    };
  }, [game, conn, startAt]);

  return (
    <div className="game">
      <canvas ref={canvasRef} className="game-canvas" />
      <canvas ref={hudRef} className="game-hud" />
    </div>
  );
}
