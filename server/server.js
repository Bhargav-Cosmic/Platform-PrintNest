import './loadEnv.js';
import WebSocket from 'ws';
if (typeof globalThis.WebSocket === 'undefined') {
  globalThis.WebSocket = WebSocket;
}

import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

import { customerOrder, publicOrder, store } from './data/store.js';
import shopsRoutes from './routes/shops.js';
import ordersRoutes from './routes/orders.js';
import adminRoutes from './routes/admin.js';
import superAdminRoutes from './routes/superAdmin.js';
import authRoutes, { findCustomerSession, isAuthorizedShopSession } from './routes/auth.js';
import agentRoutes from './routes/agent.js';
import customerRoutes from './routes/customer.js';
import productsRoutes from './routes/products.js';

import jobsRoutes from './routes/jobs.js';
import paymentsRoutes from './routes/payments.js';
import webhooksRoutes from './routes/webhooks.js';
import subscriptionsRoutes from './routes/subscriptions.js';
import subscriptionWebhooksRoutes from './routes/subscriptionWebhooks.js';
import { dispatchMethodBJob, getPrintExecutionMode } from './services/printAgentMethod.js';
import { consumeAgentFileGrant, consumeAgentFileGrantAsync, createAgentJobPayload, revokeAgentOrderGrants } from './services/fileAccess.js';
import { cleanupExpiredOrderFiles } from './services/fileCleanup.js';
import { localFileStorage } from './services/storage/localFileStorage.js';
import { fileStorage, activeStorageMode } from './services/storage/index.js';
import { parseTrustedOrigins, isTrustedOrigin } from './services/trustedOrigins.js';
import { registerCustomerOrderJoin } from './services/customerSocketAccess.js';
import { orderRepository } from './repositories/index.js';
import { paymentRepository } from './services/payments/paymentRepository.js';
import { appendShopAgentLog } from './services/agentDiagnostics.js';
import { settlePrintPageQuota } from './services/subscriptions/orderQuota.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables reliably from server or root directory
dotenv.config({ path: path.resolve(__dirname, '.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config();

// Ensure uploads folder exists
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
cleanupExpiredOrderFiles();
setInterval(cleanupExpiredOrderFiles, 15 * 60 * 1000).unref();

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);

const configuredOrigins = [
  process.env.CORS_ALLOWED_ORIGINS,
  process.env.RENDER_EXTERNAL_URL,
  process.env.PUBLIC_APP_URL
].filter(Boolean).join(',');

const trustedOrigins = parseTrustedOrigins(configuredOrigins, process.env.NODE_ENV === 'production');
if (process.env.NODE_ENV !== 'production') {
  const localPort = process.env.PORT || 5000;
  trustedOrigins.add(`http://localhost:${localPort}`);
  trustedOrigins.add(`http://127.0.0.1:${localPort}`);
}
const corsOptions = {
  origin(origin, callback) {
    if (isTrustedOrigin(origin, trustedOrigins)) return callback(null, true);
    return callback(new Error('Origin is not allowed by CORS.'));
  },
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'],
  allowedHeaders: ['Authorization', 'Content-Type', 'X-Customer-Token', 'X-Track-Token'],
  credentials: true
};

// Realtime WebSocket Server (Socket.io)
const io = new Server(server, {
  cors: corsOptions
});

// Attach io instance to express app so routes can broadcast events
app.set('io', io);

// Serve frontend assets without blocking same-origin <script type="module" crossorigin> requests
const earlyDistPath = path.join(__dirname, '../client/dist');
if (fs.existsSync(earlyDistPath)) {
  app.use('/assets', express.static(path.join(earlyDistPath, 'assets')));
}

// Middleware
app.use(cors(corsOptions));
// Webhooks MUST be mounted before express.json() so HMAC verification receives exact raw bytes
app.use('/api/webhooks', webhooksRoutes);
app.use('/api/webhooks', subscriptionWebhooksRoutes);
app.use(express.json());

// Document privacy: Public static access to /uploads is removed.
// Private customer files are accessible exclusively through authenticated, short-lived agent file grants (/api/files/:token).

// Mount REST API Routes
app.use('/api', jobsRoutes);
app.use('/api/shops', shopsRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/agent', agentRoutes);
app.use('/api/orders', ordersRoutes);
app.use('/api/payments', paymentsRoutes);
app.use('/api/subscriptions', subscriptionsRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/super-admin', superAdminRoutes);
app.use('/api/customer', customerRoutes);
app.use('/api/products', productsRoutes);


app.get('/api/files/:token', async (req, res) => {
  const grant = await consumeAgentFileGrantAsync(
    req.params.token,
    async (orderId) => store.getOrderById(orderId) || (await orderRepository.getById(orderId).catch(() => null))
  );
  if (!grant) return res.status(404).json({ success: false, message: 'This file link expired or has already been used.' });
  let filePath;
  try { filePath = localFileStorage.resolveForRead(grant.storageKey, grant.fileName); }
  catch { filePath = null; }

  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('Content-Type', 'application/pdf');

  if (filePath && fs.existsSync(filePath)) {
    return res.sendFile(filePath, (error) => {
      if (error && !res.headersSent) res.status(error.statusCode || 404).json({ success: false, message: 'File is no longer available.' });
    });
  }

  if (activeStorageMode === 'supabase' && grant.storageKey) {
    try {
      const buffer = await fileStorage.downloadBuffer(grant.storageKey);
      return res.send(buffer);
    } catch (_) {}
  }

  return res.status(404).json({ success: false, message: 'File is no longer available.' });
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'online',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
    service: 'PrintNest Cloud Dispatcher'
  });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ success: false, message: 'Each PDF must be 20 MB or smaller.' });
  }
  if (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE') {
    return res.status(400).json({ success: false, message: 'Upload up to five PDF documents per order.' });
  }
  if (error.message?.includes('Only PDF documents')) {
    return res.status(415).json({ success: false, message: error.message });
  }
  console.error('[API] Request failed:', error.message);
  return res.status(400).json({ success: false, message: 'The request could not be processed.' });
});

