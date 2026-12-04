export function parseSlotStartTimestampMs(dateStr, startTimeStr) {
  if (!dateStr || !startTimeStr) return NaN;
  const normalizedTime = String(startTimeStr).length === 5 ? `${startTimeStr}:00` : String(startTimeStr);
  return Date.parse(`${dateStr}T${normalizedTime}+05:30`);
}

export function parseSlotEndTimestampMs(dateStr, startTimeStr, endTimeStr) {
  const startMs = parseSlotStartTimestampMs(dateStr, startTimeStr);
  if (!Number.isFinite(startMs)) return NaN;
  if (!endTimeStr) return startMs + 30 * 60 * 1000;
  const endMs = parseSlotStartTimestampMs(dateStr, endTimeStr);
  if (!Number.isFinite(endMs)) return startMs + 30 * 60 * 1000;
  return endMs <= startMs ? endMs + 24 * 60 * 60 * 1000 : endMs;
}

export function isSlotBookableClient(slot, cutoffMinutes = 30, nowMs = Date.now()) {
  if (!slot || !slot.date || !slot.startTime) return false;
  if (slot.isBookable === false || slot.cutoffBlocked === true) return false;
  const startMs = parseSlotStartTimestampMs(slot.date, slot.startTime);
  if (!Number.isFinite(startMs)) return false;
  const safeCutoff = Number.isFinite(Number(cutoffMinutes)) ? Math.max(0, Number(cutoffMinutes)) : 30;
  return startMs > nowMs + safeCutoff * 60 * 1000;
}

export function isTeleconsultAppointment(appt) {
  return (
    appt?.type === 'consultation_tele' ||
    String(appt?.slotId?.type || '') === 'consultation_tele'
  );
}

export function hasRealVideoRoom(appt) {
  return Boolean(
    appt?._id &&
      (appt?.teleconsultSession?.roomId ||
        appt?.teleconsultSession?.roomUrl ||
        appt?.referenceNumber)
  );
}

export function canJoinVideoSession(appt, nowMs = Date.now()) {
  if (!isTeleconsultAppointment(appt) || !hasRealVideoRoom(appt)) return false;
  if (appt?.status === 'IN_CONSULTATION') return true;
  if (!['CONFIRMED', 'CHECKED_IN'].includes(appt?.status)) return false;
  const startMs = parseSlotStartTimestampMs(appt.date, appt.startTime);
  const endMs = parseSlotEndTimestampMs(appt.date, appt.startTime, appt.endTime);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return false;
  return nowMs >= startMs - 10 * 60 * 1000 && nowMs <= endMs + 15 * 60 * 1000;
}

export function isFutureVideoSession(appt, nowMs = Date.now()) {
  if (!isTeleconsultAppointment(appt)) return false;
  if (!['CONFIRMED', 'CHECKED_IN', 'REASSIGNMENT_PENDING'].includes(appt?.status)) return false;
  if (canJoinVideoSession(appt, nowMs)) return false;
  const startMs = parseSlotStartTimestampMs(appt.date, appt.startTime);
  return Number.isFinite(startMs) && nowMs < startMs - 10 * 60 * 1000;
}

export function classifyAppointmentBucket(appt, nowMs = Date.now()) {
  if (!appt) return 'upcoming';
  if (appt.status === 'CANCELLED') return 'cancelled';
  if (appt.status === 'COMPLETED' || appt.status === 'NO_SHOW') return 'past';
  if (appt.status === 'IN_CONSULTATION') return 'upcoming';
  const endMs = parseSlotEndTimestampMs(appt.date, appt.startTime, appt.endTime);
  if (Number.isFinite(endMs) && endMs < nowMs) return 'past';
  return 'upcoming';
}
