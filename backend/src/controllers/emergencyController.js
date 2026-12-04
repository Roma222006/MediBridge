const Hospital = require('../models/Hospital');
const { getBedStaleThresholdMinutes } = require('../utils/operationalSettings');

class EmergencyController {
  _formatEmergencyHospital(h, distanceMeters = undefined, staleThresholdMinutes = 120) {
    const genLastUpdated = h.bedCapacity?.general?.lastUpdated || h.updatedAt || new Date();
    const icuLastUpdated = h.bedCapacity?.icu?.lastUpdated || h.updatedAt || new Date();
    const genUpdatedIso = new Date(genLastUpdated).toISOString();
    const icuUpdatedIso = new Date(icuLastUpdated).toISOString();
    const oldestTs = Math.min(new Date(genUpdatedIso).getTime(), new Date(icuUpdatedIso).getTime());
    const genMinutesAgo = Math.max(0, Math.floor((Date.now() - new Date(genUpdatedIso).getTime()) / 60000));
    const icuMinutesAgo = Math.max(0, Math.floor((Date.now() - new Date(icuUpdatedIso).getTime()) / 60000));
    const maxMinutesAgo = Math.max(genMinutesAgo, icuMinutesAgo);
    const isStale = maxMinutesAgo > staleThresholdMinutes;

    return {
      id: h._id,
      _id: h._id,
      name: h.name,
      type: h.type,
      address: h.address,
      phone: h.phone || null,
      emergencyPhone: h.emergencyPhone || h.phone || null,
      distanceKm: distanceMeters !== undefined ? parseFloat((distanceMeters / 1000).toFixed(1)) : null,
      bedCapacity: {
        general: {
          ...h.bedCapacity?.general,
          lastUpdated: genUpdatedIso,
          minutesAgo: genMinutesAgo
        },
        icu: {
          ...h.bedCapacity?.icu,
          lastUpdated: icuUpdatedIso,
          minutesAgo: icuMinutesAgo
        },
        lastUpdated: new Date(oldestTs).toISOString(),
        minutesAgo: maxMinutesAgo,
        disclaimer: 'Reported capacity. Confirm directly with casualty triage.',
        isStale
      }
    };
  }

  async getNearestHospitals(req, res, next) {
    try {
      const { lat, lng, district } = req.query;
      let query = {
        emergencyAvailable: true,
        isVerified: true,
        approvalStatus: 'APPROVED',
        accountStatus: 'ACTIVE'
      };

      if (district) {
        query['address.district'] = { $regex: district, $options: 'i' };
      }

      let hospitals = [];
      const hasCoords = lat !== undefined && lng !== undefined && !isNaN(Number(lat)) && !isNaN(Number(lng));

      if (hasCoords) {
        const parsedLat = parseFloat(lat);
        const parsedLng = parseFloat(lng);

        try {
          await Hospital.createIndexes();
          hospitals = await Hospital.aggregate([
            {
              $geoNear: {
                near: { type: 'Point', coordinates: [parsedLng, parsedLat] },
                distanceField: 'distanceMeters',
                maxDistance: 100000, // 100km radius
                spherical: true,
                query
              }
            },
            { $limit: 10 }
          ]);
        } catch (geoErr) {
          // Haversine fallback
          const all = await Hospital.find(query).lean();
          hospitals = all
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
            .sort((a, b) => a.distanceMeters - b.distanceMeters)
            .slice(0, 10);
        }
      } else {
        // Fallback: list top hospitals by district or all emergency facilities
        hospitals = await Hospital.find(query).limit(10).lean();
      }

      const staleThresholdMinutes = await getBedStaleThresholdMinutes();
      const results = hospitals.map((h) => this._formatEmergencyHospital(h, h.distanceMeters, staleThresholdMinutes));

      res.json({
        success: true,
        count: results.length,
        emergencyDial: '112',
        ambulanceDial: '108',
        data: results
      });
    } catch (err) {
      next(err);
    }
  }

  async getOfflineBundle(req, res, next) {
    try {
      const emergencyCenters = await Hospital.find({
        emergencyAvailable: true,
        isVerified: true,
        approvalStatus: 'APPROVED',
        accountStatus: 'ACTIVE'
      })
        .select('name phone emergencyPhone address bedCapacity location type updatedAt')
        .limit(20)
        .lean();

      const staleThresholdMinutes = await getBedStaleThresholdMinutes();

      res.json({
        success: true,
        generatedAt: new Date().toISOString(),
        emergencyDial: '108',
        unifiedEmergencyDial: '112',
        ambulanceDial: '108',
        centers: emergencyCenters.map((c) => this._formatEmergencyHospital(c, undefined, staleThresholdMinutes))
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new EmergencyController();
