import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoomView, ServerMessage, Snap } from '@prop-aces/shared';
import { openDb } from '../db.ts';
import { Room, type Socket } from './room.ts';

function setup(duration = 2) {
  const db = openDb(':memory:');
  let emptied = false;
  const room = new Room('TEST', { onEmpty: () => (emptied = true), commenter: async () => 'よくやった', db, duration, manualClock: true, random: () => 0.5 });
  const join = (name: string, uid: string | null = null) => {
    const { playerId, key } = room.addPlayer(name, uid);
    const got: ServerMessage[] = [];
    const socket: Socket = { send: (m) => got.push(m), close: () => {} };
    expect(room.attach(playerId, key, socket)).toBe(true);
    const view = () => (got.filter((m) => m.t === 'room').at(-1) as { view: RoomView }).view;
    const snaps = () => got.filter((m): m is Snap => m.t === 's');
    return { id: playerId, key, got, socket, view, snaps };
  };
  return { room, db, join, emptied: () => emptied };
}

afterEach(() => vi.useRealTimers());

describe('部屋', () => {
  it('ロビー: 部屋を作った人だけが設定を変えられる。色は重ならない', () => {
    const { room, join } = setup();
    const a = join('あ');
    const b = join('い');
    expect(a.view().players.map((p) => p.team)).toEqual([0, 1]);
    expect(new Set(a.view().players.map((p) => p.color)).size).toBe(2);
    room.handle(b.id, { t: 'set', mode: 'ffa' });
    expect(a.view().settings.mode).toBe('team');
    room.handle(a.id, { t: 'set', mode: 'ffa', cpus: 99, skill: 2 });
    expect(a.view().settings).toEqual({ mode: 'ffa', cpus: 6, skill: 2 });
    room.handle(b.id, { t: 'me', color: a.view().players[0]!.color });
    expect(new Set(b.view().players.map((p) => p.color)).size).toBe(2);
    room.handle(b.id, { t: 'start' });
    expect(a.view().phase).toBe('lobby');
  });

  it('対戦: CPU でチームの数を合わせ、自分の様子は自分にだけ送り、終わると結果と戦績が残る', async () => {
    vi.useFakeTimers();
    const { room, db, join } = setup(1);
    const a = join('あ', 'uid-a');
    room.handle(a.id, { t: 'set', cpus: 3 });
    room.handle(a.id, { t: 'start' });
    const g = a.view().game!;
    expect(g.planes.map((p) => p.team).sort()).toEqual([0, 0, 1, 1]);
    expect(g.planes.filter((p) => p.cpu).every((p) => p.name.startsWith('れんしゅう機'))).toBe(true);
    expect(g.you).toBe(0);
    vi.advanceTimersByTime(3100);
    room.handle(a.id, { t: 'in', turn: 5, thr: 1, fire: true });
    room.handle(a.id, { t: 'act', a: 'up' });
    for (let i = 0; i < 40; i++) room.advance();
    expect(room.world!.planes[0]!.input).toEqual({ turn: 1, thr: 1, fire: true });
    expect(room.world!.planes[0]!.layer).toBe(2);
    const s = a.snaps().at(-1)!;
    expect(s.p).toHaveLength(4);
    expect(s.me!.layer).toBe(2);
    expect(s.b.length).toBeGreaterThan(0);
    expect(a.view().phase).toBe('result');
    await vi.advanceTimersByTimeAsync(1);
    expect(a.view().result!.comment).toBe('よくやった');
    expect(a.view().result!.rows).toHaveLength(4);
    expect(db.records('uid-a').me).toMatchObject({ name: 'あ', games: 1 });
    room.handle(a.id, { t: 'again' });
    expect(a.view().phase).toBe('lobby');
    expect(a.view().game).toBeNull();
  });

  it('席を外した人の飛行機は CPU が飛ばし、もどれば自分で飛ばせる', () => {
    vi.useFakeTimers();
    const { room, join } = setup(60);
    const a = join('あ');
    const b = join('い');
    room.handle(a.id, { t: 'set', cpus: 0 });
    room.handle(a.id, { t: 'start' });
    vi.advanceTimersByTime(3100);
    room.detach(b.id, b.socket);
    for (let i = 0; i < 30; i++) room.advance();
    expect(room.world!.planes[1]!.input.turn).not.toBe(0);
    expect(room.attach(b.id, b.key, b.socket)).toBe(true);
    expect(b.view().game!.you).toBe(1);
    expect(room.attach(b.id, 'ちがう鍵', b.socket)).toBe(false);
  });

  it('対戦中は入れない。全員いなくなって 1 分で部屋が消える', () => {
    vi.useFakeTimers();
    const { room, join, emptied } = setup(60);
    const a = join('あ');
    room.handle(a.id, { t: 'start' });
    expect(() => room.addPlayer('い')).toThrow('対戦中');
    room.detach(a.id, a.socket);
    vi.advanceTimersByTime(61_000);
    expect(emptied()).toBe(true);
  });
});
