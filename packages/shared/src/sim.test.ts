import { describe, expect, it } from 'vitest';
import { cpuControl, createMind } from './cpu.ts';
import { BOMB, CPU_LOADOUTS, DEFAULT_LOADOUT, SPECIAL, cleanLoadout, statsOf, type Loadout } from './loadout.ts';

const L = (part: Partial<Loadout>): Loadout => ({ ...DEFAULT_LOADOUT, ...part });
import { MAP_W, ZONES, landValue, targetPlaces } from './map.ts';
import {
  CRUISE, EVADE_SECONDS, MANEUVER_SECONDS, STALL_SPEED, TICK, canSpawnAt, capitalHp, capitalOpen, chooseSpawn, createWorld, damagePlane, isSeen, step, teamScores, winner, wrapAngle,
  type Plane, type World,
} from './sim.ts';

const seeds = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, team: i % 2, color: i, cpu: false }));
function run(w: World, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / TICK); i++) step(w);
}
/** ほかのものにじゃまされない、ひとりだけの世界 */
function solo(): { w: World; p: Plane } {
  const w = createWorld('team', seeds(1), 1);
  w.targets.length = 0;
  w.items.length = 0;
  const p = w.planes[0]!;
  p.x = 1200;
  p.y = 800;
  p.yaw = 0;
  return { w, p };
}

describe('地図', () => {
  it('的は、船は海に、それ以外は陸に置かれている', () => {
    for (const t of [...targetPlaces('team'), ...targetPlaces('siege')]) {
      const pts = [[t.x, t.y], [t.bx ?? t.x, t.by ?? t.y]];
      for (const [x, y] of pts) expect(landValue(x!, y!) > 0, `${t.kind} (${x}, ${y})`).toBe(t.kind !== 'ship');
    }
  });
  it('左右対称で、チームに司令部が 1 つずつ', () => {
    const ts = targetPlaces('team');
    expect(ts.filter((t) => t.kind === 'hq').map((t) => t.team).sort()).toEqual([0, 1]);
    expect(landValue(300, 700)).toBeCloseTo(landValue(MAP_W - 300, 700));
    expect(targetPlaces('ffa').every((t) => t.team === -1 && t.kind !== 'hq')).toBe(true);
  });
});

describe('速さと高さ', () => {
  it('上げるとおそくなり、下げると速くなり、やがてふつうの速さにもどる', () => {
    const { w, p } = solo();
    p.acts.push('up');
    run(w, 0.9);
    expect(p.alt).toBe(2);
    expect(p.speed).toBeLessThan(CRUISE - 15);
    expect(p.stallT).toBe(0);
    run(w, 4);
    expect(p.speed).toBeCloseTo(CRUISE);
    p.yaw = Math.PI;
    p.acts.push('down');
    run(w, 0.9);
    expect(p.speed).toBeGreaterThan(CRUISE + 15);
  });

  it('加速と減速はブースト燃料を使い、空になるときかなくなる', () => {
    const { w, p } = solo();
    p.input.thr = 1;
    run(w, 1);
    expect(p.speed).toBeGreaterThan(140);
    expect(p.boost).toBeCloseTo(0.75, 1);
    p.input.turn = 1;
    run(w, 4);
    expect(p.boost).toBe(0);
    expect(p.speed).toBeLessThan(140);
    p.input.thr = 0;
    run(w, 5);
    expect(p.boost).toBeCloseTo(0.5, 1);
  });

  it('燃料かんを取ると、ブースト燃料が 25% もどる', () => {
    const { w, p } = solo();
    p.boost = 0.2;
    w.items.push({ id: 0, x: p.x, y: p.y - 30, layer: 1, alive: true, respawnIn: 0 });
    run(w, 0.5);
    expect(p.boost).toBeGreaterThan(0.44);
    expect(w.items[0]!.alive).toBe(false);
  });
});

