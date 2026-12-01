import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { randomBytes, createHash } from 'crypto';
import { PDFDocument } from 'pdf-lib';
import { store } from '../data/store.js';
import { consumePairingCode, consumeVisualPairingCode } from '../services/agentPairing.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { orderRepository } from '../repositories/index.js';
import { createAgentJobPayload } from '../services/fileAccess.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function readAgentPackageVersion() {
  try {
    const pkgPath = path.join(__dirname, '../../agent/package.json');
    if (fs.existsSync(pkgPath)) {
      return JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version || '1.1.0';
    }
  } catch (_) {}
  return '1.1.0';
}

export function resolveInstallerPath() {
  const pkgVersion = readAgentPackageVersion();
  const candidates = [
    path.join(__dirname, '../../agent/release', `PrintNestAgent-${pkgVersion}-x64-Setup.exe`),
    path.join(__dirname, '../public/downloads/PrintNest-Agent-Setup.exe'),
    path.join(__dirname, '../../agent/release/PrintNestAgent-1.0.0-x64-Setup.exe')
  ];
  return candidates.find(candidate => fs.existsSync(candidate)) || null;
}

export function readSignedUpdateManifest() {
  const candidates = [
    path.join(__dirname, '../../agent/release/update-manifest.json'),
    path.join(__dirname, '../public/downloads/update-manifest.json')
  ];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      if (parsed && parsed.version && parsed.sha256 && parsed.signature) {
        return parsed;
      }
    } catch (_) {}
  }
  return null;
}

export function resolveRemoteInstallerUrl(manifest = readSignedUpdateManifest()) {
  const configured = (process.env.AGENT_INSTALLER_URL || '').trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  const manifestUrl = typeof manifest?.asset_url === 'string' ? manifest.asset_url.trim() : '';
  if (manifestUrl && /^https?:\/\//i.test(manifestUrl)) {
    return manifestUrl;
  }
  return null;
}

const router = express.Router();

/**
 * Installer Binary Info & Metadata
 * GET /api/agent/installer-info
 */
