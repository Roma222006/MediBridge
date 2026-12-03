import { io } from 'socket.io-client';

const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL ||
  (typeof window !== 'undefined' && window.location.origin ? window.location.origin : 'http://localhost:5000');

export const socket = io(SOCKET_URL, {
  autoConnect: false,
  transports: ['websocket', 'polling']
});

if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && navigator.onLine !== false) {
  fetch(`${SOCKET_URL}/health`, { method: 'GET' })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data?.realtime) {
        socket.connect();
      }
    })
    .catch(() => {});
}