describe('失速', () => {
  it('おそくなりすぎると失速して、ゆるやかに 1 だん落ち、2 秒で立ちなおる', () => {
    const { w, p } = solo();
    p.input.thr = -1;
    run(w, 0.6);
    p.acts.push('up');
    run(w, 0.5);
    expect(p.stallT).toBeGreaterThan(0);
    expect(p.stalls).toBe(1);
    expect(p.layer).toBe(1);
    const altAtStall = p.alt;
    p.input.thr = 0;
    run(w, 0.5);
    expect(p.alt).toBeLessThan(altAtStall);
    expect(p.alt).toBeGreaterThan(1);
    p.acts.push('up', 'immel', 'evL');
    run(w, 0.1);
    expect(p.layer).toBe(1);
    expect(p.man).toBe(0);
    expect(p.evadeT).toBe(0);
    run(w, 2);
    expect(p.stallT).toBe(0);
    expect(p.speed).toBeGreaterThanOrEqual(STALL_SPEED);
  });
});

describe('特殊操作', () => {
  it('インメルマンターンは、1 だん上がって向きが反対になり、おそくなる', () => {
    const { w, p } = solo();
    const yaw0 = p.yaw;
    p.acts.push('immel');
    run(w, MANEUVER_SECONDS + 0.1);
    expect(p.man).toBe(0);
    expect(p.alt).toBe(2);
    expect(Math.abs(wrapAngle(p.yaw - yaw0))).toBeCloseTo(Math.PI);
    expect(p.speed).toBeLessThan(75);
  });

  it('上を 2 回押したとき（上げる → インメルマン）も、上がるのは 1 だんだけ', () => {
    const { w, p } = solo();
    p.alt = 0;
    p.layer = 0;
    p.acts.push('up');
    run(w, 0.2);
    p.acts.push('immel');
    run(w, MANEUVER_SECONDS + 0.1);
    expect(p.alt).toBe(1);
    expect(p.layer).toBe(1);
  });

  it('スプリット S は、1 だん下がって向きが反対になり、速くなる。下層では使えない', () => {
    const { w, p } = solo();
    const yaw0 = p.yaw;
    p.acts.push('split');
    run(w, MANEUVER_SECONDS + 0.1);
    expect(p.alt).toBe(0);
    expect(Math.abs(wrapAngle(p.yaw - yaw0))).toBeCloseTo(Math.PI);
    expect(p.speed).toBeGreaterThan(120);
    p.acts.push('split');
    run(w, 0.1);
    expect(p.man).toBe(0);
  });

  it('宙返りは、もとの高さ・もとの向きにもどり、前にはほとんど進まない。下を押してすぐ上でも、高さは変わらない', () => {
    const { w, p } = solo();
    const y0 = p.y;
    p.acts.push('down');
    run(w, 0.15);
    p.acts.push('loop');
    run(w, 0.75);
    expect(p.alt).toBeGreaterThan(1.5);
    run(w, 0.85);
    expect(p.man).toBe(0);
    expect(p.alt).toBe(1);
    expect(p.layer).toBe(1);
    expect(p.yaw).toBeCloseTo(0);
    expect(Math.abs(p.y - y0)).toBeLessThan(40);
    expect(p.stallT).toBe(0);
  });

  it('きりもみ回避のあいだは無敵で、使ったあと 3 秒は使えない', () => {
    const { w, p } = solo();
    p.acts.push('evR');
    run(w, 0.1);
    expect(damagePlane(w, p, 50, -1)).toBe(false);
    run(w, EVADE_SECONDS);
    expect(damagePlane(w, p, 50, -1)).toBe(true);
    p.acts.push('evR');
    run(w, 0.1);
    expect(p.evadeT).toBe(0);
    run(w, 3);
    p.acts.push('evL');
    run(w, 0.1);
    expect(p.evadeT).toBeGreaterThan(0);
  });
});

