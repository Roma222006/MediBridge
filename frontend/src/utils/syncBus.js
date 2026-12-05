const SYNC_EVENT = 'medibridge:sync';
const CHANNEL_NAME = 'medibridge_sync';

let channel = null;
try {
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(CHANNEL_NAME);
  }
} catch {
  channel = null;
}

export function publishSync(topics = [], meta = {}) {
  const normalized = Array.isArray(topics) ? topics.filter(Boolean) : [topics].filter(Boolean);
  if (normalized.length === 0) return;

  const detail = { topics: normalized, meta, at: Date.now() };
  try {
    window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail }));
    if (normalized.includes('notifications')) {
      window.dispatchEvent(new Event('medibridge:notifications-updated'));
    }
    if (channel && !meta._fromBroadcast) {
      channel.postMessage(detail);
    }
  } catch {
    // Ignore broadcast errors in restricted frames
  }
}

export function subscribeSync(topics = [], handler) {
  if (typeof handler !== 'function') return () => {};
  const watchSet = new Set(Array.isArray(topics) ? topics : [topics]);

  const handleEvent = (e) => {
    const incoming = e?.detail?.topics || [];
    if (watchSet.size === 0 || watchSet.has('*') || incoming.some((t) => watchSet.has(t))) {
      handler(e.detail);
    }
  };

  window.addEventListener(SYNC_EVENT, handleEvent);

  const handleBroadcast = (msg) => {
    const incoming = msg?.data?.topics || [];
    if (watchSet.size === 0 || watchSet.has('*') || incoming.some((t) => watchSet.has(t))) {
      handler(msg.data);
    }
  };
  if (channel) {
    channel.addEventListener('message', handleBroadcast);
  }

  return () => {
    window.removeEventListener(SYNC_EVENT, handleEvent);
    if (channel) {
      channel.removeEventListener('message', handleBroadcast);
    }
  };
}

export function attachSocketSync(socket) {
  if (!socket || socket.__syncAttached) return () => {};
  socket.__syncAttached = true;

  const handlers = {
    sync_invalidated: (payload) => publishSync(payload?.topics || ['dashboard'], payload),
    appointment_updated: (payload) =>
      publishSync(['appointments', 'schedules', 'dashboard', 'notifications', 'reports'], payload),
    slot_status_changed: (payload) => publishSync(['schedules', 'appointments', 'dashboard'], payload),
    doctor_leave_announced: (payload) =>
      publishSync(['leaves', 'schedules', 'appointments', 'doctors', 'dashboard', 'notifications'], payload),
    bed_capacity_updated: (payload) => publishSync(['beds', 'dashboard', 'reports'], payload),
    new_referral_received: (payload) => publishSync(['referrals', 'dashboard', 'notifications', 'reports'], payload)
  };

  for (const [evt, fn] of Object.entries(handlers)) {
    socket.on(evt, fn);
  }

  return () => {
    for (const [evt, fn] of Object.entries(handlers)) {
      socket.off(evt, fn);
    }
    socket.__syncAttached = false;
  };
}
