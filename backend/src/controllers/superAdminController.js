const crypto = require('crypto');
const mongoose = require('mongoose');
const Hospital = require('../models/Hospital');
const User = require('../models/User');
const Doctor = require('../models/Doctor');
const Appointment = require('../models/Appointment');
const Referral = require('../models/Referral');
const Service = require('../models/Service');
const Slot = require('../models/Slot');
const AuditLog = require('../models/AuditLog');
const Notification = require('../models/Notification');
const OutboxEvent = require('../models/OutboxEvent');
const RefreshToken = require('../models/RefreshToken');
const PlatformIncident = require('../models/PlatformIncident');
const SystemSetting = require('../models/SystemSetting');
const RolePermission = require('../models/RolePermission');
const CredentialDocument = require('../models/CredentialDocument');
const notificationTemplateService = require('../services/notificationTemplateService');
const platformMetricsService = require('../services/platformMetricsService');
const bookingService = require('../services/bookingService');
const vaultStorageService = require('../services/vaultStorageService');
const { getRollingMetrics } = require('../middlewares/metricsCollector');
const { computeTwoStageSummary } = require('../utils/doctorVerification');
const { invalidatePublicSearchCache } = require('../utils/publicCache');
const { getTodayIST } = require('../utils/dateTime');
const { runWithOptionalTransaction } = require('../utils/mongoTransaction');
const {
  maskEmail,
  maskPhone,
  safeDisplayName,
  maskAuditMetadata,
  formatPublicAuditEventType,
  escapeRegex,
  sanitizeCsvCell
} = require('../utils/piiMask');
const { getRoleMatrix } = require('../config/permissionsMatrix');
const {
  EDITABLE_SYSTEM_SETTINGS,
  SETTING_SPEC_MAP,
  DEPRECATED_SETTING_KEYS,
  getSecurityPoliciesSummary,
  invalidateOperationalSettingsCache
} = require('../utils/operationalSettings');

async function createDoc(Model, doc, session) {
  if (session) {
    const [created] = await Model.create([doc], { session });
    return created;
  }
  return Model.create(doc);
}

class SuperAdminController {
  // =========================================================================
  // 1. SUPER ADMIN DASHBOARD OVERVIEW
  // =========================================================================
  async getOverview(req, res, next) {
    try {
      const overview = await platformMetricsService.getDashboardOverview();
      res.json({
        success: true,
        data: overview
      });
    } catch (err) {
      next(err);
    }
  }

  // =========================================================================
  // 2. HOSPITAL MANAGEMENT (DIRECTORY & ACCOUNT ACTIONS)
  // =========================================================================
  async getHospitals(req, res, next) {
    try {
      const { search, approvalStatus, accountStatus, type, district, page = 1, limit = 20 } = req.query;

      const query = {};

      if (approvalStatus && approvalStatus !== 'ALL') {
        query.approvalStatus = approvalStatus;
      }
      if (accountStatus && accountStatus !== 'ALL') {
        query.accountStatus = accountStatus;
      }
      if (type && type !== 'ALL') {
        query.type = type;
      }
      if (district && district !== 'ALL') {
        query['address.district'] = new RegExp(district, 'i');
      }

      if (search && search.trim()) {
        const s = search.trim();
        query.$or = [
          { name: new RegExp(s, 'i') },
          { licenseNumber: new RegExp(s, 'i') },
          { email: new RegExp(s, 'i') },
          { 'address.city': new RegExp(s, 'i') },
          { 'address.district': new RegExp(s, 'i') }
        ];
        if (mongoose.Types.ObjectId.isValid(s)) {
          query.$or.push({ _id: s });
        }
      }

      const skip = (Math.max(1, parseInt(page, 10)) - 1) * parseInt(limit, 10);
      const total = await Hospital.countDocuments(query);

      const hospitals = await Hospital.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit, 10))
        .lean();

      // Attach doctor counts for each hospital
      const hospitalIds = hospitals.map((h) => h._id);
      const doctorCounts = await Doctor.aggregate([
        { $match: { hospitalId: { $in: hospitalIds } } },
        { $group: { _id: '$hospitalId', count: { $sum: 1 }, verified: { $sum: { $cond: [{ $eq: ['$verificationStatus', 'VERIFIED'] }, 1, 0] } } } }
      ]);
      const countMap = {};
      doctorCounts.forEach((dc) => {
        countMap[dc._id.toString()] = dc;
      });

      const enriched = hospitals.map((h) => ({
        ...h,
        doctorCount: countMap[h._id.toString()]?.count || 0,
        verifiedDoctorCount: countMap[h._id.toString()]?.verified || 0
      }));

