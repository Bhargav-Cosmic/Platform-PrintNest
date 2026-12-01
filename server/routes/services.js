import express from 'express';
import multer from 'multer';
import { randomBytes } from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { store } from '../data/store.js';
import { findCustomerSession, verifyCustomerSession } from './auth.js';
import { shopRepository } from '../repositories/index.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { getServiceTemplate, validateServiceRequestSubmission } from '../services/serviceCatalogTemplates.js';
import {
  validateServiceDocumentBuffer,
  saveServiceDocument,
  MAX_SERVICE_DOC_BYTES
} from '../services/serviceDocumentStorage.js';
import { serviceRequestStore, publicServiceRequest } from '../services/serviceRequests.js';

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_SERVICE_DOC_BYTES, files: 5 }
});

/**
 * GET /api/services/shop/:slug
 * Public enabled shop services + structured service-specific workflow metadata
 */
router.get('/shop/:slug', async (req, res) => {
  const { slug } = req.params;
  const shop = store.getShopBySlug(slug) || (await shopRepository.getBySlug(slug).catch(() => null));
  if (!shop) {
    return res.status(404).json({ success: false, message: 'Shop not found.' });
  }

  const enabledServices = (Array.isArray(shop.services) ? shop.services : [])
    .filter((s) => s.enabled !== false)
    .map((service) => ({
      ...service,
      template: getServiceTemplate(service)
    }));

  return res.json({
    success: true,
    data: {
      shop_id: shop.id,
      shop_slug: shop.slug,
      shop_name: shop.name,
      services: enabledServices
    }
  });
});

/**
 * POST /api/services/shop/:slug/requests
 * Submit a real, validated service request with optional supporting documents
 */
