import fs from 'fs';
import path from 'path';
import https from 'https';
import http from 'http';
import crypto from 'crypto';
import { execFileSync, spawn } from 'child_process';

export const EMBEDDED_UPDATE_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAPoAAIuE6K/LjsU0y2aIs293owxcjeYvwJdliOtzopvk=
-----END PUBLIC KEY-----`;

export const MIN_UPDATE_DISK_BYTES = 110 * 1024 * 1024; // 110 MB (~80 MB setup + headroom)

export function cleanupOldUpdateArtifacts(agentHome, { keepBackupCount = 1 } = {}) {
  try {
    const stagingDir = path.join(agentHome, 'updates', 'staging');
    if (fs.existsSync(stagingDir)) {
      for (const entry of fs.readdirSync(stagingDir)) {
        try {
          fs.rmSync(path.join(stagingDir, entry), { recursive: true, force: true });
        } catch (_) {}
      }
    }
    const backupRoot = path.join(agentHome, 'updates', 'backup');
    if (fs.existsSync(backupRoot)) {
      const dirs = fs.readdirSync(backupRoot)
        .map((name) => {
          const full = path.join(backupRoot, name);
          try {
            const st = fs.statSync(full);
            return st.isDirectory() ? { name, full, mtimeMs: st.mtimeMs } : null;
          } catch (_) {
            return null;
          }
        })
        .filter(Boolean)
        .sort((a, b) => b.mtimeMs - a.mtimeMs);
      for (const stale of dirs.slice(Math.max(0, keepBackupCount))) {
        try {
          fs.rmSync(stale.full, { recursive: true, force: true });
        } catch (_) {}
      }
    }
  } catch (_) {}
}

export function resolveFreeDiskBytes(targetDir) {
  let statfsBytes = null;
  try {
    fs.mkdirSync(targetDir, { recursive: true });
    if (typeof fs.statfsSync === 'function') {
      const st = fs.statfsSync(targetDir);
      const blockSize = Number(st.bsize) || Number(st.frsize) || 0;
      const blocks = Math.max(Number(st.bavail || 0), Number(st.bfree || 0));
      if (blockSize > 0 && Number.isFinite(blocks) && blocks > 0) {
        statfsBytes = blocks * blockSize;
      }
    }
  } catch (_) {}

  if (process.platform === 'win32' && (statfsBytes === null || statfsBytes < MIN_UPDATE_DISK_BYTES)) {
    try {
      const resolved = path.resolve(targetDir).replace(/'/g, "''");
      const psScript = `$q = Split-Path -Qualifier '${resolved}'; if ($q) { [System.IO.DriveInfo]::new($q).AvailableFreeSpace }`;
      const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
        windowsHide: true,
        timeout: 4000,
        encoding: 'utf8'
      });
      const parsed = Number(String(out || '').trim());
      if (Number.isFinite(parsed) && parsed > 0) {
        return Math.max(statfsBytes || 0, parsed);
      }
    } catch (_) {}
  }

  return statfsBytes;
}

export function canonicalManifestPayload(manifest) {
  return JSON.stringify({
    algorithm: 'ed25519',
    download_url: String(manifest.download_url || ''),
    minimum_supported_version: String(manifest.minimum_supported_version || '1.0.0'),
    release_notes: String(manifest.release_notes || ''),
    sha256: String(manifest.sha256 || '').toLowerCase(),
    signed_at: String(manifest.signed_at || ''),
    size_bytes: Number(manifest.size_bytes || 0),
    version: String(manifest.version || '')
  });
}

export function compareSemver(a = '0.0.0', b = '0.0.0') {
  const parse = (v) => String(v || '0').replace(/^v/i, '').split('-')[0].split('.').map(n => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i += 1) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

export function verifyManifestSignature(manifest, publicKeyPem = EMBEDDED_UPDATE_PUBLIC_KEY_PEM) {
  if (!manifest || typeof manifest !== 'object') {
    return { valid: false, error: 'Update manifest is empty or malformed.' };
  }
  if (!manifest.version || !manifest.sha256 || !manifest.download_url || !manifest.signature) {
    return { valid: false, error: 'Update manifest is missing required fields (version, sha256, download_url, signature).' };
  }
  if (manifest.algorithm && String(manifest.algorithm).toLowerCase() !== 'ed25519') {
    return { valid: false, error: `Unsupported manifest signature algorithm "${manifest.algorithm}".` };
  }
  try {
    const payload = Buffer.from(canonicalManifestPayload(manifest), 'utf8');
    const sig = Buffer.from(String(manifest.signature), 'base64');
    const ok = crypto.verify(null, payload, publicKeyPem, sig);
    return ok ? { valid: true } : { valid: false, error: 'Update manifest digital signature verification failed (invalid or tampered signature).' };
  } catch (err) {
    return { valid: false, error: `Signature verification error: ${err.message}` };
  }
}

export function isAllowedUpdateUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  if (parsed.protocol === 'https:') return true;
  if (parsed.protocol === 'http:' && ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname)) return true;
  return false;
}

export function downloadUpdateInstaller(url, destPath, { expectedSizeBytes = 0, onProgress = () => {}, timeoutMs = 180000 } = {}) {
  if (!isAllowedUpdateUrl(url)) {
    return Promise.reject(new Error(`Refusing insecure non-HTTPS update download URL: ${url}`));
  }

  const runAttempt = (currentUrl, redirectsLeft = 4) => new Promise((resolve, reject) => {
    const client = currentUrl.startsWith('https://') ? https : http;
    const partPath = `${destPath}.part`;
    let settled = false;
    const fail = (err, resObj, streamObj) => {
      if (settled) return;
      settled = true;
      resObj?.destroy();
      streamObj?.destroy();
      try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch (_) {}
      reject(err);
    };

    const req = client.get(currentUrl, { headers: { 'User-Agent': 'PrintNest-Agent-Updater/1.1' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
        const nextUrl = new URL(res.headers.location, currentUrl).toString();
        res.resume();
        settled = true;
        return runAttempt(nextUrl, redirectsLeft - 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return fail(new Error(`Update package download returned HTTP ${res.statusCode}.`), res, null);
      }

      const total = Number(res.headers['content-length'] || expectedSizeBytes || 0);
      let received = 0;
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      const stream = fs.createWriteStream(partPath);
      res.on('data', (chunk) => {
        received += chunk.length;
        if (total > 0) {
          onProgress(Math.min(99, Math.round((received / total) * 100)), received, total);
        }
      });
      res.pipe(stream);
      stream.on('finish', () => {
        stream.close(() => {
          if (settled) return;
          settled = true;
          try {
            if (expectedSizeBytes && received !== expectedSizeBytes) {
              fs.unlinkSync(partPath);
              return reject(new Error(`Incomplete update download (${received} of ${expectedSizeBytes} bytes).`));
            }
            fs.renameSync(partPath, destPath);
            onProgress(100, received, total || received);
            resolve(destPath);
          } catch (err) {
            reject(err);
          }
        });
      });
      stream.on('error', (err) => fail(err, res, stream));
      res.on('error', (err) => fail(err, res, stream));
    });

    req.setTimeout(timeoutMs, () => req.destroy(new Error('Update package download timed out.')));
    req.on('error', (err) => fail(err, null, null));
  });

  return runAttempt(url);
}

export function verifyDownloadedPackageSha256(filePath, expectedSha256) {
  if (!fs.existsSync(filePath)) {
    throw new Error('Staged update package does not exist.');
  }
  const actual = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').toLowerCase();
  if (actual !== String(expectedSha256 || '').toLowerCase()) {
    throw new Error(`Update package checksum mismatch (expected ${expectedSha256}, got ${actual}). Refusing execution.`);
  }
  return actual;
}

export function createBackupSnapshot(agentHome, prevVersion) {
  cleanupOldUpdateArtifacts(agentHome, { keepBackupCount: 0 });
  const backupDir = path.join(agentHome, 'updates', 'backup', String(prevVersion || 'previous').replace(/[^a-zA-Z0-9._-]/g, '_'));
  fs.rmSync(backupDir, { recursive: true, force: true });
  fs.mkdirSync(backupDir, { recursive: true });

  const entriesToPreserve = ['PrintNestRuntime.exe', 'PrintNestAgent.mjs', 'config.json', 'LaunchPrintNest.vbs', 'Node-LICENSE.txt', 'THIRD-PARTY-NOTICES.txt', 'bin', 'tools'];
  for (const name of entriesToPreserve) {
    const src = path.join(agentHome, name);
    const dst = path.join(backupDir, name);
    if (!fs.existsSync(src)) continue;
    fs.cpSync(src, dst, { recursive: true, force: true });
  }
  return backupDir;
}

export function restoreBackupSnapshot(agentHome, backupDir) {
  if (!backupDir || !fs.existsSync(backupDir)) {
    throw new Error(`Backup directory missing for rollback: ${backupDir}`);
  }
  for (const entry of fs.readdirSync(backupDir)) {
    const src = path.join(backupDir, entry);
    const dst = path.join(agentHome, entry);
    fs.cpSync(src, dst, { recursive: true, force: true });
  }
  return true;
}

export function writeUpdateRunnerScript({ scriptPath, installerPath, agentHome, targetVersion, prevVersion, backupDir, statePath, logPath, uiPort = 4820 }) {
  const esc = (s) => String(s).replace(/'/g, "''");
  const script = `$ErrorActionPreference = 'Stop'