router.get('/installer-info', (req, res) => {
  const targetPath = resolveInstallerPath();
  const manifest = readSignedUpdateManifest();
  const remoteUrl = resolveRemoteInstallerUrl(manifest);
  if (!targetPath && !remoteUrl) {
    return res.status(404).json({ success: false, message: 'Installer executable not found.' });
  }
  try {
    if (targetPath) {
      const stat = fs.statSync(targetPath);
      const version = manifest?.version || readAgentPackageVersion();
      return res.json({
        success: true,
        data: {
          filename: path.basename(targetPath),
          size_bytes: stat.size,
          size_formatted: `${(stat.size / (1024 * 1024)).toFixed(2)} MB`,
          download_url: '/api/agent/download',
          version,
          sha256: manifest?.sha256 || null
        }
      });
    }
    const version = manifest?.version || readAgentPackageVersion();
    const sizeBytes = Number(manifest?.size_bytes || 0);
    let filename = `PrintNestAgent-${version}-x64-Setup.exe`;
    try {
      filename = path.basename(new URL(remoteUrl).pathname) || filename;
    } catch (_) {}
    return res.json({
      success: true,
      data: {
        filename,
        size_bytes: sizeBytes,
        size_formatted: sizeBytes > 0 ? `${(sizeBytes / (1024 * 1024)).toFixed(2)} MB` : '—',
        download_url: '/api/agent/download',
        version,
        sha256: manifest?.sha256 || null
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Could not read installer metadata.' });
  }
});

/**
 * Signed Agent Update Manifest
 * GET /api/agent/update-manifest
 */
router.get('/update-manifest', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  const manifest = readSignedUpdateManifest();
  if (!manifest) {
    return res.status(404).json({ success: false, message: 'No signed update manifest is published.' });
  }
  const installerPath = resolveInstallerPath();
  const remoteUrl = resolveRemoteInstallerUrl(manifest);
  if (!installerPath && !remoteUrl) {
    return res.status(404).json({ success: false, message: 'Release installer package is unavailable.' });
  }
  return res.json({
    success: true,
    data: manifest
  });
});

/**
 * Download Windows Installer (.exe) for PrintNest Universal Agent
 * GET /api/agent/download
 */
router.get('/download', (req, res) => {
  const targetPath = resolveInstallerPath();
  if (targetPath) {
    res.setHeader('Cache-Control', 'no-cache');
    return res.download(targetPath, path.basename(targetPath), (err) => {
      if (err && !res.headersSent) {
        console.error('[Agent Download Error]', err);
        return res.status(500).json({ success: false, message: 'Failed to download installer binary.' });
      }
    });
  }
  const remoteUrl = resolveRemoteInstallerUrl();
  if (remoteUrl) {
    res.setHeader('Cache-Control', 'no-cache');
    return res.redirect(302, remoteUrl);
  }
  return res.status(404).json({ success: false, message: 'Installer executable not found.' });
});

router.head('/download', (req, res) => {
  const targetPath = resolveInstallerPath();
  if (targetPath) {
    const stat = fs.statSync(targetPath);
    res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
    res.setHeader('Content-Disposition', `attachment; filename="${path.basename(targetPath)}"`);
    res.setHeader('Content-Length', stat.size);
    res.setHeader('Cache-Control', 'no-cache');
    return res.status(200).end();
  }
  const manifest = readSignedUpdateManifest();
  const remoteUrl = resolveRemoteInstallerUrl(manifest);
  if (remoteUrl) {
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Location', remoteUrl);
    return res.status(302).end();
  }
  return res.status(404).end();
});

router.get('/download/installer', (req, res) => res.redirect('/api/agent/download'));

/**
 * Download standalone Windows Desktop UI Agent (.exe) for Method B
 * GET /api/agent/visual/download
 */
router.get('/visual/download', (req, res) => {
  const exePath = path.join(__dirname, '../public/downloads/PrintNest-MethodB-Agent.exe');
  if (!fs.existsSync(exePath)) {
    return res.status(404).json({ success: false, message: 'Method B Windows executable is not published yet.' });
  }
  res.setHeader('Cache-Control', 'no-cache');
  return res.download(exePath, 'PrintNest-MethodB-Agent.exe', (err) => {
    if (err && !res.headersSent) {
      return res.status(500).json({ success: false, message: 'Failed to download Method B agent.' });
    }
  });
});

router.head('/visual/download', (req, res) => {
  const exePath = path.join(__dirname, '../public/downloads/PrintNest-MethodB-Agent.exe');
  if (!fs.existsSync(exePath)) return res.status(404).end();
  const stat = fs.statSync(exePath);
  res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
  res.setHeader('Content-Disposition', 'attachment; filename="PrintNest-MethodB-Agent.exe"');
  res.setHeader('Content-Length', stat.size);
  res.setHeader('Cache-Control', 'no-cache');
  return res.status(200).end();
});

/**
 * Generate a dynamic Test Page PDF for hardware printer verification
 * GET /api/agent/test-page.pdf
 */
router.get('/test-page.pdf', async (req, res) => {
  try {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([595.28, 841.89]); // A4
    page.drawText('PrintNest Universal Windows Print Agent', { x: 50, y: 780, size: 20 });
    page.drawText('Hardware & Spooler Test Page', { x: 50, y: 750, size: 13 });
    page.drawText(`Printed: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} (IST)`, { x: 50, y: 720, size: 10 });
    page.drawText('Status: SUCCESS - Windows Print Spooler communication is verified.', { x: 50, y: 680, size: 11 });
    page.drawText('If you see this page, customer orders will print automatically.', { x: 50, y: 655, size: 10 });
    page.drawText('PrintNest Technologies - Automated Cloud Printing', { x: 50, y: 620, size: 9 });
    const bytes = await pdfDoc.save();
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="PrintNest-Test-Page.pdf"');
    return res.send(Buffer.from(bytes));
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Error generating test PDF.' });
  }
});

/**
 * Refresh short-lived private file download grants for an authorized job retry/reconnect
 * POST /api/agent/jobs/:jobId/refresh-grants
 */
router.post('/jobs/:jobId/refresh-grants', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, private');
  const auth = req.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : (req.get('x-agent-token') || '').trim();
  const shop = token
    ? (store.getShopByAgentToken(token) || store.shops.find(s => s.settings?.visual_agent?.token === token) || null)
    : null;
  if (!shop) {
    return res.status(401).json({ success: false, message: 'Invalid or missing agent authentication token.' });
  }

  const { jobId } = req.params;
  const order = (await orderRepository.getById(jobId).catch(() => null)) || store.getOrderById(jobId);
  if (!order || order.shop_id !== shop.id) {
    return res.status(404).json({ success: false, message: 'Print job not found for this shop.' });
  }
  if (order.file_expired) {
    return res.status(410).json({ success: false, message: 'Order files expired after retention window.' });
  }
  if (order.payment?.status !== 'paid') {
    return res.status(403).json({ success: false, message: 'Order payment has not been completed yet.' });
  }
  const allowStatuses = ['queued', 'downloading', 'validating', 'printing'];
  if (!allowStatuses.includes(order.status) && !(order.status === 'failed' && req.body?.retry_authorized === true)) {
    return res.status(409).json({ success: false, message: `Job cannot be re-downloaded in status "${order.status}".` });
  }

  const payload = createAgentJobPayload(order);
  if (!payload.files || payload.files.length === 0) {
    return res.status(404).json({ success: false, message: 'No printable PDF files remain on this order.' });
  }
  return res.json({ success: true, data: payload });
});

router.post('/pair', rateLimit({ windowMs: 15 * 60 * 1000, max: 12, keyPrefix: 'agent-pair' }), (req, res) => {
  const code = String(req.body?.code || '').trim();
  if (!/^\d{6}$/.test(code)) return res.status(400).json({ success: false, message: 'Enter the six-digit pairing code from the shop dashboard.' });

  const shopId = consumePairingCode(code);
  if (!shopId) return res.status(401).json({ success: false, message: 'That pairing code is invalid, expired, or already used.' });
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop no longer exists.' });

  const token = `pn_agent_${randomBytes(32).toString('hex')}`;
  store.updateShop(shopId, {
    agent_token: token,
    agent_status: { ...shop.agent_status, connected: false, last_seen: null }
  });
  res.setHeader('Cache-Control', 'no-store, private');
  req.app.get('io')?.in(`agent_${shopId}`).disconnectSockets(true);
  return res.json({ success: true, data: { agent_token: token, shop_id: shop.id, shop_name: shop.name } });
});

router.post('/visual/pair', rateLimit({ windowMs: 15 * 60 * 1000, max: 12, keyPrefix: 'visual-agent-pair' }), async (req, res) => {
  const code = String(req.body?.code || '').trim();
  if (!/^\d{6}$/.test(code)) return res.status(400).json({ success: false, message: 'Enter the six-digit Method B pairing code from the shop dashboard.' });

  const shopId = consumeVisualPairingCode(code);
  if (!shopId) return res.status(401).json({ success: false, message: 'That Method B pairing code is invalid, expired, or already used.' });
  const shop = store.getShopById(shopId);
  if (!shop) return res.status(404).json({ success: false, message: 'Shop no longer exists.' });

  const token = `pn_vagent_${randomBytes(32).toString('hex')}`;
  const prevVisual = shop.settings?.visual_agent || {};
  const nextSettings = {
    ...(shop.settings || {}),
    visual_agent: {
      ...prevVisual,
      token,
      status: {
        ...(prevVisual.status || {}),
        connected: false,
        last_seen: null
      }
    }
  };
  store.updateShop(shopId, { settings: nextSettings }, { skipDatabaseSync: true });
  await store._syncShopUpdateToDb?.(shopId, { settings: nextSettings });
  res.setHeader('Cache-Control', 'no-store, private');
  req.app.get('io')?.in(`visual_agent_${shopId}`).disconnectSockets(true);
  return res.json({ success: true, data: { visual_agent_token: token, shop_id: shop.id, shop_name: shop.name } });
});

export default router;
