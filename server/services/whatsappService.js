import fs from 'node:fs';
import path from 'node:path';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { v4 as uuidv4 } from 'uuid';
import { store } from '../data/store.js';
import { activeDatabaseMode, shopRepository } from '../repositories/index.js';
import { dbClient } from '../database/dbClient.js';
import { localFileStorage } from './storage/localFileStorage.js';
import { fileStorage, activeStorageMode } from './storage/index.js';
import { resolvePublicServerUrl } from './publicUrl.js';
import { subscriptionEntitlementService } from './subscriptions/subscriptionEntitlementService.js';
import { ensurePdfDocument } from '../routes/orders.js';

const GRAPH_API_VERSION = 'v21.0';
const SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_WA_MEDIA_BYTES = 100 * 1024 * 1024; // 100 MB (Meta Cloud API limit)

// In-memory cache + local-mode fallback store
const memorySessionsByToken = new Map();
const memoryTokenByPhone = new Map();
const memoryUploadsByToken = new Map();
const processedMessageIds = new Set();

const MIME_EXTENSION_MAP = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/bmp': '.bmp',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'application/vnd.oasis.opendocument.text': '.odt',
  'application/vnd.oasis.opendocument.spreadsheet': '.ods',
  'application/vnd.oasis.opendocument.presentation': '.odp',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'application/rtf': '.rtf'
};

