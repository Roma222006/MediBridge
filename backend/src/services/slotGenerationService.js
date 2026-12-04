const Slot = require('../models/Slot');
const Service = require('../models/Service');
const Hospital = require('../models/Hospital');
const DoctorLeave = require('../models/DoctorLeave');
const { getTodayIST, addDaysToDateStr, timeToMinutes, minutesToTime, intervalsOverlap, parseSlotStartTimestampMs } = require('../utils/dateTime');
const { invalidatePublicSearchCache } = require('../utils/publicCache');

const DEFAULT_SCHEDULE_CONFIG = {
  slotDurationMinutes: 30,
  maxDailyCapacity: 24,
  sessions: {
    morning: { enabled: true, start: '09:00', end: '12:00' },
    afternoon: { enabled: true, start: '12:00', end: '16:00' },
    evening: { enabled: true, start: '16:00', end: '18:00' }
  },
  breaks: [{ start: '13:00', end: '14:00' }],
  unavailableDates: []
};

function mergeScheduleConfig(raw = {}) {
  const s = raw || {};
  const normalizedBreaks = Array.isArray(s.breaks)
    ? s.breaks
        .map((b) => ({
          start: b?.startTime || b?.start,
          end: b?.endTime || b?.end
        }))
        .filter((b) => b.start && b.end)
    : DEFAULT_SCHEDULE_CONFIG.breaks;

  return {
    slotDurationMinutes: Math.max(10, Math.min(120, Number(s.slotDurationMinutes) || DEFAULT_SCHEDULE_CONFIG.slotDurationMinutes)),
    maxDailyCapacity: Math.max(1, Math.min(100, Number(s.maxDailyCapacity) || DEFAULT_SCHEDULE_CONFIG.maxDailyCapacity)),
    sessions: {
      morning: {
        enabled: s.sessions?.morning?.enabled !== false,
        start: s.sessions?.morning?.startTime || s.sessions?.morning?.start || DEFAULT_SCHEDULE_CONFIG.sessions.morning.start,
        end: s.sessions?.morning?.endTime || s.sessions?.morning?.end || DEFAULT_SCHEDULE_CONFIG.sessions.morning.end
      },
      afternoon: {
        enabled: s.sessions?.afternoon?.enabled !== false,
        start: s.sessions?.afternoon?.startTime || s.sessions?.afternoon?.start || DEFAULT_SCHEDULE_CONFIG.sessions.afternoon.start,
        end: s.sessions?.afternoon?.endTime || s.sessions?.afternoon?.end || DEFAULT_SCHEDULE_CONFIG.sessions.afternoon.end
      },
      evening: {
        enabled: s.sessions?.evening?.enabled !== false,
        start: s.sessions?.evening?.startTime || s.sessions?.evening?.start || DEFAULT_SCHEDULE_CONFIG.sessions.evening.start,
        end: s.sessions?.evening?.endTime || s.sessions?.evening?.end || DEFAULT_SCHEDULE_CONFIG.sessions.evening.end
      }
    },
    breaks: normalizedBreaks,
    unavailableDates: Array.isArray(s.unavailableDates) ? s.unavailableDates : []
  };
}

function buildDailyWindowsFromConfig(scheduleConfig) {
  const cfg = mergeScheduleConfig(scheduleConfig);
  const windows = [];
  const duration = cfg.slotDurationMinutes;
  const sessionList = [cfg.sessions.morning, cfg.sessions.afternoon, cfg.sessions.evening];

  for (const session of sessionList) {
    if (!session.enabled) continue;
    let cursor = timeToMinutes(session.start);
    const endMin = timeToMinutes(session.end);
    while (cursor + duration <= endMin && windows.length < cfg.maxDailyCapacity) {
      const startTime = minutesToTime(cursor);
      const endTime = minutesToTime(cursor + duration);
      const hitsBreak = cfg.breaks.some(
        (b) => b?.start && b?.end && intervalsOverlap(startTime, endTime, b.start, b.end)
      );
      if (!hitsBreak) {
        windows.push([startTime, endTime]);
      }
      cursor += duration;
    }
  }
  return windows;
}

