import io from 'socket.io-client';

/**
 * Resolves the backend Socket.IO URL.
 * In Vite dev mode (port 5173), connects directly to Express (port 5000)
 * to avoid Vite http-proxy WebSocket abortion / ECONNABORTED noise.
 * In production or same-port setups, connects to the current host origin.
 */
export function getSocketUrl() {
  if (typeof window !== 'undefined' && window.location.port === '5173') {
    return 'http://localhost:5000';
  }
  return undefined;
}

/**
 * Creates a configured Socket.IO client instance with safe reconnection defaults.
 */
export function createSocket(options = {}) {
  const url = getSocketUrl();
  return io(url, {
    transports: ['polling', 'websocket'],
    reconnectionAttempts: 5,
    reconnectionDelay: 1000,
    ...options,
  });
}

export default createSocket;