describe('ぶき', () => {
  function duel(): { w: World; a: Plane; b: Plane } {
    const w = createWorld('team', seeds(2), 1);
    w.targets.length = 0;
    w.items.length = 0;
    const [a, b] = w.planes as [Plane, Plane];
    Object.assign(a, { x: 1200, y: 800, yaw: 0 });
    Object.assign(b, { x: 1200, y: 680, yaw: 0 });
    return { w, a, b };
  }

  it('機銃は同じだんの相手に当たり、ちがうだんの相手には当たらない', () => {
    const { w, a, b } = duel();
    a.input.fire = true;
    run(w, 1);
    expect(b.hp).toBeLessThan(100);
    const d = duel();
    d.b.alt = d.b.layer = 2;
    d.a.input.fire = true;
    run(d.w, 1);
    expect(d.b.hp).toBe(100);
  });

  it('機銃は、撃ちつづけると熱くなって休む', () => {
    const { w, a } = duel();
    a.input.fire = true;
    run(w, 3.2);
    expect(a.gunRest).toBeGreaterThan(0);
    expect(a.firing).toBe(false);
    run(w, 1.6);
    expect(a.firing).toBe(true);
  });

  it('ミサイルは、ちがうだんの相手も追いかけて、高さを合わせて当たる', () => {
    const { w, a, b } = duel();
    Object.assign(b, { x: 1260, y: 600, alt: 2, layer: 2 });
    a.acts.push('missile');
    run(w, 3);
    expect(b.hp).toBe(55);
    expect(a.missiles).toBe(1);
  });

  it('ミサイルは、きりもみ回避でよけられる', () => {
    const { w, a, b } = duel();
    a.acts.push('missile');
    run(w, 0.25);
    b.acts.push('evL');
    run(w, 3);
    expect(b.hp).toBe(100);
  });

  it('落とすと 100 点。3 秒で基地の上からやり直す', () => {
    const { w, a, b } = duel();
    b.hp = 5;
    a.input.fire = true;
    run(w, 0.6);
    expect(b.alive).toBe(false);
    expect(a.kills).toBe(1);
    expect(teamScores(w)).toEqual([100, 0]);
    a.input.fire = false;
    run(w, 3.1);
    expect(b.alive).toBe(true);
    expect(b.hp).toBe(100);
    expect(b.invuln).toBeGreaterThan(0);
  });

  it('爆弾は地上の的をこわす。司令部をこわすと、その場で勝ち', () => {
    const w = createWorld('team', seeds(2), 1);
    const a = w.planes[0]!;
    const hq = w.targets.find((t) => t.kind === 'hq' && t.team === 1)!;
    hq.hp = 50;
    Object.assign(a, { x: hq.x, y: hq.y + 60, yaw: 0, alt: 0, layer: 0, invuln: 99 });
    a.acts.push('bomb');
    run(w, 1.5);
    expect(hq.alive).toBe(false);
    expect(a.score).toBe(300);
    expect(w.over).toBe(true);
    expect(winner(w)).toBe(0);
  });

  it('下層からは機銃で地上の的を撃てる。中層からは撃てない。味方の的はこわせない', () => {
    for (const [layer, team, hit] of [[0, 1, true], [1, 1, false], [0, 0, false]] as const) {
      const w = createWorld('team', seeds(2), 1);
      const a = w.planes[0]!;
      const truck = w.targets.find((t) => t.kind === 'depot' && t.team === team)!;
      Object.assign(a, { x: truck.x, y: truck.y + 120, yaw: 0, alt: layer, layer, invuln: 99 });
      a.input.fire = true;
      run(w, 0.5);
      expect(truck.hp < 120, `layer ${layer} team ${team}`).toBe(hit);
    }
  });

  it('対空砲は下層・中層の相手を撃ち、上層にはとどかない', () => {
    for (const [layer, shot] of [[0, true], [2, false]] as const) {
      const w = createWorld('team', seeds(2), 1);
      const a = w.planes[0]!;
      const aa = w.targets.find((t) => t.kind === 'aa' && t.team === 1)!;
      Object.assign(a, { x: aa.x - 150, y: aa.y, alt: layer, layer });
      let seen = false;
      for (let i = 0; i < 90; i++) {
        step(w);
        if (w.flaks.length > 0) seen = true;
      }
      expect(seen, `layer ${layer}`).toBe(shot);
    }
  });
});

