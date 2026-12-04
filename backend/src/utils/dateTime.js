function getISTNow() {
  return new Date(Date.now() + 5.5 * 3600 * 1000);
}

function getTodayIST(daysOffset = 0) {
  return new Date(Date.now() + 5.5 * 3600 * 1000 + daysOffset * 86400 * 1000)
    .toISOString()
    .split('T')[0];
}

function addDaysToDateStr(dateStr, days = 1) {
  const base = new Date(`${dateStr}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().split('T')[0];
}

function timeToMinutes(timeStr) {
  if (!timeStr || typeof timeStr !== 'string' || !timeStr.includes(':')) return 0;
  const [h, m] = timeStr.split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

function minutesToTime(totalMinutes) {
  const wrapped = ((Math.floor(totalMinutes) % 1440) + 1440) % 1440;
  const h = String(Math.floor(wrapped / 60)).padStart(2, '0');
  const m = String(wrapped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function toIntervalMinutes(startTime, endTime) {
  const start = timeToMinutes(startTime);
  let end = timeToMinutes(endTime);
  if (end <= start) {
    end += 1440;
  }
  return [start, end];
}

/**
 * Checks whether two [startTime, endTime] windows overlap, including midnight-crossing windows.
 */
function intervalsOverlap(start1, end1, start2, end2) {
  const [s1, e1] = toIntervalMinutes(start1, end1);
  const [s2, e2] = toIntervalMinutes(start2, end2);

  if (Math.max(s1, s2) < Math.min(e1, e2)) {
    return true;
  }

  // Handle wrap-around comparison when one interval crosses midnight into early morning of the other
  if (e1 > 1440 && Math.max(s1 - 1440, s2) < Math.min(e1 - 1440, e2)) {
    return true;
  }
  if (e2 > 1440 && Math.max(s1, s2 - 1440) < Math.min(e1, e2 - 1440)) {
    return true;
  }
  return false;
}

/**
 * Checks overlap between two dated intervals (YYYY-MM-DD + HH:mm-HH:mm),
 * cleanly supporting midnight-crossing slots spilling into the next calendar date.
 */
function datedIntervalsOverlap(date1, start1, end1, date2, start2, end2) {
  if (!date1 || !date2) {
    return intervalsOverlap(start1, end1, start2, end2);
  }
  const dayMs1 = Date.parse(`${date1}T00:00:00Z`);
  const dayMs2 = Date.parse(`${date2}T00:00:00Z`);
  if (!Number.isFinite(dayMs1) || !Number.isFinite(dayMs2)) {
    return intervalsOverlap(start1, end1, start2, end2);
  }
  const baseMin1 = Math.floor(dayMs1 / 60000);
  const baseMin2 = Math.floor(dayMs2 / 60000);
  const [s1, e1] = toIntervalMinutes(start1, end1);
  const [s2, e2] = toIntervalMinutes(start2, end2);
  return Math.max(baseMin1 + s1, baseMin2 + s2) < Math.min(baseMin1 + e1, baseMin2 + e2);
}

function parseSlotStartTimestampMs(dateStr, startTimeStr) {
  if (!dateStr || !startTimeStr) return NaN;
  const normalizedTime = startTimeStr.length === 5 ? `${startTimeStr}:00` : startTimeStr;
  return Date.parse(`${dateStr}T${normalizedTime}+05:30`);
}

function isSlotBookable(dateStr, startTimeStr, cutoffMinutes = 30, nowMs = Date.now()) {
  const startMs = parseSlotStartTimestampMs(dateStr, startTimeStr);
  if (!Number.isFinite(startMs)) return false;
  const safeCutoff = Number.isFinite(Number(cutoffMinutes)) ? Math.max(0, Number(cutoffMinutes)) : 30;
  return startMs > nowMs + safeCutoff * 60 * 1000;
}

function getDateDayOfWeek(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const ms = Date.parse(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).getUTCDay();
}

function validateSlotAgainstDoctorSchedule({ doctor, slot, consultationMode = null }) {
  if (!doctor || !slot) return { valid: true };
  if (doctor.isActive === false) {
    return {
      valid: false,
      code: 'DOCTOR_INACTIVE',
      statusCode: 400,
      message: 'Selected doctor is currently inactive.'
    };
  }
  if (doctor.isOnDuty === false) {
    return {
      valid: false,
      code: 'DOCTOR_OFF_DUTY',
      statusCode: 400,
      message: 'Selected doctor is currently off duty for new bookings.'
    };
  }

  if (slot.type !== 'procedure_scan') {
    const requestedMode =
      consultationMode || (slot.type === 'consultation_tele' ? 'teleconsult' : 'in_person');
    const allowsTele =
      doctor.teleconsultAvailable !== false && doctor.consultModes?.teleconsult !== false;
    const allowsInPerson =
      doctor.inPersonAvailable !== false && doctor.consultModes?.inPerson !== false;

    if (requestedMode === 'teleconsult' && !allowsTele) {
      return {
        valid: false,
        code: 'CONSULT_MODE_UNAVAILABLE',
        statusCode: 400,
        message: 'Selected doctor does not offer teleconsultations.'
      };
    }
    if (requestedMode === 'in_person' && !allowsInPerson) {
      return {
        valid: false,
        code: 'CONSULT_MODE_UNAVAILABLE',
        statusCode: 400,
        message: 'Selected doctor does not offer in-person consultations.'
      };
    }
  }

  const availableDays =
    Array.isArray(doctor.availableDays) && doctor.availableDays.length > 0
      ? doctor.availableDays
      : [1, 2, 3, 4, 5, 6];
  const dow = getDateDayOfWeek(slot.date);
  if (dow !== null && !availableDays.includes(dow)) {
    return {
      valid: false,
      code: 'OUTSIDE_AVAILABILITY_WINDOW',
      statusCode: 400,
      message: 'Doctor does not have consultation availability on this day of the week.'
    };
  }

  const unavailableDates = Array.isArray(doctor.scheduleConfig?.unavailableDates)
    ? doctor.scheduleConfig.unavailableDates
    : [];
  if (unavailableDates.includes(slot.date)) {
    return {
      valid: false,
      code: 'OUTSIDE_AVAILABILITY_WINDOW',
      statusCode: 400,
      message: 'Doctor is marked unavailable on the selected date.'
    };
  }

  const sessions = doctor.scheduleConfig?.sessions;
  if (sessions && typeof sessions === 'object') {
    const [slotS, slotE] = toIntervalMinutes(slot.startTime, slot.endTime);
    let matchesEnabledSession = false;

    for (const key of ['morning', 'afternoon', 'evening', 'night']) {
      const sess = sessions[key];
      if (!sess || sess.enabled === false) continue;
      const sStart = sess.startTime || sess.start;
      const sEnd = sess.endTime || sess.end;
      if (!sStart || !sEnd) continue;
      const [sessS, sessE] = toIntervalMinutes(sStart, sEnd);
      if (
        (slotS >= sessS && slotE <= sessE) ||
        (sessE > 1440 && slotS + 1440 >= sessS && slotE + 1440 <= sessE)
      ) {
        matchesEnabledSession = true;
        break;
      }
    }

    if (!matchesEnabledSession) {
      return {
        valid: false,
        code: 'OUTSIDE_AVAILABILITY_WINDOW',
        statusCode: 400,
        message: "Selected slot is outside the doctor's configured availability window."
      };
    }

    const breaks = Array.isArray(doctor.scheduleConfig?.breaks) ? doctor.scheduleConfig.breaks : [];
    const hitsBreak = breaks.some((brk) => {
      const bStart = brk?.startTime || brk?.start;
      const bEnd = brk?.endTime || brk?.end;
      if (!bStart || !bEnd) return false;
      return intervalsOverlap(slot.startTime, slot.endTime, bStart, bEnd);
    });
    if (hitsBreak) {
      return {
        valid: false,
        code: 'OUTSIDE_AVAILABILITY_WINDOW',
        statusCode: 400,
        message: "Selected slot falls during the doctor's scheduled break."
      };
    }
  }

  return { valid: true };
}

module.exports = {
  getISTNow,
  getTodayIST,
  addDaysToDateStr,
  timeToMinutes,
  minutesToTime,
  toIntervalMinutes,
  intervalsOverlap,
  datedIntervalsOverlap,
  parseSlotStartTimestampMs,
  isSlotBookable,
  getDateDayOfWeek,
  validateSlotAgainstDoctorSchedule
};
