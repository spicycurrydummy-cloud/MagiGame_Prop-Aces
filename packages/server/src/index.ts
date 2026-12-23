import { buildApp } from './app.ts';
import { config } from './config.ts';

const { app } = buildApp({ logger: true });
// 取りこぼした例外で、遊んでいる途中でサーバが落ちないようにする
process.on('unhandledRejection', (err) => app.log.error({ err }, 'unhandled rejection'));

await app.listen({ port: config.port, host: config.host });

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    void app.close().finally(() => process.exit(0));
  });
}