describe('CPU', () => {
  it('CPU どうしで 5 分飛ばしても止まらず、点が入り、地図の外に出ない', () => {
    const w = createWorld('team', Array.from({ length: 8 }, (_, i) => ({ name: `c${i}`, team: i % 2, color: i, cpu: true })), 7);
    const minds = w.planes.map((p) => createMind((p.id % 3) as 0 | 1 | 2, p.id % 3 === 2));
    let guard = 0;
    while (!w.over && guard++ < 10_000) {
      for (const p of w.planes) {
        const c = cpuControl(w, p, minds[p.id]!, TICK);
        p.input = c.input;
        p.acts.push(...c.acts);
      }
      step(w);
      w.events.length = 0;
      for (const p of w.planes) {
        expect(Number.isFinite(p.x + p.y + p.yaw + p.speed)).toBe(true);
        expect(p.x >= 0 && p.x <= MAP_W).toBe(true);
      }
    }
    expect(w.over).toBe(true);
    const kills = w.planes.reduce((n, p) => n + p.kills, 0);
    const ground = w.planes.reduce((n, p) => n + p.ground, 0);
    expect(kills).toBeGreaterThan(3);
    expect(ground).toBeGreaterThan(0);
  });
});

describe('機種と改造', () => {
  it('重すぎる組み合わせ・おかしな番号は、はじめの形にもどす', () => {
    expect(cleanLoadout({ frame: 1, engine: 1, armor: 2, tank: 2, weapon: 3 })).toEqual(L({ frame: 1 }));
    expect(cleanLoadout({ frame: 9, engine: -1, armor: 'x', special: 99 })).toEqual(L({}));
    // 前の版でおぼえた形（特殊装備と爆弾がない）も、そのまま使える
    expect(cleanLoadout({ frame: 2, engine: 1, armor: 1, tank: 1, weapon: 3 })).toEqual(L({ frame: 2, engine: 1, armor: 1, tank: 1, weapon: 3 }));
    expect(cleanLoadout({ frame: 0, special: 1, bomb: 3, armor: 1 })).toEqual(L({}));
    for (const l of CPU_LOADOUTS) expect(cleanLoadout(l)).toEqual(l);
  });

  it('重いほど、おそく、小回りがきかず、上げたときに速さが下がる', () => {
    const light = statsOf(L({}));
    const heavy = statsOf(L({ armor: 2, tank: 1 }));
    expect(heavy.weight).toBe(5);
    expect(heavy.cruise).toBeLessThan(light.cruise);
    expect(heavy.turn).toBeLessThan(light.turn);
    expect(heavy.layerLoss).toBeGreaterThan(light.layerLoss);
    expect(heavy.hp).toBe(160);
  });

  it('重さ 6 までなら、ふつうに飛んでいて 1 だん上げただけでは失速しない（もっと重い攻撃機は、ぎりぎり失速する）', () => {
    for (let frame = 0; frame < 3; frame++)
      for (let engine = 0; engine < 3; engine++)
        for (let armor = 0; armor < 3; armor++)
          for (let tank = 0; tank < 3; tank++)
            for (let weapon = 0; weapon < 4; weapon++)
              for (let special = 0; special < 5; special++)
                for (let bomb = 0; bomb < 4; bomb++) {
                  const l = { frame, engine, armor, tank, weapon, special, bomb };
                  const st = statsOf(l);
                  if (st.weight > st.maxWeight) continue;
                  expect(st.bombs, JSON.stringify(l)).toBeGreaterThan(0);
                  expect(st.cruise - st.layerLoss, JSON.stringify(l)).toBeGreaterThan(st.weight <= 6 ? STALL_SPEED : STALL_SPEED - 2);
                }
  });

  it('高出力エンジンは、上げても速さが下がりにくい。攻撃機は体力が多く、爆弾を多く持てる', () => {
    const drop = (engine: number) => {
      const w = createWorld('team', [{ name: 'a', team: 0, color: 0, cpu: false, loadout: L({ engine }) }], 1);
      w.targets.length = 0;
      const p = w.planes[0]!;
      const before = p.speed;
      p.acts.push('up');
      run(w, 0.8);
      return before - p.speed;
    };
    expect(drop(1)).toBeLessThan(drop(0) - 5);
    const w = createWorld('team', [{ name: 'a', team: 0, color: 0, cpu: false, loadout: CPU_LOADOUTS[2] }], 1);
    expect(w.planes[0]!.hp).toBe(170);
    expect(w.planes[0]!.bombs).toBe(6);
  });
});

