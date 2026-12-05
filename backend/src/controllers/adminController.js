const Hospital = require('../models/Hospital');
const Slot = require('../models/Slot');
const Service = require('../models/Service');
const Doctor = require('../models/Doctor');
const Appointment = require('../models/Appointment');
const Referral = require('../models/Referral');
const DoctorLeave = require('../models/DoctorLeave');
const AuditLog = require('../models/AuditLog');
const CredentialDocument = require('../models/CredentialDocument');
const Notification = require('../models/Notification');
const PatientProfile = require('../models/PatientProfile');
const User = require('../models/User');
const vaultStorageService = require('../services/vaultStorageService');
const { generateDoctorAvatarSvgDataUri } = require('../utils/svgGenerator');
const { getTodayIST } = require('../utils/dateTime');
const { mergeScheduleConfig, generateSlotsForDoctor } = require('../services/slotGenerationService');
const { invalidatePublicSearchCache } = require('../utils/publicCache');
const { computeTwoStageSummary } = require('../utils/doctorVerification');
const {
  toAdminHospitalDto,
  toAdminAppointmentDto,
  toAdminDoctorDto,
  toAdminLeaveRequestDto,
  toAdminAuditLogDto,
  deriveDoctorStage
} = require('../utils/adminDto');
const { bedService } = require('../services/bedService');
const BedReport = require('../models/BedReport');

function resolveScopedHospitalId(req) {
  if (req.user.role === 'super_admin') {
    return req.query.hospitalId || req.user.hospitalId || null;
  }
  const ownHospitalId = req.user.hospitalId;
  if (!ownHospitalId) return null;
  if (req.query.hospitalId && String(req.query.hospitalId) !== String(ownHospitalId)) {
    const err = new Error('Requested hospital resource not found or belongs to another tenant.');
    err.code = 'RESOURCE_NOT_FOUND';
    err.statusCode = 404;
    throw err;
  }
  return ownHospitalId;
}

class AdminController {
  async getOverview(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const todayIST = getTodayIST(0);
      const todayUTC = new Date().toISOString().split('T')[0];
      const todayMatch =
        process.env.NODE_ENV === 'test' && todayIST !== todayUTC
          ? { $in: [todayIST, todayUTC] }
          : todayIST;
      const today = todayIST;

      if (!hospitalId) {
        if (req.user.role === 'super_admin') {
          return res.json({
            success: true,
            data: {
              hospital: null,
              slots: { total: 0, available: 0, booked: 0 },
              metrics: {
                totalDoctors: 0,
                verifiedDoctors: 0,
                pendingDoctorVerifications: 0,
                todayAppointments: 0,
                pendingRequests: 0,
                pendingLeaveRequests: 0,
                pendingReferrals: 0,
                activeLeaves: 0
              },
              pendingReferrals: 0,
              activeLeaves: 0,
              recentAudit: []
            }
          });
        }
        return res.status(404).json({
          success: false,
          error: { code: 'HOSPITAL_NOT_FOUND', message: 'Hospital workspace not found for administrator.' }
        });
      }

      const hospital = await Hospital.findById(hospitalId).lean();
      if (!hospital) {
        return res.status(404).json({
          success: false,
          error: { code: 'HOSPITAL_NOT_FOUND', message: 'Hospital record not found.' }
        });
      }

      const DoctorLeaveRequest = require('../models/DoctorLeaveRequest');
      const [
        bedsSummary,
        slotsToday,
        pendingReferrals,
        activeLeaves,
        recentAudit,
        hospitalDoctors,
        todayAppointments,
        pendingLeaveRequests,
        reassignmentPendingCount,
        suspendedHospitalAlertsCount
      ] = await Promise.all([
        bedService.getLatestBedSummary(hospitalId),
        Slot.find({ hospitalId, date: todayMatch }).lean(),
        Referral.countDocuments({
          receivingHospitalId: hospitalId,
          status: { $in: ['SENT', 'RECEIVED', 'UNDER_REVIEW'] }
        }),
        DoctorLeave.countDocuments({
          hospitalId,
          startDate: { $lte: today },
          endDate: { $gte: today },
          status: 'ACTIVE'
        }),
        AuditLog.find({ hospitalId }).sort({ timestamp: -1 }).limit(20).lean(),
        Doctor.find({ hospitalId, isActive: true })
          .select('verificationStatus reviewStage employmentConfirmedAt registrationCheckedAt verifiedAt')
          .lean(),
        Appointment.countDocuments({ hospitalId, date: todayMatch, status: { $ne: 'CANCELLED' } }),
        DoctorLeaveRequest.countDocuments({ hospitalId, status: 'SUBMITTED' }),
        Appointment.countDocuments({ hospitalId, status: 'REASSIGNMENT_PENDING' }),
        Appointment.countDocuments({ hospitalId, requiresAdminCoordination: true, coordinationReason: 'HOSPITAL_SUSPENDED' })
      ]);

      const totalDoctors = hospitalDoctors.length;
      let registrationCheckedDoctors = 0;
      let employmentConfirmedDoctors = 0;
      let awaitingEmploymentDoctors = 0;
      for (const d of hospitalDoctors) {
        const st = deriveDoctorStage(d, computeTwoStageSummary(d));
        if (st === 'REGISTRATION_CHECKED') registrationCheckedDoctors += 1;
        else if (st === 'EMPLOYMENT_CONFIRMED') employmentConfirmedDoctors += 1;
        else awaitingEmploymentDoctors += 1;
      }
      const verifiedDoctors = registrationCheckedDoctors;
      const pendingDoctorVerifications = awaitingEmploymentDoctors;

      const totalSlotsToday = slotsToday.length;
      const availableSlotsToday = slotsToday.filter((s) => s.status === 'AVAILABLE').length;
      const bookedSlotsToday = slotsToday.filter((s) => s.status === 'BOOKED').length;

      const hospitalDto = toAdminHospitalDto(hospital);
      if (hospitalDto && bedsSummary) {
        hospitalDto.bedCapacity = {
          general: bedsSummary.general,
          icu: bedsSummary.icu
        };
      }

      res.json({
        success: true,
        data: {
          hospital: hospitalDto,
          beds: bedsSummary,
          slots: {
            total: totalSlotsToday,
            available: availableSlotsToday,
            booked: bookedSlotsToday
          },
          metrics: {
            totalDoctors,
            verifiedDoctors,
            pendingDoctorVerifications,
            doctorStages: {
              registrationChecked: registrationCheckedDoctors,
              employmentConfirmed: employmentConfirmedDoctors,
              awaitingEmployment: awaitingEmploymentDoctors
            },
            todayAppointments,
            pendingRequests: pendingLeaveRequests + pendingReferrals,
            pendingLeaveRequests,
            pendingReferrals,
            activeLeaves,
            reassignmentPendingCount,
            suspendedHospitalAlertsCount
          },
          pendingReferrals,
          activeLeaves,
          recentAudit: recentAudit.map(toAdminAuditLogDto)
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getBeds(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      if (!hospitalId) {
        return res.status(404).json({
          success: false,
          error: { code: 'HOSPITAL_NOT_FOUND', message: 'Hospital not found.' }
        });
      }
      const summary = await bedService.getLatestBedSummary(hospitalId);
      res.json({ success: true, data: summary });
    } catch (err) {
      next(err);
    }
  }

  async getBedById(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const { id } = req.params;
      const mongoose = require('mongoose');
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(404).json({
          success: false,
          error: { code: 'RESOURCE_NOT_FOUND', message: 'Bed report not found.' }
        });
      }
      const report = await BedReport.findOne({ _id: id, hospitalId }).lean();
      if (!report) {
        const sameHospital = String(id) === String(hospitalId);
        if (!sameHospital) {
          return res.status(404).json({
            success: false,
            error: { code: 'RESOURCE_NOT_FOUND', message: 'Bed record not found.' }
          });
        }
        const summary = await bedService.getLatestBedSummary(hospitalId);
        return res.json({ success: true, data: summary });
      }
      return res.json({ success: true, data: report });
    } catch (err) {
      next(err);
    }
  }

  async recordBedReport(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      if (!hospitalId) {
        return res.status(404).json({
          success: false,
          error: { code: 'HOSPITAL_NOT_FOUND', message: 'Hospital not found.' }
        });
      }
      if (req.body?.hospitalId && String(req.body.hospitalId) !== String(hospitalId) && req.user.role === 'hospital_admin') {
        return res.status(404).json({
          success: false,
          error: { code: 'RESOURCE_NOT_FOUND', message: 'Hospital not found.' }
        });
      }
      const idempotencyKey = req.body?.idempotencyKey || req.headers['idempotency-key'] || null;
      const io = req.app.get('io');
      const summary = await bedService.recordBedReport(hospitalId, req.body || {}, {
        userId: req.user._id,
        actorRole: req.user.role,
        idempotencyKey,
        io
      });
      res.status(200).json({ success: true, data: summary });
    } catch (err) {
      next(err);
    }
  }

