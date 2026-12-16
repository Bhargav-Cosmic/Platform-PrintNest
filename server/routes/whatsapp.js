import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import {
  getWhatsAppConfig,
  getWhatsAppSessionWithFiles,
  processWhatsAppWebhookPayload,
  verifyMetaSignature
} from '../services/whatsappService.js';

/**
 * Webhook routes mounted at /api/webhooks (before global express.json()).
 * Provides:
 *   GET  /api/webhooks/whatsapp  (Meta verification challenge)
 *   POST /api/webhooks/whatsapp  (Incoming WhatsApp Cloud API events)
 */
export function createWhatsAppWebhookRouter() {
  const router = express.Router();

  router.get('/whatsapp', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const cfg = getWhatsAppConfig();

    if (mode === 'subscribe' && token && token === cfg.verifyToken) {
      return res.status(200).send(String(challenge || ''));
    }

    return res.status(403).json({
      success: false,
      message: 'WhatsApp webhook verification failed.'
    });
  });

  router.post(
    '/whatsapp',
    express.json({
      limit: '5mb',
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      }
    }),
    (req, res) => {
      const cfg = getWhatsAppConfig();
      const signature = req.get('x-hub-signature-256') || '';
      if (cfg.appSecret && !verifyMetaSignature(req.rawBody, signature, cfg.appSecret)) {
        return res.status(401).json({ success: false, message: 'Invalid WhatsApp webhook signature.' });
      }

      // Acknowledge immediately within Meta's 5s timeout window, then process async
      res.status(200).json({ success: true, received: true });

      setImmediate(() => {
        processWhatsAppWebhookPayload(req.body, req).catch((err) => {
          console.error('[WhatsApp] Async webhook processing error:', err);
        });
      });
    }
  );

  return router;
}

/**
 * Customer-facing WhatsApp session routes mounted at /api/whatsapp.
 */
export function createWhatsAppSessionRouter() {
  const router = express.Router();

  router.get('/session/:token', async (req, res) => {
    try {
      const token = String(req.params.token || '').trim();
      const expectedSlug = String(req.query.shopSlug || '').trim().toLowerCase();
      if (!token) {
        return res.status(400).json({ success: false, message: 'Missing WhatsApp session token.' });
      }

      const result = await getWhatsAppSessionWithFiles(token);
      if (!result) {
        return res.status(404).json({
          success: false,
          message: 'WhatsApp upload session not found. Please send your files again on WhatsApp.'
        });
      }

      if (result.expired) {
        return res.status(410).json({
          success: false,
          message: 'Your WhatsApp upload link has expired (30 min limit). Please send your files again on WhatsApp.'
        });
      }

      if (expectedSlug && String(result.session.shop_slug || '').toLowerCase() !== expectedSlug) {
        return res.status(403).json({
          success: false,
          message: `This WhatsApp link belongs to ${result.session.shop_name || result.session.shop_slug}. Redirecting you to the right shop...`,
          redirect_shop_slug: result.session.shop_slug
        });
      }

      const jobId = `WA-${Date.now().toString(36).toUpperCase()}-${uuidv4().slice(0, 4).toUpperCase()}`;
      return res.json({
        success: true,
        jobId,
        shop_id: result.session.shop_id,
        shop_slug: result.session.shop_slug,
        shop_name: result.session.shop_name || result.session.shop_slug,
        files: result.files
      });
    } catch (error) {
      console.error('[WhatsApp] Session fetch error:', error);
      return res.status(500).json({
        success: false,
        message: error.message || 'Failed to load WhatsApp session files.'
      });
    }
  });

  return router;
}