export function getWhatsAppConfig(env = process.env) {
  const accessToken = String(env.WHATSAPP_ACCESS_TOKEN || '').trim();
  const phoneNumberId = String(env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const verifyToken = String(env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || 'printnest_whatsapp_verify').trim();
  const appSecret = String(env.WHATSAPP_APP_SECRET || '').trim();
  const rawBusinessNumber = String(env.WHATSAPP_BUSINESS_NUMBER || '').replace(/[^0-9]/g, '');
  const businessNumber = rawBusinessNumber.length === 10 ? `91${rawBusinessNumber}` : rawBusinessNumber;

  return {
    configured: Boolean(accessToken && phoneNumberId),
    centralEnabled: Boolean(businessNumber),
    accessToken,
    phoneNumberId,
    verifyToken,
    appSecret,
    businessNumber: businessNumber || null
  };
}

export function normalizePhoneNumber(phone) {
  return String(phone || '').replace(/[^0-9]/g, '');
}

/**
 * Extracts shop slug from pre-filled WhatsApp messages such as:
 * - "START SHOP bharath-xerox"
 * - "SHOP: bharath-xerox"
 * - "PRINT bharath-xerox"
 */
export function parseShopTagFromText(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;

  const patterns = [
    /^(?:START\s+SHOP\s+|SHOP\s*:\s*|SHOP\s+|PRINT\s+AT\s+|PRINT\s+)([a-zA-Z0-9_-]{2,128})/i,
    /\bSHOP\s*[:=]\s*([a-zA-Z0-9_-]{2,128})/i
  ];

  for (const regex of patterns) {
    const match = raw.match(regex);
    if (match && match[1]) {
      return match[1].trim().toLowerCase().replace(/[^a-z0-9_-]+$/g, '');
    }
  }
  return null;
}

export function verifyMetaSignature(rawBody, signatureHeader, appSecret) {
  if (!appSecret) return true;
  if (!signatureHeader || !rawBody) return false;
  const expected = `sha256=${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  const sigBuf = Buffer.from(String(signatureHeader), 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return timingSafeEqual(sigBuf, expBuf);
}

export async function isShopWhatsAppUploadEnabled(shopId) {
  if (String(process.env.WHATSAPP_ALLOW_ALL_SHOPS || '').toLowerCase() === 'true') {
    return true;
  }
  try {
    const entitlements = await subscriptionEntitlementService.getShopEntitlements(shopId);
    if (!entitlements.eligible) return false;
    // Allow during 3-day trial OR when plan includes whatsapp_integration (Growth/Pro/Business)
    return Boolean(entitlements.featureMap?.whatsapp_integration || entitlements.status === 'TRIALING');
  } catch (err) {
    console.warn('[WhatsApp] Entitlement check fallback:', err.message);
    return true;
  }
}

async function resolveShopBySlug(slug) {
  if (!slug) return null;
  if (activeDatabaseMode === 'local') {
    return store.getShopBySlug(slug) || await shopRepository.getBySlug(slug).catch(() => null);
  }
  return await shopRepository.getBySlug(slug).catch(() => null) || store.getShopBySlug(slug);
}

export async function bindCustomerToShop(customerPhone, shop) {
  const normalizedPhone = normalizePhoneNumber(customerPhone);
  const sessionToken = `wa_${randomBytes(12).toString('hex')}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

  const session = {
    session_token: sessionToken,
    customer_phone: normalizedPhone,
    shop_id: shop.id,
    shop_slug: shop.slug,
    shop_name: shop.name,
    status: 'active',
    expires_at: expiresAt.toISOString(),
    created_at: now.toISOString(),
    updated_at: now.toISOString()
  };

  // Mark any previous active session in memory as superseded
  const prevToken = memoryTokenByPhone.get(normalizedPhone);
  if (prevToken && memorySessionsByToken.has(prevToken)) {
    memorySessionsByToken.get(prevToken).status = 'superseded';
  }
  memorySessionsByToken.set(sessionToken, session);
  memoryTokenByPhone.set(normalizedPhone, sessionToken);
  memoryUploadsByToken.set(sessionToken, []);

  if (activeDatabaseMode !== 'local') {
    try {
      await dbClient.query(
        `UPDATE whatsapp_sessions SET status = 'superseded', updated_at = NOW()
         WHERE customer_phone = $1 AND status = 'active'`,
        [normalizedPhone]
      );
      await dbClient.query(
        `INSERT INTO whatsapp_sessions (session_token, customer_phone, shop_id, shop_slug, status, expires_at)
         VALUES ($1, $2, $3, $4, 'active', $5)`,
        [sessionToken, normalizedPhone, shop.id, shop.slug, expiresAt.toISOString()]
      );
    } catch (err) {
      console.error('[WhatsApp] Failed to persist session to Postgres:', err.message);
    }
  }

  return session;
}

export async function getActiveSessionForPhone(customerPhone) {
  const normalizedPhone = normalizePhoneNumber(customerPhone);
  if (!normalizedPhone) return null;

  const cachedToken = memoryTokenByPhone.get(normalizedPhone);
  if (cachedToken) {
    const cached = memorySessionsByToken.get(cachedToken);
    if (cached && cached.status === 'active' && new Date(cached.expires_at).getTime() > Date.now()) {
      return cached;
    }
  }

  if (activeDatabaseMode !== 'local') {
    try {
      const res = await dbClient.query(
        `SELECT ws.*, sh.name AS shop_name
         FROM whatsapp_sessions ws
         LEFT JOIN shops sh ON sh.id = ws.shop_id
         WHERE ws.customer_phone = $1 AND ws.status = 'active' AND ws.expires_at > NOW()
         ORDER BY ws.created_at DESC
         LIMIT 1`,
        [normalizedPhone]
      );
      if (res.rows[0]) {
        const row = res.rows[0];
        memorySessionsByToken.set(row.session_token, row);
        memoryTokenByPhone.set(normalizedPhone, row.session_token);
        return row;
      }
    } catch (err) {
      console.error('[WhatsApp] Failed to query active session by phone:', err.message);
    }
  }

  return null;
}

export async function getWhatsAppSessionWithFiles(sessionToken) {
  if (!sessionToken) return null;
  let session = memorySessionsByToken.get(sessionToken) || null;
  let uploads = memoryUploadsByToken.get(sessionToken) || [];

  if (activeDatabaseMode !== 'local') {
    try {
      const sRes = await dbClient.query(
        `SELECT ws.*, sh.name AS shop_name
         FROM whatsapp_sessions ws
         LEFT JOIN shops sh ON sh.id = ws.shop_id
         WHERE ws.session_token = $1
         LIMIT 1`,
        [sessionToken]
      );
      if (sRes.rows[0]) {
        session = sRes.rows[0];
        const uRes = await dbClient.query(
          `SELECT stored_name, original_name, mime_type, size_bytes, pages, created_at
           FROM whatsapp_uploads
           WHERE session_token = $1
           ORDER BY created_at ASC`,
          [sessionToken]
        );
        uploads = uRes.rows || [];
        memorySessionsByToken.set(sessionToken, session);
        memoryUploadsByToken.set(sessionToken, uploads);
      }
    } catch (err) {
      console.error('[WhatsApp] Failed to query session by token:', err.message);
    }
  }

  if (!session) return null;
  if (new Date(session.expires_at).getTime() <= Date.now()) {
    return { expired: true, session, files: [] };
  }

  const tempDir = localFileStorage.directory('temporary');
  const validFiles = uploads
    .filter((u) => {
      const candidate = path.join(tempDir, path.basename(u.stored_name));
      return fs.existsSync(candidate) || activeStorageMode === 'supabase';
    })
    .map((u) => ({
      storedName: u.stored_name,
      originalName: u.original_name,
      mimeType: u.mime_type || 'application/pdf',
      size: Number(u.size_bytes) || 0,
      pages: Math.max(1, Number(u.pages) || 1)
    }));

  return {
    expired: false,
    session,
    files: validFiles
  };
}

export async function sendWhatsAppTextMessage(toPhone, textBody) {
  const cfg = getWhatsAppConfig();
  if (!cfg.configured) {
    console.warn('[WhatsApp] Cannot send reply: WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID missing.');
    return { sent: false, reason: 'not_configured' };
  }

  const endpoint = `https://graph.facebook.com/${GRAPH_API_VERSION}/${cfg.phoneNumberId}/messages`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: normalizePhoneNumber(toPhone),
      type: 'text',
      text: {
        preview_url: true,
        body: textBody
      }
    })
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.error(`[WhatsApp] Send message failed (${res.status}):`, errText);
    return { sent: false, status: res.status, error: errText };
  }

  return { sent: true };
}