  async getAppointments(req, res, next) {
    try {
      const targetHospitalId = resolveScopedHospitalId(req);

      if (!targetHospitalId) {
        return res.json({ success: true, count: 0, data: [], meta: { serverDateIST: getTodayIST(0), todayCount: 0 } });
      }

      const todayIST = getTodayIST(0);
      const todayUTC = new Date().toISOString().split('T')[0];
      const todayMatch =
        process.env.NODE_ENV === 'test' && todayIST !== todayUTC
          ? { $in: [todayIST, todayUTC] }
          : todayIST;

      const query = { hospitalId: targetHospitalId };
      if (req.query.status) query.status = req.query.status;
      if (req.query.today === 'true') {
        query.date = todayMatch;
        if (!req.query.status) query.status = { $ne: 'CANCELLED' };
      } else if (req.query.date) {
        query.date = req.query.date;
      }

      const [appointments, todayCount] = await Promise.all([
        Appointment.find(query)
          .populate('patientProfileId', 'fullName age dateOfBirth')
          .populate('doctorId', 'name specialty')
          .populate('serviceId', 'name specialty price')
          .sort({ date: 1, startTime: 1, createdAt: -1 })
          .limit(200)
          .lean(),
        Appointment.countDocuments({
          hospitalId: targetHospitalId,
          date: todayMatch,
          status: { $ne: 'CANCELLED' }
        })
      ]);

      const safeAppointments = appointments.map(toAdminAppointmentDto);

      res.json({
        success: true,
        count: safeAppointments.length,
        data: safeAppointments,
        meta: {
          serverDateIST: todayIST,
          todayCount
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async updateAppointmentStatus(req, res, next) {
    try {
      const { id } = req.params;
      const { status: targetStatus, reason = 'Hospital desk status update' } = req.body;

      // Enforce tenant guard (404 on missing/foreign appointment) BEFORE business rule validation
      const appointment = await Appointment.findById(id);
      if (!appointment) {
        return res.status(404).json({
          success: false,
          error: { code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found.' }
        });
      }

      if (
        req.user.role === 'hospital_admin' &&
        (!req.user.hospitalId || appointment.hospitalId.toString() !== req.user.hospitalId.toString())
      ) {
        return res.status(404).json({
          success: false,
          error: { code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found in this hospital.' }
        });
      }

      if (targetStatus === 'CANCELLED') {
        return res.status(400).json({
          success: false,
          error: {
            code: 'USE_BOOKING_CANCEL_SERVICE',
            message: 'Cancellations must use POST /api/v1/bookings/:id/cancel so window rules and slot release apply.'
          }
        });
      }

      if (req.user.role === 'hospital_admin' && ['IN_CONSULTATION', 'COMPLETED'].includes(targetStatus)) {
        return res.status(403).json({
          success: false,
          error: {
            code: 'DOCTOR_ONLY_TRANSITION',
            message: 'Only the consulting doctor can transition appointments to IN_CONSULTATION or COMPLETED.'
          }
        });
      }

      const allowedTargets = ['CONFIRMED', 'CHECKED_IN', 'NO_SHOW'];
      if (!allowedTargets.includes(targetStatus)) {
        return res.status(400).json({
          success: false,
          error: { code: 'INVALID_STATUS', message: 'Invalid appointment target status.' }
        });
      }

      if (targetStatus === 'CHECKED_IN' && appointment.type === 'consultation_tele') {
        return res.status(422).json({
          success: false,
          error: {
            code: 'TELECONSULT_CHECKIN_INVALID',
            message: 'Teleconsult appointments cannot be marked arrived at clinic desk.'
          }
        });
      }

      const previousStatus = appointment.status;
      appointment.status = targetStatus;
      appointment.statusHistory.push({
        fromStatus: previousStatus,
        toStatus: targetStatus,
        reason,
        changedBy: req.user._id,
        timestamp: new Date()
      });
      appointment.version += 1;
      await appointment.save();

      if (targetStatus === 'CANCELLED' && appointment.slotId) {
        await Slot.findByIdAndUpdate(appointment.slotId, {
          $set: {
            status: 'AVAILABLE',
            bookedAppointmentId: null,
            heldByPatientId: null,
            holdExpiresAt: null
          }
        });
      }

      const io = req.app.get('io');
      if (io) {
        if (targetStatus === 'CANCELLED' && appointment.slotId) {
          io.to(`hospital:${appointment.hospitalId}`).emit('slot_status_changed', {
            slotId: appointment.slotId,
            status: 'AVAILABLE'
          });
        }
        io.to(`hospital:${appointment.hospitalId}`).emit('appointment_updated', {
          appointmentId: appointment._id,
          referenceNumber: appointment.referenceNumber,
          status: targetStatus
        });
      }

      const patProf = await PatientProfile.findById(appointment.patientProfileId).select('userId').lean();
      if (patProf?.userId) {
        await Notification.create({
          userId: patProf.userId,
          hospitalId: appointment.hospitalId,
          title: `Appointment ${targetStatus} (${appointment.referenceNumber})`,
          message: `Hospital desk updated your appointment on ${appointment.date} at ${appointment.startTime} to ${targetStatus}.`,
          type: targetStatus === 'CANCELLED' ? 'APPOINTMENT_CANCELLED' : 'GENERAL',
          link: '/patient-dashboard?tab=appointments'
        }).catch(() => {});
      }

      await AuditLog.create({
        eventType: 'ADMIN_APPOINTMENT_STATUS_UPDATED',
        actorId: req.user._id,
        actorRole: req.user.role,
        hospitalId: appointment.hospitalId,
        resourceType: 'Appointment',
        resourceId: appointment._id.toString(),
        action: `TRANSITION_${previousStatus}_TO_${targetStatus}`,
        status: 'EXECUTED',
        metadata: { reason }
      });

      const refreshed = await Appointment.findById(appointment._id)
        .populate('patientProfileId', 'fullName age dateOfBirth')
        .populate('doctorId', 'name specialty')
        .populate('serviceId', 'name specialty price')
        .lean();

      invalidatePublicSearchCache();
      return res.json({
        success: true,
        data: toAdminAppointmentDto(refreshed)
      });
    } catch (err) {
      next(err);
    }
  }

  async getAppointmentById(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const { id } = req.params;
      const query = req.user.role === 'super_admin' && !hospitalId ? { _id: id } : { _id: id, hospitalId };
      const appt = await Appointment.findOne(query)
        .populate('patientProfileId', 'fullName age dateOfBirth')
        .populate('doctorId', 'name specialty')
        .populate('serviceId', 'name specialty price')
        .lean();
      if (!appt) {
        return res.status(404).json({
          success: false,
          error: { code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found.' }
        });
      }
      return res.json({ success: true, data: toAdminAppointmentDto(appt) });
    } catch (err) {
      next(err);
    }
  }

  async createSlot(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const { serviceId, doctorId, date, startTime, endTime, type } = req.body;

      if (!serviceId || !date || !startTime || !endTime) {
        return res.status(400).json({
          success: false,
          error: { code: 'MISSING_FIELDS', message: 'serviceId, date, startTime, and endTime are required.' }
        });
      }

      const ownedService = await Service.findOne({ _id: serviceId, hospitalId }).lean();
      if (!ownedService) {
        return res.status(404).json({
          success: false,
          error: { code: 'SERVICE_NOT_FOUND', message: 'Service not found in this hospital.' }
        });
      }

      if (doctorId) {
        const ownedDoctor = await Doctor.findOne({ _id: doctorId, hospitalId }).lean();
        if (!ownedDoctor) {
          return res.status(404).json({
            success: false,
            error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found in this hospital.' }
          });
        }
      }

      if (type === 'consultation_tele') {
        const hospCfg = await Hospital.findById(hospitalId).select('workspaceData').lean();
        if (hospCfg?.workspaceData?.settings?.enableTelemedicine === false) {
          return res.status(422).json({
            success: false,
            error: {
              code: 'TELEMEDICINE_DISABLED',
              message: 'Teleconsultation is turned off in hospital settings.'
            }
          });
        }
      }

      const slot = await Slot.create({
        hospitalId,
        serviceId,
        doctorId: doctorId || null,
        date,
        startTime,
        endTime,
        type: type || 'consultation_in_person',
        status: 'AVAILABLE'
      });
      invalidatePublicSearchCache();

      await AuditLog.create({
        eventType: 'SLOT_CREATED',
        actorId: req.user._id,
        hospitalId,
        resourceType: 'Slot',
        resourceId: slot._id.toString(),
        action: 'CREATE_SLOT',
        status: 'EXECUTED'
      });

      res.status(201).json({
        success: true,
        data: slot
      });
    } catch (err) {
      next(err);
    }
  }

  async getSlots(req, res, next) {
    try {
      const hospitalId = req.user.hospitalId;
      const { date, doctorId, serviceId, status } = req.query;

      const query = { hospitalId };
      if (date) query.date = date;
      if (doctorId) query.doctorId = doctorId;
      if (serviceId) query.serviceId = serviceId;
      if (status) query.status = status;

      const slots = await Slot.find(query)
        .populate('doctorId', 'name specialty qualifications')
        .populate('serviceId', 'name specialty price')
        .populate('bookedAppointmentId', 'referenceNumber patientProfileId status')
        .sort({ date: 1, startTime: 1 })
        .lean();

      res.json({
        success: true,
        count: slots.length,
        data: slots
      });
    } catch (err) {
      next(err);
    }
  }

  async createService(req, res, next) {
    try {
      const hospitalId = req.user.hospitalId;
      const { name, code, category, specialty, price, operatingDays, slotDurationMinutes } = req.body;

      if (!name || !code || !category || !specialty || price === undefined) {
        return res.status(400).json({
          success: false,
          error: { code: 'MISSING_FIELDS', message: 'name, code, category, specialty, and price are required.' }
        });
      }

      const service = await Service.create({
        hospitalId,
        name,
        code,
        category,
        specialty,
        price,
        operatingDays: operatingDays || [1, 2, 3, 4, 5, 6],
        slotDurationMinutes: slotDurationMinutes || 30
      });
      invalidatePublicSearchCache();

      res.status(201).json({
        success: true,
        data: service
      });
    } catch (err) {
      next(err);
    }
  }

  async getServices(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const services = await Service.find({ hospitalId }).lean();
      res.json({
        success: true,
        count: services.length,
        data: services
      });
    } catch (err) {
      next(err);
    }
  }

  async updateServiceStatus(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const { serviceId } = req.params;
      const service = await Service.findOne({ _id: serviceId, hospitalId });
      if (!service) {
        return res.status(404).json({
          success: false,
          error: { code: 'SERVICE_NOT_FOUND', message: 'Service not found in this hospital.' }
        });
      }
      if (typeof req.body?.isActive === 'boolean') {
        service.isActive = req.body.isActive;
      } else {
        service.isActive = !service.isActive;
      }
      await service.save();
      invalidatePublicSearchCache();
      res.json({ success: true, data: service });
    } catch (err) {
      next(err);
    }
  }

  async getAuditLogs(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const [logs, totalCount, employmentConfirmations, bedReports, leaveCover, referrals, exportsCount] =
        await Promise.all([
          AuditLog.find({ hospitalId }).sort({ timestamp: -1, _id: -1 }).limit(100).lean(),
          AuditLog.countDocuments({ hospitalId }),
          AuditLog.countDocuments({
            hospitalId,
            eventType: { $in: ['DOCTOR_EMPLOYMENT_CONFIRMED', 'DOCTOR_HOSPITAL_STAGE_VERIFIED'] }
          }),
          AuditLog.countDocuments({
            hospitalId,
            eventType: { $in: ['BED_REPORT_RECORDED', 'BED_CAPACITY_UPDATED'] }
          }),
          AuditLog.countDocuments({
            hospitalId,
            eventType: { $in: ['DOCTOR_LEAVE_RECORDED', 'COVER_ASSIGNED'] }
          }),
          AuditLog.countDocuments({
            hospitalId,
            resourceType: 'Referral'
          }),
          AuditLog.countDocuments({
            hospitalId,
            eventType: { $in: ['REPORTS_EXPORTED', 'AUDIT_LOG_EXPORTED', 'APPOINTMENT_REGISTER_EXPORTED'] }
          })
        ]);

      const safeLogs = logs.map(toAdminAuditLogDto);

      res.json({
        success: true,
        count: safeLogs.length,
        data: safeLogs,
        summary: {
          total: totalCount,
          employmentConfirmations,
          bedReports,
          leaveCover,
          referrals,
          exports: exportsCount
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async verifyAuditChain(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const result = await AuditLog.verifyHospitalAuditChain(hospitalId);
      const { formatReportTimestamp } = require('../services/bedService');
      res.json({
        success: true,
        data: {
          ...result,
          checkedAtDisplay: formatReportTimestamp(result.checkedAt)
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async recordAuditExport(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const count = Number(req.body?.rowCount || 0);
      await AuditLog.create({
        eventType: 'AUDIT_LOG_EXPORTED',
        actorId: req.user._id,
        actorRole: req.user.role,
        hospitalId,
        resourceType: 'AuditLog',
        resourceId: hospitalId ? hospitalId.toString() : null,
        action: 'EXPORT_AUDIT_LOG_CSV',
        status: 'ALLOWED',
        beforeState: null,
        afterState: { exportedRows: count }
      });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  }

  async recordAppointmentExport(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const count = Number(req.body?.rowCount || 0);
      await AuditLog.create({
        eventType: 'APPOINTMENT_REGISTER_EXPORTED',
        actorId: req.user._id,
        actorRole: req.user.role,
        hospitalId,
        resourceType: 'Appointment',
        resourceId: hospitalId ? hospitalId.toString() : null,
        action: 'EXPORT_APPOINTMENT_REGISTER_CSV',
        status: 'ALLOWED',
        beforeState: null,
        afterState: { exportedRows: count }
      });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  }

  async getReports(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const { computeHospitalReport } = require('../services/metricsService');
      const data = await computeHospitalReport(hospitalId, {
        period: req.query.period || '30d',
        department: req.query.department || 'All'
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async exportReportsAudit(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const period = String(req.body?.period || '30d');
      const department = String(req.body?.department || 'All');
      const format = String(req.body?.format || 'csv').toUpperCase();
      await AuditLog.create({
        eventType: 'REPORTS_EXPORTED',
        actorId: req.user._id,
        actorRole: req.user.role,
        hospitalId,
        resourceType: 'Hospital',
        resourceId: hospitalId ? hospitalId.toString() : null,
        action: `EXPORT_AGGREGATE_REPORT_${format}`,
        status: 'ALLOWED',
        beforeState: null,
        afterState: { period, department, format }
      });
      res.json({ success: true, serverTime: new Date().toISOString() });
    } catch (err) {
      next(err);
    }
  }

  async getNotifications(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const rawItems = await Notification.find({
        hospitalId,
        $or: [
          { userId: req.user._id },
          { 'metadata.audience': 'hospital_admin' },
          { type: { $in: ['REFERRAL_NEW', 'HOSPITAL_APPROVAL'] } }
        ]
      })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();

      const nowMs = Date.now();
      const { formatBedAge } = require('../services/bedService');
      const items = rawItems.map((n) => ({
        _id: n._id,
        id: n._id,
        type: n.type,
        priority: n.priority || 'ROUTINE',
        title: n.title,
        message: n.message,
        link: n.link || null,
        isRead: Boolean(n.isRead),
        createdAt: n.createdAt,
        ageDisplay: n.createdAt ? formatBedAge(Math.max(0, Math.floor((nowMs - new Date(n.createdAt).getTime()) / 60000))) : '0 min'
      }));

      const unreadCount = items.filter((n) => !n.isRead).length;
      res.json({
        success: true,
        unreadCount,
        count: items.length,
        data: items
      });
    } catch (err) {
      next(err);
    }
  }

  async markNotificationRead(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const { id } = req.params;
      const isRead = req.body?.isRead !== undefined ? Boolean(req.body.isRead) : true;
      const doc = await Notification.findOneAndUpdate(
        { _id: id, hospitalId },
        { $set: { isRead } },
        { new: true }
      ).lean();
      if (!doc) {
        return res.status(404).json({
          success: false,
          error: { code: 'RESOURCE_NOT_FOUND', message: 'Notification not found.' }
        });
      }
      const unreadCount = await Notification.countDocuments({
        hospitalId,
        isRead: false,
        $or: [
          { userId: req.user._id },
          { 'metadata.audience': 'hospital_admin' },
          { type: { $in: ['REFERRAL_NEW', 'HOSPITAL_APPROVAL'] } }
        ]
      });
      res.json({ success: true, data: doc, unreadCount });
    } catch (err) {
      next(err);
    }
  }

  async markAllNotificationsRead(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      await Notification.updateMany(
        {
          hospitalId,
          isRead: false,
          $or: [
            { userId: req.user._id },
            { 'metadata.audience': 'hospital_admin' },
            { type: { $in: ['REFERRAL_NEW', 'HOSPITAL_APPROVAL'] } }
          ]
        },
        { $set: { isRead: true } }
      );
      res.json({ success: true, unreadCount: 0 });
    } catch (err) {
      next(err);
    }
  }

  async getAuditLogById(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const { id } = req.params;
      const query = req.user.role === 'super_admin' && !hospitalId ? { _id: id } : { _id: id, hospitalId };
      const log = await AuditLog.findOne(query).lean();
      if (!log) {
        return res.status(404).json({
          success: false,
          error: { code: 'RESOURCE_NOT_FOUND', message: 'Audit entry not found.' }
        });
      }
      return res.json({ success: true, data: toAdminAuditLogDto(log) });
    } catch (err) {
      next(err);
    }
  }

  async getDoctorLeaveRequests(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const DoctorLeaveRequest = require('../models/DoctorLeaveRequest');
      const requests = await DoctorLeaveRequest.find({ hospitalId })
        .populate('doctorId', 'name specialty')
        .populate('coveringDoctorId', 'name specialty')
        .sort({ createdAt: -1 })
        .lean();

      const safeRequests = await Promise.all(
        requests.map(async (r) => {
          const docId = r.doctorId?._id || r.doctorId;
          const [pendingOrConfirmedCount, pendingReassignCount, coveredCount] = await Promise.all([
            Appointment.countDocuments({
              hospitalId,
              doctorId: docId,
              date: { $gte: r.startDate, $lte: r.endDate },
              status: { $in: ['CONFIRMED', 'CHECKED_IN'] }
            }),
            Appointment.countDocuments({
              hospitalId,
              doctorId: docId,
              date: { $gte: r.startDate, $lte: r.endDate },
              status: 'REASSIGNMENT_PENDING'
            }),
            r.recordedEventId
              ? Appointment.countDocuments({
                  hospitalId,
                  'reassignmentDetails.eventId': r.recordedEventId,
                  'reassignmentDetails.resolutionChoice': 'AUTO_COVER_MOVED'
                })
              : 0
          ]);

          const affectedBookingsCount =
            r.status === 'SUBMITTED'
              ? pendingOrConfirmedCount
              : pendingReassignCount + coveredCount || r.affectedAppointmentsCount || 0;

          return toAdminLeaveRequestDto(r, {
            affectedBookingsCount,
            coveredCount,
            pendingReassignmentCount: pendingReassignCount
          });
        })
      );

      res.json({
        success: true,
        count: safeRequests.length,
        data: safeRequests,
        meta: {
          submittedCount: safeRequests.filter((r) => r.status === 'SUBMITTED').length,
          recordedCount: safeRequests.filter((r) => r.status === 'RECORDED_BY_ADMIN').length,
          declinedCount: safeRequests.filter((r) => r.status === 'DECLINED').length
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getLeaveCoverCandidates(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const reassignmentService = require('../services/reassignmentService');
      const data = await reassignmentService.getCoveringCandidates({
        hospitalId,
        leaveRequestId: req.params.id
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async getDoctorLeaveRequestById(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const DoctorLeaveRequest = require('../models/DoctorLeaveRequest');
      const query =
        req.user.role === 'super_admin' && !hospitalId
          ? { _id: req.params.id }
          : { _id: req.params.id, hospitalId };
      const reqDoc = await DoctorLeaveRequest.findOne(query)
        .populate('doctorId', 'name specialty')
        .populate('coveringDoctorId', 'name specialty')
        .lean();
      if (!reqDoc) {
        return res.status(404).json({
          success: false,
          error: { code: 'RESOURCE_NOT_FOUND', message: 'Leave request not found.' }
        });
      }
      return res.json({ success: true, data: toAdminLeaveRequestDto(reqDoc) });
    } catch (err) {
      next(err);
    }
  }

  async recordDoctorLeaveFromRequest(req, res, next) {
    const { id } = req.params;
    const hospitalId = resolveScopedHospitalId(req);
    const idempotencyKey = req.body?.idempotencyKey || req.headers['idempotency-key'] || null;
    const DoctorLeaveRequest = require('../models/DoctorLeaveRequest');
    let lockedId = null;

    try {
      const existing = await DoctorLeaveRequest.findOne({ _id: id, hospitalId });
      if (!existing) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Doctor leave request not found.' }
        });
      }

      if (
        existing.status === 'RECORDED_BY_ADMIN' &&
        idempotencyKey &&
        existing.adminActionIdempotencyKey === idempotencyKey
      ) {
        return res.json({
          success: true,
          idempotent: true,
          message: 'Doctor leave request already recorded (idempotent).',
          data: { leaveRequest: toAdminLeaveRequestDto(existing) }
        });
      }

      if (existing.status !== 'SUBMITTED') {
        return res.status(existing.status === 'RECORDED_BY_ADMIN' ? 409 : 422).json({
          success: false,
          error: {
            code: existing.status === 'RECORDED_BY_ADMIN' ? 'COVER_ASSIGNMENT_CONFLICT' : 'VALIDATION_FAILED',
            message: `Cannot record leave in status '${existing.status}'.`
          }
        });
      }

      const acquired = await DoctorLeaveRequest.findOneAndUpdate(
        { _id: id, hospitalId, status: 'SUBMITTED', processingCoverLock: { $ne: true } },
        { $set: { processingCoverLock: true } },
        { new: true }
      );
      if (!acquired) {
        const latest = await DoctorLeaveRequest.findOne({ _id: id, hospitalId }).lean();
        if (latest && idempotencyKey && latest.adminActionIdempotencyKey === idempotencyKey) {
          return res.json({
            success: true,
            idempotent: true,
            message: 'Doctor leave request already recorded (idempotent).',
            data: { leaveRequest: toAdminLeaveRequestDto(latest) }
          });
        }
        return res.status(409).json({
          success: false,
          error: {
            code: 'COVER_ASSIGNMENT_CONFLICT',
            message: 'Another administrator is already processing or finalized this leave request.'
          }
        });
      }
      lockedId = acquired._id;

      const coveringDoctorId = req.body?.coveringDoctorId || acquired.coveringDoctorId || null;
      const requireFullCoverage = req.body?.requireFullCoverage === true;
      const injectFailureAfterFirstMove =
        process.env.NODE_ENV === 'test' && req.body?.injectFailureAfterFirstMove === true;

      const reassignmentService = require('../services/reassignmentService');
      const io = req.app.get('io');
      const leaveResult = await reassignmentService.recordDoctorLeave({
        hospitalId,
        doctorId: acquired.doctorId,
        startDate: acquired.startDate,
        endDate: acquired.endDate,
        reason: acquired.reason,
        coveringDoctorId,
        recordedBy: req.user._id,
        io,
        requireFullCoverage,
        injectFailureAfterFirstMove
      });

      acquired.status = 'RECORDED_BY_ADMIN';
      acquired.recordedEventId = leaveResult.leave.eventId;
      acquired.affectedAppointmentsCount = leaveResult.affectedAppointmentsCount;
      acquired.reviewedBy = req.user._id;
      acquired.reviewedAt = new Date();
      acquired.processingCoverLock = false;
      if (coveringDoctorId) {
        const covDoc = await Doctor.findById(coveringDoctorId).select('name').lean();
        acquired.coveringDoctorId = coveringDoctorId;
        acquired.coveringDoctorName = covDoc?.name || acquired.coveringDoctorName;
      }
      if (idempotencyKey) {
        acquired.adminActionIdempotencyKey = idempotencyKey;
      }
      await acquired.save();
      lockedId = null;

      const populated = await DoctorLeaveRequest.findById(acquired._id)
        .populate('doctorId', 'name specialty')
        .populate('coveringDoctorId', 'name specialty')
        .lean();

      const reqDoc = await Doctor.findById(acquired.doctorId).select('userId name').lean();
      if (reqDoc?.userId) {
        await Notification.create({
          userId: reqDoc.userId,
          hospitalId,
          title: `Leave Request Approved (${acquired.startDate})`,
          message: `Your leave from ${acquired.startDate} to ${acquired.endDate} was approved (${leaveResult.movedToCoverCount || 0} appointments reassigned to cover).`,
          type: 'LEAVE_STATUS',
          link: '/doctor-portal?tab=availability'
        }).catch(() => {});
      }

      res.json({
        success: true,
        message: 'Doctor leave recorded by administration and reassignment initiated.',
        data: {
          leaveRequest: toAdminLeaveRequestDto(populated || acquired, {
            affectedBookingsCount: leaveResult.affectedAppointmentsCount,
            coveredCount: leaveResult.movedToCoverCount,
            pendingReassignmentCount: Math.max(0, leaveResult.affectedAppointmentsCount - leaveResult.movedToCoverCount)
          }),
          leaveDetails: leaveResult
        }
      });
    } catch (err) {
      if (lockedId) {
        await DoctorLeaveRequest.updateOne({ _id: lockedId }, { $set: { processingCoverLock: false } }).catch(() => {});
      }
      next(err);
    }
  }

  async assignLeaveCover(req, res, next) {
    const { id } = req.params;
    const hospitalId = resolveScopedHospitalId(req);
    const idempotencyKey = req.body?.idempotencyKey || req.headers['idempotency-key'] || null;
    const { coveringDoctorId } = req.body || {};
    const DoctorLeaveRequest = require('../models/DoctorLeaveRequest');
    let lockedId = null;

    try {
      const existing = await DoctorLeaveRequest.findOne({ _id: id, hospitalId });
      if (!existing) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Doctor leave request not found.' }
        });
      }

      if (
        idempotencyKey &&
        (existing.coverAssignIdempotencyKey === idempotencyKey ||
          (existing.status === 'RECORDED_BY_ADMIN' && existing.adminActionIdempotencyKey === idempotencyKey))
      ) {
        const populatedReplay = await DoctorLeaveRequest.findById(existing._id)
          .populate('doctorId', 'name specialty')
          .populate('coveringDoctorId', 'name specialty')
          .lean();
        return res.json({
          success: true,
          idempotent: true,
          message: 'Cover assignment already processed (idempotent).',
          data: { leaveRequest: toAdminLeaveRequestDto(populatedReplay) }
        });
      }

      const acquired = await DoctorLeaveRequest.findOneAndUpdate(
        { _id: id, hospitalId, processingCoverLock: { $ne: true } },
        { $set: { processingCoverLock: true } },
        { new: true }
      );
      if (!acquired) {
        const latest = await DoctorLeaveRequest.findOne({ _id: id, hospitalId }).lean();
        if (latest && idempotencyKey && latest.coverAssignIdempotencyKey === idempotencyKey) {
          return res.json({
            success: true,
            idempotent: true,
            message: 'Cover assignment already processed (idempotent).',
            data: { leaveRequest: toAdminLeaveRequestDto(latest) }
          });
        }
        return res.status(409).json({
          success: false,
          error: {
            code: 'COVER_ASSIGNMENT_CONFLICT',
            message: 'Concurrent cover assignment already in progress.'
          }
        });
      }
      lockedId = acquired._id;

      // Prevent a second admin from re-assigning cover over already covered bookings unless status allows
      if (acquired.status === 'RECORDED_BY_ADMIN' && acquired.coverAssignIdempotencyKey && idempotencyKey !== acquired.coverAssignIdempotencyKey) {
        await DoctorLeaveRequest.updateOne({ _id: lockedId }, { $set: { processingCoverLock: false } });
        lockedId = null;
        return res.status(409).json({
          success: false,
          error: {
            code: 'COVER_ASSIGNMENT_CONFLICT',
            message: 'Cover assignment for this leave has already been completed by an administrator.'
          }
        });
      }

      const injectFailureAfterFirstMove =
        process.env.NODE_ENV === 'test' && req.body?.injectFailureAfterFirstMove === true;
      const reassignmentService = require('../services/reassignmentService');
      const io = req.app.get('io');

      const coverResult = await reassignmentService.assignCoverToLeaveRequest({
        hospitalId,
        leaveRequest: acquired,
        coveringDoctorId,
        assignedBy: req.user._id,
        io,
        injectFailureAfterFirstMove
      });

      const covDoc = await Doctor.findById(coveringDoctorId).select('name').lean();
      acquired.status = 'RECORDED_BY_ADMIN';
      if (coverResult.leave?.eventId) {
        acquired.recordedEventId = coverResult.leave.eventId;
      }
      acquired.coveringDoctorId = coveringDoctorId;
      acquired.coveringDoctorName = covDoc?.name || acquired.coveringDoctorName;
      acquired.affectedAppointmentsCount = coverResult.affectedAppointmentsCount;
      acquired.reviewedBy = req.user._id;
      acquired.reviewedAt = new Date();
      acquired.processingCoverLock = false;
      if (idempotencyKey) {
        acquired.coverAssignIdempotencyKey = idempotencyKey;
        if (!acquired.adminActionIdempotencyKey) {
          acquired.adminActionIdempotencyKey = idempotencyKey;
        }
      }
      await acquired.save();
      lockedId = null;

      const populated = await DoctorLeaveRequest.findById(acquired._id)
        .populate('doctorId', 'name specialty')
        .populate('coveringDoctorId', 'name specialty')
        .lean();

      res.json({
        success: true,
        message: `Assigned ${covDoc?.name || 'covering doctor'} cleanly (${coverResult.movedToCoverCount} booking(s) transferred).`,
        data: {
          leaveRequest: toAdminLeaveRequestDto(populated, {
            affectedBookingsCount: coverResult.affectedAppointmentsCount,
            coveredCount: coverResult.movedToCoverCount,
            pendingReassignmentCount: 0
          }),
          coverDetails: coverResult
        }
      });
    } catch (err) {
      if (lockedId) {
        await DoctorLeaveRequest.updateOne({ _id: lockedId }, { $set: { processingCoverLock: false } }).catch(() => {});
      }
      next(err);
    }
  }

  async declineDoctorLeaveRequest(req, res, next) {
    try {
      const { id } = req.params;
      const { reason } = req.body;
      const hospitalId = req.user.hospitalId;
      const DoctorLeaveRequest = require('../models/DoctorLeaveRequest');
      const request = await DoctorLeaveRequest.findOne({ _id: id, hospitalId });

      if (!request) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Doctor leave request not found.' }
        });
      }

      request.status = 'DECLINED';
      request.adminNotes = reason || 'Declined due to hospital coverage requirements';
      request.reviewedBy = req.user._id;
      request.reviewedAt = new Date();
      await request.save();

      res.json({
        success: true,
        message: 'Doctor leave request declined.',
        data: toAdminLeaveRequestDto(request)
      });
    } catch (err) {
      next(err);
    }
  }

  async getDoctorDocuments(req, res, next) {
    try {
      const { doctorId } = req.params;
      const doctor = await Doctor.findById(doctorId);
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found.' }
        });
      }

      // Hospital tenant isolation: Admin can only view doctors belonging to their own hospital
      if (req.user.role === 'hospital_admin' && doctor.hospitalId.toString() !== req.user.hospitalId.toString()) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Doctor not found in this hospital.' }
        });
      }

      const docs = await CredentialDocument.find({ doctorId, isCurrent: true })
        .sort({ uploadedAt: -1 })
        .lean();

      res.json({
        success: true,
        count: docs.length,
        data: docs.map((d) => ({
          id: d._id,
          type: d.type,
          fileName: d.fileName,
          fileSize: d.fileSize,
          mimeType: d.mimeType,
          sha256: d.sha256,
          version: d.version,
          uploadedAt: d.uploadedAt
        }))
      });
    } catch (err) {
      next(err);
    }
  }

  async requestDoctorDocumentDownloadUrl(req, res, next) {
    try {
      const { doctorId, docId } = req.params;
      const doc = await CredentialDocument.findById(docId);
      if (!doc || doc.doctorId.toString() !== doctorId) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Credential document not found for this doctor.' }
        });
      }

