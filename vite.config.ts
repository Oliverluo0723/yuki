/// <reference types="vitest/config" />
import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  // 手機要 https 才讀得到姿態；host: true 讓同一個 Wi-Fi 的手機連得進來。
  // pnpm dev:http（--mode http）改用 http，只在這台電腦的 localhost 上看，沒有憑證警告。
  plugins: mode === 'http' ? [] : [basicSsl()],
  server: { host: true },
  // 每個版本是一頁：根目錄是目錄頁，作品和習作各自在自己的路徑下
  build: {
    rollupOptions: {
      // 路徑相對於專案根目錄（pnpm build 都在根目錄跑）
      input: Object.fromEntries(
        ['', 'window/', 'spike/', 'spike2/', 'spike3/', 'spike4/'].map((dir) => [
          dir.replace('/', '') || 'index',
          `${dir}index.html`,
        ]),
      ),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}));
