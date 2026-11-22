import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const clientDir = path.dirname(fileURLToPath(import.meta.url));
const resolveApiTarget = () => {
  try {
    const port = fs.readFileSync(path.resolve(clientDir, '../server/.port'), 'utf8').trim();
    if (port) return `http://localhost:${port}`;
  } catch { /* The backend writes its selected port on startup. */ }
  return 'http://localhost:5000';
};

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
        router: resolveApiTarget
      },
      '/uploads': {
        target: 'http://localhost:5000',
        changeOrigin: true,
        router: resolveApiTarget
      },
      '/socket.io': {
        target: 'http://localhost:5000',
        ws: true,
        changeOrigin: true,
        router: resolveApiTarget,
        configure: (proxy) => {
          proxy.on('error', (err) => {
            if (['ECONNABORTED', 'ECONNRESET', 'EPIPE'].includes(err.code)) {
              return; // Ignore normal client connection aborts on reload or navigation
            }
            console.warn('[vite ws proxy error]', err.message);
          });
          proxy.on('proxyReqWs', (_proxyReq, _req, socket) => {
            socket.on('error', (err) => {
              if (['ECONNABORTED', 'ECONNRESET', 'EPIPE'].includes(err.code)) {
                return; // Ignore normal client connection aborts on reload or navigation
              }
              console.warn('[vite ws client socket error]', err.message);
            });
          });
        }
      }
    }
  }
});
