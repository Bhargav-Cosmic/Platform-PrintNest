import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, '..');
const serverDir = path.join(rootDir, 'server');
const clientDir = path.join(rootDir, 'client');

function configuredPort(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 && value <= 65535 ? value : fallback;
}

function serverPortFromEnvFile() {
  try {
    const contents = fs.readFileSync(path.join(serverDir, '.env'), 'utf8');
    const value = contents.match(/^\s*PORT\s*=\s*['"]?(\d+)['"]?\s*$/m)?.[1];
    return Number(value) || 5000;
  } catch {
    return 5000;
  }
}

function isPortOpen(port) {
  return new Promise(resolve => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    const finish = result => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(800, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

function waitForServer(port, child, timeoutMs = 90000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error(`API did not start listening on 127.0.0.1:${port} within ${timeoutMs / 1000}s.`));
    }, timeoutMs);

    const onExit = (code, signal) => {
      cleanup();
      reject(new Error(`API process exited before becoming ready (code ${code}, signal ${signal || 'none'}).`));
    };
    const onError = error => {
      cleanup();
      reject(new Error(`Could not launch the API process: ${error.message}`));
    };

    const cleanup = () => {
      clearTimeout(timeout);
      child.off('exit', onExit);
      child.off('error', onError);
    };

    child.once('exit', onExit);
    child.once('error', onError);
    const poll = async () => {
      if (await isPortOpen(port)) {
        cleanup();
        resolve();
        return;
      }
      if (child.exitCode !== null) return;
      setTimeout(poll, 250);
    };
    void poll();
  });
}

const apiPort = configuredPort('PRINTNEST_API_PORT', configuredPort('PORT', serverPortFromEnvFile()));
const vitePort = configuredPort('VITE_PORT', 5173);
const localDatabaseMode = String(process.env.PRINTNEST_DEV_DATABASE_MODE || 'local').toLowerCase();
const localStorageMode = String(process.env.PRINTNEST_DEV_STORAGE_MODE || 'local').toLowerCase();
const children = [];
let stopping = false;

function stopChildren() {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null && !child.killed) child.kill();
  }
}

process.once('SIGINT', stopChildren);
process.once('SIGTERM', stopChildren);

try {
  if (await isPortOpen(apiPort)) {
    console.log(`[dev] Reusing API already listening on 127.0.0.1:${apiPort}.`);
  } else {
    const api = spawn(process.execPath, ['--watch', 'server.js'], {
      cwd: serverDir,
      env: {
        ...process.env,
        DATABASE_MODE: localDatabaseMode,
        STORAGE_MODE: localStorageMode,
        PORT: String(apiPort)
      },
      stdio: 'inherit'
    });
    children.push(api);
    api.once('error', error => console.error(`[dev] Could not start API: ${error.message}`));
    await waitForServer(apiPort, api);
    console.log(`[dev] API is ready on http://127.0.0.1:${apiPort}.`);
  }

  const viteEntry = path.join(clientDir, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!fs.existsSync(viteEntry)) {
    throw new Error('Vite is not installed. Run npm install in the client directory.');
  }
  const vite = spawn(process.execPath, [viteEntry, '--host', '127.0.0.1', '--port', String(vitePort), '--strictPort'], {
    cwd: clientDir,
    env: { ...process.env, PRINTNEST_API_PORT: String(apiPort) },
    stdio: 'inherit'
  });
  children.push(vite);
  vite.once('error', error => {
    console.error(`[dev] Could not start Vite: ${error.message}`);
    process.exitCode = 1;
    stopChildren();
  });
  vite.once('exit', (code, signal) => {
    if (!stopping) {
      process.exitCode = code || (signal ? 1 : 0);
      stopChildren();
    }
  });

  const apiChild = children.find(child => child !== vite);
  apiChild?.once('exit', (code, signal) => {
    if (!stopping) {
      console.error(`[dev] API stopped (code ${code}, signal ${signal || 'none'}).`);
      process.exitCode = code || 1;
      stopChildren();
    }
  });
} catch (error) {
  console.error(`[dev] ${error.message}`);
  process.exitCode = 1;
  stopChildren();
}