async function downloadWhatsAppMedia(mediaId, fallbackName, fallbackMimeType) {
  const cfg = getWhatsAppConfig();
  const metaRes = await fetch(`https://graph.facebook.com/${GRAPH_API_VERSION}/${encodeURIComponent(mediaId)}`, {
    headers: { Authorization: `Bearer ${cfg.accessToken}` }
  });
  if (!metaRes.ok) {
    const txt = await metaRes.text().catch(() => '');
    throw new Error(`Meta media metadata fetch failed (${metaRes.status}): ${txt}`);
  }
  const meta = await metaRes.json();
  if (!meta.url) throw new Error('Meta media response did not include download URL.');
  if (meta.file_size && Number(meta.file_size) > MAX_WA_MEDIA_BYTES) {
    throw new Error('File exceeds WhatsApp 100 MB limit.');
  }

  const fileRes = await fetch(meta.url, {
    headers: { Authorization: `Bearer ${cfg.accessToken}` }
  });
  if (!fileRes.ok) {
    throw new Error(`Meta media binary download failed (${fileRes.status})`);
  }

  const arrayBuf = await fileRes.arrayBuffer();
  const buffer = Buffer.from(arrayBuf);
  const mimeType = meta.mime_type || fallbackMimeType || 'application/octet-stream';
  const ext = path.extname(fallbackName || '') || MIME_EXTENSION_MAP[mimeType] || '.bin';
  const cleanOriginalName = fallbackName
    ? path.basename(fallbackName)
    : `whatsapp-file-${Date.now()}${ext}`;

  const tempDir = localFileStorage.directory('temporary');
  const rawStoredName = `doc_wa_${Date.now()}_${uuidv4().slice(0, 8)}${ext}`;
  const rawPath = path.join(tempDir, rawStoredName);
  fs.writeFileSync(rawPath, buffer);

  const { pdfPath, pageCount } = await ensurePdfDocument(rawPath, cleanOriginalName, mimeType);
  let storedName = path.basename(pdfPath);
  if (!/^doc_[a-zA-Z0-9_.-]+\.pdf$/i.test(storedName)) {
    const safePdfName = `doc_wa_${Date.now()}_${uuidv4().slice(0, 8)}.pdf`;
    const safePdfPath = path.join(tempDir, safePdfName);
    fs.renameSync(pdfPath, safePdfPath);
    storedName = safePdfName;
  }
  const finalPdfPath = path.join(tempDir, storedName);
  const sizeBytes = fs.statSync(finalPdfPath).size;
  if (activeStorageMode === 'supabase') {
    try {
      await fileStorage.uploadBuffer(`temporary/${storedName}`, fs.readFileSync(finalPdfPath), 'application/pdf');
    } catch (cloudErr) {
      console.warn(`[WhatsApp] Cloud temporary upload failed for ${storedName}:`, cloudErr.message);
    }
  }

  return {
    stored_name: storedName,
    original_name: cleanOriginalName,
    mime_type: 'application/pdf',
    size_bytes: sizeBytes,
    pages: Math.max(1, pageCount || 1)
  };
}

async function recordWhatsAppUpload(session, messageId, fileRecord) {
  const existing = memoryUploadsByToken.get(session.session_token) || [];
  existing.push(fileRecord);
  memoryUploadsByToken.set(session.session_token, existing);

  if (activeDatabaseMode !== 'local') {
    try {
      await dbClient.query(
        `INSERT INTO whatsapp_uploads (session_token, shop_id, wa_message_id, stored_name, original_name, mime_type, size_bytes, pages)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (wa_message_id) DO NOTHING`,
        [
          session.session_token,
          session.shop_id,
          messageId,
          fileRecord.stored_name,
          fileRecord.original_name,
          fileRecord.mime_type,
          fileRecord.size_bytes,
          fileRecord.pages
        ]
      );
      await dbClient.query(
        `UPDATE whatsapp_sessions SET expires_at = NOW() + INTERVAL '30 minutes', updated_at = NOW()
         WHERE session_token = $1`,
        [session.session_token]
      );
    } catch (err) {
      console.error('[WhatsApp] Failed to persist upload record:', err.message);
    }
  }

  return existing.length;
}

