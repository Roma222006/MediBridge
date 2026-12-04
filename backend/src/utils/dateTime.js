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

module.exports = {
  getISTNow,
  getTodayIST,
  addDaysToDateStr,
  timeToMinutes,
  minutesToTime,
  toIntervalMinutes,
  intervalsOverlap,
  datedIntervalsOverlap
};
