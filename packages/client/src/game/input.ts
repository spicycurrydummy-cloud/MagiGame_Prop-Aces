// キーボードとゲームパッドの操作を読む。
//
// ・左右は押しているあいだ曲がる。すばやく 2 回で、きりもみ回避
// ・上下は 1 回で 1 だん上げ下げ。すばやく 2 回で、インメルマンターン / スプリット S
//   下 → 上（または上 → 下）とすばやく押すと、宙返り
//   （1 回めで上げ下げが始まるが、サーバが特殊操作に切りかえる）
import type { Action, Input } from '@prop-aces/shared';

const DOUBLE_MS = 280;

const LEFT = ['KeyA', 'ArrowLeft'];
const RIGHT = ['KeyD', 'ArrowRight'];
const UP = ['KeyW', 'ArrowUp'];
const DOWN = ['KeyS', 'ArrowDown'];
// Ctrl は使わない（Ctrl + W でタブが閉じてしまうので）
const ACCEL = ['ShiftLeft', 'ShiftRight', 'KeyE'];
const DECEL = ['KeyQ', 'KeyZ'];
const FIRE = ['Space'];
const MISSILE = ['KeyJ', 'KeyF'];
const BOMB = ['KeyK', 'KeyG'];
const SPECIAL = ['KeyL', 'KeyH'];

export interface Controls {
  /** いま押されているもの */
  read(): Input;
  stop(): void;
}

export function startControls(onAction: (a: Action) => void): Controls {
  const keys = new Set<string>();
  const lastTap: Record<string, number> = {};
  let lastV = { dir: '', at: -1e9 };
  const has = (codes: string[]) => codes.some((c) => keys.has(c));

  /** 1 回めなら false、すばやい 2 回めなら true */
  const tap = (name: string): boolean => {
    const now = performance.now();
    const double = now - (lastTap[name] ?? -1e9) < DOUBLE_MS;
    lastTap[name] = double ? -1e9 : now;
    return double;
  };

  const press = (group: 'left' | 'right' | 'up' | 'down' | 'missile' | 'bomb' | 'special') => {
    if (group === 'left') tap('left') && onAction('evL');
    else if (group === 'right') tap('right') && onAction('evR');
    else if (group === 'up' || group === 'down') {
      // 同じほうを 2 回 → インメルマンターン / スプリット S。下 → 上（上 → 下）とすばやく → 宙返り
      const now = performance.now();
      const quick = now - lastV.at < DOUBLE_MS;
      const same = lastV.dir === group;
      lastV = quick ? { dir: '', at: -1e9 } : { dir: group, at: now };
      if (!quick) onAction(group);
      else if (same) onAction(group === 'up' ? 'immel' : 'split');
      else onAction('loop');
    }
    else onAction(group);
  };

  const down = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (e.repeat || keys.has(e.code)) return;
    keys.add(e.code);
    if (LEFT.includes(e.code)) press('left');
    else if (RIGHT.includes(e.code)) press('right');
    else if (UP.includes(e.code)) press('up');
    else if (DOWN.includes(e.code)) press('down');
    else if (MISSILE.includes(e.code)) press('missile');
    else if (BOMB.includes(e.code)) press('bomb');
    else if (SPECIAL.includes(e.code)) press('special');
  };
  const up = (e: KeyboardEvent) => keys.delete(e.code);
  const blur = () => keys.clear();
  addEventListener('keydown', down);
  addEventListener('keyup', up);
  addEventListener('blur', blur);

  // ゲームパッド: 押した・はなしたを、前のコマとくらべて見つける
  const padWas: Record<string, boolean> = {};
  const edge = (name: string, now: boolean): boolean => {
    const was = padWas[name] ?? false;
    padWas[name] = now;
    return now && !was;
  };

  return {
    read() {
      let turn = (has(RIGHT) ? 1 : 0) - (has(LEFT) ? 1 : 0);
      let thr = (has(ACCEL) ? 1 : 0) - (has(DECEL) ? 1 : 0);
      let fire = has(FIRE);
      const pad = navigator.getGamepads?.().find((g) => g && g.connected);
      if (pad) {
        const b = (i: number) => pad.buttons[i]?.pressed ?? false;
        const sx = pad.axes[0] ?? 0;
        const sy = pad.axes[1] ?? 0;
        if (Math.abs(sx) > 0.25) turn = sx;
        if (b(14)) turn = -1;
        if (b(15)) turn = 1;
        if (edge('up', sy < -0.6 || b(12))) onAction('up');
        if (edge('down', sy > 0.6 || b(13))) onAction('down');
        if (edge('lb', b(4))) onAction('evL');
        if (edge('rb', b(5))) onAction('evR');
        if (edge('y', b(3))) onAction('immel');
        if (edge('a', b(0))) onAction('split');
        if (edge('b', b(1))) onAction('missile');
        if (edge('rs', b(11))) onAction('bomb');
        if (edge('ls', b(10))) onAction('loop');
        if (edge('back', b(8))) onAction('special');
        if (b(7)) thr = 1;
        if (b(6)) thr = -1;
        if (b(2)) fire = true;
      }
      return { turn, thr, fire };
    },
    stop() {
      removeEventListener('keydown', down);
      removeEventListener('keyup', up);
      removeEventListener('blur', blur);
    },
  };
}