export async function processWhatsAppWebhookPayload(payload, req = null) {
  const entries = Array.isArray(payload?.entry) ? payload.entry : [];
  const publicOrigin = resolvePublicServerUrl(req);

  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const value = change?.value || {};
      const messages = Array.isArray(value.messages) ? value.messages : [];
      for (const msg of messages) {
        const messageId = msg?.id;
        if (!messageId || processedMessageIds.has(messageId)) continue;
        processedMessageIds.add(messageId);
        if (processedMessageIds.size > 5000) {
          const first = processedMessageIds.values().next().value;
          processedMessageIds.delete(first);
        }

        const fromPhone = normalizePhoneNumber(msg.from);
        if (!fromPhone) continue;

        try {
          if (msg.type === 'text') {
            const bodyText = msg.text?.body || '';
            const requestedSlug = parseShopTagFromText(bodyText);

            if (requestedSlug) {
              const shop = await resolveShopBySlug(requestedSlug);
              if (!shop) {
                await sendWhatsAppTextMessage(
                  fromPhone,
                  `Sorry, we could not find a shop with code "${requestedSlug}". Please scan the shop's QR code again.`
                );
                continue;
              }

              const allowed = await isShopWhatsAppUploadEnabled(shop.id);
              if (!allowed) {
                await sendWhatsAppTextMessage(
                  fromPhone,
                  `WhatsApp upload is not enabled for ${shop.name}. Please upload your files directly on:\n${publicOrigin}/shop/${shop.slug}/upload`
                );
                continue;
              }

              await bindCustomerToShop(fromPhone, shop);
              await sendWhatsAppTextMessage(
                fromPhone,
                `Connected to *${shop.name}*!\n\nPlease send your PDF, Word, Excel, PowerPoint, or Photo files here. I will send you a link to choose print settings and pay.`
              );
              continue;
            }

            const activeSession = await getActiveSessionForPhone(fromPhone);
            if (activeSession) {
              const redirectUrl = `${publicOrigin}/shop/${activeSession.shop_slug}/upload?wa_session=${activeSession.session_token}`;
              const uploads = memoryUploadsByToken.get(activeSession.session_token) || [];
              if (uploads.length > 0) {
                await sendWhatsAppTextMessage(
                  fromPhone,
                  `Your ${uploads.length} file(s) are ready for *${activeSession.shop_name || activeSession.shop_slug}*.\n\nTap to select print settings & pay:\n${redirectUrl}`
                );
              } else {
                await sendWhatsAppTextMessage(
                  fromPhone,
                  `You are connected to *${activeSession.shop_name || activeSession.shop_slug}*.\nSend your PDF, Office docs, or images here to print.`
                );
              }
            } else {
              await sendWhatsAppTextMessage(
                fromPhone,
                `Welcome to *PrintNest*!\n\nPlease scan the shop's QR code and tap "Upload via WhatsApp", or reply with:\nSTART SHOP <shop-code>`
              );
            }
            continue;
          }

          if (msg.type === 'document' || msg.type === 'image') {
            const session = await getActiveSessionForPhone(fromPhone);
            if (!session) {
              await sendWhatsAppTextMessage(
                fromPhone,
                `Please select a print shop first by scanning the shop's QR code and tapping "Upload via WhatsApp" (or reply: START SHOP <shop-code>).`
              );
              continue;
            }

            const mediaObj = msg.type === 'document' ? msg.document : msg.image;
            if (!mediaObj?.id) continue;

            const fileRecord = await downloadWhatsAppMedia(
              mediaObj.id,
              mediaObj.filename || null,
              mediaObj.mime_type || (msg.type === 'image' ? 'image/jpeg' : 'application/pdf')
            );

            const totalCount = await recordWhatsAppUpload(session, messageId, fileRecord);
            const redirectUrl = `${publicOrigin}/shop/${session.shop_slug}/upload?wa_session=${session.session_token}`;

            await sendWhatsAppTextMessage(
              fromPhone,
              `Received *${fileRecord.original_name}* (${fileRecord.pages} page${fileRecord.pages === 1 ? '' : 's'}).\nTotal ready for *${session.shop_name || session.shop_slug}*: ${totalCount} file(s).\n\nTap below to choose print settings & pay:\n${redirectUrl}`
            );
            continue;
          }

          // Unsupported message types (audio, video, sticker, location)
          await sendWhatsAppTextMessage(
            fromPhone,
            `Please send printable files only (PDF, Word, Excel, PowerPoint, or Photos).`
          );
        } catch (msgErr) {
          console.error('[WhatsApp] Error handling message:', msgErr);
          await sendWhatsAppTextMessage(
            fromPhone,
            `Could not process that file (${msgErr.message || 'unsupported format'}). Please try sending a PDF, Office document, or JPG/PNG photo.`
          ).catch(() => {});
        }
      }
    }
  }
}
