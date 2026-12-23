import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// 開発時は 5185 で画面を配信し、API と WebSocket はゲームサーバ (8798) に中継する。
export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5185,
    strictPort: true,
    proxy: {
      '/api': 'http://127.0.0.1:8798',
      '/ws': { target: 'ws://127.0.0.1:8798', ws: true },
    },
  },
});
