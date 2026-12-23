// CPU の飛行機の動かし方。LLM は使わず、決まった動きで動かす。
// 席を外した人の飛行機も、もどってくるまでこれで飛ばす。
import { BOMB, SPECIAL } from './loadout.ts';
import { TARGET_SPECS } from './map.ts';
import { FAE_FALL, HIT_ALT, agmLock, capitalOpen, bombFallSeconds, chooseSpawn, isStealth, planeVelocity, wrapAngle, type Action, type Input, type Plane, type Target, type World } from './sim.ts';

export type Skill = 0 | 1 | 2;
export const SKILL_LABELS = ['よわい', 'ふつう', 'つよい'] as const;

const REACT = [0.9, 0.5, 0.25];
const AIM_ERROR = [0.22, 0.11, 0.04];
const FIRE_CONE = [0.24, 0.17, 0.12];
const EVADE_CHANCE = [0.15, 0.5, 0.85];

export interface CpuMind {
  skill: Skill;
  thinkIn: number;
  plane: number;
  ground: number;
  jitter: number;
  actCd: number;
  /** まっすぐ飛んで、きょりを取る時間 */
  extend: number;
  /** 地上の的をねらいたがる */
  bomber: boolean;
  /** 制空権を取りにいく場所（なければ -1） */
  zone: number;
}

export function createMind(skill: Skill, bomber: boolean): CpuMind {
  return { skill, thinkIn: 0, plane: -1, ground: -1, jitter: 0, actCd: 0, extend: 0, bomber, zone: -1 };
}

function think(w: World, p: Plane, m: CpuMind, acts: Action[]): void {
  m.jitter = (w.random() - 0.5) * 2 * AIM_ERROR[m.skill]!;
  let near = 900;
  m.plane = -1;
  for (const q of w.planes) {
    if (!q.alive || q.team === p.team || isStealth(q)) continue;
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < near) (near = d), (m.plane = q.id);
  }
  m.ground = -1;
  m.zone = -1;
  // 首都陥落戦: 戦闘機は、近くに相手がいなければ、まだ自分たちのものでない場所の空を取りにいく
  if (w.zones.length > 0 && !m.bomber && near > 500) {
    let znear = Infinity;
    for (const z of w.zones) {
      if (z.base || (z.owner === p.team && !(p.team === 0 ? z.blue : z.red))) continue;
      const d = Math.hypot(z.x - p.x, z.y - p.y);
      if (d < znear) (znear = d), (m.zone = z.id);
    }
    if (m.zone >= 0) m.plane = -1;
  }
  if (m.zone < 0 && (m.plane < 0 || (m.bomber && near > 350))) {
    let gnear = Infinity;
    for (const t of w.targets) {
      if (!t.alive || t.team === p.team) continue;
      // 首都は爆弾でしかこわせない
      if (t.kind === 'capital' && (p.bombs === 0 || !capitalOpen(w, t.team))) continue;
      // レーダーをいちばん先に、対空のしせつと司令部・首都も、少し先にねらう
      const d = Math.hypot(t.x - p.x, t.y - p.y) * (t.kind === 'radar' ? 0.6 : t.kind === 'aa' || t.kind === 'sam' || t.kind === 'hq' || t.kind === 'capital' ? 0.8 : 1);
      if (d < gnear) (gnear = d), (m.ground = t.id);
    }
    if (m.ground >= 0) m.plane = -1;
  }

  // 後ろにつかれている・ミサイルが来ている → にげる
  let threat = false;
  for (const q of w.planes) {
    if (!q.alive || q.team === p.team || Math.abs(q.alt - p.alt) > HIT_ALT + 0.1) continue;
    const dx = p.x - q.x;
    const dy = p.y - q.y;
    if (Math.hypot(dx, dy) > 230) continue;
    const aimOff = Math.abs(wrapAngle(Math.atan2(dx, -dy) - q.yaw));
    const behind = Math.abs(wrapAngle(Math.atan2(-dx, dy) - p.yaw)) > Math.PI / 2;
    if (aimOff < 0.3 && behind) threat = true;
  }
  let missile = false;
  for (const s of w.missiles) if (s.target === p.id && Math.hypot(s.x - p.x, s.y - p.y) < 160) missile = true;
  // 特殊装備: ミサイルが来たらフレア、体力がへったら消火器
  const sp = p.st.special;
  if (missile && sp === SPECIAL.flare && p.spN > 0 && p.spCd <= 0) {
    acts.push('special');
    missile = false;
  }
  if (sp === SPECIAL.extinguisher && p.hp <= p.st.hp * 0.45) acts.push('special');
  if (missile) threat = true;
  if (threat && w.random() < EVADE_CHANCE[m.skill]!) {
    if (p.evadeCd <= 0) acts.push(w.random() < 0.5 ? 'evL' : 'evR');
    else if (p.layer > 0 && w.random() < 0.6) acts.push('split');
    else if (p.layer < 2 && p.speed > 95) acts.push('immel');
    else if (p.speed > 90) acts.push('loop');
  }

  // 高さを合わせる
  const settled = Math.abs(p.alt - p.layer) < 0.05;
  if (settled && !p.man && p.stallT <= 0) {
    let want = p.layer;
    const q = w.planes[m.plane];
    const t = w.targets[m.ground];
    if (m.zone >= 0) want = 1;
    else if (q) want = Math.round(q.alt);
    else if (t) want = p.bombs > 0 && Math.hypot(t.x - p.x, t.y - p.y) > 300 ? 1 : 0;
    if (want > p.layer && p.speed > 88) acts.push('up');
    else if (want < p.layer) acts.push('down');
  }
}

