import { customerOwnsOrder } from './orderAccess.js';

export function registerCustomerOrderJoin(socket, { findCustomer, findOrder }) {
  socket.on('customer:join_order', async (orderId, acknowledge) => {
    const token = socket.handshake?.auth?.customerToken;
    const customer = token ? findCustomer(token) : null;
    const order = customer && typeof orderId === 'string' ? await findOrder(orderId) : null;
    if (!customer || !customerOwnsOrder(order, customer.id)) {
      if (typeof acknowledge === 'function') acknowledge({ success: false });
      return;
    }
    socket.join(`order_${orderId}`);
    if (typeof acknowledge === 'function') acknowledge({ success: true });
  });
}
