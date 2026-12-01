import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dbClient } from '../database/dbClient.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const localStorePath = path.join(__dirname, '../data/service_requests.json');

function readLocalRequests() {
  try {
    if (!fs.existsSync(localStorePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(localStorePath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalRequests(list) {
  try {
    fs.mkdirSync(path.dirname(localStorePath), { recursive: true });
    const tmp = `${localStorePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
    fs.renameSync(tmp, localStorePath);
  } catch (err) {
    console.warn('[ServiceRequests] Failed to write local JSON:', err.message);
  }
}

function normalizeRow(row) {
  if (!row) return null;
  const toIso = (val) => (val instanceof Date ? val.toISOString() : val);
  return {
    id: row.id,
    request_number: row.request_number,
    shop_id: row.shop_id,
    customer_id: row.customer_id || null,
    customer_name: row.customer_name,
    customer_phone: row.customer_phone,
    customer_email: row.customer_email || '',
    service_id: row.service_id,
    service_name: row.service_name,
    service_category: row.service_category,
    template_key: row.template_key || 'general_service',
    price: Number(row.price || 0),
    turnaround: row.turnaround || '',
    payment_method: row.payment_method || 'counter',
    payment_status: row.payment_status || 'pay_at_counter',
    status: row.status || 'received',
    form_data: row.form_data || {},
    documents: Array.isArray(row.documents) ? row.documents : [],
    customer_note: row.customer_note || '',
    internal_notes: row.internal_notes || '',
    customer_update: row.customer_update || '',
    rejection_reason: row.rejection_reason || '',
    status_history: Array.isArray(row.status_history) ? row.status_history : [],
    tracking_token: row.tracking_token,
    created_at: toIso(row.created_at),
    updated_at: toIso(row.updated_at)
  };
}

export function publicServiceRequest(reqItem, { includeInternalNotes = false } = {}) {
  if (!reqItem) return null;
  const base = {
    id: reqItem.id,
    request_number: reqItem.request_number,
    shop_id: reqItem.shop_id,
    customer_id: reqItem.customer_id || null,
    customer_name: reqItem.customer_name,
    customer_phone: reqItem.customer_phone,
    customer_email: reqItem.customer_email || '',
    service_id: reqItem.service_id,
    service_name: reqItem.service_name,
    service_category: reqItem.service_category,
    template_key: reqItem.template_key || 'general_service',
    price: Number(reqItem.price || 0),
    turnaround: reqItem.turnaround || '',
    payment_method: reqItem.payment_method || 'counter',
    payment_status: reqItem.payment_status || 'pay_at_counter',
    status: reqItem.status || 'received',
    form_data: reqItem.form_data || {},
    documents: (Array.isArray(reqItem.documents) ? reqItem.documents : []).map((doc) => ({
      id: doc.id,
      requirement_key: doc.requirement_key || 'document',
      original_name: doc.original_name,
      mime_type: doc.mime_type,
      size_bytes: Number(doc.size_bytes || 0),
      uploaded_at: doc.uploaded_at
    })),
    customer_note: reqItem.customer_note || '',
    customer_update: reqItem.customer_update || '',
    rejection_reason: reqItem.rejection_reason || '',
    status_history: Array.isArray(reqItem.status_history) ? reqItem.status_history : [],
    created_at: reqItem.created_at,
    updated_at: reqItem.updated_at
  };
  if (includeInternalNotes) {
    base.internal_notes = reqItem.internal_notes || '';
  }
  return base;
}

class ServiceRequestStore {
  constructor() {
    this.requests = readLocalRequests();
  }

  async create(item) {
    const normalized = normalizeRow({
      ...item,
      created_at: item.created_at || new Date().toISOString(),
      updated_at: item.updated_at || new Date().toISOString()
    });

    if (dbClient.mode === 'postgres' || dbClient.mode === 'supabase') {
      const sb = dbClient.supabaseClient;
      if (sb) {
        const { data, error } = await sb.from('service_requests').insert([normalized]).select().single();
        if (error) throw new Error(`[ServiceRequests] PostgreSQL insert failed: ${error.message}`);
        const row = normalizeRow(data);
        this.requests.unshift(row);
        writeLocalRequests(this.requests);
        return row;
      }
      const res = await dbClient.query(
        `INSERT INTO service_requests (
          id, request_number, shop_id, customer_id, customer_name, customer_phone, customer_email,
          service_id, service_name, service_category, template_key, price, turnaround,
          payment_method, payment_status, status, form_data, documents, customer_note,
          internal_notes, customer_update, rejection_reason, status_history, tracking_token,
          created_at, updated_at
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26
        ) RETURNING *`,
        [
          normalized.id, normalized.request_number, normalized.shop_id, normalized.customer_id,
          normalized.customer_name, normalized.customer_phone, normalized.customer_email,
          normalized.service_id, normalized.service_name, normalized.service_category,
          normalized.template_key, normalized.price, normalized.turnaround,
          normalized.payment_method, normalized.payment_status, normalized.status,
          JSON.stringify(normalized.form_data), JSON.stringify(normalized.documents),
          normalized.customer_note, normalized.internal_notes, normalized.customer_update,
          normalized.rejection_reason, JSON.stringify(normalized.status_history),
          normalized.tracking_token, normalized.created_at, normalized.updated_at
        ]
      );
      const row = normalizeRow(res.rows[0] || normalized);
      this.requests.unshift(row);
      writeLocalRequests(this.requests);
      return row;
    }

    this.requests.unshift(normalized);
    writeLocalRequests(this.requests);
    return normalized;
  }

  async getById(id) {
    if (dbClient.mode === 'postgres' || dbClient.mode === 'supabase') {
      try {
        const sb = dbClient.supabaseClient;
        if (sb) {
          const { data } = await sb.from('service_requests').select('*').eq('id', id).maybeSingle();
          if (data) return normalizeRow(data);
        } else {
          const res = await dbClient.query('SELECT * FROM service_requests WHERE id = $1', [id]);
          if (res.rows[0]) return normalizeRow(res.rows[0]);
        }
      } catch (err) {
        console.warn('[ServiceRequests] getById DB fallback:', err.message);
      }
    }
    return this.requests.find((r) => r.id === id) || null;
  }

  async getByRequestNumber(requestNumber) {
    const clean = String(requestNumber || '').trim().toUpperCase();
    if (!clean) return null;
    if (dbClient.mode === 'postgres' || dbClient.mode === 'supabase') {
      try {
        const res = await dbClient.query('SELECT * FROM service_requests WHERE UPPER(request_number) = $1 OR id = $2 LIMIT 1', [clean, requestNumber]);
        if (res.rows[0]) return normalizeRow(res.rows[0]);
      } catch (err) {
        console.warn('[ServiceRequests] getByRequestNumber DB fallback:', err.message);
      }
    }
    return this.requests.find((r) => r.request_number?.toUpperCase() === clean || r.id === requestNumber) || null;
  }

  async getByShopId(shopId) {
    if (dbClient.mode === 'postgres' || dbClient.mode === 'supabase') {
      try {
        const sb = dbClient.supabaseClient;
        if (sb) {
          const { data } = await sb.from('service_requests').select('*').eq('shop_id', shopId).order('created_at', { ascending: false });
          if (Array.isArray(data)) return data.map(normalizeRow);
        } else {
          const res = await dbClient.query('SELECT * FROM service_requests WHERE shop_id = $1 ORDER BY created_at DESC', [shopId]);
          return res.rows.map(normalizeRow);
        }
      } catch (err) {
        console.warn('[ServiceRequests] getByShopId DB fallback:', err.message);
      }
    }
    return this.requests
      .filter((r) => r.shop_id === shopId)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }

  async getForCustomer({ customerId = null, phone = '', email = '' } = {}) {
    const digits = String(phone || '').replace(/[^0-9]/g, '').slice(-10);
    const cleanEmail = String(email || '').trim().toLowerCase();

    if (dbClient.mode === 'postgres' || dbClient.mode === 'supabase') {
      try {
        const clauses = [];
        const params = [];
        if (customerId) {
          params.push(customerId);
          clauses.push(`customer_id = $${params.length}`);
        }
        if (digits.length === 10) {
          params.push(`%${digits}`);
          clauses.push(`RIGHT(REGEXP_REPLACE(COALESCE(customer_phone, ''), '[^0-9]', '', 'g'), 10) = $${params.length}`.replace(`%${digits}`, '') || '1=0');
          // Cleaner safe query:
        }
      } catch (_) {}
    }

    // Use clean query without string hack:
    if (dbClient.mode === 'postgres' || dbClient.mode === 'supabase') {
      try {
        const conditions = [];
        const values = [];
        if (customerId) {
          values.push(customerId);
          conditions.push(`customer_id = $${values.length}`);
        }
        if (digits.length >= 10) {
          values.push(digits);
          conditions.push(`RIGHT(REGEXP_REPLACE(COALESCE(customer_phone, ''), '[^0-9]', '', 'g'), 10) = $${values.length}`);
        }
        if (cleanEmail) {
          values.push(cleanEmail);
          conditions.push(`LOWER(COALESCE(customer_email, '')) = $${values.length}`);
        }
        if (conditions.length === 0) return [];
        const res = await dbClient.query(
          `SELECT * FROM service_requests WHERE ${conditions.join(' OR ')} ORDER BY created_at DESC`,
          values
        );
        return res.rows.map(normalizeRow);
      } catch (err) {
        console.warn('[ServiceRequests] getForCustomer DB fallback:', err.message);
      }
    }

    return this.requests
      .filter((r) => {
        if (customerId && r.customer_id === customerId) return true;
        if (digits.length >= 10 && String(r.customer_phone || '').replace(/[^0-9]/g, '').slice(-10) === digits) return true;
        if (cleanEmail && String(r.customer_email || '').trim().toLowerCase() === cleanEmail) return true;
        return false;
      })
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }

  async update(id, shopId, updates = {}) {
    const existing = await this.getById(id);
    if (!existing || existing.shop_id !== shopId) return null;

    const merged = normalizeRow({
      ...existing,
      ...updates,
      updated_at: new Date().toISOString()
    });

    if (dbClient.mode === 'postgres' || dbClient.mode === 'supabase') {
      const sb = dbClient.supabaseClient;
      if (sb) {
        const { data, error } = await sb
          .from('service_requests')
          .update({
            status: merged.status,
            payment_status: merged.payment_status,
            internal_notes: merged.internal_notes,
            customer_update: merged.customer_update,
            rejection_reason: merged.rejection_reason,
            status_history: merged.status_history,
            updated_at: merged.updated_at
          })
          .eq('id', id)
          .eq('shop_id', shopId)
          .select()
          .single();
        if (error) throw new Error(`[ServiceRequests] update failed: ${error.message}`);
        const row = normalizeRow(data);
        const idx = this.requests.findIndex((r) => r.id === id);
        if (idx >= 0) this.requests[idx] = row;
        else this.requests.unshift(row);
        writeLocalRequests(this.requests);
        return row;
      }

      const res = await dbClient.query(
        `UPDATE service_requests
         SET status = $1, payment_status = $2, internal_notes = $3, customer_update = $4,
             rejection_reason = $5, status_history = $6, updated_at = $7
         WHERE id = $8 AND shop_id = $9
         RETURNING *`,
        [
          merged.status,
          merged.payment_status,
          merged.internal_notes,
          merged.customer_update,
          merged.rejection_reason,
          JSON.stringify(merged.status_history),
          merged.updated_at,
          id,
          shopId
        ]
      );
      const row = normalizeRow(res.rows[0] || merged);
      const idx = this.requests.findIndex((r) => r.id === id);
      if (idx >= 0) this.requests[idx] = row;
      else this.requests.unshift(row);
      writeLocalRequests(this.requests);
      return row;
    }

    const idx = this.requests.findIndex((r) => r.id === id);
    if (idx >= 0) this.requests[idx] = merged;
    else this.requests.unshift(merged);
    writeLocalRequests(this.requests);
    return merged;
  }

  async deleteByShopId(shopId) {
    if (dbClient.mode === 'postgres' || dbClient.mode === 'supabase') {
      try {
        await dbClient.query('DELETE FROM service_requests WHERE shop_id = $1', [shopId]);
      } catch (_) {}
    }
    this.requests = this.requests.filter((r) => r.shop_id !== shopId);
    writeLocalRequests(this.requests);
  }
}

export const serviceRequestStore = new ServiceRequestStore();