/** この 1 コマの操作を決める */
export function cpuControl(w: World, p: Plane, m: CpuMind, dt: number): { input: Input; acts: Action[] } {
  const acts: Action[] = [];
  const input: Input = { turn: 0, thr: 0, fire: false };
  if (!p.alive) {
    // 首都陥落戦: 3 機に 1 機は首都を守り、のこりは、いちばん前の自分たちの場所から出る
    if (w.zones.length > 0 && p.id % 3 !== 0) {
      let best = -1;
      let far: number | null = null;
      for (const z of w.zones) {
        const forward = p.team === 0 ? z.x : -z.x;
        if (z.owner === p.team && (best < 0 || far === null || forward > far)) (far = forward), (best = z.id);
      }
      if (best >= 0) chooseSpawn(w, p, best);
    }
    return { input, acts };
  }
  m.actCd = Math.max(0, m.actCd - dt);
  m.extend = Math.max(0, m.extend - dt);
  m.thinkIn -= dt;
  if (m.thinkIn <= 0) {
    m.thinkIn = REACT[m.skill]! * (0.7 + w.random() * 0.6);
    think(w, p, m, acts);
  }
  if (p.man || m.extend > 0) return { input, acts };

  const q: Plane | undefined = w.planes[m.plane];
  const t: Target | undefined = w.targets[m.ground];
  if (q && q.alive) {
    const dist0 = Math.hypot(q.x - p.x, q.y - p.y);
    const v = planeVelocity(q);
    const lead = dist0 / 420;
    const dx = q.x + v.vx * lead - p.x;
    const dy = q.y + v.vy * lead - p.y;
    const diff = wrapAngle(Math.atan2(dx, -dy) + m.jitter - p.yaw);
    input.turn = Math.max(-1, Math.min(1, diff * 4));
    const sameAlt = Math.abs(q.alt - p.alt) < HIT_ALT;
    input.fire = sameAlt && Math.abs(diff) < FIRE_CONE[m.skill]! && dist0 < 230;
    if (p.missiles > 0 && m.actCd <= 0 && Math.abs(diff) < 0.3 && dist0 > 110 && dist0 < 450) {
      acts.push('missile');
      m.actCd = 4 - m.skill;
    }
    if (dist0 > 450 && p.st.special === SPECIAL.nitro && p.spCd <= 0 && Math.abs(diff) < 0.3) acts.push('special');
    if (dist0 > 380 && p.boost > 0.4) input.thr = 1;
    else if (m.skill === 2 && Math.abs(diff) > 1.3 && dist0 < 160 && p.boost > 0.3 && p.speed > 85) input.thr = -1;
  } else if (w.zones[m.zone]) {
    // 場所のまん中へ行き、着いたら、その上をぐるぐる回る
    const z = w.zones[m.zone]!;
    const dist = Math.hypot(z.x - p.x, z.y - p.y);
    const diff = wrapAngle(Math.atan2(z.x - p.x, -(z.y - p.y)) - p.yaw);
    input.turn = dist > 110 ? Math.max(-1, Math.min(1, diff * 4)) : 0.6;
    if (dist > 500 && p.boost > 0.5) input.thr = 1;
  } else if (t && t.alive) {
    const dx = t.x - p.x;
    const dy = t.y - p.y;
    const dist = Math.hypot(dx, dy);
    const diff = wrapAngle(Math.atan2(dx, -dy) + m.jitter * 0.5 - p.yaw);
    input.turn = Math.max(-1, Math.min(1, diff * 4));
    input.fire = p.alt < HIT_ALT && Math.abs(diff) < 0.12 && dist < 220;
    // ステルスは、地上の的に近づくときに使う
    if (p.st.special === SPECIAL.stealth && p.spCd <= 0 && dist < 420 && dist > 200) acts.push('special');
    if (p.bombs > 0 && m.actCd <= 0 && p.st.bombType === BOMB.agm) {
      // 対地ミサイル: ねらっている的をロックオンできたら撃つ
      if (agmLock(w, p) === t.id) {
        acts.push('bomb');
        m.actCd = 1.5;
      }
    } else if (p.bombs > 0 && m.actCd <= 0) {
      const v = planeVelocity(p);
      const fall = bombFallSeconds(p.alt) * (p.st.bombType === BOMB.fae ? FAE_FALL : 1);
      const miss = Math.hypot(p.x + v.vx * 0.85 * fall - t.x, p.y + v.vy * 0.85 * fall - t.y);
      if (miss < TARGET_SPECS[t.kind].radius + (p.st.bombType === BOMB.fae ? 40 : 14) + (2 - m.skill) * 6) {
        acts.push('bomb');
        m.actCd = 0.6;
      }
    }
    // 通りすぎたら、いったんはなれてから向きなおる（その場でぐるぐる回らないように）
    if (dist < 45) m.extend = 1.6;
  }
  return { input, acts };
}
