import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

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

export function signManifest(manifest, privateKeyPem) {
  const payload = canonicalManifestPayload({ ...manifest, algorithm: 'ed25519' });
  const signature = crypto.sign(null, Buffer.from(payload, 'utf8'), privateKeyPem).toString('base64');
  return {
    version: manifest.version,
    download_url: manifest.download_url,
    sha256: String(manifest.sha256).toLowerCase(),
    size_bytes: Number(manifest.size_bytes),
    release_notes: manifest.release_notes || '',
    minimum_supported_version: manifest.minimum_supported_version || '1.0.0',
    signed_at: manifest.signed_at,
    algorithm: 'ed25519',
    signature
  };
}

// CLI usage: node Sign-UpdateManifest.mjs <installerPath> <version> <outManifestPath> [releaseNotes]
if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, '/')}`).href) {
  const [, , installerPath, version, outManifestPath, releaseNotes = ''] = process.argv;
  if (!installerPath || !version || !outManifestPath) {
    console.error('Usage: node Sign-UpdateManifest.mjs <installerPath> <version> <outManifestPath> [releaseNotes]');
    process.exit(1);
  }
  const keyPath = process.env.PRINTNEST_UPDATE_SIGNING_KEY_PATH
    || path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '.update-signing-key.pem');
  const privateKeyPem = process.env.PRINTNEST_UPDATE_SIGNING_KEY || fs.readFileSync(keyPath, 'utf8');
  const bytes = fs.readFileSync(installerPath);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex').toLowerCase();
  const manifest = signManifest({
    version,
    download_url: '/api/agent/download',
    sha256,
    size_bytes: bytes.length,
    release_notes: releaseNotes || `PrintNest Agent v${version}: bundled SumatraPDF 3.6.1 auto-provisioning, 404 retry grant recovery, honest diagnostics, and signed auto-updater.`,
    minimum_supported_version: '1.0.0',
    signed_at: new Date().toISOString()
  }, privateKeyPem);
  fs.mkdirSync(path.dirname(outManifestPath), { recursive: true });
  fs.writeFileSync(outManifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`Signed manifest v${version} written to ${outManifestPath} (sha256=${sha256})`);
}