describe('首都陥落戦', () => {
  const siege = () => {
    const w = createWorld('siege', seeds(2), 1);
    w.items.length = 0;
    return { w, a: w.planes[0]!, b: w.planes[1]! };
  };
  const find = (w: World, kind: string, team: number, n = 0) => w.targets.filter((t) => t.kind === kind && t.team === team)[n]!;

  it('首都は爆弾でしかこわせない。こわしたら勝ち。時間切れは、首都の体力が多いほうの勝ち', () => {
    const { w, a } = siege();
    expect(w.duration).toBe(600);
    const cap = find(w, 'capital', 1);
    w.zones[4]!.owner = 0;
    Object.assign(a, { x: cap.x, y: cap.y + 100, yaw: 0, alt: 0, layer: 0, invuln: 999 });
    a.input.fire = true;
    run(w, 1);
    expect(cap.hp).toBe(1000);
    a.input.fire = false;
    Object.assign(a, { x: cap.x, y: cap.y + 60, yaw: 0 });
    a.acts.push('bomb');
    run(w, 1);
    expect(cap.hp).toBeLessThan(950);
    expect(capitalHp(w)[1]).toBeLessThan(1);
    w.time = w.duration;
    step(w);
    expect(winner(w)).toBe(0);
    const s = siege();
    find(s.w, 'capital', 0).hp = 10;
    s.w.zones[1]!.owner = 1;
    Object.assign(s.b, { x: 260, y: 860, yaw: 0, alt: 0, layer: 0, invuln: 999 });
    s.b.acts.push('bomb');
    run(s.w, 1);
    expect(s.w.over).toBe(true);
    expect(winner(s.w)).toBe(1);
  });

  it('AA ミサイルは中層・上層の相手を撃ち、下層は撃たない。レーダーが全部こわれると撃てなくなる', () => {
    const fired = (alt: number, radars: boolean) => {
      const { w, a } = siege();
      for (const t of w.targets) if (t.kind === 'aa') t.alive = false;
      if (!radars) for (const t of w.targets) if (t.kind === 'radar') (t.alive = false), (t.respawnIn = 999);
      const sam = find(w, 'sam', 1);
      Object.assign(a, { x: sam.x - 200, y: sam.y, yaw: 0, alt, layer: alt });
      let seen = false;
      for (let i = 0; i < 60; i++) {
        step(w);
        if (w.missiles.length > 0) seen = true;
      }
      return seen;
    };
    expect(fired(2, true)).toBe(true);
    expect(fired(0, true)).toBe(false);
    expect(fired(2, false)).toBe(false);
  });

  it('相手は、レーダーの丸の中か、味方の近くにいるときだけ見える', () => {
    const { w, a, b } = siege();
    Object.assign(a, { x: 1200, y: 800 });
    Object.assign(b, { x: 2100, y: 800 });
    expect(isSeen(w, 1, a)).toBe(false);
    a.x = 1700;
    expect(isSeen(w, 1, a)).toBe(true);
    for (const t of w.targets) if (t.kind === 'radar' && t.team === 1) t.alive = false;
    expect(isSeen(w, 1, a)).toBe(false);
    b.x = 1900;
    expect(isSeen(w, 1, a)).toBe(true);
    expect(isSeen(w, 0, a)).toBe(true);
  });

  it('相手のいない空に 8 秒いると、その場所が自分たちのものになり、そこから出撃できる。取られたら首都から', () => {
    const { w, a, b } = siege();
    for (const t of w.targets) if (t.kind === 'aa' || t.kind === 'sam') t.alive = false;
    const island = ZONES[2]!;
    b.x = 2300;
    const hold = (p: Plane, zone: { x: number; y: number }, seconds: number) => {
      for (let i = 0; i < seconds * 30; i++) {
        Object.assign(p, { x: zone.x, y: zone.y, invuln: 9 });
        step(w);
      }
    };
    hold(a, island, 8.2);
    expect(w.zones[2]!.owner).toBe(0);
    chooseSpawn(w, b, 2);
    expect(b.spawnZone).toBe(5);
    chooseSpawn(w, a, 2);
    expect(a.spawnZone).toBe(2);
    a.invuln = 0;
    damagePlane(w, a, 999, -1);
    a.x = 100;
    run(w, 5.1);
    expect(a.alive).toBe(true);
    expect(Math.hypot(a.x - island.x, a.y - island.y)).toBeLessThan(150);
    // 相手に取りかえされると、首都からになる
    a.x = 100;
    for (let i = 0; i < 16.5 * 30; i++) {
      Object.assign(a, { x: 100, y: 1500 });
      Object.assign(b, { x: island.x, y: island.y, invuln: 9 });
      step(w);
    }
    expect(w.zones[2]!.owner).toBe(1);
    a.invuln = 0;
    damagePlane(w, a, 999, -1);
    run(w, 5.1);
    expect(a.x).toBeLessThan(400);
  });

  it('前線基地を取られるまでは、首都に爆弾はほとんどきかない', () => {
    const hit = (open: boolean) => {
      const { w, a } = siege();
      const cap = find(w, 'capital', 1);
      if (open) w.zones[4]!.owner = 0;
      expect(capitalOpen(w, 1)).toBe(open);
      Object.assign(a, { x: cap.x, y: cap.y + 60, yaw: 0, alt: 0, layer: 0, invuln: 999 });
      a.acts.push('bomb');
      run(w, 1);
      return 1000 - cap.hp;
    };
    expect(hit(true)).toBeGreaterThan(60);
    expect(hit(false)).toBeCloseTo(hit(true) * 0.2);
  });

  it('ゲージが最大になるまでは相手の場所のまま。上空に相手がいるあいだは、そこから出撃できない。取ると、しせつが直って自分たちのものになる', () => {
    const { w, a, b } = siege();
    const fwd = w.zones[4]!;
    const mine = w.targets.filter((t) => (t.kind === 'aa' || t.kind === 'sam') && Math.hypot(t.x - fwd.x, t.y - fwd.y) < 200);
    expect(mine.length).toBe(3);
    mine[0]!.alive = false;
    mine[0]!.respawnIn = 999;
    const hold = (seconds: number) => {
      for (let i = 0; i < seconds * 30; i++) {
        Object.assign(a, { x: fwd.x, y: fwd.y, invuln: 9 });
        Object.assign(b, { x: 2300, y: 200 });
        step(w);
      }
    };
    expect(canSpawnAt(fwd, 1)).toBe(true);
    hold(10);
    expect(fwd.owner).toBe(1);
    expect(fwd.gauge).toBeLessThan(0.5);
    expect(canSpawnAt(fwd, 1)).toBe(false);
    expect(capitalOpen(w, 1)).toBe(false);
    hold(6.5);
    expect(fwd.owner).toBe(0);
    expect(capitalOpen(w, 1)).toBe(true);
    expect(mine.every((t) => t.team === 0 && t.alive && t.hp > 0)).toBe(true);
    expect(w.events.some((e) => e.e === 'tteam')).toBe(true);
  });

  it('こわれたしせつは 2 分で直る（首都は直らない）', () => {
    const { w, a } = siege();
    a.invuln = 9999;
    const radar = find(w, 'radar', 1);
    radar.hp = 1;
    Object.assign(a, { x: radar.x, y: radar.y + 60, yaw: 0, alt: 0, layer: 0 });
    a.acts.push('bomb');
    run(w, 1);
    expect(radar.alive).toBe(false);
    for (let i = 0; i < 119 * 30; i++) {
      Object.assign(a, { x: 1200, y: 800 });
      step(w);
    }
    expect(radar.alive).toBe(false);
    run(w, 2);
    expect(radar.alive).toBe(true);
  });

  it('CPU どうしで 10 分飛ばすと、小島の取り合いが起きて、守りがけずられる', () => {
    const w = createWorld('siege', Array.from({ length: 8 }, (_, i) => ({ name: `c${i}`, team: i % 2, color: i, cpu: true, loadout: CPU_LOADOUTS[i < 4 ? 2 : i % 2]! })), 3);
    const minds = w.planes.map((p) => createMind(1, p.id < 4));
    let guard = 0;
    while (!w.over && guard++ < 20_000) {
      for (const p of w.planes) {
        const c = cpuControl(w, p, minds[p.id]!, TICK);
        p.input = c.input;
        p.acts.push(...c.acts);
      }
      step(w);
      w.events.length = 0;
    }
    expect(w.over).toBe(true);
    // 場所の取り合いが起きて、しせつがこわされている
    expect(w.zones.filter((z) => !z.base && (z.id === 2 || z.id === 3) && z.owner >= 0).length).toBeGreaterThan(0);
    expect(w.planes.reduce((n, p) => n + p.ground, 0)).toBeGreaterThan(2);
  });
});

