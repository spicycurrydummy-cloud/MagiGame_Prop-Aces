// サーバと画面の両方で使う型と、ゲームの決まり（動きの計算など、どちらでも同じ答えになるべきもの）を置く。
export * from './map.ts';
export * from './loadout.ts';
export * from './sim.ts';
export * from './cpu.ts';
export * from './protocol.ts';

/** GET /api/health */
export interface Health {
  /** ローカル LLM（Ollama）に届くか */
  llm: boolean;
  model: string;
}

/** GET /api/portal/me — ゲームラボ（ポータル）で入っている人 */
export interface PortalMe {
  kind: 'user' | 'guest' | 'none';
  name?: string;
}
