const mongoose = require('mongoose');
const Hospital = require('../models/Hospital');
const Doctor = require('../models/Doctor');
const Service = require('../models/Service');
const Slot = require('../models/Slot');
const DoctorLeave = require('../models/DoctorLeave');
const AuditLog = require('../models/AuditLog');
const { getCached, setCached, invalidatePublicSearchCache } = require('../utils/publicCache');
const config = require('../config');
const { getBedStaleThresholdMinutes, getBookingCutoffMinutes } = require('../utils/operationalSettings');
const { isSlotBookable, getTodayIST } = require('../utils/dateTime');
const { computeTwoStageSummary } = require('../utils/doctorVerification');

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function todayIstStr() {
  return getTodayIST(0);
}

class SearchService {
  async searchHospitals({
    lat,
    lng,
    radiusKm = 50,
    state,
    district,
    type,
    specialty,
    serviceQuery,
    scheme,
    maxPrice,
    emergency,
    availability,
    date,
    query,
    sortBy = 'distance',
    page = 1,
    limit = 15
  }) {
    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = Math.min(50, Math.max(1, parseInt(limit, 10) || 15));
    const skip = (parsedPage - 1) * parsedLimit;

    // Cache key strictly over public discovery parameters
    const cacheKey = JSON.stringify({
      lat: lat ?? null,
      lng: lng ?? null,
      radiusKm,
      state: state || null,
      district: district || null,
      type: type || null,
      specialty: specialty || null,
      serviceQuery: serviceQuery || null,
      scheme: scheme || null,
      maxPrice: maxPrice || null,
      emergency: emergency || null,
      availability: availability || null,
      date: date || null,
      query: query || null,
      sortBy,
      page: parsedPage,
      limit: parsedLimit
    });

    if (process.env.NODE_ENV !== 'test') {
      const cached = getCached(cacheKey);
      if (cached) return cached;
    }

    const hospitalFilter = {
      isVerified: true,
      approvalStatus: 'APPROVED',
      accountStatus: 'ACTIVE'
    };

    if (state && state !== 'all' && state !== 'ALL') {
      const safeState = escapeRegex(state.trim());
      hospitalFilter['address.state'] = new RegExp(`^${safeState}$`, 'i');
    }

    if (district && district !== 'all' && district !== 'ALL') {
      const cleanDist = district.trim();
      if (/^(bangalore|bengaluru)$/i.test(cleanDist)) {
        hospitalFilter['address.district'] = /^(Bengaluru|Bangalore)$/i;
      } else {
        const safeDist = escapeRegex(cleanDist);
        hospitalFilter['address.district'] = new RegExp(`^${safeDist}$`, 'i');
      }
    }

    if (type && type !== 'all' && type !== 'ALL') {
      hospitalFilter.type = type;
    }

    if (scheme && scheme !== 'all' && scheme !== 'ALL') {
      hospitalFilter.schemesSupported = scheme;
    }

    if (emergency === 'true' || emergency === '1' || emergency === 'only' || emergency === true) {
      hospitalFilter.emergencyAvailable = true;
    }

    const cleanQuery = query ? String(query).trim() : '';
    const hasCoordinates =
      lat !== undefined && lng !== undefined && lat !== '' && lng !== '' && !isNaN(Number(lat)) && !isNaN(Number(lng));

    if (cleanQuery) {
      const isBangaloreAlias = /^bangalore$/i.test(cleanQuery);
      const safeQ = escapeRegex(cleanQuery);
      const qRegex = isBangaloreAlias ? /(Bengaluru|Bangalore)/i : new RegExp(safeQ, 'i');
      const doctorMatchHospIds = await Doctor.distinct('hospitalId', {
        name: qRegex,
        isActive: true,
        verificationStatus: { $in: ['VERIFIED', 'DEMO_NOT_VERIFIED'] }
      });
      hospitalFilter.$or = [
        { name: qRegex },
        { 'address.city': qRegex },
        { 'address.district': qRegex },
        { 'address.area': qRegex },
        { 'address.state': qRegex },
        { departments: qRegex },
        { facilities: qRegex },
        ...(doctorMatchHospIds.length > 0 ? [{ _id: { $in: doctorMatchHospIds } }] : [])
      ];
    }

    // Pre-filter candidate hospital IDs when specialty / serviceQuery / maxPrice is requested
    // so pagination operates strictly AFTER matching specialty & fee constraints (fixes BUG-05).
    const parsedMaxPrice = maxPrice !== undefined && maxPrice !== '' ? parseFloat(maxPrice) : null;
    if (specialty || serviceQuery || parsedMaxPrice !== null) {
      const srvPreFilter = { isActive: true };
      const docPreFilter = {
        isActive: true,
        verificationStatus: { $in: ['VERIFIED', 'DEMO_NOT_VERIFIED'] }
      };

      if (specialty && specialty !== 'all') {
        const specRx = new RegExp(escapeRegex(specialty.trim()), 'i');
        srvPreFilter.specialty = specRx;
        docPreFilter.specialty = specRx;
      }
      if (serviceQuery) {
        const srvRx = new RegExp(escapeRegex(serviceQuery.trim()), 'i');
        srvPreFilter.$or = [{ name: srvRx }, { specialty: srvRx }];
        docPreFilter.specialty = docPreFilter.specialty || srvRx;
      }
      if (parsedMaxPrice !== null && !isNaN(parsedMaxPrice)) {
        srvPreFilter.price = { $lte: parsedMaxPrice };
        docPreFilter.consultationFee = { $lte: parsedMaxPrice };
      }

      const [srvHospitalIds, docHospitalIds] = await Promise.all([
        Service.distinct('hospitalId', srvPreFilter),
        serviceQuery ? Promise.resolve([]) : Doctor.distinct('hospitalId', docPreFilter)
      ]);

      const mergedIdsMap = new Map();
      [...srvHospitalIds, ...docHospitalIds].forEach((oid) => {
        if (oid) mergedIdsMap.set(oid.toString(), oid);
      });
      const candidateIds = Array.from(mergedIdsMap.values());

      if (candidateIds.length === 0) {
        const emptyRes = {
          results: [],
          pagination: { total: 0, page: parsedPage, limit: parsedLimit, pages: 1, hasMore: false }
        };
        if (process.env.NODE_ENV !== 'test') setCached(cacheKey, emptyRes, 15000);
        return emptyRes;
      }
      hospitalFilter._id = { $in: candidateIds };
    }

    const todayStr = date || todayIstStr();
    if (availability === 'has_slots') {
      const slotHospIds = await Slot.distinct('hospitalId', {
        status: 'AVAILABLE',
        date: { $gte: todayStr },
        ...(hospitalFilter._id ? { hospitalId: hospitalFilter._id } : {})
      });
      if (slotHospIds.length === 0) {
        return {
          results: [],
          pagination: { total: 0, page: parsedPage, limit: parsedLimit, pages: 1, hasMore: false }
        };
      }
      hospitalFilter._id = { $in: slotHospIds };
    }

    const listProjection = {
      name: 1,
      type: 1,
      address: 1,
      phone: 1,
      emergencyPhone: 1,
      schemesSupported: 1,
      bedCapacity: 1,
      emergencyAvailable: 1,
      isVerified: 1,
      approvalStatus: 1,
      accountStatus: 1,
      departments: 1,
      facilities: 1,
      operatingHours: 1,
      location: 1,
      updatedAt: 1,
      isDemo: 1
    };

    let hospitals = [];
    let hasMore = false;

    if (hasCoordinates) {
      const parsedLat = parseFloat(lat);
      const parsedLng = parseFloat(lng);
      const maxDistanceMeters = parseFloat(radiusKm) * 1000;

      try {
        const pipeline = [
          {
            $geoNear: {
              near: { type: 'Point', coordinates: [parsedLng, parsedLat] },
              distanceField: 'distanceMeters',
              maxDistance: maxDistanceMeters,
              spherical: true,
              query: hospitalFilter
            }
          },
          { $project: { ...listProjection, distanceMeters: 1 } },
          { $skip: skip },
          { $limit: parsedLimit + 1 }
        ];

        hospitals = await Hospital.aggregate(pipeline);
      } catch (geoErr) {
        // Fallback: safe Haversine calculation only if 2dsphere index unavailable in unit mock
        const fallbackQuery = { ...hospitalFilter };
        delete fallbackQuery.$text;
        const allHospitals = await Hospital.find(fallbackQuery, listProjection).lean();
        hospitals = allHospitals
          .map((h) => {
            const [hLng, hLat] = h.location.coordinates;
            const dLat = ((hLat - parsedLat) * Math.PI) / 180;
            const dLng = ((hLng - parsedLng) * Math.PI) / 180;
            const a =
              Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos((parsedLat * Math.PI) / 180) *
                Math.cos((hLat * Math.PI) / 180) *
                Math.sin(dLng / 2) *
                Math.sin(dLng / 2);
            const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
            return { ...h, distanceMeters: 6371000 * c };
          })
          .filter((h) => h.distanceMeters <= maxDistanceMeters)
          .sort((a, b) => a.distanceMeters - b.distanceMeters)
          .slice(skip, skip + parsedLimit + 1);
      }
    } else {
      hospitals = await Hospital.find(hospitalFilter, listProjection)
        .sort({ isVerified: -1, name: 1 })
        .skip(skip)
        .limit(parsedLimit + 1)
        .maxTimeMS(5000)
        .lean();

      // If $text returned zero results on partial prefix search (e.g. "Kov"), fallback once to anchored/safe regex
      if (hospitals.length === 0 && hospitalFilter.$text && cleanQuery) {
        const regexFilter = { ...hospitalFilter };
        delete regexFilter.$text;
        const qRegex = new RegExp(escapeRegex(cleanQuery), 'i');
        regexFilter.$or = [
          { name: qRegex },
          { 'address.city': qRegex },
          { 'address.district': qRegex },
          { 'address.state': qRegex },
          { departments: qRegex }
        ];
        hospitals = await Hospital.find(regexFilter, listProjection)
          .sort({ name: 1 })
          .skip(skip)
          .limit(parsedLimit + 1)
          .lean();
      }
    }

    if (hospitals.length > parsedLimit) {
      hasMore = true;
      hospitals = hospitals.slice(0, parsedLimit);
    }

    if (hospitals.length === 0) {
      const emptyRes = {
        results: [],
        pagination: { total: skip, page: parsedPage, limit: parsedLimit, pages: parsedPage, hasMore: false }
      };
      if (process.env.NODE_ENV !== 'test') setCached(cacheKey, emptyRes, 15000);
      return emptyRes;
    }

    // Batch queries limited strictly to the current page (<= 15 hospitals)
    const hospitalIds = hospitals.map((h) => h._id);

    const serviceFilter = { hospitalId: { $in: hospitalIds }, isActive: true };
    if (specialty && specialty !== 'all') {
      serviceFilter.specialty = new RegExp(escapeRegex(specialty.trim()), 'i');
    }
    if (serviceQuery) {
      serviceFilter.name = new RegExp(escapeRegex(serviceQuery.trim()), 'i');
    }
    if (parsedMaxPrice !== null && !isNaN(parsedMaxPrice)) {
      serviceFilter.price = { $lte: parsedMaxPrice };
    }

    const doctorFilter = {
      hospitalId: { $in: hospitalIds },
      isActive: true,
      verificationStatus: { $in: ['VERIFIED', 'DEMO_NOT_VERIFIED'] }
    };
    if (specialty && specialty !== 'all') {
      doctorFilter.specialty = new RegExp(escapeRegex(specialty.trim()), 'i');
    }
    if (parsedMaxPrice !== null && !isNaN(parsedMaxPrice)) {
      doctorFilter.consultationFee = { $lte: parsedMaxPrice };
    }

    // Also match Service IDs for service-specific next-available slot lookup when serviceQuery/specialty set
    const [batchServices, batchDoctors, allServicesForBadges] = await Promise.all([
      Service.find(serviceFilter, 'hospitalId name specialty price operatingDays').lean(),
      Doctor.find(doctorFilter, 'hospitalId name specialty consultationFee verificationStatus').lean(),
      Service.find({ hospitalId: { $in: hospitalIds }, isActive: true }, 'hospitalId specialty').lean()
    ]);

    const matchingServiceIds = (specialty || serviceQuery || parsedMaxPrice !== null)
      ? batchServices.map((s) => s._id)
      : null;

    const offDutyDoctorIds = await Doctor.distinct('_id', { isOnDuty: false });

    const slotMatchStage = {
      hospitalId: { $in: hospitalIds },
      status: 'AVAILABLE',
      date: { $gte: todayStr },
      ...(offDutyDoctorIds.length > 0 ? { doctorId: { $nin: offDutyDoctorIds } } : {})
    };
    if (matchingServiceIds && matchingServiceIds.length > 0 && (serviceQuery || specialty)) {
      slotMatchStage.serviceId = { $in: matchingServiceIds };
    }

    const candidateSlots = await Slot.find(slotMatchStage)
      .select('_id hospitalId date startTime type')
      .sort({ date: 1, startTime: 1 })
      .lean();

    const [cutoffMinutes, staleThresholdMinutes] = await Promise.all([
      getBookingCutoffMinutes(),
      getBedStaleThresholdMinutes()
    ]);
    const nowMs = Date.now();
    const servicesByHospital = new Map();
    const doctorsByHospital = new Map();
    const nextSlotByHospital = new Map();
    const specsByHospital = new Map();

    for (const s of candidateSlots) {
      if (!isSlotBookable(s.date, s.startTime, cutoffMinutes, nowMs)) continue;
      const hIdStr = s.hospitalId.toString();
      const existing = nextSlotByHospital.get(hIdStr);
      if (!existing) {
        nextSlotByHospital.set(hIdStr, {
          nextSlot: { _id: s._id, date: s.date, startTime: s.startTime, type: s.type },
          availableSlotsCount: 1
        });
      } else {
        existing.availableSlotsCount += 1;
      }
    }

    allServicesForBadges.forEach((s) => {
      const hId = s.hospitalId.toString();
      if (!specsByHospital.has(hId)) specsByHospital.set(hId, new Set());
      if (s.specialty) specsByHospital.get(hId).add(s.specialty);
    });

    batchServices.forEach((s) => {
      const hId = s.hospitalId.toString();
      if (!servicesByHospital.has(hId)) servicesByHospital.set(hId, []);
      servicesByHospital.get(hId).push(s);
    });

    batchDoctors.forEach((d) => {
      const hId = d.hospitalId.toString();
      if (!doctorsByHospital.has(hId)) doctorsByHospital.set(hId, []);
      doctorsByHospital.get(hId).push(d);
    });
    const results = [];

    for (const hospital of hospitals) {
      const hIdStr = hospital._id.toString();
      const services = servicesByHospital.get(hIdStr) || [];
      const doctors = doctorsByHospital.get(hIdStr) || [];
      const slotSummary = nextSlotByHospital.get(hIdStr) || { nextSlot: null, availableSlotsCount: 0 };

      const lastUpdated = hospital.bedCapacity?.general?.lastUpdated || hospital.updatedAt;
      const minutesAgo = Math.max(0, Math.floor((nowMs - new Date(lastUpdated).getTime()) / (60 * 1000)));
      const isStale = minutesAgo > staleThresholdMinutes;

      const distanceKm =
        hospital.distanceMeters !== undefined ? parseFloat((hospital.distanceMeters / 1000).toFixed(1)) : null;

      const prices = [
        ...services.map((s) => s.price).filter((p) => typeof p === 'number' && p > 0),
        ...doctors.map((d) => d.consultationFee).filter((p) => typeof p === 'number' && p > 0)
      ];
      const minPrice = prices.length > 0 ? Math.min(...prices) : 0;

      const specialities = Array.from(
        specsByHospital.get(hIdStr) || new Set(hospital.departments || [])
      ).slice(0, 4);

      results.push({
        id: hospital._id,
        name: hospital.name,
        type: hospital.type,
        address: hospital.address,
        phone: hospital.phone,
        emergencyPhone: hospital.emergencyPhone,
        schemesSupported: hospital.schemesSupported,
        emergencyAvailable: hospital.emergencyAvailable !== false,
        isVerified: !!hospital.isVerified,
        isDemo: !!hospital.isDemo,
        operatingHours: hospital.operatingHours || '24/7 Emergency & OPD',
        specialties: specialities,
        facilities: (hospital.facilities || []).slice(0, 4),
        bedCapacity: {
          general: {
            total: hospital.bedCapacity?.general?.total || 0,
            occupied: hospital.bedCapacity?.general?.occupied || 0,
            available: hospital.bedCapacity?.general?.available || 0,
            lastUpdated: hospital.bedCapacity?.general?.lastUpdated || lastUpdated,
            minutesAgo: Math.max(
              0,
              Math.floor((nowMs - new Date(hospital.bedCapacity?.general?.lastUpdated || lastUpdated).getTime()) / 60000)
            )
          },
          icu: {
            total: hospital.bedCapacity?.icu?.total || 0,
            occupied: hospital.bedCapacity?.icu?.occupied || 0,
            available: hospital.bedCapacity?.icu?.available || 0,
            lastUpdated: hospital.bedCapacity?.icu?.lastUpdated || lastUpdated,
            minutesAgo: Math.max(
              0,
              Math.floor((nowMs - new Date(hospital.bedCapacity?.icu?.lastUpdated || lastUpdated).getTime()) / 60000)
            )
          },
          lastUpdated,
          minutesAgo,
          isStale
        },
        distanceKm,
        servicesCount: services.length,
        servicesSample: services.slice(0, 3).map((s) => ({
          id: s._id,
          name: s.name,
          specialty: s.specialty,
          price: s.price
        })),
        doctorsCount: doctors.length,
        minPrice,
        availableSlotsCount: slotSummary.availableSlotsCount,
        nextAvailableSlot: slotSummary.nextSlot
          ? {
              id: slotSummary.nextSlot._id,
              date: slotSummary.nextSlot.date,
              startTime: slotSummary.nextSlot.startTime,
              type: slotSummary.nextSlot.type
            }
          : null
      });
    }

    if (sortBy === 'price') {
      results.sort((a, b) => a.minPrice - b.minPrice);
    } else if (sortBy === 'next_slot') {
      results.sort((a, b) => {
        if (!a.nextAvailableSlot && !b.nextAvailableSlot) return 0;
        if (!a.nextAvailableSlot) return 1;
        if (!b.nextAvailableSlot) return -1;
        return (a.nextAvailableSlot.date + a.nextAvailableSlot.startTime).localeCompare(
          b.nextAvailableSlot.date + b.nextAvailableSlot.startTime
        );
      });
    } else if (hasCoordinates) {
      results.sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0));
    }

    const payload = {
      results,
      pagination: {
        page: parsedPage,
        limit: parsedLimit,
        hasMore,
        returned: results.length
      }
    };

    if (process.env.NODE_ENV !== 'test') {
      setCached(cacheKey, payload, 25000);
    }
    return payload;
  }

  async getHospitalDetails(hospitalId) {
    if (!mongoose.Types.ObjectId.isValid(hospitalId)) {
      const err = new Error('Invalid hospital ID.');
      err.code = 'INVALID_HOSPITAL_ID';
      err.statusCode = 400;
      throw err;
    }

    const cacheKey = `hospital_detail:${hospitalId}`;
    if (process.env.NODE_ENV !== 'test') {
      const cached = getCached(cacheKey);
      if (cached) return cached;
    }

    const hospital = await Hospital.findById(hospitalId, { documents: 0, statusHistory: 0 }).lean();
    if (!hospital || hospital.approvalStatus !== 'APPROVED' || hospital.accountStatus !== 'ACTIVE') {
      const err = new Error('Hospital not found.');
      err.code = 'HOSPITAL_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    const [services, doctors, rawOpenSlots, activeLeaves] = await Promise.all([
      Service.find({ hospitalId, isActive: true }).lean(),
      Doctor.find({
        hospitalId,
        isActive: true,
        verificationStatus: { $in: ['VERIFIED', 'DEMO_NOT_VERIFIED'] }
      }).lean(),
      Slot.find({
        hospitalId: new mongoose.Types.ObjectId(hospitalId),
        status: 'AVAILABLE',
        date: { $gte: todayIstStr() }
      })
        .select('doctorId serviceId date startTime endTime')
        .lean(),
      DoctorLeave.find({
        hospitalId: new mongoose.Types.ObjectId(hospitalId),
        status: 'ACTIVE',
        endDate: { $gte: todayIstStr() }
      })
        .select('doctorId startDate endDate')
        .lean()
    ]);

    const offDutySet = new Set(
      (doctors || []).filter((d) => d.isOnDuty === false).map((d) => d._id.toString())
    );
    const [cutoffMinutes, staleThresholdMinutes] = await Promise.all([
      getBookingCutoffMinutes(),
      getBedStaleThresholdMinutes()
    ]);
    const nowMs = Date.now();
    const availMap = new Map();
    for (const s of rawOpenSlots) {
      if (!isSlotBookable(s.date, s.startTime, cutoffMinutes, nowMs)) continue;
      if (s.doctorId) {
        const docIdStr = s.doctorId.toString();
        if (offDutySet.has(docIdStr)) continue;
        const isDocOnLeave = activeLeaves.some(
          (lv) =>
            lv.doctorId &&
            lv.doctorId.toString() === docIdStr &&
            lv.startDate <= s.date &&
            lv.endDate >= s.date
        );
        if (isDocOnLeave) continue;
      }
      const dKey = s.doctorId ? s.doctorId.toString() : 'null';
      const sKey = s.serviceId ? s.serviceId.toString() : 'null';
      const mapKey = `${dKey}:${sKey}`;
      const existing = availMap.get(mapKey);
      if (!existing) {
        availMap.set(mapKey, {
          _id: { doctorId: s.doctorId || null, serviceId: s.serviceId || null },
          count: 1,
          earliestDate: s.date
        });
      } else {
        existing.count += 1;
        if (s.date < existing.earliestDate) {
          existing.earliestDate = s.date;
        }
      }
    }
    const slotCountsByDoctor = Array.from(availMap.values());

    const lastUpdated = hospital.bedCapacity?.general?.lastUpdated || hospital.updatedAt;
    const minutesAgo = Math.max(0, Math.floor((Date.now() - new Date(lastUpdated).getTime()) / (60 * 1000)));

    const result = {
      hospital: {
        ...hospital,
        bedCapacity: {
          ...hospital.bedCapacity,
          lastUpdated,
          minutesAgo,
          isStale: minutesAgo > staleThresholdMinutes
        }
      },
      services,
      doctors: (doctors || []).map((doc) => ({
        ...doc,
        ...computeTwoStageSummary(doc)
      })),
      availabilitySummary: slotCountsByDoctor
    };

    if (process.env.NODE_ENV !== 'test') {
      setCached(cacheKey, result, 20000);
    }
    return result;
  }

  async getAvailableSlots({ hospitalId, serviceId, doctorId, date, includeAll = false }) {
    if (!mongoose.Types.ObjectId.isValid(hospitalId)) {
      return [];
    }

    // Check active leave or off-duty status before returning slots if doctorId specified
    if (doctorId && mongoose.Types.ObjectId.isValid(doctorId)) {
      const [activeLeave, targetDoctor] = await Promise.all([
        DoctorLeave.findOne({
          hospitalId,
          doctorId,
          status: 'ACTIVE',
          startDate: { $lte: date },
          endDate: { $gte: date }
        }).lean(),
        Doctor.findById(doctorId).select('isActive isOnDuty').lean()
      ]);
      if (activeLeave || targetDoctor?.isActive === false || targetDoctor?.isOnDuty === false) {
        return includeAll ? [] : [];
      }
    }

    const filter = {
      hospitalId,
      date
    };

    if (!includeAll) {
      filter.$or = [{ status: 'AVAILABLE' }, { status: 'HOLD', holdExpiresAt: { $lt: new Date() } }];
    } else {
      filter.status = { $in: ['AVAILABLE', 'HOLD', 'BOOKED', 'BLOCKED_LEAVE'] };
    }

    if (serviceId && mongoose.Types.ObjectId.isValid(serviceId)) filter.serviceId = serviceId;
    if (doctorId && mongoose.Types.ObjectId.isValid(doctorId)) filter.doctorId = doctorId;

    const slots = await Slot.find(filter)
      .populate('doctorId', 'name specialty qualifications regNumber consultationFee verificationStatus isActive isOnDuty')
      .populate('serviceId', 'name specialty price category slotDurationMinutes')
      .sort({ startTime: 1 })
      .lean();

    const cutoffMinutes = await getBookingCutoffMinutes();
    const nowMs = Date.now();
    if (!includeAll) {
      return slots
        .filter(
          (s) =>
            isSlotBookable(s.date, s.startTime, cutoffMinutes, nowMs) &&
            s.doctorId?.isOnDuty !== false &&
            s.doctorId?.isActive !== false
        )
        .map((s) => ({ ...s, isBookable: true }));
    }

    return slots.map((s) => {
      const bookableTime = isSlotBookable(s.date, s.startTime, cutoffMinutes, nowMs);
      const docAvailable = s.doctorId?.isOnDuty !== false && s.doctorId?.isActive !== false;
      return {
        ...s,
        isBookable: s.status === 'AVAILABLE' && bookableTime && docAvailable,
        cutoffBlocked: s.status === 'AVAILABLE' && !bookableTime
      };
    });
  }

  async updateBedCapacity(hospitalId, { general, icu, version }, actorUser, io) {
    const hospital = await Hospital.findById(hospitalId);
    if (!hospital) {
      const err = new Error('Hospital not found.');
      err.code = 'HOSPITAL_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    const validateWard = (patch, current, wardName) => {
      if (!patch) return;
      const nextTotal = patch.total !== undefined ? Number(patch.total) : current.total || 0;
      const nextOccupied = patch.occupied !== undefined ? Number(patch.occupied) : current.occupied || 0;
      const nextReserved = patch.reserved !== undefined ? Number(patch.reserved) : current.reserved || 0;
      const nextAvailable = patch.available !== undefined ? Number(patch.available) : Math.max(0, nextTotal - nextOccupied - nextReserved);

      if (
        !Number.isFinite(nextTotal) ||
        !Number.isFinite(nextAvailable) ||
        nextTotal < 0 ||
        nextAvailable < 0 ||
        nextOccupied < 0 ||
        nextReserved < 0 ||
        nextAvailable > nextTotal ||
        nextOccupied + nextReserved > nextTotal
      ) {
        const err = new Error(`Invalid ${wardName} bed capacity counts (available and occupied+reserved must be between 0 and total).`);
        err.code = 'INVALID_BED_CAPACITY';
        err.statusCode = 422;
        throw err;
      }

      current.total = nextTotal;
      current.available = nextAvailable;
      current.occupied = patch.occupied !== undefined ? nextOccupied : Math.max(0, nextTotal - nextAvailable - nextReserved);
      current.reserved = nextReserved;
      current.version = (current.version || 0) + 1;
      current.lastUpdated = new Date();
    };

    if (version !== undefined) {
      const currentVer = Math.max(hospital.bedCapacity?.general?.version || 0, hospital.bedCapacity?.icu?.version || 0);
      if (Number(version) !== currentVer) {
        const err = new Error(`Bed capacity was modified by another administrator (current v${currentVer}). Please refresh.`);
        err.code = 'BED_VERSION_CONFLICT';
        err.statusCode = 409;
        throw err;
      }
    }

    validateWard(general, hospital.bedCapacity.general, 'general');
    validateWard(icu, hospital.bedCapacity.icu, 'ICU');

    await hospital.save();
    invalidatePublicSearchCache();

    await AuditLog.create({
      eventType: 'BED_CAPACITY_UPDATED',
      actorId: actorUser._id,
      actorRole: actorUser.role,
      hospitalId: hospital._id,
      resourceType: 'Hospital',
      resourceId: hospital._id.toString(),
      action: 'UPDATE_CAPACITY',
      status: 'EXECUTED',
      metadata: { general: hospital.bedCapacity.general, icu: hospital.bedCapacity.icu }
    });

    if (io) {
      io.to(`hospital:${hospitalId}`).emit('availability_updated', {
        hospitalId,
        bedCapacity: hospital.bedCapacity
      });
      io.emit('hospital_bed_changed', {
        hospitalId,
        bedCapacity: hospital.bedCapacity
      });
    }

    return hospital.bedCapacity;
  }
}

module.exports = new SearchService();
