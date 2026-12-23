import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export const config = {
  port: Number(process.env.PORT ?? 8798),
  host: process.env.HOST ?? '0.0.0.0',
  dataDir: process.env.GAME_DATA_DIR ?? path.join(root, 'data'),
  clientDist: path.join(root, 'packages/client/dist'),
  ollamaUrl: process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434',
  // ほかのゲームと同じ Ollama を共有する。OLLAMA_MAX_LOADED_MODELS=1 なので、モデルや num_ctx を変えると向こうのモデルが読み込み直しになる
  llmModel: process.env.LLM_MODEL ?? 'gemma4:12b',
  llmContext: Number(process.env.LLM_CONTEXT ?? 8192),
  // Ollama の並列枠 (OLLAMA_NUM_PARALLEL=2) の片方はほかのゲームに残す
  llmConcurrency: Number(process.env.LLM_CONCURRENCY ?? 1),
  llmTimeoutMs: Number(process.env.LLM_TIMEOUT_MS ?? 60_000),
  // 対戦の長さ（秒）。ためすときに短くできる。決めなければ、遊び方ごとの長さ（5 分。首都陥落戦は 10 分）
  gameSeconds: process.env.GAME_SECONDS ? Number(process.env.GAME_SECONDS) : undefined,
  // ゲームラボ（../games-portal）。ポータルから起動したときは PORTAL_URL が渡される
  portalUrl: process.env.PORTAL_URL ?? 'http://127.0.0.1:8780',
};
