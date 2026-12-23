import { NAME_MAX_LENGTH, type JoinResult } from '@prop-aces/shared';
import { Room, type RoomDeps } from './room.ts';

// 読み違えやすい文字（0/O、1/I/L）を除いた部屋コードの文字
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 4;

export function cleanName(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim() : '';
  return [...s].slice(0, NAME_MAX_LENGTH).join('');
}

export function createRooms(deps: Omit<RoomDeps, 'onEmpty'>) {
  const rooms = new Map<string, Room>();

  function newCode(): string {
    for (;;) {
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
      if (!rooms.has(code)) return code;
    }
  }

  function requireName(raw: unknown): string {
    const name = cleanName(raw);
    if (!name) throw new Error('名前を入れてください');
    return name;
  }

  return {
    /** uid はゲームラボのプレイヤー ID（ポータル経由で来た人だけ） */
    create(rawName: unknown, uid?: string | null): JoinResult {
      const name = requireName(rawName);
      const code = newCode();
      const room = new Room(code, { ...deps, onEmpty: (r) => rooms.delete(r.code) });
      rooms.set(code, room);
      return { code, ...room.addPlayer(name, uid ?? null) };
    },
    join(rawCode: unknown, rawName: unknown, uid?: string | null): JoinResult {
      const name = requireName(rawName);
      const code = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
      const room = rooms.get(code);
      if (!room) throw new Error(`部屋「${code}」は見つかりません`);
      return { code, ...room.addPlayer(name, uid ?? null) };
    },
    get: (code: string) => rooms.get(code.toUpperCase()),
    list: () => [...rooms.values()].map((r) => r.summary()),
    closeAll(reason: string) {
      for (const r of [...rooms.values()]) r.close(reason);
    },
  };
}

export type Rooms = ReturnType<typeof createRooms>;