$InstallerPath = '${esc(installerPath)}'
$AgentHome = '${esc(agentHome)}'
$TargetVersion = '${esc(targetVersion)}'
$PrevVersion = '${esc(prevVersion)}'
$BackupDir = '${esc(backupDir)}'
$StatePath = '${esc(statePath)}'
$LogPath = '${esc(logPath)}'
$UiPort = ${Number(uiPort) || 4820}

function Write-UpdateLog($msg) {
  $dir = Split-Path -Parent $LogPath
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  Add-Content -LiteralPath $LogPath -Value ("[" + (Get-Date -Format 'o') + "] " + $msg)
}

function Save-UpdateState($status, $err) {
  $stateDir = Split-Path -Parent $StatePath
  if (-not (Test-Path -LiteralPath $stateDir)) { New-Item -ItemType Directory -Path $stateDir -Force | Out-Null }
  $obj = @{
    installed_version = if ($status -eq 'completed') { $TargetVersion } else { $PrevVersion }
    target_version = $TargetVersion
    status = $status
    error = $err
    updated_at = (Get-Date -Format 'o')
    last_successful_update = if ($status -eq 'completed') { (Get-Date -Format 'o') } else { $null }
  }
  [IO.File]::WriteAllText($StatePath, ($obj | ConvertTo-Json -Depth 4))
}

