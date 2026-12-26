import { timingSafeEqual } from 'crypto';
import { customerOwnsOrder } from './orderAccess.js';

function tokensMatch(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(String(a)), Buffer.from(String(b)));
}

export function registerCustomerOrderJoin(socket, { findCustomer, findOrder }) {
  socket.on('customer:join_order', async (payload, acknowledge) => {
    const orderId = typeof payload === 'string' ? payload : payload?.orderId;
    const token = socket.handshake?.auth?.customerToken;
    const trackingToken = (typeof payload === 'object' ? payload?.trackingToken : null) || socket.handshake?.auth?.trackingToken || '';
    const customer = token ? findCustomer(token) : null;
    const order = (customer || trackingToken) && typeof orderId === 'string' ? await findOrder(orderId) : null;
    const expectedTrackToken = order?.tracking_token || order?.summary?.tracking_token;
    const authorized = Boolean(
      (customer && customerOwnsOrder(order, customer.id))
      || (trackingToken && expectedTrackToken && tokensMatch(trackingToken, expectedTrackToken))
    );
    if (!authorized) {
      if (typeof acknowledge === 'function') acknowledge({ success: false });
      return;
    }
    const canonicalOrderId = order?.id || orderId;
    socket.join(`order_${canonicalOrderId}`);
    if (canonicalOrderId !== orderId) {
      socket.join(`order_${orderId}`);
    }
    if (typeof acknowledge === 'function') acknowledge({ success: true });
  });
}
