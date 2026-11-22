import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { randomBytes } from 'crypto';
import { PDFDocument } from 'pdf-lib';
import { store } from '../data/store.js';
import { consumePairingCode } from '../services/agentPairing.js';
import { rateLimit } from '../middleware/rateLimit.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const candidateInstallerPaths = [
  path.join(__dirname, '../public/downloads/PrintNest-Agent-Setup.exe'),
  path.join(__dirname, '../../agent/release/PrintNestAgent-1.0.0-x64-Setup.exe')
];

function resolveInstallerPath() {
  return candidateInstallerPaths.find(candidate => fs.existsSync(candidate)) || null;
}

const router = express.Router();

/**
 * Installer Binary Info & Metadata
 * GET /api/agent/installer-info
 */
router.get('/installer-info', (req, res) => {
  const targetPath = resolveInstallerPath();
  if (!targetPath) {
    return res.status(404).json({ success: false, message: 'Installer executable not found.' });
  }
  try {
    const stat = fs.statSync(targetPath);
    return res.json({
      success: true,
      data: {
        filename: 'PrintNest-Agent-Setup.exe',
        size_bytes: stat.size,
        size_formatted: `${(stat.size / (1024 * 1024)).toFixed(2)} MB`,
        download_url: '/api/agent/download',
        version: '1.0.0'
      }
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Could not read installer metadata.' });
  }
});

/**
 * Download Windows Installer (.exe) for PrintNest Universal Agent
 * GET /api/agent/download
 */
router.get('/download', (req, res) => {
  const targetPath = resolveInstallerPath();
  if (targetPath) {
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.download(targetPath, 'PrintNest-Agent-Setup.exe', (err) => {
      if (err && !res.headersSent) {
        console.error('[Agent Download Error]', err);
        return res.status(500).json({ success: false, message: 'Failed to download installer binary.' });
      }
    });
  }
  return res.status(404).json({ success: false, message: 'Installer executable not found.' });
});

router.head('/download', (req, res) => {
  const targetPath = resolveInstallerPath();
  if (targetPath) {
    const stat = fs.statSync(targetPath);
    res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
    res.setHeader('Content-Disposition', 'attachment; filename="PrintNest-Agent-Setup.exe"');
    res.setHeader('Content-Length', stat.size);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.status(200).end();
  }
  return res.status(404).end();
});

router.get('/download/installer', (req, res) => res.redirect('/api/agent/download'));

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
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="PrintNest-Test-Page.pdf"');
    return res.send(Buffer.from(bytes));
  } catch (err) {
    return res.status(500).send('Error generating test PDF.');
  }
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

export default router;
