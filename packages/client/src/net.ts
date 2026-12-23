// 部屋との WebSocket。切れたら、つなぎなおす（部屋がなくなったと言われたら、やめる）。
import type { ClientMessage, JoinResult, RoomView, ServerMessage, Snap } from '@prop-aces/shared';

export interface Conn {
  send(msg: ClientMessage): void;
  onSnap(cb: (s: Snap) => void): () => void;
  close(): void;
}

export function connect(session: JoinResult, on: { room: (v: RoomView) => void; closed: (reason: string) => void; online: (ok: boolean) => void }): Conn {
  let ws: WebSocket | null = null;
  let done = false;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let fails = 0;
  const snapCbs = new Set<(s: Snap) => void>();

  const open = () => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const q = new URLSearchParams({ code: session.code, playerId: session.playerId, key: session.key });
    ws = new WebSocket(`${proto}://${location.host}/ws?${q}`);
    ws.onopen = () => {
      fails = 0;
      on.online(true);
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(String(e.data)) as ServerMessage;
      if (msg.t === 's') for (const cb of snapCbs) cb(msg);
      else if (msg.t === 'room') on.room(msg.view);
      else if (msg.t === 'closed') {
        done = true;
        on.closed(msg.reason);
      }
    };
    ws.onclose = () => {
      if (done) return;
      on.online(false);
      if (++fails > 20) {
        done = true;
        return on.closed('サーバにつながらなくなりました');
      }
      retry = setTimeout(open, 1000);
    };
  };
  open();

  return {
    send(msg) {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    },
    onSnap(cb) {
      snapCbs.add(cb);
      return () => snapCbs.delete(cb);
    },
    close() {
      done = true;
      if (retry) clearTimeout(retry);
      ws?.close();
    },
  };
}