      res.json({
        success: true,
        data: {
          hospitals: enriched,
          pagination: {
            total,
            page: parseInt(page, 10),
            limit: parseInt(limit, 10),
            pages: Math.ceil(total / parseInt(limit, 10)) || 1
          }
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getHospitalById(req, res, next) {
    try {
      const { id } = req.params;
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({ success: false, error: { message: 'Invalid hospital ID format' } });
      }

      const hospital = await Hospital.findById(id).lean();
      if (!hospital) {
        return res.status(404).json({ success: false, error: { message: 'Hospital not found' } });
      }

      // Associated doctors
      const doctors = await Doctor.find({ hospitalId: hospital._id })
        .select('name specialty qualifications regNumber verificationStatus isActive consultationFee')
        .lean();

      // Associated services & departments
      const services = await Service.find({ hospitalId: hospital._id }).lean();

      // Associated administrators (masked contact)
      const rawAdmins = await User.find({ hospitalId: hospital._id, role: 'hospital_admin' })
        .select('email phone accountStatus isActive createdAt')
        .lean();
      const admins = rawAdmins.map((a) => ({
        ...a,
        email: maskEmail(a.email),
        phone: maskPhone(a.phone)
      }));

      // Recent audit events (strip unmasked PII metadata)
      const rawAudits = await AuditLog.find({ hospitalId: hospital._id })
        .sort({ timestamp: -1 })
        .limit(15)
        .lean();
      const audits = rawAudits.map((a) => ({
        ...a,
        metadata: maskAuditMetadata(a.metadata)
      }));

      res.json({
        success: true,
        data: {
          hospital,
          doctors,
          services,
          admins,
          audits
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async updateHospitalStatus(req, res, next) {
    try {
      const { id } = req.params;
      const { status, reason } = req.body;

      if (!['ACTIVE', 'SUSPENDED'].includes(status)) {
        return res.status(400).json({
          success: false,
          error: { code: 'INVALID_STATUS', message: 'Invalid status. Must be ACTIVE or SUSPENDED.' }
        });
      }

      if (status === 'SUSPENDED' && (!reason || !reason.trim())) {
        return res.status(400).json({
          success: false,
          error: { code: 'REASON_REQUIRED', message: 'A legitimate operational reason is required to suspend a hospital account.' }
        });
      }

      const hospital = await Hospital.findById(id);
      if (!hospital) {
        return res.status(404).json({ success: false, error: { code: 'HOSPITAL_NOT_FOUND', message: 'Hospital not found.' } });
      }

      if (hospital.approvalStatus !== 'APPROVED') {
        return res.status(409).json({
          success: false,
          error: {
            code: 'HOSPITAL_NOT_APPROVED',
            message: 'Only approved hospitals can be suspended or reactivated.'
          }
        });
      }

      const cleanReason = reason ? reason.trim() : `Hospital account transitioned to ${status}`;
      const previousStatus = hospital.accountStatus;
      let flaggedAppointmentsCount = 0;

      await runWithOptionalTransaction(async (session) => {
        const sessOpt = session ? { session } : {};
        hospital.accountStatus = status;
        hospital.suspensionReason = status === 'SUSPENDED' ? cleanReason : null;
        hospital.statusHistory.push({
          status,
          actorId: req.user._id,
          actorRole: req.user.role,
          reason: cleanReason,
          timestamp: new Date()
        });

        await hospital.save(sessOpt);

        if (status === 'SUSPENDED') {
          const updRes = await Appointment.updateMany(
            {
              hospitalId: hospital._id,
              status: { $in: ['RESERVED', 'CONFIRMED', 'CHECKED_IN', 'REASSIGNMENT_PENDING'] },
              date: { $gte: getTodayIST(0) }
            },
            {
              $set: {
                requiresAdminCoordination: true,
                coordinationReason: 'HOSPITAL_SUSPENDED'
              }
            },
            sessOpt
          );
          flaggedAppointmentsCount = updRes.modifiedCount || 0;

          await createDoc(
            OutboxEvent,
            {
              eventType: 'HOSPITAL_SUSPENDED',
              aggregateId: hospital._id.toString(),
              payload: {
                hospitalId: hospital._id.toString(),
                flaggedAppointmentsCount
              }
            },
            session
          );
        } else {
          await Appointment.updateMany(
            {
              hospitalId: hospital._id,
              coordinationReason: 'HOSPITAL_SUSPENDED'
            },
            {
              $set: {
                requiresAdminCoordination: false,
                coordinationReason: null
              }
            },
            sessOpt
          );
        }

        await createDoc(
          AuditLog,
          {
            eventType: status === 'SUSPENDED' ? 'HOSPITAL_SUSPENDED' : 'HOSPITAL_STATUS_CHANGED',
            actorId: req.user._id,
            actorRole: req.user.role,
            hospitalId: hospital._id,
            resourceType: 'Hospital',
            resourceId: hospital._id.toString(),
            action: `SET_STATUS_${status}`,
            status: 'EXECUTED',
            reason: cleanReason,
            metadata: {
              previousStatus,
              newStatus: status,
              flaggedAppointmentsCount
            }
          },
          session
        );

        const admins = await User.find({ hospitalId: hospital._id, role: 'hospital_admin' }, null, sessOpt);
        for (const admin of admins) {
          const params = {
            hospitalName: hospital.name,
            status,
            reason: cleanReason
          };
          const rendered = notificationTemplateService.renderNotification(
            'SECURITY_ALERT',
            params,
            admin.preferredLanguage
          );
          await createDoc(
            Notification,
            {
              userId: admin._id,
              hospitalId: hospital._id,
              title: rendered.title,
              message: rendered.message,
              type: 'SECURITY_ALERT',
              priority: status === 'SUSPENDED' ? 'CRITICAL' : 'ROUTINE',
              link: '/admin-console?tab=profile',
              params: rendered.sanitizedParams
            },
            session
          );
        }
      });

      invalidatePublicSearchCache();

      res.json({
        success: true,
        message: `Hospital ${hospital.name} status updated to ${status}.`,
        data: hospital,
        flaggedAppointmentsCount
      });
    } catch (err) {
      next(err);
    }
  }

  async updateHospitalProfile(req, res, next) {
    try {
      const { id } = req.params;
      const updates = req.body || {};

      const hospital = await Hospital.findById(id);
      if (!hospital) {
        return res.status(404).json({ success: false, error: { code: 'HOSPITAL_NOT_FOUND', message: 'Hospital not found.' } });
      }

      if (hospital.approvalStatus === 'APPROVED') {
        if (
          (updates.name !== undefined && updates.name !== hospital.name) ||
          (updates.licenseNumber !== undefined && updates.licenseNumber !== hospital.licenseNumber)
        ) {
          return res.status(403).json({
            success: false,
            error: {
              code: 'APPROVED_HOSPITAL_IDENTITY_LOCKED',
              message: 'Hospital name and licence number cannot be modified once approved.'
            }
          });
        }
        if (!updates.reason || !String(updates.reason).trim()) {
          return res.status(400).json({
            success: false,
            error: {
              code: 'REASON_REQUIRED',
              message: 'A reason is required to update approved hospital contact details.'
            }
          });
        }
      }

      const contactFields = [
        'phone',
        'emergencyPhone',
        'email',
        'website',
        'operatingHours',
        'schemesSupported'
      ];
      const allowedFields =
        hospital.approvalStatus === 'APPROVED' ? contactFields : ['name', 'type', ...contactFields];

      const updatedFields = [];
      allowedFields.forEach((field) => {
        if (updates[field] !== undefined) {
          hospital[field] = updates[field];
          updatedFields.push(field);
        }
      });

      if (updates.address) {
        hospital.address = { ...hospital.address, ...updates.address };
        updatedFields.push('address');
      }

      const cleanReason = updates.reason ? String(updates.reason).trim() : null;

      await runWithOptionalTransaction(async (session) => {
        await hospital.save(session ? { session } : {});
        await createDoc(
          AuditLog,
          {
            eventType: 'HOSPITAL_PROFILE_UPDATED',
            actorId: req.user._id,
            actorRole: req.user.role,
            hospitalId: hospital._id,
            resourceType: 'Hospital',
            resourceId: hospital._id.toString(),
            action: 'UPDATE_PROFILE',
            status: 'EXECUTED',
            reason: cleanReason,
            metadata: { updatedFields }
          },
          session
        );
      });

      invalidatePublicSearchCache();

      res.json({
        success: true,
        message: 'Hospital profile information updated successfully.',
        data: hospital
      });
    } catch (err) {
      next(err);
    }
  }

  // =========================================================================
  // 3. HOSPITAL APPROVALS & VERIFICATION WORKFLOW
  // =========================================================================
  async getApprovalApplications(req, res, next) {
    try {
      const { status, search, page = 1, limit = 20 } = req.query;

      const [
        totalApplications,
        pendingCount,
        underReviewCount,
        infoRequiredCount,
        approvedCount,
        rejectedCount
      ] = await Promise.all([
        Hospital.countDocuments({}),
        Hospital.countDocuments({ approvalStatus: 'PENDING' }),
        Hospital.countDocuments({ approvalStatus: 'UNDER_REVIEW' }),
        Hospital.countDocuments({ approvalStatus: 'ADDITIONAL_INFO_REQUIRED' }),
        Hospital.countDocuments({ approvalStatus: 'APPROVED' }),
        Hospital.countDocuments({ approvalStatus: 'REJECTED' })
      ]);

      const query = {};
      if (status && status !== 'ALL') {
        query.approvalStatus = status;
      } else if (!status) {
        // Default shows applications needing attention
        query.approvalStatus = { $in: ['PENDING', 'UNDER_REVIEW', 'ADDITIONAL_INFO_REQUIRED'] };
      }

      if (search && search.trim()) {
        const s = search.trim();
        query.$or = [
          { name: new RegExp(s, 'i') },
          { licenseNumber: new RegExp(s, 'i') },
          { email: new RegExp(s, 'i') },
          { 'address.city': new RegExp(s, 'i') }
        ];
      }

      const skip = (Math.max(1, parseInt(page, 10)) - 1) * parseInt(limit, 10);
      const total = await Hospital.countDocuments(query);

      const applications = await Hospital.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit, 10))
        .lean();

      // Attach administrator info (masked contact) for each application
      const enriched = await Promise.all(
        applications.map(async (app) => {
          const admin = await User.findOne({ hospitalId: app._id, role: 'hospital_admin' })
            .select('email phone createdAt')
            .lean();
          return {
            ...app,
            adminUser: admin
              ? {
                  ...admin,
                  email: maskEmail(admin.email),
                  phone: maskPhone(admin.phone)
                }
              : null
          };
        })
      );

      res.json({
        success: true,
        data: {
          counts: {
            total: totalApplications,
            pending: pendingCount,
            underReview: underReviewCount,
            infoRequired: infoRequiredCount,
            approved: approvedCount,
            rejected: rejectedCount
          },
          applications: enriched,
          pagination: {
            total,
            page: parseInt(page, 10),
            limit: parseInt(limit, 10),
            pages: Math.ceil(total / parseInt(limit, 10)) || 1
          }
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async submitApprovalDecision(req, res, next) {
    try {
      const { id } = req.params;
      const { decision, reason, comments } = req.body;

      if (!['APPROVE', 'REJECT', 'REQUEST_INFO', 'UNDER_REVIEW'].includes(decision)) {
        return res.status(400).json({
          success: false,
          error: { message: 'Invalid decision. Must be APPROVE, REJECT, REQUEST_INFO, or UNDER_REVIEW.' }
        });
      }

      if (decision === 'REJECT' && (!reason || !reason.trim())) {
        return res.status(400).json({
          success: false,
          error: { message: 'A specific review reason is required to reject an application.' }
        });
      }

      if (decision === 'REQUEST_INFO' && (!comments || !comments.trim())) {
        return res.status(400).json({
          success: false,
          error: { message: 'Please specify the exact additional documents or clarifications required.' }
        });
      }

      const hospital = await Hospital.findById(id);
      if (!hospital) {
        return res.status(404).json({ success: false, error: { message: 'Hospital application not found.' } });
      }

      const prevApproval = hospital.approvalStatus;
      let adminProvisioned = false;

      await runWithOptionalTransaction(async (session) => {
        const sessOpt = session ? { session } : {};

        if (decision === 'APPROVE') {
          hospital.approvalStatus = 'APPROVED';
          hospital.approvedAt = hospital.approvedAt || new Date();
          hospital.isVerified = true;
          hospital.accountStatus = 'ACTIVE';
          hospital.rejectionReason = null;
          hospital.infoRequiredNote = null;
        } else if (decision === 'REJECT') {
          hospital.approvalStatus = 'REJECTED';
          hospital.accountStatus = 'INACTIVE';
          hospital.rejectionReason = reason.trim();
        } else if (decision === 'REQUEST_INFO') {
          hospital.approvalStatus = 'ADDITIONAL_INFO_REQUIRED';
          hospital.infoRequiredNote = comments.trim();
        } else if (decision === 'UNDER_REVIEW') {
          hospital.approvalStatus = 'UNDER_REVIEW';
        }

        hospital.statusHistory.push({
          status: hospital.approvalStatus,
          actorId: req.user._id,
          actorRole: req.user.role,
          reason: reason || comments || `Application marked as ${hospital.approvalStatus}`,
          timestamp: new Date()
        });

        await hospital.save(sessOpt);

        if (decision === 'APPROVE') {
          const existingAdminCount = await User.countDocuments(
            { hospitalId: hospital._id, role: 'hospital_admin' },
            sessOpt
          );
          if (existingAdminCount === 0) {
            const candidateEmail = (hospital.email || '').trim().toLowerCase();
            const emailTaken = candidateEmail
              ? await User.exists({ email: candidateEmail }).session(session || null)
              : true;
            const adminEmail =
              candidateEmail && !emailTaken
                ? candidateEmail
                : `admin.${hospital._id.toString().slice(-8)}@medibridge.example`;

            const invitedAdmin = new User({
              email: adminEmail,
              phone: hospital.phone || '+919000000099',
              password: crypto.randomBytes(12).toString('hex'),
              role: 'hospital_admin',
              hospitalId: hospital._id,
              accountStatus: 'ACTIVE',
              isActive: true,
              isDemo: !!hospital.isDemo,
              seedBatch: hospital.seedBatch || null
            });
            await invitedAdmin.save(sessOpt);
            adminProvisioned = true;

            await createDoc(
              OutboxEvent,
              {
                eventType: 'HOSPITAL_ADMIN_INVITED',
                aggregateId: hospital._id.toString(),
                payload: {
                  hospitalId: hospital._id.toString(),
                  invitedUserId: invitedAdmin._id.toString(),
                  role: 'hospital_admin'
                }
              },
              session
            );
          }
        }

        await createDoc(
          AuditLog,
          {
            eventType:
              decision === 'APPROVE'
                ? 'HOSPITAL_APPROVED'
                : decision === 'REJECT'
                ? 'HOSPITAL_REJECTED'
                : 'HOSPITAL_REVIEW_UPDATED',
            actorId: req.user._id,
            actorRole: req.user.role,
            hospitalId: hospital._id,
            resourceType: 'Hospital',
            resourceId: hospital._id.toString(),
            action: `APPROVAL_DECISION_${decision}`,
            status: 'EXECUTED',
            reason: reason || comments || null,
            metadata: {
              previousStatus: prevApproval,
              newStatus: hospital.approvalStatus,
              adminProvisioned
            }
          },
          session
        );

        const admins = await User.find({ hospitalId: hospital._id, role: 'hospital_admin' }, null, sessOpt);
        for (const admin of admins) {
          const params = {
            hospitalName: hospital.name,
            status: hospital.approvalStatus,
            decision,
            reason,
            comments
          };
          const rendered = notificationTemplateService.renderNotification(
            'HOSPITAL_APPROVAL',
            params,
            admin.preferredLanguage
          );

          await createDoc(
            Notification,
            {
              userId: admin._id,
              hospitalId: hospital._id,
              title: rendered.title,
              message: rendered.message,
              type: 'HOSPITAL_APPROVAL',
              priority: decision === 'APPROVE' ? 'URGENT' : 'ROUTINE',
              link: '/admin-console?tab=profile',
              params: rendered.sanitizedParams
            },
            session
          );
        }
      });

      invalidatePublicSearchCache();

      res.json({
        success: true,
        message: `Hospital ${hospital.name} decision recorded as ${hospital.approvalStatus}.`,
        data: hospital,
        adminProvisioned
      });
    } catch (err) {
      next(err);
    }
  }

  // =========================================================================
  // 3b. DOCTOR REGISTRATION-CHECK QUEUE (STAGE 2 - SUPER ADMIN)
  // =========================================================================
  async getDoctorRegistrationQueue(req, res, next) {
    try {
      const { status = 'QUEUE', search } = req.query;
      const query = { isActive: true };

      const normalizedFilter = String(status || 'QUEUE').toUpperCase();
      if (normalizedFilter === 'QUEUE' || normalizedFilter === 'PLATFORM_STAGE' || normalizedFilter === 'UNDER_REVIEW') {
        query.verificationStatus = { $ne: 'VERIFIED' };
        query.registrationCheckedAt = null;
        query.$or = [
          { reviewStage: 'PLATFORM_STAGE' },
          { verificationStatus: 'UNDER_REVIEW' },
          { employmentConfirmedAt: { $ne: null } }
        ];
      } else if (normalizedFilter === 'CHECKED' || normalizedFilter === 'VERIFIED') {
        query.$or = [{ verificationStatus: 'VERIFIED' }, { registrationCheckedAt: { $ne: null } }];
      } else if (normalizedFilter === 'RETURNED' || normalizedFilter === 'ADDITIONAL_INFO_REQUIRED') {
        query.verificationStatus = { $in: ['ADDITIONAL_INFO_REQUIRED', 'INFO_REQUESTED', 'REJECTED'] };
      }

      if (search && search.trim()) {
        const regex = new RegExp(escapeRegex(search.trim()), 'i');
        const searchClause = [
          { name: regex },
          { regNumber: regex },
          { councilName: regex },
          { specialty: regex }
        ];
        if (query.$or) {
          query.$and = [{ $or: query.$or }, { $or: searchClause }];
          delete query.$or;
        } else {
          query.$or = searchClause;
        }
      }

      const [doctors, docMetrics] = await Promise.all([
        Doctor.find(query)
          .select('name specialty qualifications regNumber councilName councilState hospitalId verificationStatus reviewStage employmentConfirmedAt registrationCheckedAt verifiedAt verificationReason isDemo createdAt updatedAt')
          .populate('hospitalId', 'name licenseNumber address')
          .sort({ employmentConfirmedAt: -1, updatedAt: -1 })
          .lean(),
        platformMetricsService.getDashboardOverview()
      ]);

      const doctorIds = doctors.map((d) => d._id);
      const credentials = doctorIds.length > 0
        ? await CredentialDocument.find({ doctorId: { $in: doctorIds }, isCurrent: true })
            .select('doctorId type fileName fileSize mimeType sha256 uploadedAt version')
            .sort({ uploadedAt: -1 })
            .lean()
        : [];

      const docsByDoctor = new Map();
      for (const cd of credentials) {
        const key = cd.doctorId.toString();
        if (!docsByDoctor.has(key)) docsByDoctor.set(key, []);
        docsByDoctor.get(key).push(cd);
      }

      const enriched = doctors.map((d) => {
        const stageSummary = computeTwoStageSummary(d);
        return {
          ...d,
          employmentConfirmedAt: stageSummary.employmentConfirmedAt,
          registrationCheckedAt: stageSummary.registrationCheckedAt,
          employmentStatusLabel: stageSummary.employmentStatusLabel,
          registrationStatusLabel: stageSummary.registrationStatusLabel,
          verificationBadgeText: stageSummary.verificationBadgeText,
          documents: docsByDoctor.get(d._id.toString()) || []
        };
      });

      res.json({
        success: true,
        data: {
          counts: {
            totalDoctors: docMetrics.metrics.activeDoctors,
            registrationChecked: docMetrics.metrics.registrationCheckedDoctors,
            awaitingRegistrationCheck: docMetrics.metrics.awaitingRegistrationCheckDoctors,
            awaitingEmploymentConfirmation: docMetrics.metrics.awaitingEmploymentConfirmationDoctors
          },
          doctors: enriched
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async checkDoctorRegistration(req, res, next) {
    try {
      const { doctorId } = req.params;
      const { comments, lookupSource, lookupOutcome } = req.body || {};

      if (!mongoose.Types.ObjectId.isValid(doctorId)) {
        return res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Invalid doctor ID.' } });
      }

      const doctor = await Doctor.findById(doctorId);
      if (!doctor) {
        return res.status(404).json({ success: false, error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found.' } });
      }

      if (!doctor.employmentConfirmedAt && doctor.reviewStage !== 'PLATFORM_STAGE' && doctor.reviewStage !== 'COMPLETED') {
        return res.status(409).json({
          success: false,
          error: {
            code: 'STAGE1_EMPLOYMENT_REQUIRED',
            message: 'Hospital admin must confirm doctor employment (Stage 1) before registration check (Stage 2).'
          }
        });
      }

      const now = new Date();
      const note = comments && String(comments).trim()
        ? String(comments).trim()
        : 'Medical council registration checked by platform super-admin.';

      await runWithOptionalTransaction(async (session) => {
        const sessOpt = session ? { session } : {};
        doctor.verificationStatus = 'VERIFIED';
        doctor.reviewStage = 'COMPLETED';
        doctor.registrationCheckedAt = now;
        doctor.registrationCheckedBy = req.user._id;
        doctor.verifiedAt = now;
        doctor.verifiedBy = req.user._id;
        doctor.verificationReason = null;
        if (!doctor.employmentConfirmedAt) {
          doctor.employmentConfirmedAt = now;
        }
        doctor.verificationHistory.push({
          stage: 'platform',
          status: 'VERIFIED',
          reviewerId: req.user._id,
          reviewerRole: 'super_admin',
          comments: note,
          lookupSource: lookupSource || `${doctor.councilName || 'Medical Council'} Register`,
          lookupOutcome: lookupOutcome || `Registration checked (${doctor.regNumber})`,
          timestamp: now
        });

        await doctor.save(sessOpt);

        await createDoc(
          AuditLog,
          {
            eventType: 'DOCTOR_REGISTRATION_CHECKED',
            actorId: req.user._id,
            actorRole: req.user.role,
            hospitalId: doctor.hospitalId,
            resourceType: 'Doctor',
            resourceId: doctor._id.toString(),
            action: 'CHECK_DOCTOR_REGISTRATION',
            status: 'EXECUTED',
            reason: note,
            metadata: {
              doctorName: doctor.name,
              regNumber: doctor.regNumber,
              councilName: doctor.councilName,
              reviewStage: doctor.reviewStage
            }
          },
          session
        );

        if (doctor.userId) {
          await createDoc(
            Notification,
            {
              userId: doctor.userId,
              hospitalId: doctor.hospitalId,
              title: 'Registration Check Recorded',
              message: `Registration ${doctor.regNumber} has been checked on ${now.toISOString().slice(0, 10)}.`,
              type: 'GENERAL',
              priority: 'ROUTINE',
              link: '/doctor-portal?tab=credentials'
            },
            session
          );
        }
      });

      invalidatePublicSearchCache();
      const stageSummary = computeTwoStageSummary(doctor);

      res.json({
        success: true,
        message: 'Doctor registration checked successfully.',
        data: {
          ...doctor.toObject(),
          verificationBadgeText: stageSummary.verificationBadgeText,
          registrationCheckedAt: stageSummary.registrationCheckedAt
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async returnDoctorRegistration(req, res, next) {
    try {
      const { doctorId } = req.params;
      const { reason } = req.body || {};

      if (!reason || !String(reason).trim()) {
        return res.status(400).json({
          success: false,
          error: { code: 'REASON_REQUIRED', message: 'A clear reason is required to return a doctor registration check.' }
        });
      }

      if (!mongoose.Types.ObjectId.isValid(doctorId)) {
        return res.status(400).json({ success: false, error: { code: 'INVALID_ID', message: 'Invalid doctor ID.' } });
      }

      const doctor = await Doctor.findById(doctorId);
      if (!doctor) {
        return res.status(404).json({ success: false, error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found.' } });
      }

      const cleanReason = String(reason).trim();
      const now = new Date();

      await runWithOptionalTransaction(async (session) => {
        const sessOpt = session ? { session } : {};
        doctor.verificationStatus = 'ADDITIONAL_INFO_REQUIRED';
        doctor.reviewStage = 'HOSPITAL_STAGE';
        doctor.registrationCheckedAt = null;
        doctor.registrationCheckedBy = null;
        doctor.verifiedAt = null;
        doctor.verifiedBy = null;
        doctor.verificationReason = cleanReason;
        doctor.verificationHistory.push({
          stage: 'platform',
          status: 'ADDITIONAL_INFO_REQUIRED',
          reviewerId: req.user._id,
          reviewerRole: 'super_admin',
          comments: cleanReason,
          timestamp: now
        });

        await doctor.save(sessOpt);

        await createDoc(
          AuditLog,
          {
            eventType: 'DOCTOR_REGISTRATION_RETURNED',
            actorId: req.user._id,
            actorRole: req.user.role,
            hospitalId: doctor.hospitalId,
            resourceType: 'Doctor',
            resourceId: doctor._id.toString(),
            action: 'RETURN_DOCTOR_REGISTRATION',
            status: 'EXECUTED',
            reason: cleanReason,
            metadata: {
              doctorName: doctor.name,
              regNumber: doctor.regNumber,
              reviewStage: doctor.reviewStage
            }
          },
          session
        );

        if (doctor.userId) {
          await createDoc(
            Notification,
            {
              userId: doctor.userId,
              hospitalId: doctor.hospitalId,
              title: 'Registration Details Returned',
              message: `Please update your registration details: ${cleanReason}`,
              type: 'GENERAL',
              priority: 'URGENT',
              link: '/doctor-portal?tab=credentials'
            },
            session
          );
        }
      });

      invalidatePublicSearchCache();
      const stageSummary = computeTwoStageSummary(doctor);

      res.json({
        success: true,
        message: 'Doctor registration returned with reason.',
        data: {
          ...doctor.toObject(),
          verificationBadgeText: stageSummary.verificationBadgeText
        }
      });
    } catch (err) {
      next(err);
    }
  }

  // =========================================================================
  // 4. USER MANAGEMENT (CENTRAL PLATFORM ACCOUNTS)
  // =========================================================================
  async getUsers(req, res, next) {
    try {
      const { search, role, accountStatus, hospitalId, page = 1, limit = 20 } = req.query;

      const query = {};

      if (role && role !== 'ALL') {
        query.role = role;
      }
      if (accountStatus && accountStatus !== 'ALL') {
        query.accountStatus = accountStatus;
      }
      if (hospitalId && hospitalId !== 'ALL' && mongoose.Types.ObjectId.isValid(hospitalId)) {
        query.hospitalId = hospitalId;
      }

      if (search && search.trim()) {
        const s = search.trim();
        const safeRegex = new RegExp(escapeRegex(s), 'i');
        const matchedDoctorUserIds = await Doctor.find({ name: safeRegex }).distinct('userId');
        const matchedHospitalIds = await Hospital.find({ name: safeRegex }).distinct('_id');
        const orClauses = [];
        if (matchedDoctorUserIds.length > 0) {
          orClauses.push({ _id: { $in: matchedDoctorUserIds } });
        }
        if (matchedHospitalIds.length > 0) {
          orClauses.push({ hospitalId: { $in: matchedHospitalIds } });
        }
        if (/^(patient|doctor|hospital_admin|super_admin|admin)$/i.test(s)) {
          orClauses.push({ role: safeRegex });
        }
        if (mongoose.Types.ObjectId.isValid(s)) {
          orClauses.push({ _id: s });
        }
        query.$or = orClauses.length > 0 ? orClauses : [{ _id: null }];
      }

      const skip = (Math.max(1, parseInt(page, 10)) - 1) * parseInt(limit, 10);
      const total = await User.countDocuments(query);

      const users = await User.find(query)
        .select('email phone role hospitalId accountStatus isActive isEmailVerified lastLoginAt createdAt suspensionReason')
        .populate('hospitalId', 'name licenseNumber')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit, 10))
        .lean();

      const enriched = await Promise.all(
        users.map(async (u) => {
          let doctorName = null;
          let verificationStatus = null;

          if (u.role === 'doctor') {
            const doc = await Doctor.findOne({ userId: u._id })
              .select('name specialty verificationStatus')
              .lean();
            if (doc) {
              doctorName = doc.name;
              verificationStatus = doc.verificationStatus;
            }
          }

          return {
            _id: u._id,
            role: u.role,
            hospitalId: u.hospitalId || null,
            tenantAffiliation: u.hospitalId?.name || (u.role === 'patient' ? 'None' : 'Platform administration'),
            accountStatus: u.accountStatus,
            isActive: u.isActive,
            isEmailVerified: u.isEmailVerified,
            lastLoginAt: u.lastLoginAt,
            createdAt: u.createdAt,
            suspensionReason: u.suspensionReason || null,
            email: maskEmail(u.email),
            phone: maskPhone(u.phone),
            displayName: safeDisplayName(u, doctorName),
            verificationStatus
          };
        })
      );

      res.json({
        success: true,
        data: {
          users: enriched,
          pagination: {
            total,
            page: parseInt(page, 10),
            limit: parseInt(limit, 10),
            pages: Math.ceil(total / parseInt(limit, 10)) || 1
          }
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getUserById(req, res, next) {
    try {
      const { id } = req.params;
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(400).json({ success: false, error: { message: 'Invalid user ID format' } });
      }

      const user = await User.findById(id)
        .select('email phone role hospitalId accountStatus isActive isEmailVerified lastLoginAt createdAt updatedAt suspensionReason')
        .populate('hospitalId', 'name licenseNumber address')
        .lean();

      if (!user) {
        return res.status(404).json({ success: false, error: { message: 'User account not found' } });
      }

      let profileDetails = null;
      if (user.role === 'doctor') {
        profileDetails = await Doctor.findOne({ userId: user._id })
          .select('name specialty qualifications regNumber councilName verificationStatus reviewStage employmentConfirmedAt registrationCheckedAt isActive')
          .lean();
      }

      // Recent audit trail for this user (masked PII, zero clinical fields)
      const rawUserAudits = await AuditLog.find({ actorId: user._id })
        .sort({ timestamp: -1 })
        .limit(10)
        .select('eventType action resourceType resourceId status reason metadata timestamp actorRole')
        .lean();
      const userAudits = rawUserAudits.map((a) => ({
        ...a,
        eventType: formatPublicAuditEventType(a.eventType),
        metadata: maskAuditMetadata(a.metadata)
      }));

      res.json({
        success: true,
        data: {
          user: {
            _id: user._id,
            role: user.role,
            hospitalId: user.hospitalId || null,
            tenantAffiliation: user.hospitalId?.name || (user.role === 'patient' ? 'None' : 'Platform administration'),
            accountStatus: user.accountStatus,
            isActive: user.isActive,
            isEmailVerified: user.isEmailVerified,
            lastLoginAt: user.lastLoginAt,
            createdAt: user.createdAt,
            updatedAt: user.updatedAt,
            suspensionReason: user.suspensionReason || null,
            displayName: safeDisplayName(user, profileDetails?.name || null),
            email: maskEmail(user.email),
            phone: maskPhone(user.phone)
          },
          profileDetails,
          audits: userAudits
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async updateUserStatus(req, res, next) {
    try {
      const { id } = req.params;
      const { status, reason } = req.body;

      if (!['ACTIVE', 'SUSPENDED', 'INACTIVE'].includes(status)) {
        return res.status(400).json({
          success: false,
          error: { message: 'Invalid account status. Must be ACTIVE, SUSPENDED, or INACTIVE.' }
        });
      }

      if (status === 'SUSPENDED' && (!reason || !reason.trim())) {
        return res.status(400).json({
          success: false,
          error: { message: 'A legitimate administrative reason is required to suspend a user account.' }
        });
      }

      const targetUser = await User.findById(id);
      if (!targetUser) {
        return res.status(404).json({ success: false, error: { message: 'User account not found.' } });
      }

      // Cannot suspend the currently logged in Super Admin self
      if (targetUser._id.toString() === req.user._id.toString() && status === 'SUSPENDED') {
        return res.status(400).json({
          success: false,
          error: {
            code: 'SELF_SUSPEND_FORBIDDEN',
            message: 'Operation not permitted: You cannot suspend your own administrative session.'
          }
        });
      }

      // Cannot suspend or deactivate the last active super_admin
      if (targetUser.role === 'super_admin' && status !== 'ACTIVE') {
        const otherActiveSuperAdmins = await User.countDocuments({
          role: 'super_admin',
          accountStatus: 'ACTIVE',
          isActive: true,
          _id: { $ne: targetUser._id }
        });
        if (otherActiveSuperAdmins === 0) {
          return res.status(409).json({
            success: false,
            error: {
              code: 'LAST_SUPER_ADMIN_PROTECTED',
              message: 'Cannot suspend or deactivate the last active platform super-admin account.'
            }
          });
        }
      }

      const prevStatus = targetUser.accountStatus;
      const cleanReason = reason ? reason.trim() : null;
      const maskedEmail = maskEmail(targetUser.email);

      await runWithOptionalTransaction(async (session) => {
        const sessOpt = session ? { session } : {};
        targetUser.accountStatus = status;
        targetUser.isActive = status === 'ACTIVE';
        targetUser.suspensionReason = status === 'SUSPENDED' ? cleanReason : null;

        await targetUser.save(sessOpt);

        // If suspended, invalidate all active refresh tokens for session revocation
        if (status === 'SUSPENDED') {
          await RefreshToken.deleteMany({ userId: targetUser._id }, sessOpt);
        }

        await createDoc(
          AuditLog,
          {
            eventType: status === 'SUSPENDED' ? 'USER_SUSPENDED' : 'USER_STATUS_UPDATED',
            actorId: req.user._id,
            actorRole: req.user.role,
            hospitalId: targetUser.hospitalId || null,
            resourceType: 'User',
            resourceId: targetUser._id.toString(),
            action: `SET_USER_STATUS_${status}`,
            status: 'EXECUTED',
            reason: cleanReason,
            metadata: {
              targetEmail: maskedEmail,
              targetRole: targetUser.role,
              previousStatus: prevStatus,
              newStatus: status
            }
          },
          session
        );

        const userAlertParams = {
          status,
          reason: cleanReason,
          targetType: 'account',
          role: targetUser.role
        };
        const userRendered = notificationTemplateService.renderNotification(
          'SECURITY_ALERT',
          userAlertParams,
          targetUser.preferredLanguage
        );
        await createDoc(
          Notification,
          {
            userId: targetUser._id,
            hospitalId: targetUser.hospitalId,
            title: userRendered.title,
            message: userRendered.message,
            type: 'SECURITY_ALERT',
            priority: status === 'SUSPENDED' ? 'CRITICAL' : 'ROUTINE',
            params: userRendered.sanitizedParams
          },
          session
        );
      });

      res.json({
        success: true,
        message: `Account ${maskedEmail} updated to ${status}.`,
        data: {
          id: targetUser._id,
          email: maskedEmail,
          role: targetUser.role,
          accountStatus: targetUser.accountStatus,
          isActive: targetUser.isActive
        }
      });
    } catch (err) {
      next(err);
    }
  }

  // =========================================================================
  // 5. ROLE & PERMISSION MATRIX (READ-ONLY CODE DEFINITION)
  // =========================================================================
  async getRoles(req, res, next) {
    try {
      const roles = getRoleMatrix();

      // Attach real active/total user counts per role
      const userCounts = await User.aggregate([
        { $group: { _id: '$role', count: { $sum: 1 } } }
      ]);
      const countMap = {};
      userCounts.forEach((u) => {
        countMap[u._id] = u.count;
      });

      const enriched = roles.map((r) => ({
        ...r,
        userCount: countMap[r.role] || 0
      }));

      res.json({
        success: true,
        readOnly: true,
        data: enriched
      });
    } catch (err) {
      next(err);
    }
  }

  // =========================================================================
  // 6. PLATFORM HEALTH & INCIDENT MANAGEMENT (MEASURED PROBES)
  // =========================================================================
  async getPlatformHealth(req, res, next) {
    try {
      const services = [];

      // 1. MongoDB Ping
      const dbStart = Date.now();
      const dbConnected = mongoose.connection.readyState === 1;
      let dbLatency = 0;
      if (dbConnected && mongoose.connection.db?.admin) {
        await mongoose.connection.db.admin().ping().catch(() => {});
        dbLatency = Date.now() - dbStart;
      }
      services.push({
        name: 'MongoDB Database',
        status: dbConnected ? 'OPERATIONAL' : 'UNAVAILABLE',
        responseTimeMs: dbLatency,
        lastChecked: new Date(),
        details: dbConnected ? 'Connected and responding to ping' : 'Database connection unavailable'
      });

      // 2. API Server Rolling Window Metrics
      const rolling = getRollingMetrics();
      services.push({
        name: 'API Server (Rolling Window)',
        status: rolling.errorRatePercent > 10 ? 'DEGRADED' : 'OPERATIONAL',
        responseTimeMs: rolling.averageLatencyMs,
        lastChecked: new Date(),
        details: `${rolling.sampleCount} recent requests observed; ${rolling.errorRatePercent}% 5xx rate`
      });

      // 3. Appointment & Atomic Slot Query Health
      const apptStart = Date.now();
      const totalAppointments = await Appointment.countDocuments({});
      const apptLatency = Date.now() - apptStart;
      services.push({
        name: 'Appointments & Booking Queries',
        status: dbConnected ? 'OPERATIONAL' : 'UNAVAILABLE',
        responseTimeMs: apptLatency,
        lastChecked: new Date(),
        details: `${totalAppointments} appointment records indexed`
      });

      // 4. Vault Storage Write Probe
      const vaultProbe = vaultStorageService.healthProbe();
      services.push({
        name: 'File Vault Storage',
        status: vaultProbe.operational ? 'OPERATIONAL' : 'DEGRADED',
        responseTimeMs: vaultProbe.latencyMs,
        lastChecked: new Date(),
        details: vaultProbe.operational
          ? 'Local storage directory write/unlink probe succeeded'
          : `Storage probe warning (${vaultProbe.error || 'fallback active'})`
      });

      // 5. Outbox Queue & Reconciler Worker
      const outboxStart = Date.now();
      const [pendingOutboxCount, oldestPendingDoc, lastBackupSetting, bedMetricsReport] = await Promise.all([
        OutboxEvent.countDocuments({ status: 'PENDING' }),
        OutboxEvent.findOne({ status: 'PENDING' }).sort({ createdAt: 1 }).select('createdAt').lean(),
        SystemSetting.findOne({ key: 'last_backup_at' }).select('value updatedAt').lean(),
        platformMetricsService.getDashboardOverview()
      ]);
      const outboxQueryMs = Date.now() - outboxStart;
      const oldestPendingAgeMinutes = oldestPendingDoc?.createdAt
        ? Math.max(0, Math.floor((Date.now() - new Date(oldestPendingDoc.createdAt).getTime()) / 60000))
        : 0;
      const workerStatus = bookingService.getWorkerStatus();

      services.push({
        name: 'Outbox Queue & Worker',
        status: oldestPendingAgeMinutes >= 15 || pendingOutboxCount >= 20 ? 'DEGRADED' : 'OPERATIONAL',
        responseTimeMs: outboxQueryMs,
        lastChecked: new Date(),
        details: `${pendingOutboxCount} pending events (oldest ${oldestPendingAgeMinutes}m)${
          workerStatus.lastRunAt ? `; last worker run ${new Date(workerStatus.lastRunAt).toISOString()}` : ''
        }`
      });

      // 6. Hospital Bed Capacity Freshness
      const staleHospitalsCount = bedMetricsReport.metrics.staleHospitalsCount || 0;
      const staleThresholdMinutes = bedMetricsReport.metrics.staleThresholdMinutes || 120;
      services.push({
        name: 'Hospital Bed Capacity Sync',
        status: staleHospitalsCount > 0 ? 'DEGRADED' : 'OPERATIONAL',
        responseTimeMs: 0,
        lastChecked: new Date(),
        details:
          staleHospitalsCount > 0
            ? `${staleHospitalsCount} active hospitals exceed ${staleThresholdMinutes}m stale threshold`
            : `All active approved hospitals updated within ${staleThresholdMinutes}m`
      });

      // Auto-create / auto-resolve real operational incidents
      const activeStaleInc = await PlatformIncident.findOne({
        service: 'Hospital Bed Capacity Sync',
        status: { $in: ['OPEN', 'INVESTIGATING', 'ACKNOWLEDGED'] }
      });
      if (staleHospitalsCount > 0 && !activeStaleInc) {
        await PlatformIncident.create({
          incidentNumber: `INC-BEDS-${Date.now().toString().slice(-6)}`,
          service: 'Hospital Bed Capacity Sync',
          severity: staleHospitalsCount >= 3 ? 'HIGH' : 'MEDIUM',
          title: `Stale bed capacity detected across ${staleHospitalsCount} active hospital(s)`,
          description: `One or more approved hospitals have not updated general or ICU bed counts within the ${staleThresholdMinutes}-minute threshold.`,
          status: 'OPEN',
          assignedTo: 'Platform Operations',
          firstDetectedAt: new Date(),
          lastUpdatedAt: new Date()
        });
      } else if (staleHospitalsCount === 0 && activeStaleInc) {
        activeStaleInc.status = 'RESOLVED';
        activeStaleInc.resolvedAt = new Date();
        activeStaleInc.lastUpdatedAt = new Date();
        activeStaleInc.resolutionDetails = 'All active approved hospitals now report fresh bed counts.';
        await activeStaleInc.save();
      }

      const activeOutboxInc = await PlatformIncident.findOne({
        service: 'Outbox Queue & Worker',
        status: { $in: ['OPEN', 'INVESTIGATING', 'ACKNOWLEDGED'] }
      });
      if ((oldestPendingAgeMinutes >= 15 || pendingOutboxCount >= 20) && !activeOutboxInc) {
        await PlatformIncident.create({
          incidentNumber: `INC-OUTBOX-${Date.now().toString().slice(-6)}`,
          service: 'Outbox Queue & Worker',
          severity: 'HIGH',
          title: `Outbox backlog alert (${pendingOutboxCount} pending, oldest ${oldestPendingAgeMinutes}m)`,
          description: `Pending outbox notifications exceed configured backlog limits.`,
          status: 'OPEN',
          assignedTo: 'Platform Operations',
          firstDetectedAt: new Date(),
          lastUpdatedAt: new Date()
        });
      } else if (oldestPendingAgeMinutes < 15 && pendingOutboxCount < 20 && activeOutboxInc) {
        activeOutboxInc.status = 'RESOLVED';
        activeOutboxInc.resolvedAt = new Date();
        activeOutboxInc.lastUpdatedAt = new Date();
        activeOutboxInc.resolutionDetails = 'Outbox queue backlog cleared.';
        await activeOutboxInc.save();
      }

      const activeSessionsCount = await RefreshToken.countDocuments({
        expiresAt: { $gt: new Date() }
      });

      const hasDegraded = services.some((s) => s.status !== 'OPERATIONAL');

      res.json({
        success: true,
        data: {
          services,
          metrics: {
            overallStatus: !dbConnected ? 'UNAVAILABLE' : hasDegraded ? 'DEGRADED' : 'OPERATIONAL',
            averageResponseTimeMs: rolling.averageLatencyMs,
            requestVolumeTotal: rolling.sampleCount,
            errorRatePercent: rolling.errorRatePercent,
            activeSessions: activeSessionsCount,
            dbLatencyMs: dbLatency,
            pendingOutboxCount,
            oldestPendingAgeMinutes,
            lastWorkerRunAt: workerStatus.lastRunAt,
            staleHospitalsCount,
            staleThresholdMinutes,
            lastBackupAt: lastBackupSetting?.value || lastBackupSetting?.updatedAt || null
          }
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getIncidents(req, res, next) {
    try {
      const { status } = req.query;
      const query = {};
      if (status && status !== 'ALL') {
        query.status = status === 'ALLOWED' ? { $in: ['ALLOWED', 'EXECUTED'] } : status;
      }

      const rawIncidents = await PlatformIncident.find(query)
        .sort({ firstDetectedAt: -1 })
        .populate('assignedAdminId', 'email role')
        .lean();

      const incidents = rawIncidents.map((inc) => ({
        ...inc,
        assignedAdminId: inc.assignedAdminId
          ? { ...inc.assignedAdminId, email: maskEmail(inc.assignedAdminId.email) }
          : null
      }));

      res.json({
        success: true,
        data: incidents
      });
    } catch (err) {
      next(err);
    }
  }

  async createIncident(req, res, next) {
    try {
      const { service, severity, title, description, assignedTo } = req.body;

      if (!service || !title || !description) {
        return res.status(400).json({
          success: false,
          error: { message: 'Service, title, and description are required to log an incident.' }
        });
      }

      const count = await PlatformIncident.countDocuments({});
      const incidentNumber = `INC-2026-${String(count + 1).padStart(3, '0')}`;

      const incident = await PlatformIncident.create({
        incidentNumber,
        service,
        severity: severity || 'MEDIUM',
        title: title.trim(),
        description: description.trim(),
        status: 'OPEN',
        assignedTo: assignedTo || 'Super Admin Team',
        assignedAdminId: req.user._id,
        firstDetectedAt: new Date(),
        lastUpdatedAt: new Date(),
        internalNotes: [
          {
            note: 'Incident opened by Super Administrator',
            authorName: safeDisplayName(req.user),
            timestamp: new Date()
          }
        ]
      });

      await AuditLog.create({
        eventType: 'PLATFORM_INCIDENT_CREATED',
        actorId: req.user._id,
        actorRole: req.user.role,
        resourceType: 'PlatformIncident',
        resourceId: incident.incidentNumber,
        action: 'CREATE_INCIDENT',
        status: 'EXECUTED',
        metadata: { severity, service, title }
      });

      res.status(201).json({
        success: true,
        message: `Incident ${incidentNumber} created.`,
        data: incident
      });
    } catch (err) {
      next(err);
    }
  }

  async updateIncident(req, res, next) {
    try {
      const { id } = req.params;
      const { status, note, resolutionDetails, assignedTo } = req.body;

      const incident = await PlatformIncident.findById(id);
      if (!incident) {
        return res.status(404).json({ success: false, error: { message: 'Incident not found.' } });
      }

      if (status) {
        const VALID_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'INVESTIGATING', 'RESOLVED', 'CLOSED'];
        if (!VALID_STATUSES.includes(status)) {
          return res.status(400).json({
            success: false,
            error: { code: 'INVALID_INCIDENT_STATUS', message: 'Invalid incident lifecycle status.' }
          });
        }
        incident.status = status;
        if (status === 'RESOLVED' || status === 'CLOSED') {
          incident.resolvedAt = new Date();
          if (resolutionDetails) {
            incident.resolutionDetails = resolutionDetails;
          }
        }
      }

      if (assignedTo) {
        incident.assignedTo = assignedTo;
      }

      if (note && note.trim()) {
        incident.internalNotes.push({
          note: note.trim(),
          authorName: safeDisplayName(req.user),
          timestamp: new Date()
        });
      }

      incident.lastUpdatedAt = new Date();
      await incident.save();

      await AuditLog.create({
        eventType: 'PLATFORM_INCIDENT_UPDATED',
        actorId: req.user._id,
        actorRole: req.user.role,
        resourceType: 'PlatformIncident',
        resourceId: incident.incidentNumber,
        action: `SET_STATUS_${incident.status}`,
        status: 'EXECUTED',
        metadata: {
          status: incident.status,
          resolution: resolutionDetails || null
        }
      });

      res.json({
        success: true,
        message: `Incident ${incident.incidentNumber} updated.`,
        data: incident
      });
    } catch (err) {
      next(err);
    }
  }

  // =========================================================================
  // 7. PLATFORM AUDIT LOGS (SEARCH, INSPECTION & CSV EXPORT)
  // =========================================================================
  async getAuditLogs(req, res, next) {
    try {
      const {
        search,
        eventType,
        actorRole,
        action,
        status,
        hospitalId,
        startDate,
        endDate,
        page = 1,
        limit = 25
      } = req.query;

      const query = {};

      if (eventType && eventType !== 'ALL') {
        query.eventType = eventType;
      }
      if (actorRole && actorRole !== 'ALL') {
        query.actorRole = actorRole;
      }
      if (action && action !== 'ALL') {
        query.action = new RegExp(action, 'i');
      }
      if (status && status !== 'ALL') {
        query.status = status === 'ALLOWED' ? { $in: ['ALLOWED', 'EXECUTED'] } : status;
      }
      if (hospitalId && hospitalId !== 'ALL' && mongoose.Types.ObjectId.isValid(hospitalId)) {
        query.hospitalId = hospitalId;
      }

      if (startDate || endDate) {
        query.timestamp = {};
        if (startDate) query.timestamp.$gte = new Date(startDate);
        if (endDate) query.timestamp.$lte = new Date(endDate);
      }

      if (search && search.trim()) {
        const s = search.trim();
        query.$or = [
          { eventType: new RegExp(s, 'i') },
          { action: new RegExp(s, 'i') },
          { resourceType: new RegExp(s, 'i') },
          { resourceId: new RegExp(s, 'i') },
          { reason: new RegExp(s, 'i') }
        ];
      }

      const skip = (Math.max(1, parseInt(page, 10)) - 1) * parseInt(limit, 10);
      const total = await AuditLog.countDocuments(query);

      const rawLogs = await AuditLog.find(query)
        .sort({ timestamp: -1 })
        .skip(skip)
        .limit(parseInt(limit, 10))
        .populate('actorId', 'email role')
        .populate('hospitalId', 'name')
        .lean();

      const logs = rawLogs.map((l) => ({
        ...l,
        eventType: formatPublicAuditEventType(l.eventType),
        status: l.status === 'EXECUTED' ? 'ALLOWED' : l.status,
        actorId: l.actorId
          ? {
              ...l.actorId,
              email: maskEmail(l.actorId.email)
            }
          : null,
        metadata: maskAuditMetadata(l.metadata)
      }));

      res.json({
        success: true,
        data: {
          logs,
          pagination: {
            total,
            page: parseInt(page, 10),
            limit: parseInt(limit, 10),
            pages: Math.ceil(total / parseInt(limit, 10)) || 1
          }
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async exportAuditLogsCsv(req, res, next) {
    try {
      const { eventType, actorRole, status, startDate, endDate } = req.query;
      const query = {};
      if (eventType && eventType !== 'ALL') query.eventType = eventType;
      if (actorRole && actorRole !== 'ALL') query.actorRole = actorRole;
      if (status && status !== 'ALL') {
        query.status = status === 'ALLOWED' ? { $in: ['ALLOWED', 'EXECUTED'] } : status;
      }
      if (startDate || endDate) {
        query.timestamp = {};
        if (startDate) query.timestamp.$gte = new Date(startDate);
        if (endDate) query.timestamp.$lte = new Date(endDate);
      }

      const logs = await AuditLog.find(query)
        .sort({ timestamp: -1 })
        .limit(1000)
        .populate('actorId', 'email role')
        .populate('hospitalId', 'name')
        .lean();

      let csv = 'Timestamp,Audit ID,Event Type,Actor Role,Actor Handle,Hospital,Resource Type,Resource ID,Action,Status,Reason\n';
      logs.forEach((l) => {
        const row = [
          new Date(l.timestamp).toISOString(),
          l._id.toString(),
          formatPublicAuditEventType(l.eventType),
          l.actorRole || '',
          l.actorId?.email ? maskEmail(l.actorId.email) : 'system',
          l.hospitalId?.name || '',
          l.resourceType || '',
          l.resourceId || '',
          l.action || '',
          l.status === 'EXECUTED' ? 'ALLOWED' : l.status || '',
          l.reason || ''
        ].map(sanitizeCsvCell);
        csv += `${row.join(',')}\n`;
      });

      await AuditLog.create({
        eventType: 'AUDIT_LOG_EXPORTED',
        actorId: req.user._id,
        actorRole: req.user.role,
        resourceType: 'AuditLog',
        resourceId: 'platform-csv',
        action: 'EXPORT_AUDIT_LOGS_CSV',
        status: 'ALLOWED',
        metadata: { exportedRows: logs.length, includesPii: false }
      });

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename=medibridge_audit_${Date.now()}.csv`);
      res.send(csv);
    } catch (err) {
      next(err);
    }
  }

  // =========================================================================
  // 8. PLATFORM REPORTS & AGGREGATES
  // =========================================================================
  async getReports(req, res, next) {
    try {
      const requestedPeriod = req.query.period || req.query.range || '30d';
      const report = await platformMetricsService.getPlatformReport(requestedPeriod);
      res.json({
        success: true,
        data: report
      });
    } catch (err) {
      next(err);
    }
  }

  async exportReportsCsv(req, res, next) {
    try {
      const requestedPeriod = req.query.period || req.query.range || '30d';
      const report = await platformMetricsService.getPlatformReport(requestedPeriod);

      const rows = [
        ['Category', 'Metric', 'All Time', `In Period (${report.period})`],
        ['Hospitals', 'Submitted / Registered', report.hospitals.allTime.total, report.hospitals.inPeriod.submitted],
        ['Hospitals', 'Approved', report.hospitals.allTime.approved, report.hospitals.inPeriod.approved],
        ['Hospitals', 'Pending / Under Review', report.hospitals.allTime.pending, '-'],
        ['Hospitals', 'Suspended', report.hospitals.allTime.suspended, '-'],
        ['Users', 'Total Users', report.users.allTime.total, report.users.inPeriod.total],
        ['Users', 'Patients', report.users.allTime.patients, report.users.inPeriod.patients],
        ['Users', 'Doctors', report.users.allTime.doctors, report.users.inPeriod.doctors],
        ['Users', 'Hospital Admins', report.users.allTime.hospitalAdmins, report.users.inPeriod.hospitalAdmins],
        ['Practitioners', 'Registration Checked', report.practitioners.allTime.registrationChecked, report.practitioners.inPeriod.registrationChecked],
        ['Practitioners', 'Awaiting Registration Check', report.practitioners.allTime.awaitingRegistrationCheck, '-'],
        ['Practitioners', 'Awaiting Employment Confirmation', report.practitioners.allTime.awaitingEmploymentConfirmation, '-'],
        ['Consultations', 'Past Total (Completed + Cancelled)', report.appointments.allTime.pastTotal, report.appointments.inPeriod.pastTotal],
        ['Consultations', 'Completed', report.appointments.allTime.completed, report.appointments.inPeriod.completed],
        ['Consultations', 'Cancelled', report.appointments.allTime.cancelled, report.appointments.inPeriod.cancelled],
        ['Consultations', 'Cancellation Rate (%)', report.appointments.allTime.cancellationRatePercent, report.appointments.inPeriod.cancellationRatePercent],
        ['Consultations', 'In-Person', report.appointments.allTime.inPerson, report.appointments.inPeriod.inPerson],
        ['Consultations', 'Teleconsult', report.appointments.allTime.teleconsult, report.appointments.inPeriod.teleconsult],
        ['Referrals', 'Dispatched', report.referrals.allTime.dispatched, report.referrals.inPeriod.dispatched],
        ['Referrals', 'Accepted or Later', report.referrals.allTime.acceptedOrLater, report.referrals.inPeriod.acceptedOrLater],
        ['Referrals', 'Completed', report.referrals.allTime.completed, report.referrals.inPeriod.completed]
      ];

      let csv = 'MediBridge Platform Aggregate Report (No PII)\n';
      csv += `Generated At,${report.generatedAt}\n`;
      csv += `Period,${report.period}\n`;
      csv += `Cancellation Rate Formula,"${report.appointments.cancellationRateDefinition}"\n\n`;
      csv += rows.map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');

      await AuditLog.create({
        eventType: 'REPORT_EXPORTED',
        actorId: req.user._id,
        actorRole: req.user.role,
        resourceType: 'PlatformReport',
        resourceId: report.period,
        action: 'EXPORT_PLATFORM_REPORT_CSV',
        status: 'ALLOWED',
        metadata: { period: report.period, includesPii: false }
      });

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename=medibridge_platform_report_${report.period}.csv`);
      res.send(csv);
    } catch (err) {
      next(err);
    }
  }

  // =========================================================================
  // 9. SYSTEM SETTINGS & PLATFORM GOVERNANCE
  // =========================================================================
  async getSystemSettings(req, res, next) {
    try {
      const legacyStale = await SystemSetting.findOne({ key: 'BED_STALE_THRESHOLD_MINUTES' }).lean();
      if (legacyStale && Number.isFinite(Number(legacyStale.value))) {
        const canonicalStale = await SystemSetting.findOne({ key: 'bed_stale_threshold_minutes' }).lean();
        if (!canonicalStale) {
          const coerced = Math.min(1440, Math.max(15, parseInt(legacyStale.value, 10) || 120));
          await SystemSetting.create({
            category: 'general',
            key: 'bed_stale_threshold_minutes',
            value: coerced,
            description: SETTING_SPEC_MAP.get('bed_stale_threshold_minutes').description
          });
        }
      }

      await SystemSetting.deleteMany({ key: { $in: DEPRECATED_SETTING_KEYS } }).catch(() => {});

      for (const spec of EDITABLE_SYSTEM_SETTINGS) {
        const found = await SystemSetting.findOne({ key: spec.key });
        if (!found) {
          await SystemSetting.create({
            category: spec.category,
            key: spec.key,
            value: spec.value,
            description: spec.description
          });
        }
      }

      const allowedKeys = EDITABLE_SYSTEM_SETTINGS.map((s) => s.key);
      const settings = await SystemSetting.find({ key: { $in: allowedKeys } })
        .sort({ key: 1 })
        .lean();

      const settingsWithMeta = settings.map((s) => {
        const spec = SETTING_SPEC_MAP.get(s.key);
        return {
          ...s,
          min: spec?.min,
          max: spec?.max,
          editable: true
        };
      });

      const securityPolicies = getSecurityPoliciesSummary();

      const backupInfo = {
        status: mongoose.connection.readyState === 1 ? 'CONNECTED' : 'DEGRADED',
        databaseEngine: 'MongoDB',
        backupStorageLocation: 'Local MongoDB instance (external managed snapshots configured per deployment environment)',
        backupFrequency: 'Environment-managed mongodump / snapshot policy'
      };

      res.json({
        success: true,
        data: {
          settings: settingsWithMeta,
          securityPolicies,
          backupInfo
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async updateSystemSetting(req, res, next) {
    try {
      const { key } = req.params;
      const { value, reason } = req.body || {};

      if (value === undefined || value === null || value === '') {
        return res.status(400).json({
          success: false,
          error: { code: 'MISSING_SETTING_VALUE', message: 'Setting value is required.' }
        });
      }

      if (!reason || !String(reason).trim()) {
        return res.status(400).json({
          success: false,
          error: {
            code: 'REASON_REQUIRED',
            message: 'A justification reason is required when modifying platform settings.'
          }
        });
      }

      const spec = SETTING_SPEC_MAP.get(key);
      if (!spec) {
        return res.status(400).json({
          success: false,
          error: {
            code: 'READ_ONLY_OR_UNKNOWN_SETTING',
            message: `Setting "${key}" is read-only or not supported.`
          }
        });
      }

      let normalizedValue = value;
      if (spec.type === 'number') {
        const num = Number(value);
        if (!Number.isInteger(num) || num < spec.min || num > spec.max) {
          return res.status(400).json({
            success: false,
            error: {
              code: 'INVALID_SETTING_VALUE',
              message: `${key} must be an integer between ${spec.min} and ${spec.max}.`
            }
          });
        }
        normalizedValue = num;
      } else {
        normalizedValue = String(value).trim();
        if (!normalizedValue || normalizedValue.length > 200) {
          return res.status(400).json({
            success: false,
            error: {
              code: 'INVALID_SETTING_VALUE',
              message: `${key} must be a non-empty string under 200 characters.`
            }
          });
        }
      }

      const trimmedReason = String(reason).trim();

      const updatedSetting = await runWithOptionalTransaction(async (session) => {
        let setting = await SystemSetting.findOne({ key }).session(session || null);
        if (!setting) {
          setting = new SystemSetting({
            category: spec.category,
            key: spec.key,
            value: spec.value,
            description: spec.description
          });
        }

        const prevValue = setting.value;
        setting.value = normalizedValue;
        setting.lastModifiedBy = req.user._id;
        setting.lastModifiedRole = req.user.role;
        setting.history.push({
          previousValue: prevValue,
          newValue: normalizedValue,
          modifiedBy: req.user._id,
          modifiedRole: req.user.role,
          reason: trimmedReason,
          timestamp: new Date()
        });

        await setting.save({ session: session || undefined });

        await createDoc(
          AuditLog,
          {
            eventType: 'SYSTEM_SETTINGS_UPDATED',
            actorId: req.user._id,
            actorRole: req.user.role,
            resourceType: 'SystemSetting',
            resourceId: key,
            action: 'UPDATE_CONFIG',
            status: 'ALLOWED',
            reason: trimmedReason,
            metadata: {
              key,
              previousValue: prevValue,
              newValue: normalizedValue
            }
          },
          session
        );

        return setting;
      });

      invalidateOperationalSettingsCache();
      invalidatePublicSearchCache();

      res.json({
        success: true,
        message: `Setting ${key} updated successfully.`,
        data: updatedSetting
      });
    } catch (err) {
      next(err);
    }
  }

  // =========================================================================
  // 10. GLOBAL SEARCH ACROSS PLATFORM
  // =========================================================================
  async globalSearch(req, res, next) {
    try {
      const { q } = req.query;
      if (!q || !q.trim()) {
        return res.json({
          success: true,
          data: { hospitals: [], doctors: [], users: [], services: [] }
        });
      }

      const s = q.trim();
      const regex = new RegExp(escapeRegex(s), 'i');

      const [matchedDocUserIds, matchedHospIds] = await Promise.all([
        Doctor.find({ name: regex }).distinct('userId'),
        Hospital.find({ name: regex }).distinct('_id')
      ]);

      const userOr = [];
      if (matchedDocUserIds.length > 0) userOr.push({ _id: { $in: matchedDocUserIds } });
      if (matchedHospIds.length > 0) userOr.push({ hospitalId: { $in: matchedHospIds } });
      if (mongoose.Types.ObjectId.isValid(s)) userOr.push({ _id: s });

      const [hospitals, doctors, rawUsers, services] = await Promise.all([
        Hospital.find({
          $or: [{ name: regex }, { licenseNumber: regex }, { 'address.city': regex }, { 'address.district': regex }]
        })
          .select('name type address phone approvalStatus accountStatus')
          .limit(8)
          .lean(),

        Doctor.find({
          $or: [{ name: regex }, { specialty: regex }, { regNumber: regex }, { qualifications: regex }]
        })
          .select('name specialty regNumber verificationStatus hospitalId')
          .populate('hospitalId', 'name')
          .limit(8)
          .lean(),

        userOr.length > 0
          ? User.find({ $or: userOr })
              .select('email role accountStatus hospitalId createdAt')
              .populate('hospitalId', 'name')
              .limit(8)
              .lean()
          : Promise.resolve([]),

        Service.find({
          $or: [{ name: regex }, { specialty: regex }]
        })
          .select('name specialty hospitalId')
          .populate('hospitalId', 'name')
          .limit(8)
          .lean()
      ]);

      const users = rawUsers.map((u) => ({
        _id: u._id,
        displayName: safeDisplayName(u),
        email: maskEmail(u.email),
        role: u.role,
        accountStatus: u.accountStatus,
        hospitalId: u.hospitalId || null,
        createdAt: u.createdAt
      }));

      res.json({
        success: true,
        data: {
          hospitals,
          doctors,
          users,
          services
        }
      });
    } catch (err) {
      next(err);
    }
  }

  // =========================================================================
  // 11. PLATFORM NOTIFICATIONS FOR SUPER ADMIN
  // =========================================================================
  async getNotifications(req, res, next) {
    try {
      const notifications = await Notification.find({
        $or: [
          { userId: req.user._id },
          { type: { $in: ['HOSPITAL_REGISTRATION', 'HOSPITAL_APPROVAL', 'SECURITY_ALERT', 'PLATFORM_INCIDENT'] } }
        ]
      })
        .sort({ createdAt: -1 })
        .limit(30)
        .populate('hospitalId', 'name')
        .lean();

      const localized = notificationTemplateService.localizeNotificationList(
        notifications,
        req.user?.preferredLanguage
      );

      res.json({
        success: true,
        data: localized
      });
    } catch (err) {
      next(err);
    }
  }

  async markNotificationRead(req, res, next) {
    try {
      const { id } = req.params;
      await Notification.findByIdAndUpdate(id, { read: true, readAt: new Date() });
      res.json({ success: true, message: 'Notification marked as read.' });
    } catch (err) {
      next(err);
    }
  }

  async markAllNotificationsRead(req, res, next) {
    try {
      await Notification.updateMany(
        { $or: [{ userId: req.user._id }, { type: { $in: ['HOSPITAL_REGISTRATION', 'HOSPITAL_APPROVAL', 'SECURITY_ALERT'] } }] },
        { read: true, readAt: new Date() }
      );
      res.json({ success: true, message: 'All notifications marked as read.' });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new SuperAdminController();