describe('特殊装備', () => {
  function pair(special: number): { w: World; a: Plane; b: Plane } {
    const w = createWorld('team', [{ name: 'a', team: 0, color: 0, cpu: false }, { name: 'b', team: 1, color: 1, cpu: false, loadout: L({ special }) }], 1);
    w.targets.length = 0;
    w.items.length = 0;
    const [a, b] = w.planes as [Plane, Plane];
    Object.assign(a, { x: 1200, y: 800, yaw: 0 });
    Object.assign(b, { x: 1200, y: 600, yaw: 0 });
    return { w, a, b };
  }

  it('ステルス: 相手から見えず、ミサイルにも追われない。撃つととける。使ったあと 40 秒は使えない', () => {
    const { w, a, b } = pair(SPECIAL.stealth);
    expect(isSeen(w, 0, b)).toBe(true);
    b.acts.push('special');
    run(w, 0.1);
    expect(isSeen(w, 0, b)).toBe(false);
    expect(isSeen(w, 1, b)).toBe(true);
    a.acts.push('missile');
    run(w, 0.5);
    expect(w.missiles[0]!.target).toBe(-1);
    b.input.fire = true;
    run(w, 0.1);
    expect(isSeen(w, 0, b)).toBe(true);
    b.input.fire = false;
    b.acts.push('special');
    run(w, 0.1);
    expect(isSeen(w, 0, b)).toBe(true);
    run(w, 46);
    b.acts.push('special');
    run(w, 0.1);
    expect(isSeen(w, 0, b)).toBe(false);
  });

  it('ナイトロ: 燃料を使わずに、いっきに加速する。終わると、すぐふつうの速さにもどっていく', () => {
    const { w, b } = pair(SPECIAL.nitro);
    b.acts.push('special');
    run(w, 1);
    expect(b.speed).toBeGreaterThan(200);
    expect(b.boost).toBe(1);
    Object.assign(b, { x: 1200, y: 800 });
    run(w, 4);
    expect(b.speed).toBeLessThan(150);
  });

  it('フレア: 追ってくるミサイルをそらす。3 こまで', () => {
    const { w, a, b } = pair(SPECIAL.flare);
    a.acts.push('missile');
    run(w, 0.3);
    expect(w.missiles[0]!.target).toBe(b.id);
    b.acts.push('special');
    b.input.turn = 1;
    run(w, 3);
    expect(b.hp).toBe(100);
    expect(b.spN).toBe(2);
  });

  it('消火器: 体力が半分以下のときだけ使えて、40% ぶんもどる。1 回の出撃で 2 回まで', () => {
    const { w, b } = pair(SPECIAL.extinguisher);
    b.hp = 60;
    b.sinceHit = 0;
    b.acts.push('special');
    run(w, 0.1);
    expect(b.spN).toBe(2);
    b.hp = 30;
    b.acts.push('special');
    run(w, 3.2);
    expect(Math.round(b.hp)).toBe(70);
    expect(b.spN).toBe(1);
  });
});

