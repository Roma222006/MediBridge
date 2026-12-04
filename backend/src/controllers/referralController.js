const referralService = require('../services/referralService');
const { toAdminReferralDto } = require('../utils/adminDto');

const formatReferralForActor = (referral, role) =>
  role === 'hospital_admin' || role === 'super_admin' ? toAdminReferralDto(referral) : referral;

class ReferralController {
  async createReferral(req, res, next) {
    try {
      const {
        patientProfileId,
        receivingHospitalId,
        targetSpecialty,
        clinicalSummary,
        priority,
        initialTeleconsultAppointmentId,
        dedupeKey
      } = req.body;

      if (!patientProfileId || !receivingHospitalId || !targetSpecialty || !clinicalSummary) {
        return res.status(400).json({
          success: false,
          error: { code: 'MISSING_FIELDS', message: 'patientProfileId, receivingHospitalId, targetSpecialty, and clinicalSummary are required.' }
        });
      }

      const io = req.app.get('io');
      const referral = await referralService.createReferral({
        patientProfileId,
        referringHospitalId: req.user.hospitalId,
        referringDoctorId: req.user._id,
        receivingHospitalId,
        targetSpecialty,
        clinicalSummary,
        priority,
        initialTeleconsultAppointmentId,
        dedupeKey,
        userId: req.user._id,
        io
      });

      res.status(201).json({
        success: true,
        data: referral
      });
    } catch (err) {
      next(err);
    }
  }

  async getReferrals(req, res, next) {
    try {
      const type = req.query.type || 'incoming';
      const referrals = await referralService.getHospitalReferrals(req.user.hospitalId, type, {
        userId: req.user._id,
        role: req.user.role
      });
      res.json({
        success: true,
        count: referrals.length,
        data: referrals
      });
    } catch (err) {
      next(err);
    }
  }

  async getMyReferrals(req, res, next) {
    try {
      const PatientProfile = require('../models/PatientProfile');
      const Referral = require('../models/Referral');
      const profiles = await PatientProfile.find({ userId: req.user._id }).select('_id');
      const profileIds = profiles.map((p) => p._id);
      const referrals = await Referral.find({ patientProfileId: { $in: profileIds } })
        .populate('referringHospitalId', 'name address phone type')
        .populate('receivingHospitalId', 'name address phone type')
        .populate('referringDoctorId', 'name specialty qualifications')
        .populate('patientProfileId', 'fullName dateOfBirth gender')
        .sort({ createdAt: -1 })
        .lean();

      res.json({
        success: true,
        count: referrals.length,
        data: referrals
      });
    } catch (err) {
      next(err);
    }
  }

  async receiveReferral(req, res, next) {
    try {
      const idempotencyKey = req.body?.idempotencyKey || req.headers['idempotency-key'];
      const referral = await referralService.receiveReferral(
        req.params.id,
        req.user._id,
        req.user.hospitalId,
        { actorRole: req.user.role, idempotencyKey }
      );
      res.json({ success: true, data: formatReferralForActor(referral, req.user.role) });
    } catch (err) {
      next(err);
    }
  }

  async reviewReferral(req, res, next) {
    try {
      const idempotencyKey = req.body?.idempotencyKey || req.headers['idempotency-key'];
      const referral = await referralService.reviewReferral(
        req.params.id,
        req.user._id,
        req.user.hospitalId,
        { actorRole: req.user.role, idempotencyKey }
      );
      res.json({ success: true, data: formatReferralForActor(referral, req.user.role) });
    } catch (err) {
      next(err);
    }
  }

  async acceptReferral(req, res, next) {
    try {
      const io = req.app.get('io');
      const idempotencyKey = req.body?.idempotencyKey || req.headers['idempotency-key'];
      const referral = await referralService.acceptReferral(
        req.params.id,
        { ...(req.body || {}), idempotencyKey },
        req.user._id,
        req.user.hospitalId,
        io,
        req.user.role
      );
      res.json({ success: true, data: formatReferralForActor(referral, req.user.role) });
    } catch (err) {
      next(err);
    }
  }

  async patientConfirm(req, res, next) {
    try {
      const idempotencyKey = req.body?.idempotencyKey || req.headers['idempotency-key'];
      const referral = await referralService.patientConfirm(req.params.id, req.user._id, idempotencyKey);
      res.json({ success: true, data: referral });
    } catch (err) {
      next(err);
    }
  }

  async markPatientArrived(req, res, next) {
    try {
      const idempotencyKey = req.body?.idempotencyKey || req.headers['idempotency-key'];
      const referral = await referralService.markPatientArrived(
        req.params.id,
        req.user._id,
        req.user.hospitalId,
        { actorRole: req.user.role, idempotencyKey }
      );
      res.json({ success: true, data: formatReferralForActor(referral, req.user.role) });
    } catch (err) {
      next(err);
    }
  }

  async completeReferral(req, res, next) {
    try {
      const idempotencyKey = req.body?.idempotencyKey || req.headers['idempotency-key'];
      const referral = await referralService.completeReferral(
        req.params.id,
        { ...(req.body || {}), idempotencyKey },
        req.user._id,
        req.user.hospitalId,
        req.user.role
      );
      res.json({ success: true, data: formatReferralForActor(referral, req.user.role) });
    } catch (err) {
      next(err);
    }
  }

  async rejectReferral(req, res, next) {
    try {
      const idempotencyKey = req.body?.idempotencyKey || req.headers['idempotency-key'];
      const referral = await referralService.rejectReferral(
        req.params.id,
        { ...(req.body || {}), idempotencyKey },
        req.user._id,
        req.user.hospitalId,
        req.user.role
      );
      res.json({ success: true, data: formatReferralForActor(referral, req.user.role) });
    } catch (err) {
      next(err);
    }
  }

  async withdrawReferral(req, res, next) {
    try {
      const idempotencyKey = req.body?.idempotencyKey || req.headers['idempotency-key'];
      const referral = await referralService.withdrawReferral(
        req.params.id,
        req.user._id,
        req.body?.reason,
        { actorRole: req.user.role, idempotencyKey }
      );
      res.json({ success: true, message: 'Referral withdrawn.', data: referral });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new ReferralController();
