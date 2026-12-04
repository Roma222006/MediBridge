const Hospital = require('../models/Hospital');
const BedReport = require('../models/BedReport');
const AuditLog = require('../models/AuditLog');
const { getBedStaleThresholdMinutes } = require('../utils/operationalSettings');
const { invalidatePublicSearchCache } = require('../utils/publicCache');
const { maskActorLabel } = require('../utils/adminDto');

const DEFAULT_STALE_THRESHOLD_MINUTES = 120;

function formatBedAge(reportedAt, nowMs = Date.now()) {
  if (!reportedAt) return 'Unknown';
  const ts = new Date(reportedAt).getTime();
  if (!Number.isFinite(ts)) return 'Unknown';
  const diffMinutes = Math.max(0, Math.floor((nowMs - ts) / 60000));
  if (diffMinutes < 60) {
    return `${diffMinutes} min`;
  }
  const totalHours = Math.floor(diffMinutes / 60);
  const remMinutes = diffMinutes % 60;
  if (totalHours < 24) {
    return remMinutes > 0 ? `${totalHours} h ${remMinutes} min` : `${totalHours} h`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days} d ${remHours} h` : `${days} d`;
}

function formatStaleBannerAge(reportedAt, nowMs = Date.now()) {
  if (!reportedAt) return 'no bed reports yet';
  const ts = new Date(reportedAt).getTime();
  if (!Number.isFinite(ts)) return 'unknown time';
  const diffMinutes = Math.max(0, Math.floor((nowMs - ts) / 60000));
  if (diffMinutes < 60) return `${diffMinutes} minutes ago`;
  const totalHours = Math.floor(diffMinutes / 60);
  if (totalHours < 24) {
    return totalHours === 1 ? '1 hour ago' : `${totalHours} hours ago`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  if (remHours > 0) {
    return `${days} ${days === 1 ? 'day' : 'days'} ${remHours} h ago`;
  }
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

function formatReportTimestamp(dateVal) {
  if (!dateVal) return '—';
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return '—';
  // Format "04 Dec 2026 10:59" in Asia/Kolkata
  const datePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(d);
  const timePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(d);
  return `${datePart} ${timePart}`;
}

function buildError(message, code, statusCode) {
  const err = new Error(message);
  err.code = code;
  err.statusCode = statusCode;
  return err;
}

function normalizeWardInput(wardName, input, current = { total: 0, available: 0 }) {
  if (!input || typeof input !== 'object') return null;
  const total = input.total !== undefined ? Number(input.total) : Number(current.total || 0);
  let available;
  if (input.available !== undefined) {
    available = Number(input.available);
  } else if (input.occupied !== undefined || input.reserved !== undefined) {
    const occ = Number(input.occupied || 0);
    const resv = Number(input.reserved || 0);
    if (!Number.isFinite(occ) || occ < 0 || !Number.isFinite(resv) || resv < 0) {
      throw buildError(`Invalid ${wardName} occupied count.`, 'INVALID_BED_COUNTS', 422);
    }
    available = total - occ - resv;
  } else {
    available = Number(current.available || 0);
  }

  if (
    !Number.isFinite(total) ||
    !Number.isFinite(available) ||
    !Number.isInteger(total) ||
    !Number.isInteger(available) ||
    total < 0 ||
    available < 0 ||
    available > total
  ) {
    throw buildError(
      `Invalid ${wardName} bed counts: available must be an integer between 0 and total.`,
      'INVALID_BED_COUNTS',
      422
    );
  }

  return {
    ward: wardName,
    total,
    available,
    occupied: total - available
  };
}

function serializeWardSummary(wardName, doc, fallbackCapacity, staleThresholdMinutes, nowMs) {
  const total = doc ? Number(doc.total) : Number(fallbackCapacity?.total || 0);
  const available = doc ? Number(doc.available) : Number(fallbackCapacity?.available || 0);
  const occupied = Math.max(0, total - available);
  const reportedAt = doc?.reportedAt || fallbackCapacity?.lastUpdated || null;
  const reportedByLabel = doc?.reportedByLabel || 'Hospital Admin';
  const ageMinutes = reportedAt ? Math.max(0, Math.floor((nowMs - new Date(reportedAt).getTime()) / 60000)) : null;
  const isStale = ageMinutes !== null ? ageMinutes > staleThresholdMinutes : false;
  const occupancyPct = total > 0 ? Number(((occupied / total) * 100).toFixed(1)) : 0;
  const availablePct = total > 0 ? Number(((available / total) * 100).toFixed(1)) : 0;
  const ageText = reportedAt ? formatBedAge(reportedAt, nowMs) : 'Not reported';

  return {
    ward: wardName,
    total,
    available,
    occupied,
    occupancyPct,
    availablePct,
    reportedAt,
    reportedAtFormatted: reportedAt ? formatReportTimestamp(reportedAt) : '—',
    reportedByLabel,
    ageMinutes,
    ageText,
    ageDisplay: reportedAt
      ? `Reported ${ageText} ago by ${reportedByLabel}, ${formatReportTimestamp(reportedAt)}`
      : 'No bed report recorded yet',
    isStale
  };
}

class BedService {
  async getLatestBedSummary(hospitalId, { nowMs = Date.now(), historyLimit = 5 } = {}) {
    const hospital = await Hospital.findById(hospitalId).lean();
    if (!hospital) {
      throw buildError('Hospital not found.', 'HOSPITAL_NOT_FOUND', 404);
    }

    const [staleThresholdMinutes, latestGeneral, latestIcu, recentReports] = await Promise.all([
      getBedStaleThresholdMinutes(),
      BedReport.findOne({ hospitalId, ward: 'GENERAL' }).sort({ reportedAt: -1, createdAt: -1 }).lean(),
      BedReport.findOne({ hospitalId, ward: 'ICU' }).sort({ reportedAt: -1, createdAt: -1 }).lean(),
      BedReport.find({ hospitalId }).sort({ reportedAt: -1, createdAt: -1 }).limit(historyLimit).lean()
    ]);

    const general = serializeWardSummary(
      'GENERAL',
      latestGeneral,
      hospital.bedCapacity?.general,
      staleThresholdMinutes,
      nowMs
    );
    const icu = serializeWardSummary(
      'ICU',
      latestIcu,
      hospital.bedCapacity?.icu,
      staleThresholdMinutes,
      nowMs
    );

    const latestAt = [general.reportedAt, icu.reportedAt]
      .filter(Boolean)
      .map((d) => new Date(d).getTime())
      .sort((a, b) => b - a)[0];

    const overallStale = Boolean(general.isStale || icu.isStale);
    const settings = hospital.workspaceData?.settings || {};
    const icuWarningThreshold =
      settings.icuWarningThreshold !== undefined ? Number(settings.icuWarningThreshold) : 2;
    const generalWarningBelowPct =
      settings.generalWarningBelowPct !== undefined ? Number(settings.generalWarningBelowPct) : 10;

    const icuLowWarning = icu.total > 0 && icu.available <= icuWarningThreshold;
    const generalLowWarning = general.total > 0 && general.availablePct < generalWarningBelowPct;

    return {
      hospitalId: hospital._id,
      general,
      icu,
      totalBeds: general.total + icu.total,
      totalAvailable: general.available + icu.available,
      totalOccupied: general.occupied + icu.occupied,
      staleThresholdMinutes,
      isStale: overallStale,
      latestReportedAt: latestAt ? new Date(latestAt) : null,
      staleBannerText: overallStale && latestAt ? `Stale: last reported ${formatStaleBannerAge(latestAt, nowMs)}` : null,
      warnings: {
        icuLow: icuLowWarning,
        generalLow: generalLowWarning,
        icuWarningThreshold,
        generalWarningBelowPct
      },
      history: recentReports.map((r) => ({
        _id: r._id,
        ward: r.ward,
        total: r.total,
        available: r.available,
        occupied: r.occupied,
        reportedAt: r.reportedAt,
        reportedAtFormatted: formatReportTimestamp(r.reportedAt),
        reportedByLabel: r.reportedByLabel || 'Hospital Admin'
      }))
    };
  }

  async recordBedReport(
    hospitalId,
    payload = {},
    { userId = null, actorRole = 'hospital_admin', idempotencyKey = null, io = null, reportedAtOverride = null, isDemo = false, seedBatch = null } = {}
  ) {
    const hospital = await Hospital.findById(hospitalId);
    if (!hospital) {
      throw buildError('Hospital not found.', 'HOSPITAL_NOT_FOUND', 404);
    }

    if (payload.version !== undefined) {
      const currentVer = Math.max(
        hospital.bedCapacity?.general?.version || 0,
        hospital.bedCapacity?.icu?.version || 0
      );
      if (Number(payload.version) !== currentVer) {
        throw buildError(
          `Bed capacity was modified by another administrator (current v${currentVer}). Please refresh.`,
          'BED_VERSION_CONFLICT',
          409
        );
      }
    }

    if (idempotencyKey) {
      const existing = await BedReport.findOne({
        hospitalId,
        idempotencyKey: {
          $in: [idempotencyKey, `${idempotencyKey}:GENERAL`, `${idempotencyKey}:ICU`]
        }
      }).lean();
      if (existing) {
        return this.getLatestBedSummary(hospitalId);
      }
    }

    const existingSummary = await this.getLatestBedSummary(hospitalId);
    const patches = [];

    if (payload.ward) {
      const wKey = String(payload.ward).toUpperCase();
      if (wKey !== 'GENERAL' && wKey !== 'ICU') {
        throw buildError('ward must be GENERAL or ICU.', 'INVALID_WARD', 422);
      }
      const cur = wKey === 'GENERAL' ? existingSummary.general : existingSummary.icu;
      patches.push(normalizeWardInput(wKey, payload, cur));
    } else {
      if (payload.general !== undefined) {
        patches.push(normalizeWardInput('GENERAL', payload.general, existingSummary.general));
      }
      if (payload.icu !== undefined) {
        patches.push(normalizeWardInput('ICU', payload.icu, existingSummary.icu));
      }
      if (patches.length === 0) {
        // Explicit re-report of current counts
        patches.push(
          normalizeWardInput('GENERAL', existingSummary.general, existingSummary.general),
          normalizeWardInput('ICU', existingSummary.icu, existingSummary.icu)
        );
      }
    }

    const now = reportedAtOverride ? new Date(reportedAtOverride) : new Date();
    const reportedByLabel = userId ? maskActorLabel(actorRole, userId) : 'Hospital Admin';

    for (const p of patches) {
      const docKey = idempotencyKey ? `${idempotencyKey}:${p.ward}` : null;
      await BedReport.create({
        hospitalId: hospital._id,
        ward: p.ward,
        total: p.total,
        available: p.available,
        occupied: p.occupied,
        reportedAt: now,
        reportedBy: userId || null,
        reportedByLabel,
        idempotencyKey: docKey,
        isDemo: Boolean(isDemo),
        seedBatch: seedBatch || null
      });

      const capKey = p.ward === 'GENERAL' ? 'general' : 'icu';
      hospital.bedCapacity[capKey].total = p.total;
      hospital.bedCapacity[capKey].available = p.available;
      hospital.bedCapacity[capKey].occupied = p.occupied;
      hospital.bedCapacity[capKey].reserved = 0;
      hospital.bedCapacity[capKey].version = (hospital.bedCapacity[capKey].version || 0) + 1;
      hospital.bedCapacity[capKey].lastUpdated = now;
    }

    await hospital.save();
    invalidatePublicSearchCache();

    await AuditLog.create({
      eventType: 'BED_REPORT_RECORDED',
      actorId: userId || null,
      actorRole: actorRole || 'hospital_admin',
      hospitalId: hospital._id,
      resourceType: 'BedReport',
      resourceId: hospital._id.toString(),
      action: 'RECORD_BED_REPORT',
      status: 'ALLOWED',
      beforeState: {
        generalAvailable: existingSummary.general.available,
        generalTotal: existingSummary.general.total,
        icuAvailable: existingSummary.icu.available,
        icuTotal: existingSummary.icu.total
      },
      afterState: {
        generalAvailable: hospital.bedCapacity.general.available,
        generalTotal: hospital.bedCapacity.general.total,
        icuAvailable: hospital.bedCapacity.icu.available,
        icuTotal: hospital.bedCapacity.icu.total
      },
      metadata: { wards: patches.map((p) => p.ward) }
    });

    if (io) {
      io.to(`hospital:${hospital._id}`).emit('availability_updated', {
        hospitalId: hospital._id,
        bedCapacity: hospital.bedCapacity
      });
      io.emit('hospital_bed_changed', {
        hospitalId: hospital._id,
        bedCapacity: hospital.bedCapacity
      });
    }

    return this.getLatestBedSummary(hospitalId);
  }
}

const bedService = new BedService();

module.exports = {
  bedService,
  formatBedAge,
  formatStaleBannerAge,
  formatReportTimestamp
};