async function generateSlotsForDoctor({
  doctor,
  hospitalId,
  serviceId = null,
  startDate = null,
  daysCount = 5,
  consultationType = 'consultation_in_person',
  alternateTeleconsult = false
}) {
  if (!doctor || !hospitalId) {
    throw new Error('Doctor and hospitalId are required for slot generation.');
  }

  let resolvedServiceId = serviceId;
  if (!resolvedServiceId) {
    const matchingService =
      (await Service.findOne({ hospitalId, specialty: doctor.specialty, isActive: true }).lean()) ||
      (await Service.findOne({ hospitalId, isActive: true }).lean());
    if (!matchingService) {
      const err = new Error('No active consultation service configured for this hospital.');
      err.code = 'SERVICE_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }
    resolvedServiceId = matchingService._id;
  }

  const baseDate = startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? startDate : getTodayIST(0);
  const safeDays = Math.max(1, Math.min(30, Number(daysCount) || 5));
  const cfg = mergeScheduleConfig(doctor.scheduleConfig);
  const windows = buildDailyWindowsFromConfig(cfg);
  const availableDays = Array.isArray(doctor.availableDays) && doctor.availableDays.length > 0
    ? doctor.availableDays
    : [1, 2, 3, 4, 5, 6];

  const dates = [];
  for (let i = 0; i < safeDays; i++) {
    dates.push(addDaysToDateStr(baseDate, i));
  }

  const [activeLeaves, existingSlots, hospitalDoc] = await Promise.all([
    DoctorLeave.find({
      hospitalId,
      doctorId: doctor._id,
      status: 'ACTIVE',
      startDate: { $lte: dates[dates.length - 1] },
      endDate: { $gte: dates[0] }
    }).lean(),
    Slot.find({
      hospitalId,
      doctorId: doctor._id,
      date: { $in: dates }
    }).lean(),
    Hospital.findById(hospitalId).select('workspaceData').lean()
  ]);

  const hospitalSettings = hospitalDoc?.workspaceData?.settings || {};
  const opdSchedule = hospitalSettings.opdSchedule || null;
  const telemedicineEnabled = hospitalSettings.enableTelemedicine !== false;

  const existingByDate = new Map();
  existingSlots.forEach((sl) => {
    if (!existingByDate.has(sl.date)) existingByDate.set(sl.date, []);
    existingByDate.get(sl.date).push(sl);
  });

  const docsToInsert = [];
  let windowCounter = 0;
  for (const dateStr of dates) {
    const dow = new Date(`${dateStr}T10:00:00Z`).getUTCDay();
    if (!availableDays.includes(dow)) continue;
    if (cfg.unavailableDates.includes(dateStr)) continue;

    // Enforce structured hospital OPD weekday hours when configured (S-04)
    const opdDayCfg = opdSchedule ? (opdSchedule[dow] || opdSchedule[String(dow)]) : null;
    if (opdDayCfg && opdDayCfg.enabled === false) continue;
    const opdStartMin = opdDayCfg?.start ? timeToMinutes(opdDayCfg.start) : null;
    const opdEndMin = opdDayCfg?.end ? timeToMinutes(opdDayCfg.end) : null;

    const fullDayLeave = activeLeaves.some(
      (lv) => lv.startDate <= dateStr && lv.endDate >= dateStr && !lv.startTime && !lv.endTime
    );
    if (fullDayLeave) continue;

    const existingOnDate = existingByDate.get(dateStr) || [];
    const dailyCount = existingOnDate.length;
    let addedToday = 0;

    for (const [startTime, endTime] of windows) {
      if (dailyCount + addedToday >= cfg.maxDailyCapacity) break;

      if (Number.isFinite(opdStartMin) && Number.isFinite(opdEndMin)) {
        const sMin = timeToMinutes(startTime);
        const eMin = timeToMinutes(endTime);
        if (sMin < opdStartMin || eMin > opdEndMin) continue;
      }

      const blockedByPartialLeave = activeLeaves.some(
        (lv) =>
          lv.startDate <= dateStr &&
          lv.endDate >= dateStr &&
          lv.startTime &&
          lv.endTime &&
          intervalsOverlap(lv.startTime, lv.endTime, startTime, endTime)
      );
      if (blockedByPartialLeave) continue;

      const overlapsExisting = existingOnDate.some((sl) =>
        intervalsOverlap(sl.startTime, sl.endTime, startTime, endTime)
      );
      if (overlapsExisting) continue;

      const slotStartMs = parseSlotStartTimestampMs(dateStr, startTime);
      if (Number.isFinite(slotStartMs) && slotStartMs <= Date.now()) continue;

      const rawType = alternateTeleconsult && windowCounter % 4 === 3
        ? 'consultation_tele'
        : consultationType;
      const slotType = !telemedicineEnabled && rawType === 'consultation_tele'
        ? 'consultation_in_person'
        : rawType;
      windowCounter++;

      docsToInsert.push({
        hospitalId,
        doctorId: doctor._id,
        serviceId: resolvedServiceId,
        date: dateStr,
        startTime,
        endTime,
        type: slotType,
        status: 'AVAILABLE'
      });
      addedToday++;
    }
  }

  let inserted = [];
  if (docsToInsert.length > 0) {
    inserted = await Slot.insertMany(docsToInsert);
    invalidatePublicSearchCache();
  }

  return {
    createdCount: inserted.length,
    datesProcessed: dates.length,
    scheduleConfig: cfg,
    slots: inserted
  };
}

module.exports = {
  DEFAULT_SCHEDULE_CONFIG,
  mergeScheduleConfig,
  buildDailyWindowsFromConfig,
  generateSlotsForDoctor
};