/**
 * Realtime WebSocket Engine (Bidirectional Event Bus)
 * Replaces PrintNiq's aggressive 1-second polling with zero-latency push notifications.
 */
function isAgentVersionAtLeast(version, minimum) {
  const parse = value => String(value || '').replace(/^v/i, '').split('.').map(part => Number.parseInt(part, 10));
  const current = parse(version);
  const required = parse(minimum);
  if (current.length < 3 || required.length < 3 || current.slice(0, 3).some(part => !Number.isFinite(part))) return false;
  for (let index = 0; index < 3; index += 1) {
    if (current[index] > required[index]) return true;
    if (current[index] < required[index]) return false;
  }
  return true;
}

io.on('connection', (socket) => {
  console.log(`[Socket] New connection: ${socket.id}`);

  // 1. Desktop Agent Authentication & Connection
  socket.on('agent:register', async (data) => {
    const {
      token,
      version = '1.1.0',
      printers = [],
      device_name = 'Windows print station',
      sumatra_health = null,
      update_status = null,
      capabilities = null,
      diagnostics = null
    } = data || {};
    console.log('[Agent] Validating agent credentials.');

    const shop = store.getShopByAgentToken(token);
    if (!shop) {
      console.warn(`[Agent] Registration rejected: Invalid token`);
      socket.emit('agent:error', { message: 'Invalid pairing token. Please check your shop dashboard.' });
      return;
    }

    const selectedExecutionMode = getPrintExecutionMode(shop);
    if (selectedExecutionMode === 'interactive' && !isAgentVersionAtLeast(version, '1.3.0')) {
      const connectionError = {
        code: 'AGENT_VERSION_UNSUPPORTED',
        execution_mode: selectedExecutionMode,
        required_version: '1.3.0',
        message: 'This shop selected Automated Print Agent. Update the connected PC to PrintNest Agent v1.3.0 or newer.'
      };
      store.updateShop(shop.id, {
        agent_status: { ...shop.agent_status, connected: false, connection_error: connectionError }
      });
      socket.emit('agent:error', connectionError);
      setTimeout(() => socket.disconnect(true), 100);
      return;
    }

    // Attach shop ID to socket session
    socket.shopId = shop.id;
    socket.isAgent = true;

    // Join dedicated agent room
    socket.join(`agent_${shop.id}`);
    const detectedPrinters = printers.map(printer => ({
      ...printer,
      device_type: shop.agent_status?.device_configs?.[printer.name]?.device_type
        || shop.agent_status?.detected_printers?.find(existing => existing.name === printer.name)?.device_type
        || printer.device_type
        || 'printer'
    }));

    const baseStatus = { ...shop.agent_status };
    if (sumatra_health?.status === 'PASS') {
      if (baseStatus.last_test_print?.status === 'failed' && /sumatrapdf|PATH/i.test(baseStatus.last_test_print?.error_message || '')) {
        delete baseStatus.last_test_print;
      }
      if (baseStatus.printer_test_results && typeof baseStatus.printer_test_results === 'object') {
        const cleanedResults = {};
        for (const [k, v] of Object.entries(baseStatus.printer_test_results)) {
          if (!(v?.status === 'failed' && /sumatrapdf|PATH/i.test(v?.error_message || ''))) {
            cleanedResults[k] = v;
          }
        }
        baseStatus.printer_test_results = cleanedResults;
      }
    }

    const updatedAgentStatus = {
      ...baseStatus,
      connected: true,
      version,
      device_name,
      last_seen: new Date().toISOString(),
      execution_mode: selectedExecutionMode,
      connection_error: null,
      ink_status: 'All OK',
      paper_status: 'Ready - No jams',
      detected_printers: detectedPrinters,
      ...(sumatra_health ? { sumatra_health } : {}),
      ...(capabilities && typeof capabilities === 'object' ? { capabilities } : {}),
      ...(update_status ? { update_status } : {}),
      ...(diagnostics ? { diagnostics } : {})
    };

    // Update shop agent state
    store.updateShop(shop.id, { agent_status: updatedAgentStatus });

    console.log(`[Agent] Registered successfully for shop: ${shop.name} (${shop.id})`);
    const connectLog = appendShopAgentLog(shop.id, {
      level: 'SUCCESS',
      message: `Agent v${version} connected from ${device_name} (${detectedPrinters.length} printer(s) detected).`,
      source: 'server'
    });
    if (connectLog) io.to(`shop_${shop.id}`).emit('AGENT_LOG_ENTRY', connectLog);

    // Notify agent it is paired
    socket.emit('agent:authenticated', {
      success: true,
      shop_id: shop.id,
      shop_name: shop.name,
      execution_mode: selectedExecutionMode,
      capabilities: updatedAgentStatus.capabilities || { normal: true, interactive: false },
      selected_printers: shop.agent_status?.selected_printers || (shop.agent_status?.default_printer ? [shop.agent_status.default_printer] : []),
      device_types: Object.fromEntries(detectedPrinters.map(printer => [printer.name, printer.device_type])),
      device_configs: shop.agent_status?.device_configs || {}
    });

    // Deliver authorized paid queued jobs after agent reconnection; cash-at-counter waits until collected in Admin.
    let shopOrders = store.getOrdersByShopId(shop.id);
    try {
      const dbOrders = await orderRepository.getByShopId(shop.id);
      if (Array.isArray(dbOrders) && dbOrders.length > 0) {
        const seen = new Set(shopOrders.map(o => o.id));
        for (const dbOrder of dbOrders) {
          if (!seen.has(dbOrder.id)) shopOrders.push(dbOrder);
        }
      }
    } catch (_) {}

    const latestShop = store.getShopById(shop.id);
    if (getPrintExecutionMode(latestShop) === 'normal') {
      for (const order of shopOrders.filter(item => item.status === 'queued' && item.payment?.status === 'paid')) {
        if (order.type === 'print' || (Array.isArray(order.files) && order.files.length > 0)) {
          dispatchMethodBJob(socket, latestShop, createAgentJobPayload(order), { direct: true });
        }
      }
    }

    // Notify shopkeeper dashboard in real-time
    io.to(`shop_${shop.id}`).emit('AGENT_STATUS_CHANGED', updatedAgentStatus);
  });

  socket.on('agent:heartbeat', (data = {}) => {
    if (!socket.isAgent || !socket.shopId) return;
    const shop = store.getShopById(socket.shopId);
    if (!shop) return;
    const incomingPrinters = Array.isArray(data.printers) ? data.printers : shop.agent_status.detected_printers;
    const printers = incomingPrinters.map(printer => ({
      ...printer,
      device_type: shop.agent_status?.device_configs?.[printer.name]?.device_type
        || shop.agent_status?.detected_printers?.find(existing => existing.name === printer.name)?.device_type
        || printer.device_type
        || 'printer'
    }));
    const baseStatus = { ...shop.agent_status };
    if (data.sumatra_health?.status === 'PASS') {
      if (baseStatus.last_test_print?.status === 'failed' && /sumatrapdf|PATH/i.test(baseStatus.last_test_print?.error_message || '')) {
        delete baseStatus.last_test_print;
      }
    }
    const updatedAgentStatus = {
      ...baseStatus,
      connected: true,
      last_seen: new Date().toISOString(),
      detected_printers: printers,
      ...(data.version ? { version: data.version } : {}),
      ...(data.sumatra_health ? { sumatra_health: data.sumatra_health } : {}),
      ...(data.capabilities && typeof data.capabilities === 'object' ? { capabilities: data.capabilities } : {}),
      ...(data.update_status ? { update_status: data.update_status } : {}),
      ...(data.diagnostics ? { diagnostics: data.diagnostics } : {}),
      ...(data.current_job !== undefined ? { current_job: data.current_job } : {})
    };
    store.updateShop(socket.shopId, { agent_status: updatedAgentStatus });
    io.to(`shop_${socket.shopId}`).emit('AGENT_STATUS_CHANGED', updatedAgentStatus);
  });

  // 1b. Method B (Visual / Automated Desktop UI Agent) Registration & Heartbeat
  socket.on('visual_agent:register', async (data = {}) => {
    const token = String(data.visual_agent_token || data.agent_token || '').trim();
    const shop = token ? store.shops.find(s => s.settings?.visual_agent?.token === token) : null;
    if (!shop) {
      socket.emit('visual_agent:error', { message: 'Invalid Method B agent token. Re-pair in Method B setup.' });
      return;
    }

    socket.shopId = shop.id;
    socket.isAgent = true;
    socket.isVisualAgent = true;
    socket.join(`visual_agent_${shop.id}`);

    const prevVisual = shop.settings?.visual_agent || {};
    const prevStatus = prevVisual.status || {};
    const printers = Array.isArray(data.printers) ? data.printers : (prevStatus.detected_printers || []);
    const selectedPrinters = Array.isArray(prevStatus.selected_printers) && prevStatus.selected_printers.length > 0
      ? prevStatus.selected_printers
      : (prevStatus.default_printer ? [prevStatus.default_printer] : []);

    const nextStatus = {
      ...prevStatus,
      connected: true,
      device_name: data.device_name || prevStatus.device_name || 'Windows Desktop',
      version: data.version || prevStatus.version || '1.0.0',
      last_seen: new Date().toISOString(),
      desktop_unlocked: typeof data.desktop_unlocked === 'boolean' ? data.desktop_unlocked : prevStatus.desktop_unlocked ?? null,
      available_readers: Array.isArray(data.available_readers) ? data.available_readers : (prevStatus.available_readers || []),
      reader_preference: prevStatus.reader_preference || data.reader_preference || 'auto',
      detected_printers: printers,
      selected_printers: selectedPrinters,
      default_printer: prevStatus.default_printer || selectedPrinters[0] || (printers[0]?.name || ''),
      capabilities: data.capabilities && typeof data.capabilities === 'object' ? data.capabilities : (prevStatus.capabilities || {})
    };
    const nextSettings = {
      ...(shop.settings || {}),
      visual_agent: { ...prevVisual, status: nextStatus }
    };
    store.updateShop(shop.id, { settings: nextSettings }, { skipDatabaseSync: true });
    await store._syncShopUpdateToDb?.(shop.id, { settings: nextSettings });

    const connectLog = appendShopAgentLog(shop.id, {
      level: 'SUCCESS',
      message: `Method B Automated UI Agent v${nextStatus.version} connected from ${nextStatus.device_name}.`,
      source: 'visual_agent'
    });
    if (connectLog) io.to(`shop_${shop.id}`).emit('AGENT_LOG_ENTRY', connectLog);

    socket.emit('visual_agent:authenticated', {
      success: true,
      shop_id: shop.id,
      shop_name: shop.name,
      active: getPrintExecutionMode(shop) === 'interactive',
      default_printer: nextStatus.default_printer,
      selected_printers: nextStatus.selected_printers,
      reader_preference: nextStatus.reader_preference
    });

    const latestShop = store.getShopById(shop.id);
    if (getPrintExecutionMode(latestShop) === 'interactive') {
      let shopOrders = store.getOrdersByShopId(shop.id);
      try {
        const dbOrders = await orderRepository.getByShopId(shop.id);
        if (Array.isArray(dbOrders) && dbOrders.length > 0) {
          const seen = new Set(shopOrders.map(o => o.id));
          for (const dbOrder of dbOrders) {
            if (!seen.has(dbOrder.id)) shopOrders.push(dbOrder);
          }
        }
      } catch (_) {}
      for (const order of shopOrders.filter(item => item.status === 'queued' && item.payment?.status === 'paid')) {
        if (order.type === 'print' || (Array.isArray(order.files) && order.files.length > 0)) {
          dispatchMethodBJob(socket, latestShop, createAgentJobPayload(order), { direct: true });
        }
      }
    }
    io.to(`shop_${shop.id}`).emit('VISUAL_AGENT_STATUS_CHANGED', nextStatus);
  });

  socket.on('visual_agent:heartbeat', async (data = {}) => {
    if (!socket.isVisualAgent || !socket.shopId) return;
    const shop = store.getShopById(socket.shopId);
    if (!shop) return;
    const prevVisual = shop.settings?.visual_agent || {};
    const prevStatus = prevVisual.status || {};
    const nextStatus = {
      ...prevStatus,
      connected: true,
      last_seen: new Date().toISOString(),
      ...(Array.isArray(data.printers) ? { detected_printers: data.printers } : {}),
      ...(typeof data.desktop_unlocked === 'boolean' ? { desktop_unlocked: data.desktop_unlocked } : {}),
      ...(Array.isArray(data.available_readers) ? { available_readers: data.available_readers } : {}),
      ...(data.version ? { version: data.version } : {}),
      ...(data.capabilities && typeof data.capabilities === 'object' ? { capabilities: data.capabilities } : {})
    };
    const nextSettings = {
      ...(shop.settings || {}),
      visual_agent: { ...prevVisual, status: nextStatus }
    };
    store.updateShop(socket.shopId, { settings: nextSettings }, { skipDatabaseSync: true });
    io.to(`shop_${socket.shopId}`).emit('VISUAL_AGENT_STATUS_CHANGED', nextStatus);
  });

  socket.on('agent:mode_updated', (data = {}) => {
    if (!socket.isAgent || !socket.shopId) return;
    const executionMode = data.execution_mode === 'interactive' ? 'interactive' : (data.execution_mode === 'normal' ? 'normal' : null);
    if (!executionMode) return;
    const shop = store.getShopById(socket.shopId);
    if (!shop) return;
    const updatedAgentStatus = {
      ...shop.agent_status,
      connected: true,
      execution_mode: executionMode,
      pending_execution_mode: null,
      capabilities: data.capabilities && typeof data.capabilities === 'object'
        ? data.capabilities
        : (shop.agent_status?.capabilities || { normal: true, interactive: false }),
      mode_updated_at: new Date().toISOString()
    };
    store.updateShop(socket.shopId, { agent_status: updatedAgentStatus });
    io.to(`shop_${socket.shopId}`).emit('AGENT_STATUS_CHANGED', updatedAgentStatus);
  });

  // 1b. Method B (Visual / Automated Desktop UI Agent) Registration & Heartbeat
  socket.on('visual_agent:register', async (data = {}) => {
    const token = String(data.visual_agent_token || data.agent_token || '').trim();
    const shop = token ? store.shops.find(s => s.settings?.visual_agent?.token === token) : null;
    if (!shop) {
      socket.emit('visual_agent:error', { message: 'Invalid Method B agent token. Re-pair in Method B setup.' });
      return;
    }

    socket.shopId = shop.id;
    socket.isAgent = true;
    socket.isVisualAgent = true;
    socket.join(`visual_agent_${shop.id}`);

    const prevVisual = shop.settings?.visual_agent || {};
    const prevStatus = prevVisual.status || {};
    const printers = Array.isArray(data.printers) ? data.printers : (prevStatus.detected_printers || []);
    const selectedPrinters = Array.isArray(prevStatus.selected_printers) && prevStatus.selected_printers.length > 0
      ? prevStatus.selected_printers
      : (prevStatus.default_printer ? [prevStatus.default_printer] : []);

    const nextStatus = {
      ...prevStatus,
      connected: true,
      device_name: data.device_name || prevStatus.device_name || 'Windows Desktop',
      version: data.version || prevStatus.version || '1.0.0',
      last_seen: new Date().toISOString(),
      desktop_unlocked: typeof data.desktop_unlocked === 'boolean' ? data.desktop_unlocked : prevStatus.desktop_unlocked ?? null,
      available_readers: Array.isArray(data.available_readers) ? data.available_readers : (prevStatus.available_readers || []),
      reader_preference: prevStatus.reader_preference || data.reader_preference || 'auto',
      detected_printers: printers,
      selected_printers: selectedPrinters,
      default_printer: prevStatus.default_printer || selectedPrinters[0] || (printers[0]?.name || ''),
      capabilities: data.capabilities && typeof data.capabilities === 'object' ? data.capabilities : (prevStatus.capabilities || {})
    };
    const nextSettings = {
      ...(shop.settings || {}),
      visual_agent: { ...prevVisual, status: nextStatus }
    };
    store.updateShop(shop.id, { settings: nextSettings }, { skipDatabaseSync: true });
    await store._syncShopUpdateToDb?.(shop.id, { settings: nextSettings });

    const connectLog = appendShopAgentLog(shop.id, {
      level: 'SUCCESS',
      message: `Method B Automated UI Agent v${nextStatus.version} connected from ${nextStatus.device_name}.`,
      source: 'visual_agent'
    });
    if (connectLog) io.to(`shop_${shop.id}`).emit('AGENT_LOG_ENTRY', connectLog);

    socket.emit('visual_agent:authenticated', {
      success: true,
      shop_id: shop.id,
      shop_name: shop.name,
      active: getPrintExecutionMode(shop) === 'interactive',
      default_printer: nextStatus.default_printer,
      selected_printers: nextStatus.selected_printers,
      reader_preference: nextStatus.reader_preference
    });

    const latestShop = store.getShopById(shop.id);
    if (getPrintExecutionMode(latestShop) === 'interactive') {
      let shopOrders = store.getOrdersByShopId(shop.id);
      try {
        const dbOrders = await orderRepository.getByShopId(shop.id);
        if (Array.isArray(dbOrders) && dbOrders.length > 0) {
          const seen = new Set(shopOrders.map(o => o.id));
          for (const dbOrder of dbOrders) {
            if (!seen.has(dbOrder.id)) shopOrders.push(dbOrder);
          }
        }
      } catch (_) {}
      for (const order of shopOrders.filter(item => item.status === 'queued' && item.payment?.status === 'paid')) {
        if (order.type === 'print' || (Array.isArray(order.files) && order.files.length > 0)) {
          dispatchMethodBJob(socket, latestShop, createAgentJobPayload(order), { direct: true });
        }
      }
    }
    io.to(`shop_${shop.id}`).emit('VISUAL_AGENT_STATUS_CHANGED', nextStatus);
  });

  socket.on('visual_agent:heartbeat', async (data = {}) => {
    if (!socket.isVisualAgent || !socket.shopId) return;
    const shop = store.getShopById(socket.shopId);
    if (!shop) return;
    const prevVisual = shop.settings?.visual_agent || {};
    const prevStatus = prevVisual.status || {};
    const nextStatus = {
      ...prevStatus,
      connected: true,
      last_seen: new Date().toISOString(),
      ...(Array.isArray(data.printers) ? { detected_printers: data.printers } : {}),
      ...(typeof data.desktop_unlocked === 'boolean' ? { desktop_unlocked: data.desktop_unlocked } : {}),
      ...(Array.isArray(data.available_readers) ? { available_readers: data.available_readers } : {}),
      ...(data.version ? { version: data.version } : {}),
      ...(data.capabilities && typeof data.capabilities === 'object' ? { capabilities: data.capabilities } : {})
    };
    const nextSettings = {
      ...(shop.settings || {}),
      visual_agent: { ...prevVisual, status: nextStatus }
    };
    store.updateShop(socket.shopId, { settings: nextSettings }, { skipDatabaseSync: true });
    io.to(`shop_${socket.shopId}`).emit('VISUAL_AGENT_STATUS_CHANGED', nextStatus);
  });

  socket.on('agent:mode_switch_pending', (data = {}) => {
    if (!socket.isAgent || !socket.shopId) return;
    const nextMode = data.execution_mode === 'interactive' ? 'interactive' : (data.execution_mode === 'normal' ? 'normal' : null);
    if (!nextMode) return;
    const shop = store.getShopById(socket.shopId);
    if (!shop) return;
    const updatedAgentStatus = {
      ...shop.agent_status,
      pending_execution_mode: nextMode,
      mode_switch_active_jobs: Math.max(0, Number(data.active_jobs) || 0)
    };
    store.updateShop(socket.shopId, { agent_status: updatedAgentStatus });
    io.to(`shop_${socket.shopId}`).emit('AGENT_STATUS_CHANGED', updatedAgentStatus);
  });

  // 1b. Method B (Visual / Automated Desktop UI Agent) Registration & Heartbeat
  socket.on('visual_agent:register', async (data = {}) => {
    const token = String(data.visual_agent_token || data.agent_token || '').trim();
    const shop = token ? store.shops.find(s => s.settings?.visual_agent?.token === token) : null;
    if (!shop) {
      socket.emit('visual_agent:error', { message: 'Invalid Method B agent token. Re-pair in Method B setup.' });
      return;
    }

    socket.shopId = shop.id;
    socket.isAgent = true;
    socket.isVisualAgent = true;
    socket.join(`visual_agent_${shop.id}`);

    const prevVisual = shop.settings?.visual_agent || {};
    const prevStatus = prevVisual.status || {};
    const printers = Array.isArray(data.printers) ? data.printers : (prevStatus.detected_printers || []);
    const selectedPrinters = Array.isArray(prevStatus.selected_printers) && prevStatus.selected_printers.length > 0
      ? prevStatus.selected_printers
      : (prevStatus.default_printer ? [prevStatus.default_printer] : []);

    const nextStatus = {
      ...prevStatus,
      connected: true,
      device_name: data.device_name || prevStatus.device_name || 'Windows Desktop',
      version: data.version || prevStatus.version || '1.0.0',
      last_seen: new Date().toISOString(),
      desktop_unlocked: typeof data.desktop_unlocked === 'boolean' ? data.desktop_unlocked : prevStatus.desktop_unlocked ?? null,
      available_readers: Array.isArray(data.available_readers) ? data.available_readers : (prevStatus.available_readers || []),
      reader_preference: prevStatus.reader_preference || data.reader_preference || 'auto',
      detected_printers: printers,
      selected_printers: selectedPrinters,
      default_printer: prevStatus.default_printer || selectedPrinters[0] || (printers[0]?.name || ''),
      capabilities: data.capabilities && typeof data.capabilities === 'object' ? data.capabilities : (prevStatus.capabilities || {})
    };
    const nextSettings = {
      ...(shop.settings || {}),
      visual_agent: { ...prevVisual, status: nextStatus }
    };
    store.updateShop(shop.id, { settings: nextSettings }, { skipDatabaseSync: true });
    await store._syncShopUpdateToDb?.(shop.id, { settings: nextSettings });

    const connectLog = appendShopAgentLog(shop.id, {
      level: 'SUCCESS',
      message: `Method B Automated UI Agent v${nextStatus.version} connected from ${nextStatus.device_name}.`,
      source: 'visual_agent'
    });
    if (connectLog) io.to(`shop_${shop.id}`).emit('AGENT_LOG_ENTRY', connectLog);

    socket.emit('visual_agent:authenticated', {
      success: true,
      shop_id: shop.id,
      shop_name: shop.name,
      active: getPrintExecutionMode(shop) === 'interactive',
      default_printer: nextStatus.default_printer,
      selected_printers: nextStatus.selected_printers,
      reader_preference: nextStatus.reader_preference
    });

    const latestShop = store.getShopById(shop.id);
    if (getPrintExecutionMode(latestShop) === 'interactive') {
      let shopOrders = store.getOrdersByShopId(shop.id);
      try {
        const dbOrders = await orderRepository.getByShopId(shop.id);
        if (Array.isArray(dbOrders) && dbOrders.length > 0) {
          const seen = new Set(shopOrders.map(o => o.id));
          for (const dbOrder of dbOrders) {
            if (!seen.has(dbOrder.id)) shopOrders.push(dbOrder);
          }
        }
      } catch (_) {}
      for (const order of shopOrders.filter(item => item.status === 'queued' && item.payment?.status === 'paid')) {
        if (order.type === 'print' || (Array.isArray(order.files) && order.files.length > 0)) {
          dispatchMethodBJob(socket, latestShop, createAgentJobPayload(order), { direct: true });
        }
      }
    }
    io.to(`shop_${shop.id}`).emit('VISUAL_AGENT_STATUS_CHANGED', nextStatus);
  });

  socket.on('visual_agent:heartbeat', async (data = {}) => {
    if (!socket.isVisualAgent || !socket.shopId) return;
    const shop = store.getShopById(socket.shopId);
    if (!shop) return;
    const prevVisual = shop.settings?.visual_agent || {};
    const prevStatus = prevVisual.status || {};
    const nextStatus = {
      ...prevStatus,
      connected: true,
      last_seen: new Date().toISOString(),
      ...(Array.isArray(data.printers) ? { detected_printers: data.printers } : {}),
      ...(typeof data.desktop_unlocked === 'boolean' ? { desktop_unlocked: data.desktop_unlocked } : {}),
      ...(Array.isArray(data.available_readers) ? { available_readers: data.available_readers } : {}),
      ...(data.version ? { version: data.version } : {}),
      ...(data.capabilities && typeof data.capabilities === 'object' ? { capabilities: data.capabilities } : {})
    };
    const nextSettings = {
      ...(shop.settings || {}),
      visual_agent: { ...prevVisual, status: nextStatus }
    };
    store.updateShop(socket.shopId, { settings: nextSettings }, { skipDatabaseSync: true });
    io.to(`shop_${socket.shopId}`).emit('VISUAL_AGENT_STATUS_CHANGED', nextStatus);
  });

  socket.on('agent:logs', (payload = {}) => {
    if (!socket.isAgent || !socket.shopId) return;
    const entries = Array.isArray(payload) ? payload : (Array.isArray(payload.entries) ? payload.entries : [payload]);
    for (const entry of entries) {
      const saved = appendShopAgentLog(socket.shopId, entry);
      if (saved) io.to(`shop_${socket.shopId}`).emit('AGENT_LOG_ENTRY', saved);
    }
  });

  socket.on('agent:diagnostics_report', (report = {}) => {
    if (!socket.isAgent || !socket.shopId) return;
    const shop = store.getShopById(socket.shopId);
    if (!shop) return;
    const updatedAgentStatus = {
      ...shop.agent_status,
      ...(report.sumatra_health ? { sumatra_health: report.sumatra_health } : {}),
      diagnostics: report
    };
    store.updateShop(socket.shopId, { agent_status: updatedAgentStatus });
    io.to(`shop_${socket.shopId}`).emit('AGENT_DIAGNOSTICS_UPDATE', report);
    io.to(`shop_${socket.shopId}`).emit('AGENT_STATUS_CHANGED', updatedAgentStatus);
  });

  socket.on('agent:update_status', (updateStatus = {}) => {
    if (!socket.isAgent || !socket.shopId) return;
    const shop = store.getShopById(socket.shopId);
    if (!shop) return;
    const updatedAgentStatus = {
      ...shop.agent_status,
      update_status: updateStatus
    };
    store.updateShop(socket.shopId, { agent_status: updatedAgentStatus });
    io.to(`shop_${socket.shopId}`).emit('AGENT_UPDATE_STATUS', updateStatus);
    io.to(`shop_${socket.shopId}`).emit('AGENT_STATUS_CHANGED', updatedAgentStatus);
  });

  // 2. Desktop Agent Job Status Update (ACK)
  socket.on('agent:job_update', async (data) => {
    const { job_id, status, error_message } = data || {};
    console.log(`[Agent] Job update: ${job_id} -> ${status}`);

    // Handle Hardware Test Prints (Method A or Method B)
    if (job_id && (job_id.startsWith('TEST-') || job_id.startsWith('vtest_') || data.is_test)) {
      if (!socket.isAgent || !socket.shopId) return;
      const shop = store.getShopById(socket.shopId);
      if (shop && (socket.isVisualAgent || job_id.startsWith('vtest_'))) {
        const prevVisual = shop.settings?.visual_agent || {};
        const prevStatus = prevVisual.status || {};
        const printerName = data.printer_name || prevStatus.last_test_print?.printer_name || prevStatus.default_printer || null;
        const testUpdate = {
          job_id,
          status,
          printer_name: printerName,
          error_message: error_message || null,
          timestamp: new Date().toISOString()
        };
        const nextStatus = { ...prevStatus, last_test_print: testUpdate };
        const nextSettings = { ...(shop.settings || {}), visual_agent: { ...prevVisual, status: nextStatus } };
        store.updateShop(socket.shopId, { settings: nextSettings }, { skipDatabaseSync: true });
        await store._syncShopUpdateToDb?.(socket.shopId, { settings: nextSettings });
        io.to(`shop_${socket.shopId}`).emit('VISUAL_AGENT_TEST_PRINT_UPDATE', testUpdate);
        io.to(`shop_${socket.shopId}`).emit('VISUAL_AGENT_STATUS_CHANGED', nextStatus);
        return;
      }
      if (shop) {
        const printerName = data.printer_name || shop.agent_status?.last_test_print?.printer_name || null;
        const spoolerCompletion = data.spooler_completion || (status === 'ready' ? 'confirmed' : (status === 'submitted' ? 'submitted' : 'failed'));
        const testUpdate = {
          job_id,
          status,
          spooler_completion: spoolerCompletion,
          physical_output_verified: false,
          printer_name: printerName,
          error_message: error_message || null,
          timestamp: new Date().toISOString()
        };
        const currentResults = shop.agent_status?.printer_test_results || {};
        const updatedStatus = {
          ...shop.agent_status,
          last_test_print: testUpdate,
          printer_test_results: printerName ? {
            ...currentResults,
            [printerName]: testUpdate
          } : currentResults
        };
        store.updateShop(socket.shopId, { agent_status: updatedStatus });
        const testLog = appendShopAgentLog(socket.shopId, {
          level: status === 'failed' ? 'ERROR' : (status === 'ready' ? 'SUCCESS' : 'INFO'),
          job_id,
          printer_name: printerName,
          message: status === 'failed'
            ? `Test print failed on ${printerName || 'printer'}: ${error_message || 'Unknown error'}`
            : `Test print ${status} on ${printerName || 'printer'} (${spoolerCompletion}).`,
          source: 'spooler'
        });
        if (testLog) io.to(`shop_${socket.shopId}`).emit('AGENT_LOG_ENTRY', testLog);
        io.to(`shop_${socket.shopId}`).emit('AGENT_TEST_PRINT_UPDATE', testUpdate);
        io.to(`shop_${socket.shopId}`).emit('AGENT_STATUS_CHANGED', updatedStatus);
      }
      return;
    }

    const order = store.getOrderById(job_id) || (await orderRepository.getById(job_id).catch(() => null));
    if (!socket.isAgent || !order || order.shop_id !== socket.shopId) return;
    const validJobStatuses = ['queued', 'waiting_for_printer', 'downloading', 'validating', 'printing', 'spooling', 'printed', 'submitted', 'ready', 'completed', 'failed', 'needs_attention'];
    if (!validJobStatuses.includes(status)) return;
    if (!['paid', 'pay_at_counter'].includes(order.payment?.status)) return;

    const operatorConfirmedRetry = status === 'queued' && data.retry_authorized === true && ['failed', 'needs_attention'].includes(order.status);
    const activePhases = ['queued', 'downloading', 'validating', 'printing'];
    const allowedTransition = (activePhases.includes(order.status) && ['waiting_for_printer', 'downloading', 'validating', 'printing', 'spooling', 'printed', 'submitted', 'ready', 'completed', 'failed', 'needs_attention'].includes(status))
      || operatorConfirmedRetry;
    if (!allowedTransition) return;

    const printAgent = {
      ...(order.print_agent || {}),
      status,
      printer_name: typeof data.printer_name === 'string' ? data.printer_name : (order.print_agent?.printer_name || null),
      error_message: error_message || null,
      wait_reason: status === 'waiting_for_printer'
        ? String(data.wait_reason || 'Waiting for a compatible selected printer.').slice(0, 240)
        : null,
      requested_device: status === 'waiting_for_printer' && ['printer', 'Xerox machine'].includes(data.requested_device)
        ? data.requested_device
        : (status === 'waiting_for_printer' ? order.print_agent?.requested_device || null : null),
      spooler_completion: data.spooler_completion || order.print_agent?.spooler_completion || null,
      spooler_state: data.spooler_state || (status === 'printed' ? 'printed' : (status === 'spooling' ? 'spooling' : order.print_agent?.spooler_state || null)),
      spooler_job_id: Number.isInteger(Number(data.spooler_job_id)) && Number(data.spooler_job_id) > 0 ? Number(data.spooler_job_id) : (order.print_agent?.spooler_job_id || null),
      settings_fallback: Boolean(data.settings_fallback),
      warnings: Array.isArray(data.warnings) ? data.warnings.filter(item => typeof item === 'string').slice(0, 20).map(item => item.slice(0, 240)) : (order.print_agent?.warnings || []),
      error_code: typeof data.error_code === 'string' ? data.error_code.slice(0, 80) : null,
      progress: data.progress && typeof data.progress === 'object' ? data.progress : (order.print_agent?.progress || null),
      retry_confirmation_required: Boolean(data.retry_confirmation_required),
      last_update: new Date().toISOString()
    };

    // Map granular agent execution states to customer-facing order status cleanly
    const orderStatus = status === 'waiting_for_printer' ? 'queued' : (['downloading', 'validating', 'spooling', 'submitted'].includes(status) ? 'printing' : (status === 'printed' ? 'ready' : status));
    const updated = store.updateOrder(job_id, { status: orderStatus, print_agent: printAgent }) || { ...order, status: orderStatus, print_agent: printAgent };
    try {
      // The current PostgreSQL orders schema has no print_agent column. Keep
      // the shop-safe agent state in its existing JSON summary so a process
      // restart does not erase the wait reason shown in tracking.
      await orderRepository.update(job_id, {
        status: orderStatus,
        summary: { ...(order.summary || {}), print_agent: printAgent }
      });
    } catch (_) {}
    const quotaOutcome = ['ready', 'completed', 'printed'].includes(status)
      ? 'printed'
      : (status === 'failed' && ['queued', 'downloading', 'validating', 'printing'].includes(order.status)
        ? 'failed'
        : null);
    if (quotaOutcome) {
      try {
        await settlePrintPageQuota({ order, outcome: quotaOutcome });
      } catch (error) {
        console.error('[Subscriptions] Failed to settle print-page quota from agent result:', {
          shopId: order.shop_id,
          orderId: job_id,
          outcome: quotaOutcome,
          error: error.message
        });
      }
    }

    const jobLog = appendShopAgentLog(order.shop_id, {
      level: ['failed', 'needs_attention'].includes(status) ? 'ERROR' : (['ready', 'completed'].includes(status) ? 'SUCCESS' : 'INFO'),
      job_id,
      printer_name: printAgent.printer_name,
      message: error_message
        ? `Job ${status} on ${printAgent.printer_name || 'agent'}: ${error_message}`
        : `Job transitioned to "${status}"${printAgent.printer_name ? ` on ${printAgent.printer_name}` : ''}.`,
      source: 'print_pipeline'
    });
    if (jobLog) io.to(`shop_${order.shop_id}`).emit('AGENT_LOG_ENTRY', jobLog);

    if (['ready', 'completed'].includes(status)) {
      revokeAgentOrderGrants(job_id);
      (order.files || []).forEach((file) => {
        const safeName = path.basename(file.stored_name || '');
        if (!safeName || safeName !== file.stored_name) return;
        try { localFileStorage.deleteObject(file.storage_key || null, safeName); }
        catch (error) { console.warn(`[Privacy] Could not remove completed job file: ${error.message}`); }
      });
    }

    if (operatorConfirmedRetry && updated.payment?.status === 'paid') {
      dispatchMethodBJob(socket, store.getShopById(order.shop_id), { ...createAgentJobPayload(updated), retry_authorized: true }, { direct: true });
    }

    io.to(`order_${job_id}`).emit('ORDER_STATUS_CHANGED', customerOrder(updated));
    io.to(`shop_${order.shop_id}`).emit('ORDER_UPDATED', publicOrder(updated));
  });

  // 3. Shop Dashboard Join Room
  socket.on('shop:join', (shopId) => {
    const token = socket.handshake.auth?.sessionToken;
    const remoteAddress = String(socket.handshake.address || '').replace(/^::ffff:/, '');
    const isLoopback = process.env.NODE_ENV !== 'production' && (remoteAddress === '::1' || remoteAddress === '127.0.0.1' || remoteAddress.startsWith('127.'));
    if (!isAuthorizedShopSession(token, shopId) && !(shopId === 'shop_smart_print' && isLoopback)) return;
    socket.join(`shop_${shopId}`);
    console.log(`[Dashboard] Shopkeeper joined room: shop_${shopId}`);
  });

  // 4. Customer Order Tracking Join Room
  registerCustomerOrderJoin(socket, {
    findCustomer: findCustomerSession,
    findOrder: async id => (await orderRepository.getById(id).catch(() => null)) || store.getOrderById(id)
  });

  // Disconnection handler
  socket.on('disconnect', () => {
    console.log(`[Socket] Disconnected: ${socket.id}`);
    if (socket.isVisualAgent && socket.shopId) {
      console.log(`[VisualAgent] Disconnected for shop: ${socket.shopId}`);
      const shop = store.getShopById(socket.shopId);
      if (shop) {
        const prevVisual = shop.settings?.visual_agent || {};
        const nextStatus = {
          ...(prevVisual.status || {}),
          connected: false,
          last_seen: new Date().toISOString()
        };
        store.updateShop(socket.shopId, {
          settings: { ...(shop.settings || {}), visual_agent: { ...prevVisual, status: nextStatus } }
        }, { skipDatabaseSync: true });
        io.to(`shop_${socket.shopId}`).emit('VISUAL_AGENT_STATUS_CHANGED', nextStatus);
      }
      return;
    }
    if (socket.isAgent && socket.shopId) {
      console.log(`[Agent] Agent disconnected for shop: ${socket.shopId}`);
      store.updateShop(socket.shopId, {
        agent_status: {
          ...store.getShopById(socket.shopId)?.agent_status,
          connected: false,
          last_seen: new Date().toISOString()
        }
      });

      // Notify shop dashboard
      io.to(`shop_${socket.shopId}`).emit('AGENT_STATUS_CHANGED', {
        connected: false,
        last_seen: new Date().toISOString()
      });
    }
  });
});