function Restore-Rollback($reason) {
  Write-UpdateLog ("ROLLBACK triggered: " + $reason)
  Stop-Process -Name 'PrintNestRuntime' -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 800
  if (Test-Path -LiteralPath $BackupDir) {
    Copy-Item -Path (Join-Path $BackupDir '*') -Destination $AgentHome -Recurse -Force
  }
  Save-UpdateState 'rolled_back' $reason
  $wscript = Join-Path $env:WINDIR 'System32\\wscript.exe'
  $launcher = Join-Path $AgentHome 'LaunchPrintNest.vbs'
  if (Test-Path -LiteralPath $launcher) {
    Start-Process -FilePath $wscript -ArgumentList @("\`"$launcher\`"", 'background') -WindowStyle Hidden
  }
  exit 1
}

  Write-UpdateLog ("Starting silent update $PrevVersion -> $TargetVersion")
  $ErrorActionPreference = 'Continue'
  Start-Sleep -Seconds 2
  foreach ($procName in @('PrintNestRuntime', 'PrintNestPrinter', 'SumatraPDF')) {
    Stop-Process -Name $procName -Force -ErrorAction SilentlyContinue
  }
  Start-Sleep -Seconds 1
  $ErrorActionPreference = 'Stop'

try {
  $installerArgs = ('/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /CLOSEAPPLICATIONS /FORCECLOSEAPPLICATIONS /DIR="' + $AgentHome + '"')
  $proc = Start-Process -FilePath $InstallerPath -ArgumentList $installerArgs -Wait -PassThru
  if ($proc.ExitCode -ne 0) {
    Restore-Rollback ("Installer exited with code " + $proc.ExitCode)
  }

  $runtime = Join-Path $AgentHome 'PrintNestRuntime.exe'
  $entry = Join-Path $AgentHome 'PrintNestAgent.mjs'
  if (-not (Test-Path -LiteralPath $runtime) -or -not (Test-Path -LiteralPath $entry)) {
    Restore-Rollback 'New runtime or entry file missing after installation.'
  }

  $sumatraExe = Join-Path $AgentHome 'tools\\SumatraPDF\\SumatraPDF.exe'
  if (-not (Test-Path -LiteralPath $sumatraExe)) {
    Restore-Rollback 'Bundled SumatraPDF.exe missing after installation.'
  }

  $env:PRINTNEST_AGENT_HOME = $AgentHome
  $prevPref = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  & $runtime $entry '--migrate-config' $sumatraExe 2>&1 | Out-Null
  $migrateCode = $LASTEXITCODE
  $selfTest = (& $runtime $entry '--self-test' 2>&1 | Out-String).Trim()
  $selfTestCode = $LASTEXITCODE
  $ErrorActionPreference = $prevPref

  if ($migrateCode -ne 0) {
    Write-UpdateLog ("Warning: migrate-config returned exit code $migrateCode")
  }
  if ($selfTestCode -ne 0 -or $selfTest -notmatch 'startup check passed') {
    Restore-Rollback ("Self-test failed after upgrade: " + $selfTest)
  }

  # Persist completed state BEFORE launching restarted agent so the new process immediately boots as up_to_date.
  Save-UpdateState 'completed' $null

  Start-Process -FilePath $runtime -ArgumentList @("\`"$entry\`"", '--daemon') -WorkingDirectory $AgentHome -WindowStyle Hidden | Out-Null

  $deadline = (Get-Date).AddSeconds(30)
  $healthy = $false
  $cfgPath = Join-Path $AgentHome 'config.json'
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 700
    try {
      $procAlive = [bool](Get-Process -Name 'PrintNestRuntime' -ErrorAction SilentlyContinue)
      $cfgRaw = if (Test-Path -LiteralPath $cfgPath) { Get-Content -LiteralPath $cfgPath -Raw | ConvertFrom-Json } else { $null }
      if ($procAlive -and $cfgRaw -and $cfgRaw.version -eq $TargetVersion) {
        $healthy = $true
        break
      }
    } catch {}
  }
  if (-not $healthy) {
    Restore-Rollback ("Updated agent v$TargetVersion failed startup health check.")
  }

  try { if (Test-Path -LiteralPath $InstallerPath) { Remove-Item -LiteralPath $InstallerPath -Force -ErrorAction SilentlyContinue } } catch {}
  Write-UpdateLog ("Update to v$TargetVersion completed and verified successfully.")
  exit 0
} catch {
  Restore-Rollback $_.Exception.Message
}
`;
  fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
  fs.writeFileSync(scriptPath, script, 'utf8');
  return scriptPath;
}

export class AgentUpdater {
  constructor({
    agentHome,
    currentVersion,
    serverUrl,
    uiPort = 4820,
    isBusy = () => false,
    onStatusChange = () => {},
    onBeforeExitForUpdate = () => {},
    logger = console,
    publicKeyPem = EMBEDDED_UPDATE_PUBLIC_KEY_PEM
  }) {
    this.agentHome = agentHome;
    this.currentVersion = currentVersion;
    this.serverUrl = serverUrl;
    this.uiPort = uiPort;
    this.isBusy = isBusy;
    this.onStatusChange = onStatusChange;
    this.onBeforeExitForUpdate = onBeforeExitForUpdate;
    this.logger = logger;
    this.publicKeyPem = publicKeyPem;
    this.statePath = path.join(agentHome, 'updates', 'update-state.json');
    this.logPath = path.join(agentHome, 'logs', 'updater.log');
    cleanupOldUpdateArtifacts(agentHome, { keepBackupCount: 1 });
    this.state = this.loadState();
    this.latestManifest = null;
    this.updating = false;
  }

  loadState() {
    const base = {
      installed_version: this.currentVersion,
      latest_version: null,
      status: 'up_to_date',
      progress: 0,
      last_checked_at: null,
      last_successful_update: null,
      error: null,
      history: []
    };
    try {
      if (fs.existsSync(this.statePath)) {
        const persisted = JSON.parse(fs.readFileSync(this.statePath, 'utf8'));
        const targetVer = persisted.target_version || persisted.latest_version;
        const alreadyUpdated = Boolean(
          targetVer && compareSemver(this.currentVersion, targetVer) >= 0
        ) || (persisted.installed_version && compareSemver(this.currentVersion, persisted.installed_version) > 0);
        if (alreadyUpdated || (persisted.installed_version === this.currentVersion && persisted.status === 'installing')) {
          const normalized = {
            ...base,
            ...persisted,
            installed_version: this.currentVersion,
            latest_version: targetVer && compareSemver(targetVer, this.currentVersion) > 0 ? targetVer : this.currentVersion,
            status: 'up_to_date',
            progress: 100,
            error: null
          };
          try {
            fs.writeFileSync(this.statePath, JSON.stringify(normalized, null, 2), 'utf8');
          } catch (_) {}
          return normalized;
        }
        return {
          ...base,
          ...persisted,
          installed_version: this.currentVersion
        };
      }
    } catch (_) {}
    return base;
  }

  saveState(patch = {}) {
    this.state = { ...this.state, ...patch };
    try {
      fs.mkdirSync(path.dirname(this.statePath), { recursive: true });
      fs.writeFileSync(this.statePath, JSON.stringify(this.state, null, 2), 'utf8');
    } catch (_) {}
    this.onStatusChange(this.state);
    return this.state;
  }

  appendLog(message) {
    try {
      fs.mkdirSync(path.dirname(this.logPath), { recursive: true });
      fs.appendFileSync(this.logPath, `[${new Date().toISOString()}] ${message}\n`, 'utf8');
    } catch (_) {}
  }

  async checkForUpdates({ customFetch = fetch } = {}) {
    if (!this.serverUrl) return this.state;
    const manifestUrl = `${this.serverUrl.replace(/\/+$/, '')}/api/agent/update-manifest`;
    try {
      if (!isAllowedUpdateUrl(manifestUrl)) {
        throw new Error('Update checks require HTTPS for remote servers.');
      }
      const res = await customFetch(manifestUrl, { cache: 'no-store' });
      if (res.status === 404) {
        return this.saveState({ last_checked_at: new Date().toISOString(), status: 'up_to_date', error: null });
      }
      if (!res.ok) {
        throw new Error(`Manifest endpoint returned HTTP ${res.status}`);
      }
      const json = await res.json();
      const manifest = json?.data || json;
      const sigCheck = verifyManifestSignature(manifest, this.publicKeyPem);
      if (!sigCheck.valid) {
        this.appendLog(`Rejected invalid update manifest: ${sigCheck.error}`);
        return this.saveState({ last_checked_at: new Date().toISOString(), status: 'failed', error: sigCheck.error });
      }

      this.latestManifest = manifest;
      if (manifest.minimum_supported_version && compareSemver(this.currentVersion, manifest.minimum_supported_version) < 0) {
        this.appendLog(`Current version ${this.currentVersion} is below minimum_supported_version ${manifest.minimum_supported_version}`);
      }

      const newer = compareSemver(manifest.version, this.currentVersion) > 0;
      const nextStatus = newer ? 'update_available' : 'up_to_date';
      this.appendLog(`Update check: current=${this.currentVersion}, latest=${manifest.version}, status=${nextStatus}`);
      return this.saveState({
        last_checked_at: new Date().toISOString(),
        latest_version: manifest.version,
        release_notes: manifest.release_notes || '',
        status: nextStatus,
        error: null
      });
    } catch (err) {
      this.appendLog(`Update check failed: ${err.message}`);
      const hasKnownUpdate = Boolean(this.latestManifest && compareSemver(this.latestManifest.version, this.currentVersion) > 0);
      return this.saveState({
        last_checked_at: new Date().toISOString(),
        status: hasKnownUpdate ? 'update_available' : 'up_to_date',
        check_error: err.message
      });
    }
  }

  async downloadAndApplyUpdate({ customFetch = fetch, downloadFn = downloadUpdateInstaller, spawnRunner = true, force = false } = {}) {
    if (this.updating) return this.state;
    this.updating = true;
    try {
      const checked = await this.checkForUpdates({ customFetch });
      if (!this.latestManifest) {
        return checked;
      }
      if (compareSemver(this.latestManifest.version, this.currentVersion) <= 0) {
        return this.saveState({ status: 'up_to_date', installed_version: this.currentVersion, latest_version: this.latestManifest.version, progress: 100, error: null });
      }

      const manifest = this.latestManifest;
      if (!force && this.state.last_attempt_version === manifest.version && this.state.last_attempt_at) {
        const elapsedMs = Date.now() - Date.parse(this.state.last_attempt_at);
        if (Number.isFinite(elapsedMs) && elapsedMs >= 0 && elapsedMs < (30 * 60 * 1000)) {
          this.appendLog(`Skipping duplicate auto-update attempt for v${manifest.version} during cooldown window.`);
          return this.state;
        }
      }
      const stagingDir = path.join(this.agentHome, 'updates', 'staging');
      cleanupOldUpdateArtifacts(this.agentHome, { keepBackupCount: 1 });
      const requiredBytes = Math.max(
        Number(manifest.size_bytes || 0) > 0 ? Number(manifest.size_bytes) + (32 * 1024 * 1024) : MIN_UPDATE_DISK_BYTES,
        MIN_UPDATE_DISK_BYTES
      );
      const freeBytes = resolveFreeDiskBytes(this.agentHome);
      if (freeBytes !== null && freeBytes > 0 && freeBytes < requiredBytes) {
        const freeMb = Math.round(freeBytes / (1024 * 1024));
        const reqMb = Math.round(requiredBytes / (1024 * 1024));
        throw new Error(`Insufficient disk space for agent update (${freeMb} MB free, ${reqMb} MB required).`);
      }

      const resolvedUrl = manifest.download_url.startsWith('http')
        ? manifest.download_url
        : `${this.serverUrl.replace(/\/+$/, '')}${manifest.download_url}`;
      const stagedExe = path.join(stagingDir, `PrintNestAgent-${manifest.version}-x64-Setup.exe`);

      this.saveState({ status: 'downloading', progress: 0, error: null });
      let lastProgressEmit = 0;
      await downloadFn(resolvedUrl, stagedExe, {
        expectedSizeBytes: manifest.size_bytes,
        onProgress: (pct) => {
          const rounded = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
          if (rounded === 0 || rounded === 100 || (rounded - lastProgressEmit) >= 10) {
            lastProgressEmit = rounded;
            this.saveState({ status: 'downloading', progress: rounded });
          }
        }
      });

      this.saveState({ status: 'verifying', progress: 100 });
      verifyDownloadedPackageSha256(stagedExe, manifest.sha256);

      // Wait safely until no print job is actively executing
      if (this.isBusy()) {
        this.saveState({ status: 'waiting_for_idle_queue', progress: 100 });
        while (this.isBusy()) {
          await new Promise(r => setTimeout(r, 1000));
        }
      }

      const backupDir = createBackupSnapshot(this.agentHome, this.currentVersion);
      const scriptPath = writeUpdateRunnerScript({
        scriptPath: path.join(this.agentHome, 'updates', 'apply-update.ps1'),
        installerPath: stagedExe,
        agentHome: this.agentHome,
        targetVersion: manifest.version,
        prevVersion: this.currentVersion,
        backupDir,
        statePath: this.statePath,
        logPath: this.logPath,
        uiPort: this.uiPort
      });

      this.saveState({
        status: 'installing',
        target_version: manifest.version,
        last_attempt_version: manifest.version,
        last_attempt_at: new Date().toISOString(),
        progress: 100,
        error: null,
        history: [...(this.state.history || []).slice(-9), {
          from: this.currentVersion,
          to: manifest.version,
          started_at: new Date().toISOString()
        }]
      });
      this.appendLog(`Prepared verified staged installer ${stagedExe}; launching silent upgrade runner.`);

      if (spawnRunner && process.platform === 'win32') {
        const powershellExe = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
        const child = spawn(powershellExe, [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy', 'Bypass',
          '-WindowStyle', 'Hidden',
          '-File', scriptPath
        ], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true
        });
        child.unref();
        await new Promise(r => setTimeout(r, 1200));
        await this.onBeforeExitForUpdate(manifest.version);
      }

      return this.state;
    } catch (err) {
      this.appendLog(`Update failed: ${err.message}`);
      return this.saveState({ status: 'failed', error: err.message });
    } finally {
      this.updating = false;
    }
  }
}