      // Tenant isolation: foreign hospital admin denied
      if (req.user.role === 'hospital_admin' && doc.hospitalId.toString() !== req.user.hospitalId.toString()) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Document belongs to another hospital.' }
        });
      }

      // Credential document download access log
      await AuditLog.create({
        eventType: 'CREDENTIAL_DOCUMENT_READ',
        actorId: req.user._id,
        actorRole: req.user.role,
        hospitalId: doc.hospitalId,
        resourceType: 'CredentialDocument',
        resourceId: doc._id.toString(),
        action: 'DOWNLOAD',
        status: 'ALLOWED'
      });

      const token = vaultStorageService.generateSignedDownloadToken({
        recordId: doc._id,
        fileKey: doc.storageKey,
        userId: req.user._id,
        role: req.user.role
      });

      res.json({
        success: true,
        data: {
          downloadUrl: `/api/v1/doctor/documents/download?token=${token}`,
          expiresInSeconds: 60
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async verifyDoctorHospitalStage(req, res, next) {
    try {
      const { doctorId } = req.params;
      const { comments } = req.body;
      const doctor = await Doctor.findById(doctorId);
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found.' }
        });
      }

      if (req.user.role === 'hospital_admin' && doctor.hospitalId.toString() !== req.user.hospitalId.toString()) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Doctor belongs to another hospital.' }
        });
      }

      const idempotencyKey = req.body?.idempotencyKey || req.headers['idempotency-key'] || null;
      const alreadyConfirmed =
        Boolean(doctor.employmentConfirmedAt) ||
        doctor.reviewStage === 'PLATFORM_STAGE' ||
        doctor.reviewStage === 'COMPLETED' ||
        doctor.verificationStatus === 'VERIFIED';

      if (alreadyConfirmed) {
        return res.json({
          success: true,
          idempotent: true,
          message: 'Hospital employment already confirmed.',
          data: toAdminDoctorDto(doctor, req.user.role)
        });
      }

      const prevStage = doctor.reviewStage;
      const now = new Date();
      doctor.reviewStage = 'PLATFORM_STAGE';
      doctor.verificationStatus = 'UNDER_REVIEW';
      doctor.employmentConfirmedAt = now;
      doctor.employmentConfirmedBy = req.user._id;
      doctor.verificationHistory.push({
        stage: 'hospital',
        status: 'UNDER_REVIEW',
        reviewerId: req.user._id,
        reviewerRole: req.user.role,
        comments: comments || 'Hospital employment and department confirmed by hospital administration.',
        timestamp: now
      });

      await doctor.save();
      invalidatePublicSearchCache();

      await AuditLog.create({
        eventType: 'DOCTOR_EMPLOYMENT_CONFIRMED',
        actorId: req.user._id,
        actorRole: req.user.role,
        hospitalId: doctor.hospitalId,
        resourceType: 'Doctor',
        resourceId: doctor._id.toString(),
        action: 'CONFIRM_EMPLOYMENT',
        status: 'ALLOWED',
        beforeState: { reviewStage: prevStage || 'HOSPITAL_STAGE' },
        afterState: { reviewStage: 'PLATFORM_STAGE', employmentConfirmedAt: now.toISOString() },
        metadata: { name: doctor.name, reviewStage: doctor.reviewStage, idempotencyKey }
      });

      const superAdmins = await User.find({ role: 'super_admin', isActive: true }).select('_id').lean();
      if (superAdmins.length > 0) {
        await Notification.insertMany(
          superAdmins.map((sa) => ({
            userId: sa._id,
            hospitalId: doctor.hospitalId,
            title: 'Doctor Employment Confirmed — Registration Check Queued',
            message: `${doctor.name} (${doctor.specialty}) employment was confirmed and is awaiting super-admin registration check.`,
            type: 'GENERAL',
            link: '/admin-console?tab=doctor-verification'
          }))
        ).catch(() => {});
      }

      res.json({
        success: true,
        message: 'Hospital employment confirmed. Doctor submitted to platform stage for registration check.',
        data: toAdminDoctorDto(doctor, req.user.role)
      });
    } catch (err) {
      next(err);
    }
  }

  async verifyDoctorPlatformStage(req, res, next) {
    try {
      // Super-Admin only check
      if (req.user.role !== 'super_admin') {
        return res.status(403).json({
          success: false,
          error: {
            code: 'FORBIDDEN',
            message: 'Platform stage verification against Medical Council register requires Super-Admin authorization.'
          }
        });
      }

      const { doctorId } = req.params;
      const { comments, lookupSource, lookupOutcome } = req.body;
      const doctor = await Doctor.findById(doctorId);
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found.' }
        });
      }

      const now = new Date();
      doctor.verificationStatus = 'VERIFIED';
      doctor.reviewStage = 'COMPLETED';
      doctor.verifiedAt = now;
      doctor.verifiedBy = req.user._id;
      doctor.registrationCheckedAt = now;
      doctor.registrationCheckedBy = req.user._id;
      if (!doctor.employmentConfirmedAt) {
        doctor.employmentConfirmedAt = now;
      }
      doctor.verificationHistory.push({
        stage: 'platform',
        status: 'VERIFIED',
        reviewerId: req.user._id,
        reviewerRole: 'super_admin',
        comments: comments || 'Medical Council registration checked by platform super-admin.',
        lookupSource: lookupSource || `${doctor.councilName || 'State Medical Council'} Register`,
        lookupOutcome: lookupOutcome || `Registration checked under ${doctor.regNumber}`,
        timestamp: now
      });

      await doctor.save();
      invalidatePublicSearchCache();

      await AuditLog.create({
        eventType: 'DOCTOR_REGISTRATION_CHECKED',
        actorId: req.user._id,
        actorRole: 'super_admin',
        hospitalId: doctor.hospitalId,
        resourceType: 'Doctor',
        resourceId: doctor._id.toString(),
        action: 'CHECK_REGISTRATION',
        status: 'EXECUTED',
        metadata: { name: doctor.name, regNumber: doctor.regNumber }
      });

      const stageSummary = computeTwoStageSummary(doctor);

      res.json({
        success: true,
        message: 'Platform stage registration check completed.',
        data: {
          id: doctor._id,
          verificationStatus: doctor.verificationStatus,
          reviewStage: doctor.reviewStage,
          verifiedAt: doctor.verifiedAt,
          employmentConfirmedAt: stageSummary.employmentConfirmedAt,
          registrationCheckedAt: stageSummary.registrationCheckedAt,
          employmentStatusLabel: stageSummary.employmentStatusLabel,
          registrationStatusLabel: stageSummary.registrationStatusLabel,
          verificationBadgeText: stageSummary.verificationBadgeText,
          verificationHistory: doctor.verificationHistory
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async requestDoctorAdditionalInfo(req, res, next) {
    try {
      const { doctorId } = req.params;
      const { comments } = req.body;
      const doctor = await Doctor.findById(doctorId);
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found.' }
        });
      }

      if (req.user.role === 'hospital_admin' && doctor.hospitalId.toString() !== req.user.hospitalId.toString()) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Doctor belongs to another hospital.' }
        });
      }

      doctor.verificationStatus = 'ADDITIONAL_INFO_REQUIRED';
      doctor.verificationHistory.push({
        stage: req.user.role === 'super_admin' ? 'platform' : 'hospital',
        status: 'ADDITIONAL_INFO_REQUIRED',
        reviewerId: req.user._id,
        reviewerRole: req.user.role,
        comments: comments || 'Additional credential documents or clarification required for verification.',
        timestamp: new Date()
      });

      await doctor.save();

      res.json({
        success: true,
        message: 'Additional information requested from doctor.',
        data: toAdminDoctorDto(doctor, req.user.role)
      });
    } catch (err) {
      next(err);
    }
  }

  async rejectDoctorVerification(req, res, next) {
    try {
      const { doctorId } = req.params;
      const { comments } = req.body;
      const doctor = await Doctor.findById(doctorId);
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found.' }
        });
      }

      if (req.user.role === 'hospital_admin' && doctor.hospitalId.toString() !== req.user.hospitalId.toString()) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Doctor belongs to another hospital.' }
        });
      }

      doctor.verificationStatus = 'REJECTED';
      doctor.verificationHistory.push({
        stage: req.user.role === 'super_admin' ? 'platform' : 'hospital',
        status: 'REJECTED',
        reviewerId: req.user._id,
        reviewerRole: req.user.role,
        comments: comments || 'Doctor credential verification rejected.',
        timestamp: new Date()
      });

      await doctor.save();

      res.json({
        success: true,
        message: 'Doctor credential verification rejected.',
        data: toAdminDoctorDto(doctor, req.user.role)
      });
    } catch (err) {
      next(err);
    }
  }

  async getDoctors(req, res, next) {
    try {
      const targetHospitalId = resolveScopedHospitalId(req);
      const query =
        req.user.role === 'super_admin' && !targetHospitalId
          ? {}
          : { hospitalId: targetHospitalId };
      if (req.query.stage) {
        query.reviewStage = String(req.query.stage);
      }
      if (req.query.status) {
        query.verificationStatus = String(req.query.status);
      }
      const doctors = await Doctor.find(query)
        .populate('hospitalId', 'name licenseNumber address district')
        .sort({ name: 1 })
        .lean();

      const enrichedDoctors = doctors.map((doc) => toAdminDoctorDto(doc, req.user.role));

      res.json({
        success: true,
        count: enrichedDoctors.length,
        data: enrichedDoctors
      });
    } catch (err) {
      next(err);
    }
  }

  async getDoctorById(req, res, next) {
    try {
      const hospitalId = resolveScopedHospitalId(req);
      const query =
        req.user.role === 'super_admin' && !hospitalId
          ? { _id: req.params.doctorId }
          : { _id: req.params.doctorId, hospitalId };
      const doc = await Doctor.findOne(query)
        .populate('hospitalId', 'name licenseNumber address district')
        .lean();
      if (!doc) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found.' }
        });
      }
      return res.json({ success: true, data: toAdminDoctorDto(doc, req.user.role) });
    } catch (err) {
      next(err);
    }
  }

  async createDoctor(req, res, next) {
    try {
      const hospitalId = req.user.hospitalId;
      if (!hospitalId) {
        return res.status(400).json({
          success: false,
          error: { code: 'HOSPITAL_REQUIRED', message: 'Hospital context is required to create a doctor.' }
        });
      }

      const {
        name,
        email,
        phone,
        specialty,
        qualifications,
        regNumber,
        department,
        consultationFee = 500,
        experienceYears = 5,
        availableDays = [1, 2, 3, 4, 5, 6]
      } = req.body;

      if (!name || !specialty) {
        return res.status(400).json({
          success: false,
          error: { code: 'MISSING_FIELDS', message: 'name and specialty are required.' }
        });
      }

      const cleanName = String(name).trim();
      const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '');
      const docEmail = (email || `dr.${slug}.${Date.now()}@demo.medibridge.test`).toLowerCase().trim();
      const docPhone = phone || `+9100${String(Date.now()).slice(-8)}`;

      let docUser = await User.findOne({ email: docEmail });
      if (docUser) {
        const existingDoc = await Doctor.findOne({ userId: docUser._id }).lean();
        if (
          (docUser.hospitalId && String(docUser.hospitalId) !== String(hospitalId)) ||
          (existingDoc && String(existingDoc.hospitalId) !== String(hospitalId)) ||
          existingDoc
        ) {
          return res.status(409).json({
            success: false,
            error: {
              code: 'DOCTOR_ALREADY_ATTACHED',
              message: 'Doctor account is already attached to a hospital (one hospital per doctor).'
            }
          });
        }
      } else {
        docUser = await User.create({
          email: docEmail,
          phone: docPhone,
          password: req.body.password || 'DoctorPass123!',
          role: 'doctor',
          hospitalId,
          accountStatus: 'ACTIVE',
          isActive: true,
          isEmailVerified: true
        });
      }

      const doctor = await Doctor.create({
        userId: docUser._id,
        hospitalId,
        name: cleanName,
        specialty: String(specialty).trim(),
        department: String(department || specialty).trim(),
        qualifications: qualifications ? String(qualifications).trim() : 'Medical Graduate',
        regNumber: regNumber ? String(regNumber).trim() : `DEMO-REG-PENDING-${Math.floor(1000 + Math.random() * 9000)}`,
        consultationFee: Number(consultationFee) || 500,
        experienceYears: Number(experienceYears) || 5,
        availableDays: Array.isArray(availableDays) && availableDays.length > 0 ? availableDays : [1, 2, 3, 4, 5, 6],
        scheduleConfig: mergeScheduleConfig(req.body.scheduleConfig),
        verificationStatus: 'DEMO_NOT_VERIFIED',
        reviewStage: 'HOSPITAL_STAGE',
        avatarSvg: generateDoctorAvatarSvgDataUri(cleanName),
        isActive: true
      });

      await AuditLog.create({
        eventType: 'DOCTOR_CREATED_BY_ADMIN',
        actorId: req.user._id,
        actorRole: req.user.role,
        hospitalId,
        resourceType: 'Doctor',
        resourceId: doctor._id.toString(),
        action: 'CREATE_DOCTOR',
        status: 'EXECUTED',
        metadata: { name: doctor.name, specialty: doctor.specialty }
      });

      invalidatePublicSearchCache();
      res.status(201).json({ success: true, data: toAdminDoctorDto(doctor, req.user.role) });
    } catch (err) {
      next(err);
    }
  }

  async updateDoctor(req, res, next) {
    try {
      const { doctorId } = req.params;
      const doctor = await Doctor.findById(doctorId);
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found.' }
        });
      }
      if (req.user.role === 'hospital_admin' && doctor.hospitalId.toString() !== req.user.hospitalId.toString()) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Doctor belongs to another hospital.' }
        });
      }

      const {
        name,
        specialty,
        department,
        qualifications,
        regNumber,
        consultationFee,
        experienceYears,
        isActive,
        availableDays,
        scheduleConfig
      } = req.body;

      const isCoreCredentialModified =
        (name !== undefined && String(name).trim() !== doctor.name) ||
        (specialty !== undefined && String(specialty).trim() !== doctor.specialty) ||
        (req.user.role === 'super_admin' && qualifications !== undefined && String(qualifications).trim() !== doctor.qualifications) ||
        (req.user.role === 'super_admin' && regNumber !== undefined && String(regNumber).trim() !== doctor.regNumber);

      if (name !== undefined) doctor.name = String(name).trim();
      if (specialty !== undefined) doctor.specialty = String(specialty).trim();
      if (department !== undefined) doctor.department = String(department).trim();
      if (req.user.role === 'super_admin' && qualifications !== undefined) doctor.qualifications = String(qualifications).trim();
      if (req.user.role === 'super_admin' && regNumber !== undefined) doctor.regNumber = String(regNumber).trim();
      if (req.body.opdRoom !== undefined) doctor.opdRoom = String(req.body.opdRoom).trim();
      if (consultationFee !== undefined) doctor.consultationFee = Number(consultationFee);
      if (experienceYears !== undefined) doctor.experienceYears = Number(experienceYears);
      if (isActive !== undefined) doctor.isActive = Boolean(isActive);
      if (Array.isArray(availableDays)) doctor.availableDays = availableDays;
      if (scheduleConfig) doctor.scheduleConfig = mergeScheduleConfig({ ...doctor.scheduleConfig, ...scheduleConfig });

      if (isCoreCredentialModified && (doctor.verifiedAt || doctor.registrationCheckedAt || doctor.verificationStatus === 'VERIFIED')) {
        doctor.verificationStatus = 'UNDER_REVIEW';
        doctor.reviewStage = 'PLATFORM_STAGE';
        doctor.verifiedAt = null;
        doctor.verifiedBy = null;
        doctor.registrationCheckedAt = null;
        doctor.registrationCheckedBy = null;
        doctor.verificationHistory.push({
          stage: 'platform',
          status: 'UNDER_REVIEW',
          reviewerId: req.user._id,
          reviewerRole: req.user.role,
          comments: 'Core credentials modified by administration; Stage 2 registration check reset to pending.',
          timestamp: new Date()
        });
      }

      await doctor.save();

      await AuditLog.create({
        eventType: 'DOCTOR_UPDATED_BY_ADMIN',
        actorId: req.user._id,
        actorRole: req.user.role,
        hospitalId: doctor.hospitalId,
        resourceType: 'Doctor',
        resourceId: doctor._id.toString(),
        action: 'UPDATE_DOCTOR',
        status: 'EXECUTED',
        metadata: { name: doctor.name, specialty: doctor.specialty, isActive: doctor.isActive }
      });

      invalidatePublicSearchCache();
      res.json({ success: true, data: toAdminDoctorDto(doctor, req.user.role) });
    } catch (err) {
      next(err);
    }
  }

  async updateDoctorScheduleConfig(req, res, next) {
    try {
      const { doctorId } = req.params;
      const doctor = await Doctor.findById(doctorId);
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found.' }
        });
      }
      if (req.user.role === 'hospital_admin' && doctor.hospitalId.toString() !== req.user.hospitalId.toString()) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Doctor belongs to another hospital.' }
        });
      }

      if (Array.isArray(req.body.availableDays)) {
        doctor.availableDays = req.body.availableDays.map(Number);
      }
      doctor.scheduleConfig = mergeScheduleConfig(req.body.scheduleConfig || req.body);
      await doctor.save();
      invalidatePublicSearchCache();

      res.json({
        success: true,
        data: {
          doctorId: doctor._id,
          availableDays: doctor.availableDays,
          scheduleConfig: doctor.scheduleConfig
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async generateDoctorSlots(req, res, next) {
    try {
      const { doctorId } = req.params;
      const doctor = await Doctor.findById(doctorId);
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor not found.' }
        });
      }
      if (req.user.role === 'hospital_admin' && doctor.hospitalId.toString() !== req.user.hospitalId.toString()) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Doctor belongs to another hospital.' }
        });
      }

      if (req.body.scheduleConfig || req.body.availableDays) {
        if (Array.isArray(req.body.availableDays)) {
          doctor.availableDays = req.body.availableDays.map(Number);
        }
        if (req.body.scheduleConfig) {
          doctor.scheduleConfig = mergeScheduleConfig(req.body.scheduleConfig);
        }
        await doctor.save();
      }

      const result = await generateSlotsForDoctor({
        doctor,
        hospitalId: doctor.hospitalId,
        serviceId: req.body.serviceId || null,
        startDate: req.body.startDate || null,
        daysCount: req.body.daysCount || 5,
        consultationType: req.body.consultationType || 'consultation_in_person',
        alternateTeleconsult: Boolean(req.body.alternateTeleconsult)
      });

      res.status(201).json({
        success: true,
        message: `Generated ${result.createdCount} availability slots across doctor schedule.`,
        data: result
      });
    } catch (err) {
      next(err);
    }
  }

  async updateSlotStatus(req, res, next) {
    try {
      const { slotId } = req.params;
      const { status: nextStatus } = req.body;
      if (!['AVAILABLE', 'BLOCKED_LEAVE'].includes(nextStatus)) {
        return res.status(400).json({
          success: false,
          error: { code: 'INVALID_STATUS', message: 'Slot status must be AVAILABLE or BLOCKED_LEAVE.' }
        });
      }

      const slot = await Slot.findById(slotId);
      if (!slot) {
        return res.status(404).json({
          success: false,
          error: { code: 'SLOT_NOT_FOUND', message: 'Slot not found.' }
        });
      }
      if (req.user.role === 'hospital_admin' && slot.hospitalId.toString() !== req.user.hospitalId.toString()) {
        return res.status(404).json({
          success: false,
          error: { code: 'SLOT_NOT_FOUND', message: 'Slot belongs to another hospital.' }
        });
      }
      if (slot.status === 'BOOKED') {
        return res.status(409).json({
          success: false,
          error: { code: 'SLOT_BOOKED', message: 'Cannot pause or alter a booked slot directly. Reschedule or cancel the appointment first.' }
        });
      }
      if (slot.date < getTodayIST(0)) {
        return res.status(422).json({
          success: false,
          error: { code: 'PAST_SLOT_READONLY', message: 'Past-date slots are read-only and cannot be paused or activated.' }
        });
      }

      slot.status = nextStatus;
      slot.version = (slot.version || 0) + 1;
      await slot.save();
      invalidatePublicSearchCache();

      res.json({ success: true, data: slot });
    } catch (err) {
      next(err);
    }
  }

  async updateHospitalProfile(req, res, next) {
    try {
      const hospitalId = req.user.hospitalId;
      const hospital = await Hospital.findById(hospitalId);
      if (!hospital) {
        return res.status(404).json({
          success: false,
          error: { code: 'HOSPITAL_NOT_FOUND', message: 'Hospital not found.' }
        });
      }

      const { name, licenseNumber, code, phone, email, website, operatingHours, departments, address } = req.body;
      if (req.user.role === 'hospital_admin') {
        if (
          (name !== undefined && String(name).trim() !== String(hospital.name || '').trim()) ||
          (licenseNumber !== undefined && String(licenseNumber).trim() !== String(hospital.licenseNumber || '').trim()) ||
          (code !== undefined && String(code).trim() !== String(hospital.code || '').trim())
        ) {
          return res.status(403).json({
            success: false,
            error: {
              code: 'IDENTITY_FIELDS_READ_ONLY',
              message: 'Hospital legal name, license number, and institutional code are read-only for hospital admins.'
            }
          });
        }
      } else {
        if (name !== undefined) hospital.name = String(name).trim();
        if (licenseNumber !== undefined) hospital.licenseNumber = String(licenseNumber).trim();
        if (code !== undefined) hospital.code = String(code).trim();
      }
      if (phone !== undefined) hospital.phone = String(phone).trim();
      if (email !== undefined) hospital.email = String(email).trim();
      if (website !== undefined) hospital.website = String(website).trim();
      if (operatingHours !== undefined) hospital.operatingHours = String(operatingHours).trim();
      if (Array.isArray(departments)) hospital.departments = departments;
      if (address && typeof address === 'object') {
        hospital.address = { ...hospital.address, ...address };
      }

      await hospital.save();
      invalidatePublicSearchCache();

      res.json({ success: true, data: toAdminHospitalDto(hospital) });
    } catch (err) {
      next(err);
    }
  }

  async getPlatformOverview(req, res, next) {
    try {
      const totalHospitals = await Hospital.countDocuments({});
      const totalDoctors = await Doctor.countDocuments({});
      const totalPatients = await User.countDocuments({ role: 'patient' });
      const hospitals = await Hospital.find({}).lean();
      const verifiedDoctors = await Doctor.countDocuments({ verificationStatus: 'VERIFIED' });
      const pendingVerification = await Doctor.countDocuments({
        verificationStatus: { $in: ['SUBMITTED', 'UNDER_REVIEW', 'DEMO_NOT_VERIFIED'] }
      });

      let totalGenBeds = 0;
      let availGenBeds = 0;
      let totalIcuBeds = 0;
      let availIcuBeds = 0;
      hospitals.forEach((h) => {
        totalGenBeds += h.bedCapacity?.general?.total || 0;
        availGenBeds += h.bedCapacity?.general?.available || 0;
        totalIcuBeds += h.bedCapacity?.icu?.total || 0;
        availIcuBeds += h.bedCapacity?.icu?.available || 0;
      });

      const recentAudit = await AuditLog.find({})
        .sort({ timestamp: -1 })
        .limit(30)
        .lean();

      res.json({
        success: true,
        data: {
          metrics: {
            totalHospitals,
            totalDoctors,
            verifiedDoctors,
            pendingVerification,
            totalPatients,
            totalGenBeds,
            availGenBeds,
            totalIcuBeds,
            availIcuBeds
          },
          hospitals: hospitals.map((h) => ({
            id: h._id,
            name: h.name,
            licenseNumber: h.licenseNumber,
            type: h.type,
            district: h.address?.district || 'Coimbatore',
            phone: h.phone,
            bedCapacity: h.bedCapacity,
            emergencyAvailable: h.emergencyAvailable,
            isVerified: h.isVerified
          })),
          recentAudit
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getWorkspaceSection(req, res, next) {
    try {
      const allowedSections = [
        'departments',
        'diagnostics',
        'facilities',
        'settings',
        'checkins',
        'coordination',
        'replacements',
        'verifications',
        'notifications'
      ];
      const { section } = req.params;
      if (!allowedSections.includes(section)) {
        return res.status(400).json({
          success: false,
          error: { code: 'INVALID_SECTION', message: 'Invalid workspace section key.' }
        });
      }
      const hospitalId = req.user.hospitalId;
      if (!hospitalId) {
        return res.json({ success: true, data: null });
      }
      const hospital = await Hospital.findById(hospitalId).select('workspaceData').lean();
      if (!hospital) {
        return res.status(404).json({
          success: false,
          error: { code: 'HOSPITAL_NOT_FOUND', message: 'Hospital not found.' }
        });
      }
      const value = hospital.workspaceData?.[section] ?? null;
      res.json({ success: true, data: value });
    } catch (err) {
      next(err);
    }
  }

  async saveWorkspaceSection(req, res, next) {
    try {
      const allowedSections = [
        'departments',
        'diagnostics',
        'facilities',
        'settings',
        'checkins',
        'coordination',
        'replacements',
        'verifications',
        'notifications'
      ];
      const { section } = req.params;
      if (!allowedSections.includes(section)) {
        return res.status(400).json({
          success: false,
          error: { code: 'INVALID_SECTION', message: 'Invalid workspace section key.' }
        });
      }
      const hospitalId = req.user.hospitalId;
      const hospital = await Hospital.findById(hospitalId);
      if (!hospital) {
        return res.status(404).json({
          success: false,
          error: { code: 'HOSPITAL_NOT_FOUND', message: 'Hospital not found.' }
        });
      }
      const payload = req.body?.data !== undefined ? req.body.data : req.body;
      if (section === 'settings' && payload && typeof payload === 'object') {
        payload.doctorChangedPatientAlert = true;
        delete payload.smsBookingConfirmation;
        delete payload.whatsappTokenReminder;
        delete payload.emergencyHotline;
        delete payload.maxDoctorTokens;
        if (payload.opdSchedule && typeof payload.opdSchedule === 'object') {
          const { timeToMinutes } = require('../utils/dateTime');
          for (const dayKey of Object.keys(payload.opdSchedule)) {
            const cfg = payload.opdSchedule[dayKey];
            if (!cfg || cfg.enabled === false) continue;
            if (
              !/^\d{2}:\d{2}$/.test(String(cfg.start || '')) ||
              !/^\d{2}:\d{2}$/.test(String(cfg.end || '')) ||
              timeToMinutes(cfg.start) >= timeToMinutes(cfg.end)
            ) {
              return res.status(422).json({
                success: false,
                error: {
                  code: 'INVALID_OPD_HOURS',
                  message: `Invalid OPD schedule hours for weekday ${dayKey}: start time must be earlier than end time (HH:mm).`
                }
              });
            }
          }
        }
      }
      const previousSection = hospital.workspaceData?.[section] || null;
      hospital.workspaceData = {
        ...(hospital.workspaceData || {}),
        [section]: payload
      };
      hospital.markModified('workspaceData');
      await hospital.save();
      if (section === 'settings') {
        invalidatePublicSearchCache();
        await AuditLog.create({
          eventType: 'HOSPITAL_SETTINGS_UPDATED',
          actorId: req.user._id,
          actorRole: req.user.role,
          hospitalId,
          resourceType: 'Hospital',
          resourceId: hospitalId.toString(),
          action: 'UPDATE_HOSPITAL_SETTINGS',
          status: 'ALLOWED',
          beforeState: {
            cancellationWindow: previousSection?.cancellationWindow ?? null,
            enableTelemedicine: previousSection?.enableTelemedicine ?? true,
            icuWarningThreshold: previousSection?.icuWarningThreshold ?? 2,
            generalWarningBelowPct: previousSection?.generalWarningBelowPct ?? 10
          },
          afterState: {
            cancellationWindow: payload?.cancellationWindow ?? null,
            enableTelemedicine: payload?.enableTelemedicine ?? true,
            icuWarningThreshold: payload?.icuWarningThreshold ?? 2,
            generalWarningBelowPct: payload?.generalWarningBelowPct ?? 10
          }
        });
      }
      res.json({ success: true, data: hospital.workspaceData[section] });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new AdminController();