describe('爆弾の種類', () => {
  function bomber(bomb: number, weapon = 0) {
    const w = createWorld('team', [{ name: 'a', team: 0, color: 0, cpu: false, loadout: L({ frame: 2, bomb, weapon }) }, { name: 'b', team: 1, color: 1, cpu: false }], 1);
    w.items.length = 0;
    const a = w.planes[0]!;
    a.invuln = 999;
    const depot = w.targets.find((t) => t.kind === 'depot' && t.team === 1)!;
    return { w, a, b: w.planes[1]!, depot };
  }

  it('数: 通常 4、クラスター 4、対地ミサイル 2、燃料気化爆弾 1（「爆弾多め」でふえる）', () => {
    expect([0, 1, 2, 3].map((bomb) => statsOf(L({ frame: 2, bomb })).bombs)).toEqual([4, 4, 2, 1]);
    expect([0, 1, 2, 3].map((bomb) => statsOf(L({ frame: 2, bomb, weapon: 3 })).bombs)).toEqual([6, 6, 3, 2]);
  });

  it('クラスター爆弾は 6 つに分かれて、広くちらばる', () => {
    const { w, a } = bomber(BOMB.cluster);
    Object.assign(a, { x: 1200, y: 900, yaw: 0, alt: 1, layer: 1 });
    w.targets.length = 0;
    a.acts.push('bomb');
    run(w, 0.1);
    expect(w.bombs).toHaveLength(6);
    run(w, 1);
    const ys = w.bombs.map((b) => b.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(60);
    expect(a.bombs).toBe(3);
  });

  it('対地ミサイルは、前方の的をロックオンして、上層からでも当たる。的がなければ撃てない', () => {
    const { w, a, depot } = bomber(BOMB.agm);
    for (const t of w.targets) if (t !== depot) (t.alive = false), (t.respawnIn = 999);
    Object.assign(a, { x: depot.x, y: depot.y + 300, yaw: Math.PI, alt: 2, layer: 2 });
    a.acts.push('bomb');
    run(w, 0.1);
    expect(a.bombs).toBe(2);
    Object.assign(a, { x: depot.x + 40, y: depot.y + 300, yaw: 0 });
    a.acts.push('bomb');
    run(w, 2.5);
    expect(a.bombs).toBe(1);
    expect(depot.hp).toBe(50);
  });

  it('燃料気化爆弾は、広いはんいの的と、下層にいる相手の飛行機に当たる', () => {
    const { w, a, b, depot } = bomber(BOMB.fae);
    Object.assign(a, { x: depot.x + 50, y: depot.y + 60, yaw: 0, alt: 0, layer: 0 });
    Object.assign(b, { x: depot.x + 50, y: depot.y - 20, alt: 0, layer: 0, yaw: Math.PI / 2, speed: 30 });
    a.acts.push('bomb');
    for (let i = 0; i < 30; i++) {
      Object.assign(b, { x: depot.x + 50, y: depot.y - 20 });
      step(w);
    }
    expect(depot.hp).toBeLessThan(120);
    expect(depot.hp).toBeGreaterThan(0);
    expect(b.hp).toBe(60);
    expect(a.bombRe).toBeGreaterThan(15);
  });
});
