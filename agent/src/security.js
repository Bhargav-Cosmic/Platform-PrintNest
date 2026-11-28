import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawn } from 'child_process';
export const DEFAULT_CREDENTIAL_PATH = path.join(
  process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
  'PrintNest',
  'agent-token.dpapi'
);

/**
 * Execute a PowerShell command securely without a console window
 */
export function runPowerShell(command, input = '') {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(stderr.trim() || `PowerShell exited with code ${code}`));
    });
    child.stdin.end(input);
  });
}

/**
 * Store an agent token encrypted with Windows Data Protection API (DPAPI)
 * Bound to the current Windows user account
 */
export async function storeProtectedToken(token, targetPath = DEFAULT_CREDENTIAL_PATH) {
  if (typeof token !== 'string' || !token.trim()) {
    throw new Error('Token must be a non-empty string.');
  }

  // Windows DPAPI storage
  if (process.platform === 'win32') {
    const command = '$plain=[Console]::In.ReadToEnd(); $secure=ConvertTo-SecureString -String $plain -AsPlainText -Force; ConvertFrom-SecureString -SecureString $secure';
    const protectedToken = await runPowerShell(command, token.trim());
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, protectedToken, { encoding: 'utf8', mode: 0o600 });
    return true;
  }

  // Fallback for mock/test environments
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const obfuscated = Buffer.from(token.trim()).toString('base64');
  fs.writeFileSync(targetPath, `MOCK_DPAPI:${obfuscated}`, { encoding: 'utf8', mode: 0o600 });
  return true;
}

/**
 * Read and decrypt the agent token from Windows DPAPI
 */
export async function readProtectedToken(targetPath = DEFAULT_CREDENTIAL_PATH) {
  if (!fs.existsSync(targetPath)) return '';

  const raw = fs.readFileSync(targetPath, 'utf8').trim();
  if (!raw) return '';

  if (process.platform === 'win32' && !raw.startsWith('MOCK_DPAPI:')) {
    try {
      const command = '$encrypted=[Console]::In.ReadToEnd(); $secure=ConvertTo-SecureString -String $encrypted; $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure); try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }';
      return await runPowerShell(command, raw);
    } catch (err) {
      console.warn('[Security] Could not decrypt DPAPI token:', err.message);
      return '';
    }
  }

  if (raw.startsWith('MOCK_DPAPI:')) {
    return Buffer.from(raw.slice(11), 'base64').toString('utf8');
  }

  return raw;
}

/**
 * Remove stored credentials
 */
export function removeProtectedToken(targetPath = DEFAULT_CREDENTIAL_PATH) {
  if (fs.existsSync(targetPath)) {
    try {
      fs.unlinkSync(targetPath);
      return true;
    } catch (_) {
      return false;
    }
  }
  return true;
}

/**
 * Exchange a 6-digit one-time pairing code with the server
 */
export async function pairAgent(serverUrl, code, deviceName = os.hostname(), customFetch = fetch, protectToken = storeProtectedToken) {
  const cleanCode = String(code || '').trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    throw new Error('Pairing code must be exactly 6 digits.');
  }

  const cleanUrl = String(serverUrl || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/.+/i.test(cleanUrl)) {
    throw new Error('Server URL must start with http:// or https://.');
  }

  let response;
  try {
    response = await customFetch(`${cleanUrl}/api/agent/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: cleanCode,
        device_name: deviceName
      })
    });
  } catch (err) {
    throw new Error(`Could not reach PrintNest server at ${cleanUrl}: ${err.message}`);
  }

  let result = null;
  if (typeof response.text === 'function') {
    const rawText = await response.text();
    try {
      result = rawText ? JSON.parse(rawText) : null;
    } catch (_) {
      throw new Error(`Server at ${cleanUrl} returned unexpected response (HTTP ${response.status}). Check that the Server URL points to your running PrintNest backend.`);
    }
  } else if (typeof response.json === 'function') {
    result = await response.json();
  }

  if (!response.ok || !result?.success) {
    throw new Error(result?.message || `Pairing failed with HTTP ${response.status}.`);
  }

  const token = result.data?.agent_token;
  if (!token) {
    throw new Error('Server did not return a valid agent token.');
  }

  await protectToken(token);
  return {
    success: true,
    shop_name: result.data.shop_name,
    shop_id: result.data.shop_id,
    agent_token: token,
    server_url: cleanUrl
  };
}
