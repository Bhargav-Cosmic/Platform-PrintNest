import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const clientDir = path.dirname(fileURLToPath(import.meta.url));
const resolveApiTarget = () => {
  const configuredPort = Number(process.env.PRINTNEST_API_PORT);
  if (Number.isInteger(configuredPort) && configuredPort > 0 && configuredPort <= 65535) {
    return `http://127.0.0.1:${configuredPort}`;
  }
  try {
    const port = fs.readFileSync(path.resolve(clientDir, '../server/.port'), 'utf8').trim();
    if (/^\d+$/.test(port)) return `http://127.0.0.1:${port}`;
  } catch { /* Use the default local API port when no override is available. */ }
  return 'http://127.0.0.1:5000';
};

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        router: resolveApiTarget
      },
      '/uploads': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        router: resolveApiTarget
      },
      '/socket.io': {
        target: 'http://127.0.0.1:5000',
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
