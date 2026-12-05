import { io } from 'socket.io-client';

const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL ||
  (typeof window !== 'undefined' && window.location.origin ? window.location.origin : 'http://localhost:5000');

export const socket = io(SOCKET_URL, {
  autoConnect: false,
  transports: ['websocket', 'polling'],
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000
});

let realtimeSupportedPromise = null;

async function checkRealtimeSupported() {
  if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return false;
  }
  if (!realtimeSupportedPromise) {
    realtimeSupportedPromise = fetch(`${SOCKET_URL}/health`, { method: 'GET' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => Boolean(data?.realtime))
      .catch(() => false);
  }
  return realtimeSupportedPromise;
}

export async function ensureSocketConnected(timeoutMs = 3000) {
  if (socket.connected) return true;
  const supported = await checkRealtimeSupported();
  if (!supported) return false;
  if (socket.connected) return true;

  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      socket.off('connect', onConnect);
      clearTimeout(timer);
      resolve(ok);
    };
    const onConnect = () => done(true);
    const timer = setTimeout(() => done(socket.connected), timeoutMs);
    socket.on('connect', onConnect);
    socket.connect();
  });
}

if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && navigator.onLine !== false) {
  checkRealtimeSupported().then((supported) => {
    if (supported && !socket.connected) {
      socket.connect();
    }
  });
}