const PORT = process.env.PORT || 5000;

// Serve Client Production Build on same port for seamless access
const clientDistPath = path.join(__dirname, '../client/dist');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath, { index: false }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads') || req.path.startsWith('/socket.io')) {
      return next();
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

// Dedicated API 404 handler ensuring /api requests always return JSON, never HTML
app.all('/api/*', (req, res) => {
  res.status(404).json({ success: false, message: `API endpoint ${req.method} ${req.originalUrl} not found.` });
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n❌ Error: Port ${PORT} is already in use by another running process.`);
    console.error(`   To free port ${PORT}, run in PowerShell:`);
    console.error(`   Get-Process -Id (Get-NetTCPConnection -LocalPort ${PORT}).OwningProcess | Stop-Process -Force\n`);
  } else {
    console.error('Server error:', err);
  }
  process.exit(1);
});

try {
  await store.initFromDatabase();
  await paymentRepository.initFromDatabase();
} catch (e) {
  console.warn('[Server] Could not initialize database store:', e.message);
}

server.listen(PORT, () => {
  console.log(`====================================================`);
  console.log(` PrintNest Cloud SaaS Backend Engine Running on http://localhost:${PORT}`);
  console.log(` Realtime WebSockets: ENABLED`);
  console.log(`📁 Uploads Directory: ${uploadsDir}`);
  console.log(`====================================================`);
});