router.post(
  '/shop/:slug/requests',
  rateLimit({ windowMs: 15 * 60 * 1000, max: 30, keyPrefix: 'service-request-create' }),
  upload.array('documents', 5),
  async (req, res) => {
    try {
      const { slug } = req.params;
      const shop = store.getShopBySlug(slug) || (await shopRepository.getBySlug(slug).catch(() => null));
      if (!shop) {
        return res.status(404).json({ success: false, message: 'Shop not found.' });
      }
      if (shop.status === 'suspended') {
        return res.status(403).json({ success: false, message: 'This shop is currently suspended.' });
      }

      const authHeader = req.get('authorization') || req.get('x-customer-token') || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
      const authenticatedCustomer = token ? findCustomerSession(token) : null;

      // Reject client spoofing of customer_id
      if (req.body?.customer_id && (!authenticatedCustomer || req.body.customer_id !== authenticatedCustomer.id)) {
        return res.status(403).json({ success: false, message: 'Unauthenticated or mismatched customer_id.' });
      }

      const serviceId = String(req.body?.service_id || '').trim();
      const service = (Array.isArray(shop.services) ? shop.services : []).find(
        (s) => s.id === serviceId && s.enabled !== false
      );
      if (!service) {
        return res.status(404).json({ success: false, message: 'Selected service was not found or is currently disabled.' });
      }

      let parsedFormData = req.body?.form_data || {};
      if (typeof parsedFormData === 'string') {
        try {
          parsedFormData = JSON.parse(parsedFormData);
        } catch {
          return res.status(400).json({ success: false, message: 'Invalid service form_data JSON payload.' });
        }
      }

      let requirementKeys = [];
      if (req.body?.document_keys) {
        try {
          requirementKeys = typeof req.body.document_keys === 'string'
            ? JSON.parse(req.body.document_keys)
            : (Array.isArray(req.body.document_keys) ? req.body.document_keys : []);
        } catch {
          requirementKeys = [];
        }
      }

      const uploadedFiles = Array.isArray(req.files) ? req.files : [];
      const validatedFiles = [];
      for (let i = 0; i < uploadedFiles.length; i += 1) {
        const f = uploadedFiles[i];
        const check = validateServiceDocumentBuffer(f.buffer, f.mimetype, f.originalname);
        if (!check.valid) {
          return res.status(400).json({ success: false, message: check.error });
        }
        validatedFiles.push({
          buffer: f.buffer,
          originalName: String(f.originalname || `document${check.canonicalExt}`).slice(0, 180),
          canonicalExt: check.canonicalExt,
          mimeType: check.mimeType,
          sizeBytes: f.size || f.buffer.length,
          requirementKey: String(requirementKeys[i] || 'supporting_document').slice(0, 64)
        });
      }

      const customerName = req.body?.customer_name || authenticatedCustomer?.name || '';
      const customerPhone = req.body?.customer_phone || authenticatedCustomer?.phone || '';
      const customerEmail = req.body?.customer_email || authenticatedCustomer?.email || '';

      const validation = validateServiceRequestSubmission({
        service,
        customerName,
        customerPhone,
        customerEmail,
        formData: parsedFormData,
        uploadedDocuments: validatedFiles
      });

      if (!validation.valid) {
        return res.status(400).json({ success: false, message: validation.error });
      }

      // Persist supporting documents in private shop-scoped storage
      const savedDocs = validatedFiles.map((f) => {
        const stored = saveServiceDocument(shop.id, f.buffer, f.canonicalExt);
        return {
          id: `sdoc_${uuidv4().slice(0, 10)}`,
          requirement_key: f.requirementKey,
          original_name: f.originalName,
          stored_name: stored.filename,
          mime_type: f.mimeType,
          size_bytes: f.sizeBytes,
          uploaded_at: new Date().toISOString()
        };
      });

      const authoritativePrice = Number(service.price || 0);
      const requestId = `SRV-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const requestNumber = `SR-${Math.floor(1000 + Math.random() * 9000)}`;
      const trackingToken = randomBytes(24).toString('hex');
      const nowIso = new Date().toISOString();

      const newRequest = await serviceRequestStore.create({
        id: requestId,
        request_number: requestNumber,
        shop_id: shop.id,
        customer_id: authenticatedCustomer ? authenticatedCustomer.id : null,
        customer_name: validation.customerName,
        customer_phone: validation.customerPhone,
        customer_email: validation.customerEmail,
        service_id: service.id,
        service_name: service.name,
        service_category: service.category || 'Service',
        template_key: validation.templateKey,
        price: authoritativePrice,
        turnaround: service.turnaround || '',
        payment_method: String(req.body?.payment_method || 'counter').toLowerCase() === 'online' ? 'online' : 'counter',
        payment_status: 'pay_at_counter',
        status: 'received',
        form_data: validation.formData,
        documents: savedDocs,
        customer_note: String(req.body?.customer_note || '').trim().slice(0, 500),
        internal_notes: '',
        customer_update: `Request submitted to ${shop.name}. Counter review pending.`,
        rejection_reason: '',
        status_history: [
          {
            status: 'received',
            note: 'Service request submitted by customer.',
            actor: 'customer',
            timestamp: nowIso
          }
        ],
        tracking_token: trackingToken,
        created_at: nowIso,
        updated_at: nowIso
      });

      try {
        store.createNotification({
          customer_id: newRequest.customer_id,
          customer_phone: newRequest.customer_phone,
          order_id: newRequest.id,
          title: `Service Request ${newRequest.request_number} Received`,
          message: `Your "${newRequest.service_name}" request was received by ${shop.name}. Track status under Orders & Services.`,
          type: 'service_request'
        });
      } catch (_) {}

      const io = req.app.get('io');
      if (io) {
        io.to(`shop_${shop.id}`).emit('SERVICE_REQUEST_CREATED', publicServiceRequest(newRequest, { includeInternalNotes: true }));
      }

      return res.status(201).json({
        success: true,
        data: {
          ...publicServiceRequest(newRequest, { includeInternalNotes: false }),
          tracking_token: trackingToken
        }
      });
    } catch (error) {
      console.error('[Services] Create request error:', error);
      return res.status(500).json({ success: false, message: 'Could not submit service request. Please try again.' });
    }
  }
);

/**
 * GET /api/services/requests
 * Authenticated customer views their submitted service requests
 */
router.get('/requests', verifyCustomerSession, async (req, res) => {
  try {
    const list = await serviceRequestStore.getForCustomer({
      customerId: req.customer.id,
      phone: req.customer.phone,
      email: req.customer.email
    });
    return res.json({
      success: true,
      data: list.map((item) => publicServiceRequest(item, { includeInternalNotes: false }))
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Failed to load service requests.' });
  }
});

/**
 * GET /api/services/requests/lookup?requestNumber=...&phone=...
 * Lookup by request number + matching 10-digit phone or tracking_token (for guest tracking)
 */
router.get('/requests/lookup', async (req, res) => {
  const number = String(req.query?.requestNumber || req.query?.id || '').trim();
  const token = String(req.query?.token || req.get('x-track-token') || '').trim();
  const phone = String(req.query?.phone || '').replace(/[^0-9]/g, '').slice(-10);

  if (!number && !phone) {
    return res.status(400).json({ success: false, message: 'Provide requestNumber or phone number.' });
  }

  if (number) {
    const item = await serviceRequestStore.getByRequestNumber(number);
    if (!item) return res.status(404).json({ success: false, message: 'Service request not found.' });
    const phoneMatch = phone && String(item.customer_phone || '').replace(/[^0-9]/g, '').slice(-10) === phone;
    const tokenMatch = token && item.tracking_token === token;
    if (!phoneMatch && !tokenMatch) {
      return res.status(403).json({ success: false, message: 'Verification phone number or tracking token does not match.' });
    }
    return res.json({ success: true, data: publicServiceRequest(item, { includeInternalNotes: false }) });
  }

  return res.status(400).json({ success: false, message: 'Provide the Request ID / Number alongside your mobile number.' });
});

export default router;
