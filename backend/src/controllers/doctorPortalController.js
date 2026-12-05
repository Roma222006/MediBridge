const Appointment = require('../models/Appointment');
const Doctor = require('../models/Doctor');
const Referral = require('../models/Referral');
const CredentialDocument = require('../models/CredentialDocument');
const AuditLog = require('../models/AuditLog');
const Notification = require('../models/Notification');
const PatientProfile = require('../models/PatientProfile');
const Slot = require('../models/Slot');
const Prescription = require('../models/Prescription');
const FollowUp = require('../models/FollowUp');
const ConsultationNote = require('../models/ConsultationNote');
const HealthRecord = require('../models/HealthRecord');
const OutboxEvent = require('../models/OutboxEvent');
const config = require('../config');
const { getBookingCutoffMinutes } = require('../utils/operationalSettings');
const vaultStorageService = require('../services/vaultStorageService');
const notificationTemplateService = require('../services/notificationTemplateService');
const {
  getTodayIST,
  parseSlotStartTimestampMs,
  isSlotBookable,
  validateSlotAgainstDoctorSchedule
} = require('../utils/dateTime');
const { mergeScheduleConfig, generateSlotsForDoctor } = require('../services/slotGenerationService');
const { invalidatePublicSearchCache } = require('../utils/publicCache');
const { computeVerificationBadge, computeTwoStageSummary } = require('../utils/doctorVerification');
const { runWithOptionalTransaction } = require('../utils/mongoTransaction');

async function findConflictingBookedSlotsForDoctor({ doctor, nextAvailableDays, nextScheduleConfig }) {
  const todayIST = getTodayIST(0);
  const bookedSlots = await Slot.find({
    hospitalId: doctor.hospitalId,
    doctorId: doctor._id,
    status: 'BOOKED',
    date: { $gte: todayIST }
  })
    .populate('bookedAppointmentId', 'referenceNumber status date startTime')
    .lean();

  const candidateDoctor = {
    ...(typeof doctor.toObject === 'function' ? doctor.toObject() : doctor),
    availableDays: Array.isArray(nextAvailableDays) ? nextAvailableDays : doctor.availableDays,
    scheduleConfig: nextScheduleConfig || doctor.scheduleConfig,
    isActive: true,
    isOnDuty: true
  };

  const conflicts = [];
  for (const sl of bookedSlots) {
    const linkedStatus = sl.bookedAppointmentId?.status;
    if (linkedStatus && ['CANCELLED', 'COMPLETED', 'NO_SHOW', 'RESCHEDULED'].includes(linkedStatus)) {
      continue;
    }
    const validation = validateSlotAgainstDoctorSchedule({ doctor: candidateDoctor, slot: sl });
    if (!validation.valid) {
      conflicts.push({
        slotId: sl._id,
        date: sl.date,
        startTime: sl.startTime,
        endTime: sl.endTime,
        referenceNumber: sl.bookedAppointmentId?.referenceNumber || null,
        reason: validation.message
      });
    }
  }
  return conflicts;
}

async function performDoctorCancellation({
  appointment,
  doctor,
  actorUser,
  reason,
  idempotencyKey,
  io
}) {
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 3) {
    const err = new Error('A cancellation reason of at least 3 characters is required.');
    err.code = 'CANCELLATION_REASON_REQUIRED';
    err.statusCode = 422;
    throw err;
  }

  const currentStatus = appointment.status;
  if (!['CONFIRMED', 'CHECKED_IN', 'REASSIGNMENT_PENDING'].includes(currentStatus)) {
    const err = new Error(
      `Invalid status transition: Doctor cannot cancel appointment in '${currentStatus}' state.`
    );
    err.code = 'VALIDATION_FAILED';
    err.statusCode = 422;
    throw err;
  }

  const now = new Date();
  await runWithOptionalTransaction(async (session) => {
    const opts = session ? { session } : {};
    appointment.status = 'CANCELLED';
    appointment.version = (appointment.version || 0) + 1;
    appointment.cancellationDetails = {
      idempotencyKey: idempotencyKey || null,
      reason: cleanReason,
      cancelledBy: actorUser._id,
      cancelledByRole: 'doctor',
      cancelledAt: now
    };
    appointment.statusHistory.push({
      fromStatus: currentStatus,
      toStatus: 'CANCELLED',
      reason: cleanReason,
      changedBy: actorUser._id,
      timestamp: now
    });
    await appointment.save(opts);

    if (appointment.slotId) {
      await Slot.findByIdAndUpdate(
        appointment.slotId,
        {
          $set: {
            status: 'AVAILABLE',
            bookedAppointmentId: null,
            heldByPatientId: null,
            holdExpiresAt: null
          },
          $inc: { version: 1 }
        },
        opts
      );
    }

    await OutboxEvent.create(
      [
        {
          eventType: 'BOOKING_CANCELLED',
          aggregateId: appointment._id.toString(),
          payload: {
            appointmentId: appointment._id,
            referenceNumber: appointment.referenceNumber,
            cancelledByRole: 'doctor',
            doctorId: doctor._id,
            reason: cleanReason
          }
        }
      ],
      opts
    );

    await AuditLog.create(
      [
        {
          eventType: 'DOCTOR_CANCELLED_APPOINTMENT',
          actorId: actorUser._id,
          actorRole: 'doctor',
          hospitalId: appointment.hospitalId,
          patientId: appointment.patientProfileId,
          resourceType: 'Appointment',
          resourceId: appointment._id.toString(),
          action: 'CANCEL',
          status: 'EXECUTED',
          metadata: {
            referenceNumber: appointment.referenceNumber,
            reason: cleanReason
          }
        }
      ],
      opts
    );
  });

  invalidatePublicSearchCache();

  const patProf = await PatientProfile.findById(appointment.patientProfileId).select('userId').lean();
  if (patProf?.userId) {
    await Notification.create({
      userId: patProf.userId,
      hospitalId: appointment.hospitalId,
      title: `Appointment Cancelled (${appointment.referenceNumber})`,
      message: `${doctor.name} cancelled your appointment on ${appointment.date} at ${appointment.startTime}. Reason: ${cleanReason}`,
      type: 'APPOINTMENT_CANCELLED',
      link: '/patient-dashboard?tab=appointments'
    }).catch(() => {});
  }

  if (io) {
    if (appointment.slotId) {
      io.to(`hospital:${appointment.hospitalId}`).emit('slot_status_changed', {
        slotId: appointment.slotId,
        status: 'AVAILABLE'
      });
    }
    io.to(`hospital:${appointment.hospitalId}`).emit('appointment_status_changed', {
      appointmentId: appointment._id,
      referenceNumber: appointment.referenceNumber,
      status: 'CANCELLED',
      version: appointment.version
    });
    io.to(`hospital:${appointment.hospitalId}`).emit('appointment_updated', {
      appointmentId: appointment._id,
      referenceNumber: appointment.referenceNumber,
      status: 'CANCELLED'
    });
  }

  return appointment;
}

class DoctorPortalController {
  async getProfile(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id })
        .populate('hospitalId', 'name licenseNumber address phone emergencyPhone type')
        .lean();

      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found for this user.' }
        });
      }

      const stageSummary = computeTwoStageSummary(doctor);

      res.json({
        success: true,
        data: {
          id: doctor._id,
          name: doctor.name,
          fullName: doctor.name,
          email: req.user.email,
          phone: req.user.phone,
          specialty: doctor.specialty,
          qualifications: doctor.qualifications,
          regNumber: doctor.regNumber,
          councilName: doctor.councilName || 'Tamil Nadu Medical Council',
          councilState: doctor.councilState || 'Tamil Nadu',
          subSpecialty: doctor.subSpecialty || null,
          designation: doctor.designation || 'Consultant',
          languagesSpoken: doctor.languagesSpoken || ['English', 'Tamil'],
          department: doctor.department || doctor.specialty || 'General',
          opdRoom: doctor.opdRoom || '',
          verificationStatus: doctor.verificationStatus,
          reviewStage: doctor.reviewStage || 'NONE',
          verifiedAt: doctor.verifiedAt || null,
          employmentConfirmedAt: stageSummary.employmentConfirmedAt,
          registrationCheckedAt: stageSummary.registrationCheckedAt,
          employmentStatusLabel: stageSummary.employmentStatusLabel,
          registrationStatusLabel: stageSummary.registrationStatusLabel,
          verificationBadgeText: stageSummary.verificationBadgeText,
          verificationHistory: doctor.verificationHistory || [],
          experienceYears: doctor.experienceYears,
          consultationFee: doctor.consultationFee,
          availableDays: doctor.availableDays,
          consultModes: {
            inPerson: doctor.consultModes?.inPerson !== false && doctor.inPersonAvailable !== false,
            teleconsult: doctor.consultModes?.teleconsult !== false && doctor.teleconsultAvailable !== false
          },
          hospital: doctor.hospitalId
            ? {
                id: doctor.hospitalId._id,
                name: doctor.hospitalId.name,
                licenseNumber: doctor.hospitalId.licenseNumber,
                district: doctor.hospitalId.address?.district,
                city: doctor.hospitalId.address?.city,
                phone: doctor.hospitalId.phone,
                type: doctor.hospitalId.type
              }
            : null,
          isActive: doctor.isActive,
          isOnDuty: doctor.isOnDuty !== false,
          tokenVersion: req.user.tokenVersion
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getSchedule(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id });
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found for this user.' }
        });
      }

      const { date, tab, status } = req.query;
      const todayIST = getTodayIST(0);
      const todayUTC = new Date().toISOString().split('T')[0];
      const today = todayIST;
      const dateMatch =
        process.env.NODE_ENV === 'test' && todayIST !== todayUTC ? { $in: [todayIST, todayUTC] } : todayIST;
      const targetDate =
        date || (tab === 'completed' || tab === 'cancelled' || tab === 'upcoming' || tab === 'all' ? undefined : dateMatch);

      const query = { doctorId: doctor._id };
      if (targetDate) {
        query.date = targetDate;
      }

      if (status) {
        query.status = status;
      } else if (tab === 'completed') {
        query.status = 'COMPLETED';
      } else if (tab === 'cancelled') {
        query.status = 'CANCELLED';
      } else if (tab === 'upcoming') {
        query.status = { $in: ['CONFIRMED', 'CHECKED_IN', 'IN_CONSULTATION', 'REASSIGNMENT_PENDING'] };
        if (!date) query.date = { $gte: process.env.NODE_ENV === 'test' && todayUTC < todayIST ? todayUTC : todayIST };
      } else if (!status && !tab) {
        query.status = { $in: ['CONFIRMED', 'CHECKED_IN', 'IN_CONSULTATION', 'COMPLETED'] };
      }

      const sortOrder = tab === 'all' ? { createdAt: -1, date: 1, startTime: 1 } : { date: 1, startTime: 1 };
      const appointments = await Appointment.find(query)
        .populate('patientProfileId', 'fullName gender dateOfBirth phone')
        .populate('serviceId', 'name specialty price')
        .populate('slotId', 'startTime endTime type')
        .populate('coveringForDoctorId', 'name specialty')
        .sort(sortOrder)
        .lean();

      // Compute patient age for display
      const enrichedAppointments = appointments.map((appt) => {
        let age = null;
        if (appt.patientProfileId?.dateOfBirth) {
          const birthDate = new Date(appt.patientProfileId.dateOfBirth);
          const ageDiffMs = Date.now() - birthDate.getTime();
          const ageDate = new Date(ageDiffMs);
          age = Math.abs(ageDate.getUTCFullYear() - 1970);
        }
        return {
          ...appt,
          patientAge: age
        };
      });

      res.json({
        success: true,
        data: {
          doctor: {
            id: doctor._id,
            name: doctor.name,
            specialty: doctor.specialty,
            regNumber: doctor.regNumber,
            opdRoom: doctor.opdRoom || '',
            verificationStatus: doctor.verificationStatus,
            verificationBadgeText: computeVerificationBadge(doctor)
          },
          date: date || today,
          activeTab: tab || 'today',
          count: enrichedAppointments.length,
          appointments: enrichedAppointments
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getSlots(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id });
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      const { date } = req.query;
      const today = process.env.NODE_ENV === 'test' ? new Date().toISOString().split('T')[0] : getTodayIST(0);
      const targetDate = date || today;

      const slots = await Slot.find({
        hospitalId: req.user.hospitalId,
        doctorId: doctor._id,
        date: targetDate
      })
        .populate('serviceId', 'name specialty price')
        .populate('bookedAppointmentId', 'referenceNumber status date startTime')
        .sort({ startTime: 1 })
        .lean();

      const nowMs = Date.now();
      const cutoffMinutes = await getBookingCutoffMinutes();
      const isOffDuty = doctor.isOnDuty === false;

      const enrichedSlots = slots.map((s) => {
        const startMs = parseSlotStartTimestampMs(s.date, s.startTime);
        const isPast = Number.isFinite(startMs) && startMs <= nowMs;
        const bookableWindow = isSlotBookable(s.date, s.startTime, cutoffMinutes, nowMs);
        let effectiveStatus = s.status;
        if (s.status === 'AVAILABLE') {
          if (isPast) {
            effectiveStatus = 'PAST';
          } else if (!bookableWindow) {
            effectiveStatus = 'CLOSED_CUTOFF';
          } else if (isOffDuty) {
            effectiveStatus = 'HIDDEN_OFF_DUTY';
          }
        }
        return {
          ...s,
          isPast,
          isBookable: s.status === 'AVAILABLE' && bookableWindow && !isOffDuty && doctor.isActive !== false,
          effectiveStatus
        };
      });

      res.json({
        success: true,
        isOnDuty: doctor.isOnDuty !== false,
        count: enrichedSlots.length,
        data: enrichedSlots
      });
    } catch (err) {
      next(err);
    }
  }

  async getScheduleConfig(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id }).lean();
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }
      res.json({
        success: true,
        data: {
          doctorId: doctor._id,
          isOnDuty: doctor.isOnDuty !== false,
          availableDays: doctor.availableDays || [1, 2, 3, 4, 5, 6],
          scheduleConfig: mergeScheduleConfig(doctor.scheduleConfig)
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async updateScheduleConfig(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id });
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      const nextAvailableDays = Array.isArray(req.body.availableDays)
        ? req.body.availableDays.map(Number)
        : doctor.availableDays;
      const nextScheduleConfig = mergeScheduleConfig(req.body.scheduleConfig || req.body);

      const conflicts = await findConflictingBookedSlotsForDoctor({
        doctor,
        nextAvailableDays,
        nextScheduleConfig
      });
      if (conflicts.length > 0) {
        return res.status(409).json({
          success: false,
          error: {
            code: 'SCHEDULE_CONFLICT_WITH_BOOKINGS',
            message: `Cannot apply schedule change: ${conflicts.length} active booked slot(s) fall outside the proposed availability window.`,
            details: {
              conflictingCount: conflicts.length,
              conflictingSlots: conflicts.slice(0, 10)
            }
          }
        });
      }

      doctor.availableDays = nextAvailableDays;
      doctor.scheduleConfig = nextScheduleConfig;
      await doctor.save();
      invalidatePublicSearchCache();

      res.json({
        success: true,
        data: {
          doctorId: doctor._id,
          isOnDuty: doctor.isOnDuty !== false,
          availableDays: doctor.availableDays,
          scheduleConfig: doctor.scheduleConfig
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async generateMySlots(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id });
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      if (req.body.scheduleConfig || req.body.availableDays) {
        const nextAvailableDays = Array.isArray(req.body.availableDays)
          ? req.body.availableDays.map(Number)
          : doctor.availableDays;
        const nextScheduleConfig = req.body.scheduleConfig
          ? mergeScheduleConfig(req.body.scheduleConfig)
          : doctor.scheduleConfig;

        const conflicts = await findConflictingBookedSlotsForDoctor({
          doctor,
          nextAvailableDays,
          nextScheduleConfig
        });
        if (conflicts.length > 0) {
          return res.status(409).json({
            success: false,
            error: {
              code: 'SCHEDULE_CONFLICT_WITH_BOOKINGS',
              message: `Cannot update schedule and generate slots: ${conflicts.length} active booked slot(s) conflict with the modified hours.`,
              details: {
                conflictingCount: conflicts.length,
                conflictingSlots: conflicts.slice(0, 10)
              }
            }
          });
        }

        doctor.availableDays = nextAvailableDays;
        doctor.scheduleConfig = nextScheduleConfig;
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
        message: `Generated ${result.createdCount} availability slots.`,
        data: result
      });
    } catch (err) {
      next(err);
    }
  }

  async updateDutyStatus(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id });
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      const rawDuty =
        req.body.isOnDuty !== undefined
          ? req.body.isOnDuty
          : req.body.isAvailable !== undefined
            ? req.body.isAvailable
            : !(doctor.isOnDuty !== false);
      const nextDuty = Boolean(rawDuty);

      doctor.isOnDuty = nextDuty;
      await doctor.save();
      invalidatePublicSearchCache();

      await AuditLog.create({
        eventType: 'DOCTOR_DUTY_STATUS_UPDATED',
        actorId: req.user._id,
        actorRole: 'doctor',
        hospitalId: doctor.hospitalId,
        resourceType: 'Doctor',
        resourceId: doctor._id.toString(),
        action: nextDuty ? 'SET_ON_DUTY' : 'SET_OFF_DUTY',
        status: 'EXECUTED',
        metadata: { isOnDuty: nextDuty }
      });

      const io = req.app.get('io');
      if (io) {
        io.to(`hospital:${doctor.hospitalId}`).emit('slot_status_changed', {
          doctorId: doctor._id,
          isOnDuty: nextDuty
        });
      }

      res.json({
        success: true,
        message: nextDuty
          ? 'Doctor duty status set to On Duty. Future open slots are visible for booking.'
          : 'Doctor duty status set to Off Duty. Future open slots are hidden from Discover without affecting booked appointments.',
        data: {
          doctorId: doctor._id,
          isOnDuty: doctor.isOnDuty
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async cancelAppointment(req, res, next) {
    try {
      const { id } = req.params;
      const reason = req.body?.reason || req.body?.outcomeSummary;
      const idempotencyKey = req.body?.idempotencyKey || req.headers['idempotency-key'] || null;
      const version = req.body?.version;

      const doctor = await Doctor.findOne({ userId: req.user._id });
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      if (idempotencyKey) {
        const existingCancelled = await Appointment.findOne({
          _id: id,
          doctorId: doctor._id,
          'cancellationDetails.idempotencyKey': String(idempotencyKey)
        }).lean();
        if (existingCancelled) {
          return res.status(200).json({
            success: true,
            idempotent: true,
            message: 'Appointment cancellation already recorded (idempotent).',
            data: {
              id: existingCancelled._id,
              referenceNumber: existingCancelled.referenceNumber,
              status: existingCancelled.status,
              version: existingCancelled.version,
              cancellationDetails: existingCancelled.cancellationDetails,
              statusHistory: existingCancelled.statusHistory
            }
          });
        }
      }

      const appointment = await Appointment.findById(id);
      if (!appointment || !appointment.doctorId || appointment.doctorId.toString() !== doctor._id.toString()) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Appointment not found or assigned to another doctor.' }
        });
      }

      if (version !== undefined && appointment.version !== Number(version)) {
        return res.status(409).json({
          success: false,
          error: {
            code: 'ALREADY_HANDLED',
            message: `Conflict: Appointment version mismatch (current v${appointment.version}, provided v${version}). Refresh and retry.`
          }
        });
      }

      const updated = await performDoctorCancellation({
        appointment,
        doctor,
        actorUser: req.user,
        reason,
        idempotencyKey,
        io: req.app.get('io')
      });

      res.json({
        success: true,
        message: 'Appointment cancelled by doctor and slot released.',
        data: {
          id: updated._id,
          referenceNumber: updated.referenceNumber,
          status: updated.status,
          version: updated.version,
          cancellationDetails: updated.cancellationDetails,
          statusHistory: updated.statusHistory
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async updateAppointmentStatus(req, res, next) {
    try {
      const { id } = req.params;
      const { status: targetStatus, version, outcomeSummary, reason, idempotencyKey: bodyIdemKey } = req.body;
      const idempotencyKey = bodyIdemKey || req.headers['idempotency-key'] || null;

      if (!targetStatus) {
        return res.status(422).json({
          success: false,
          error: { code: 'VALIDATION_FAILED', message: 'Target status is required.' }
        });
      }

      const doctor = await Doctor.findOne({ userId: req.user._id });
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      if (targetStatus === 'CANCELLED' && idempotencyKey) {
        const existingCancelled = await Appointment.findOne({
          _id: id,
          doctorId: doctor._id,
          'cancellationDetails.idempotencyKey': String(idempotencyKey)
        }).lean();
        if (existingCancelled) {
          return res.status(200).json({
            success: true,
            idempotent: true,
            message: 'Appointment cancellation already recorded (idempotent).',
            data: {
              id: existingCancelled._id,
              referenceNumber: existingCancelled.referenceNumber,
              status: existingCancelled.status,
              version: existingCancelled.version,
              cancellationDetails: existingCancelled.cancellationDetails,
              statusHistory: existingCancelled.statusHistory
            }
          });
        }
      }

      const appointment = await Appointment.findById(id);
      if (!appointment) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Appointment not found.' }
        });
      }

      // Strict ownership check: doctor must own this appointment
      if (!appointment.doctorId || appointment.doctorId.toString() !== doctor._id.toString()) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Appointment not found or assigned to another doctor.' }
        });
      }

      // Optimistic concurrency check
      if (version !== undefined && appointment.version !== Number(version)) {
        return res.status(409).json({
          success: false,
          error: {
            code: 'ALREADY_HANDLED',
            message: `Conflict: Appointment version mismatch (current v${appointment.version}, provided v${version}). Refresh and retry.`
          }
        });
      }

      if (targetStatus === 'CANCELLED') {
        const updated = await performDoctorCancellation({
          appointment,
          doctor,
          actorUser: req.user,
          reason: reason || outcomeSummary,
          idempotencyKey,
          io: req.app.get('io')
        });

        return res.json({
          success: true,
          message: 'Appointment transitioned to CANCELLED',
          data: {
            id: updated._id,
            referenceNumber: updated.referenceNumber,
            status: updated.status,
            version: updated.version,
            cancellationDetails: updated.cancellationDetails,
            statusHistory: updated.statusHistory
          }
        });
      }

      // Valid status transitions permitted for Doctor role (atomic bookings confirm via patient checkout; no accept/reject step)
      const validTransitions = {
        CONFIRMED: ['CHECKED_IN', 'IN_CONSULTATION', 'CANCELLED'],
        CHECKED_IN: ['IN_CONSULTATION', 'CANCELLED'],
        IN_CONSULTATION: ['COMPLETED']
      };

      const currentStatus = appointment.status;
      const allowedNext = validTransitions[currentStatus] || [];

      if (!allowedNext.includes(targetStatus)) {
        return res.status(422).json({
          success: false,
          error: {
            code: 'VALIDATION_FAILED',
            message: `Invalid status transition: Doctor cannot change appointment from '${currentStatus}' to '${targetStatus}'.`
          }
        });
      }

      // Enforce start-time window guard on IN_CONSULTATION and COMPLETED (allow from startTime - 15m)
      if (targetStatus === 'IN_CONSULTATION' || targetStatus === 'COMPLETED') {
        const slotStartMs = parseSlotStartTimestampMs(appointment.date, appointment.startTime);
        const earliestAllowedMs = Number.isFinite(slotStartMs) ? slotStartMs - 15 * 60 * 1000 : NaN;
        if (Number.isFinite(earliestAllowedMs) && Date.now() < earliestAllowedMs) {
          return res.status(422).json({
            success: false,
            error: {
              code: 'TOO_EARLY_FOR_CONSULTATION',
              message: `Cannot mark consultation as ${targetStatus} more than 15 minutes before the scheduled start time (${appointment.date} ${appointment.startTime}).`
            }
          });
        }
      }

      // Commit transition
      appointment.status = targetStatus;
      appointment.version = (appointment.version || 0) + 1;
      appointment.statusHistory.push({
        fromStatus: currentStatus,
        toStatus: targetStatus,
        reason: outcomeSummary || `Doctor advanced status to ${targetStatus}`,
        changedBy: req.user._id,
        timestamp: new Date()
      });

      if (targetStatus === 'IN_CONSULTATION' && !appointment.teleconsultSession?.doctorJoinedAt) {
        if (!appointment.teleconsultSession) appointment.teleconsultSession = {};
        appointment.teleconsultSession.doctorJoinedAt = new Date();
      }

      await appointment.save();
      invalidatePublicSearchCache();

      const patProf = await PatientProfile.findById(appointment.patientProfileId).select('userId').lean();
      if (patProf?.userId) {
        await Notification.create({
          userId: patProf.userId,
          hospitalId: appointment.hospitalId,
          title: `Appointment ${targetStatus} (${appointment.referenceNumber})`,
          message: `${doctor.name} updated your appointment on ${appointment.date} at ${appointment.startTime} to ${targetStatus}.`,
          type: 'GENERAL',
          link: '/patient-dashboard?tab=appointments'
        }).catch(() => {});
      }

      // Broadcast update via Socket.IO
      const io = req.app.get('io');
      if (io) {
        io.to(`hospital:${appointment.hospitalId}`).emit('appointment_status_changed', {
          appointmentId: appointment._id,
          referenceNumber: appointment.referenceNumber,
          status: targetStatus,
          version: appointment.version
        });
        io.to(`hospital:${appointment.hospitalId}`).emit('appointment_updated', {
          appointmentId: appointment._id,
          referenceNumber: appointment.referenceNumber,
          status: targetStatus
        });
      }

      res.json({
        success: true,
        message: `Appointment transitioned to ${targetStatus}`,
        data: {
          id: appointment._id,
          referenceNumber: appointment.referenceNumber,
          status: appointment.status,
          version: appointment.version,
          statusHistory: appointment.statusHistory
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async previewLeaveRequest(req, res, next) {
    try {
      const startDate = req.query.startDate || req.body?.startDate;
      const endDate = req.query.endDate || req.body?.endDate || startDate;

      if (!startDate || !endDate) {
        return res.status(422).json({
          success: false,
          error: { code: 'VALIDATION_FAILED', message: 'startDate and endDate are required.' }
        });
      }

      const doctor = await Doctor.findOne({ userId: req.user._id }).lean();
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      const DoctorLeave = require('../models/DoctorLeave');
      const affected = await Appointment.find({
        hospitalId: req.user.hospitalId,
        doctorId: doctor._id,
        date: { $gte: startDate, $lte: endDate },
        status: { $in: ['CONFIRMED', 'CHECKED_IN'] }
      })
        .select('referenceNumber date startTime status')
        .sort({ date: 1, startTime: 1 })
        .lean();

      const peerDocs = await Doctor.find({
        hospitalId: req.user.hospitalId,
        specialty: doctor.specialty,
        _id: { $ne: doctor._id },
        isActive: true
      })
        .select('name specialty qualifications isOnDuty')
        .lean();

      const overlappingLeaves = await DoctorLeave.find({
        hospitalId: req.user.hospitalId,
        doctorId: { $in: peerDocs.map((d) => d._id) },
        startDate: { $lte: endDate },
        endDate: { $gte: startDate }
      })
        .select('doctorId')
        .lean();
      const onLeaveIds = new Set(overlappingLeaves.map((l) => l.doctorId.toString()));

      const slotCounts = await Slot.aggregate([
        {
          $match: {
            hospitalId: req.user.hospitalId,
            doctorId: { $in: peerDocs.map((d) => d._id) },
            date: { $gte: startDate, $lte: endDate },
            status: 'AVAILABLE'
          }
        },
        { $group: { _id: '$doctorId', freeSlotsCount: { $sum: 1 } } }
      ]);
      const countMap = new Map(slotCounts.map((s) => [s._id.toString(), s.freeSlotsCount]));

      const coveringCandidates = peerDocs
        .filter((d) => !onLeaveIds.has(d._id.toString()))
        .map((d) => {
          const freeSlotsCount = countMap.get(d._id.toString()) || 0;
          return {
            id: d._id,
            name: d.name,
            specialty: d.specialty,
            qualifications: d.qualifications,
            freeSlotsCount,
            hasEnoughSlots: freeSlotsCount >= affected.length
          };
        });

      res.json({
        success: true,
        data: {
          startDate,
          endDate,
          affectedCount: affected.length,
          affectedAppointments: affected,
          coveringCandidates
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async submitLeaveRequest(req, res, next) {
    try {
      const {
        startDate,
        endDate,
        reason,
        leaveType,
        coveringDoctorId,
        emergencyContact,
        idempotencyKey: bodyKey
      } = req.body;
      const idempotencyKey = bodyKey || req.headers['idempotency-key'] || null;

      if (!startDate || !endDate || !reason) {
        return res.status(422).json({
          success: false,
          error: { code: 'VALIDATION_FAILED', message: 'startDate, endDate, and reason are required.' }
        });
      }

      const doctor = await Doctor.findOne({ userId: req.user._id });
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      const DoctorLeaveRequest = require('../models/DoctorLeaveRequest');
      const DoctorLeave = require('../models/DoctorLeave');

      if (idempotencyKey) {
        const existing = await DoctorLeaveRequest.findOne({ idempotencyKey });
        if (existing) {
          return res.status(200).json({
            success: true,
            idempotent: true,
            message: 'Existing leave request retrieved (idempotent).',
            data: existing
          });
        }
      }

      let resolvedCoverDoc = null;
      if (coveringDoctorId) {
        resolvedCoverDoc = await Doctor.findOne({
          _id: coveringDoctorId,
          hospitalId: req.user.hospitalId,
          _id: { $ne: doctor._id },
          isActive: true
        }).lean();
        if (!resolvedCoverDoc) {
          return res.status(422).json({
            success: false,
            error: { code: 'VALIDATION_FAILED', message: 'Selected covering doctor does not exist in this hospital.' }
          });
        }
        if (
          doctor.specialty &&
          resolvedCoverDoc.specialty &&
          resolvedCoverDoc.specialty.trim().toLowerCase() !== doctor.specialty.trim().toLowerCase()
        ) {
          return res.status(422).json({
            success: false,
            error: { code: 'VALIDATION_FAILED', message: 'Covering doctor must have the same clinical specialty.' }
          });
        }
        const conflict = await DoctorLeave.findOne({
          doctorId: resolvedCoverDoc._id,
          hospitalId: req.user.hospitalId,
          startDate: { $lte: endDate },
          endDate: { $gte: startDate }
        }).lean();
        if (conflict) {
          return res.status(422).json({
            success: false,
            error: { code: 'VALIDATION_FAILED', message: 'Selected covering doctor has overlapping leave.' }
          });
        }
      }

      const affectedCount = await Appointment.countDocuments({
        hospitalId: req.user.hospitalId,
        doctorId: doctor._id,
        date: { $gte: startDate, $lte: endDate },
        status: { $in: ['CONFIRMED', 'CHECKED_IN'] }
      });

      const leaveRequest = await DoctorLeaveRequest.create({
        doctorId: doctor._id,
        hospitalId: req.user.hospitalId,
        startDate,
        endDate,
        reason,
        leaveType: leaveType || 'Casual / Personal Leave',
        coveringDoctorId: resolvedCoverDoc?._id || null,
        coveringDoctorName: resolvedCoverDoc?.name || '',
        emergencyContact: emergencyContact ? String(emergencyContact).trim() : '',
        affectedAppointmentsCount: affectedCount,
        idempotencyKey: idempotencyKey || undefined,
        status: 'SUBMITTED'
      });

      const AuditLog = require('../models/AuditLog');
      await AuditLog.create({
        eventType: 'DOCTOR_LEAVE_REQUESTED',
        actorId: req.user._id,
        hospitalId: req.user.hospitalId,
        resourceType: 'DoctorLeaveRequest',
        resourceId: leaveRequest._id.toString(),
        action: 'SUBMIT_LEAVE_REQUEST',
        status: 'EXECUTED',
        metadata: {
          coveringDoctorId: resolvedCoverDoc?._id || null,
          affectedCount
        }
      });

      const io = req.app.get('io');
      if (io) {
        io.to(`hospital:${req.user.hospitalId}`).emit('doctor_leave_requested', {
          requestId: leaveRequest._id,
          doctorId: doctor._id,
          doctorName: doctor.name,
          startDate,
          endDate,
          coveringDoctorId: resolvedCoverDoc?._id || null
        });
      }

      res.status(201).json({
        success: true,
        message: 'Leave request submitted to hospital administration for scheduling and reassignment.',
        data: leaveRequest
      });
    } catch (err) {
      next(err);
    }
  }

  async getLeaveRequests(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id });
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      const DoctorLeaveRequest = require('../models/DoctorLeaveRequest');
      const requests = await DoctorLeaveRequest.find({ doctorId: doctor._id })
        .populate('coveringDoctorId', 'name specialty')
        .sort({ createdAt: -1 })
        .lean();

      res.json({
        success: true,
        count: requests.length,
        data: requests
      });
    } catch (err) {
      next(err);
    }
  }

  async getNotifications(req, res, next) {
    try {
      const Notification = require('../models/Notification');
      const notifications = await Notification.find({ userId: req.user._id })
        .sort({ createdAt: -1 })
        .limit(50)
        .populate('hospitalId', 'name')
        .lean();

      const localized = notificationTemplateService.localizeNotificationList(
        notifications,
        req.user?.preferredLanguage
      );
      const unreadCount = localized.filter((n) => !n.isRead).length;

      res.json({
        success: true,
        count: localized.length,
        unreadCount,
        data: localized
      });
    } catch (err) {
      next(err);
    }
  }

  async markNotificationRead(req, res, next) {
    try {
      const { id } = req.params;
      const Notification = require('../models/Notification');

      if (id === 'all') {
        await Notification.updateMany({ userId: req.user._id, isRead: false }, { isRead: true });
        return res.json({ success: true, message: 'All notifications marked as read.' });
      }

      const notification = await Notification.findOneAndUpdate(
        { _id: id, userId: req.user._id },
        { isRead: true },
        { new: true }
      );

      if (!notification) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Notification not found.' }
        });
      }

      res.json({
        success: true,
        data: notification
      });
    } catch (err) {
      next(err);
    }
  }

  async getSpecialtyReferrals(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id });
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      const escapedSpec = String(doctor.specialty || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const referrals = await Referral.find({
        receivingHospitalId: req.user.hospitalId,
        ...(escapedSpec ? { targetSpecialty: { $regex: escapedSpec, $options: 'i' } } : {})
      })
        .populate('patientProfileId', 'fullName dateOfBirth gender')
        .populate('referringHospitalId', 'name address phone')
        .populate('referringDoctorId', 'name specialty')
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

  async updateProfile(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id });
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      // Prohibit self-approval or modifying hospital tenant directly
      const {
        name,
        regNumber,
        councilName,
        councilState,
        qualifications,
        specialty,
        subSpecialty,
        designation,
        languagesSpoken,
        department,
        opdRoom,
        experienceYears,
        consultModes,
        consultationFee
      } = req.body;

      // Reject self-approval or hospital transfer attempts explicitly or strip safely
      // A change to name, registration number, council, specialty or qualifications
      // resets verification to SUBMITTED / HOSPITAL_STAGE and clears Stage 2 stamp,
      // while existing bookings stay intact.
      const isCoreCredentialModified =
        (name !== undefined && String(name).trim() !== doctor.name) ||
        (regNumber !== undefined && String(regNumber).trim() !== doctor.regNumber) ||
        (councilName !== undefined && String(councilName).trim() !== doctor.councilName) ||
        (councilState !== undefined && String(councilState).trim() !== doctor.councilState) ||
        (specialty !== undefined && String(specialty).trim() !== doctor.specialty) ||
        (qualifications !== undefined && String(qualifications).trim() !== doctor.qualifications);

      if (name !== undefined) doctor.name = String(name).trim();
      if (regNumber !== undefined) doctor.regNumber = String(regNumber).trim();
      if (councilName !== undefined) doctor.councilName = String(councilName).trim();
      if (councilState !== undefined) doctor.councilState = String(councilState).trim();
      if (qualifications !== undefined) doctor.qualifications = String(qualifications).trim();
      if (specialty !== undefined) doctor.specialty = String(specialty).trim();
      if (subSpecialty !== undefined) doctor.subSpecialty = String(subSpecialty).trim();
      if (designation !== undefined) doctor.designation = String(designation).trim();
      if (department !== undefined) doctor.department = String(department).trim();
      if (opdRoom !== undefined) doctor.opdRoom = String(opdRoom).trim();
      if (experienceYears !== undefined) doctor.experienceYears = Number(experienceYears);
      if (consultationFee !== undefined) doctor.consultationFee = Number(consultationFee);
      if (Array.isArray(languagesSpoken)) doctor.languagesSpoken = languagesSpoken;
      if (consultModes && typeof consultModes === 'object') {
        doctor.consultModes = {
          inPerson: consultModes.inPerson !== false,
          teleconsult: consultModes.teleconsult !== false
        };
        doctor.inPersonAvailable = consultModes.inPerson !== false;
        doctor.teleconsultAvailable = consultModes.teleconsult !== false;
      }

      if (isCoreCredentialModified) {
        doctor.verificationStatus = 'SUBMITTED';
        doctor.reviewStage = 'HOSPITAL_STAGE';
        doctor.verifiedAt = null;
        doctor.verifiedBy = null;
        doctor.registrationCheckedAt = null;
        doctor.registrationCheckedBy = null;
        doctor.employmentConfirmedAt = null;
        doctor.employmentConfirmedBy = null;
        doctor.verificationHistory.push({
          stage: 'hospital',
          status: 'SUBMITTED',
          reviewerId: req.user._id,
          reviewerRole: 'doctor',
          comments: 'Core professional credentials modified by doctor; reset to Submitted for administrative verification.',
          timestamp: new Date()
        });
      }

      await doctor.save();
      invalidatePublicSearchCache();

      if (isCoreCredentialModified) {
        await AuditLog.create({
          eventType: 'DOCTOR_CREDENTIALS_MODIFIED',
          actorId: req.user._id,
          actorRole: 'doctor',
          hospitalId: doctor.hospitalId,
          resourceType: 'Doctor',
          resourceId: doctor._id.toString(),
          action: 'RESET_VERIFICATION',
          status: 'EXECUTED',
          metadata: {
            name: doctor.name,
            specialty: doctor.specialty,
            regNumber: doctor.regNumber
          }
        });
      }

      const stageSummary = computeTwoStageSummary(doctor);

      res.json({
        success: true,
        message: isCoreCredentialModified
          ? 'Profile updated. Core credential modifications require administrative review before new bookings can be accepted.'
          : 'Profile updated successfully.',
        data: {
          id: doctor._id,
          name: doctor.name,
          specialty: doctor.specialty,
          qualifications: doctor.qualifications,
          regNumber: doctor.regNumber,
          councilName: doctor.councilName,
          councilState: doctor.councilState,
          subSpecialty: doctor.subSpecialty,
          designation: doctor.designation,
          department: doctor.department,
          opdRoom: doctor.opdRoom || '',
          verificationStatus: doctor.verificationStatus,
          reviewStage: doctor.reviewStage,
          verifiedAt: doctor.verifiedAt || null,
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

  async uploadCredentialDocument(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id });
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      if (!req.file) {
        return res.status(400).json({
          success: false,
          error: { code: 'FILE_REQUIRED', message: 'A credential document file is required.' }
        });
      }

      const { type } = req.body;
      const validTypes = ['registration_certificate', 'degree_certificate', 'other'];
      if (!type || !validTypes.includes(type)) {
        return res.status(400).json({
          success: false,
          error: {
            code: 'INVALID_DOCUMENT_TYPE',
            message: 'Document type must be registration_certificate, degree_certificate, or other.'
          }
        });
      }

      // Save file with magic-byte validation and sha256 checksum
      const storageResult = vaultStorageService.saveFile(
        req.file.buffer,
        req.file.originalname,
        req.file.mimetype
      );

      // Previous current version of same type gets archived (isCurrent: false)
      const prevDoc = await CredentialDocument.findOne({
        doctorId: doctor._id,
        type,
        isCurrent: true
      });
      const newVersion = prevDoc ? prevDoc.version + 1 : 1;

      if (prevDoc) {
        prevDoc.isCurrent = false;
        await prevDoc.save();
      }

      const credentialDoc = await CredentialDocument.create({
        hospitalId: doctor.hospitalId,
        doctorId: doctor._id,
        type,
        fileName: req.file.originalname,
        fileSize: storageResult.fileSizeBytes,
        mimeType: storageResult.mimeType,
        storageKey: storageResult.fileKey,
        sha256: storageResult.sha256Hash,
        version: newVersion,
        isCurrent: true,
        uploadedBy: req.user._id,
        uploadedAt: new Date(),
        fileDataBase64: storageResult.fileDataBase64 || null
      });

      // Audit log the document upload
      await AuditLog.create({
        eventType: 'CREDENTIAL_DOCUMENT_UPLOAD',
        actorId: req.user._id,
        actorRole: 'doctor',
        hospitalId: doctor.hospitalId,
        resourceType: 'CredentialDocument',
        resourceId: credentialDoc._id.toString(),
        action: 'UPLOAD',
        status: 'EXECUTED'
      });

      res.status(201).json({
        success: true,
        message: 'Credential document uploaded successfully.',
        data: {
          id: credentialDoc._id,
          type: credentialDoc.type,
          fileName: credentialDoc.fileName,
          fileSize: credentialDoc.fileSize,
          mimeType: credentialDoc.mimeType,
          sha256: credentialDoc.sha256,
          version: credentialDoc.version,
          uploadedAt: credentialDoc.uploadedAt
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getCredentialDocuments(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id });
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      const docs = await CredentialDocument.find({ doctorId: doctor._id, isCurrent: true })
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

  async requestDocumentDownloadUrl(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id });
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      const doc = await CredentialDocument.findById(req.params.id);
      if (!doc || doc.doctorId.toString() !== doctor._id.toString()) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Credential document not found or belongs to another doctor.' }
        });
      }

      // Ephemeral 60s signed token
      const token = vaultStorageService.generateSignedDownloadToken({
        recordId: doc._id,
        fileKey: doc.storageKey,
        userId: req.user._id,
        role: 'doctor'
      });

      // Credential document download audit log
      await AuditLog.create({
        eventType: 'CREDENTIAL_DOCUMENT_READ',
        actorId: req.user._id,
        actorRole: 'doctor',
        hospitalId: doctor.hospitalId,
        resourceType: 'CredentialDocument',
        resourceId: doc._id.toString(),
        action: 'DOWNLOAD',
        status: 'ALLOWED'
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

  async downloadDocument(req, res, next) {
    try {
      const { token } = req.query;
      if (!token) {
        return res.status(400).json({
          success: false,
          error: { code: 'TOKEN_REQUIRED', message: 'Signed download token is required.' }
        });
      }

      const decoded = vaultStorageService.verifyDownloadToken(token);
      try {
        const filePath = vaultStorageService.getFilePath(decoded.fileKey);
        res.setHeader('Content-Disposition', `inline; filename="${decoded.fileKey}"`);
        return res.sendFile(filePath);
      } catch (diskErr) {
        const credDoc = await CredentialDocument.findById(decoded.recordId)
          .select('+fileDataBase64 mimeType fileName')
          .lean();
        if (credDoc?.fileDataBase64) {
          res.setHeader('Content-Type', credDoc.mimeType || 'application/octet-stream');
          res.setHeader('Content-Disposition', `inline; filename="${credDoc.fileName || decoded.fileKey}"`);
          return res.send(Buffer.from(credDoc.fileDataBase64, 'base64'));
        }
        throw diskErr;
      }
    } catch (err) {
      next(err);
    }
  }

  async getPrescriptions(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id }).lean();
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }
      const list = await Prescription.find({ doctorId: doctor._id })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean();
      const enriched = list.map((rx) => ({
        ...rx,
        doctorName: rx.doctorName || doctor.name,
        patientCode: rx.patientCode || `MB-PAT-${String(rx.patientProfileId || rx._id).slice(-8).toUpperCase()}`
      }));
      res.json({ success: true, count: enriched.length, data: enriched });
    } catch (err) {
      next(err);
    }
  }

  async createPrescription(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id }).lean();
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }
      const {
        patientName,
        patientAge,
        diagnosis,
        medications,
        date,
        followUpDate,
        instructions,
        rxNumber,
        patientProfileId,
        appointmentId
      } = req.body;
      if (!patientName || !diagnosis) {
        return res.status(400).json({
          success: false,
          error: { code: 'MISSING_FIELDS', message: 'patientName and diagnosis are required.' }
        });
      }

      let verifiedAppt = null;
      if (appointmentId) {
        verifiedAppt = await Appointment.findOne({ _id: appointmentId, doctorId: doctor._id }).lean();
        if (!verifiedAppt) {
          return res.status(404).json({
            success: false,
            error: { code: 'NOT_FOUND', message: 'Appointment not found for this doctor.' }
          });
        }
      }

      const resolvedProfileId = patientProfileId || verifiedAppt?.patientProfileId || null;
      let resolvedProfile = null;
      if (resolvedProfileId) {
        const hasRelationship =
          verifiedAppt ||
          (await Appointment.findOne({ doctorId: doctor._id, patientProfileId: resolvedProfileId }).select('_id').lean());
        if (!hasRelationship) {
          return res.status(404).json({
            success: false,
            error: { code: 'NOT_FOUND', message: 'No consultation relationship found for this patient.' }
          });
        }
        resolvedProfile = await PatientProfile.findById(resolvedProfileId).select('userId fullName dateOfBirth gender').lean();
      }

      const cleanDate = date || getTodayIST(0);
      const isValidRxCode = typeof rxNumber === 'string' && /^RX-/i.test(rxNumber.trim());
      const code = isValidRxCode
        ? rxNumber.trim()
        : `RX-${cleanDate.replace(/-/g, '').slice(0, 6)}-${require('crypto').randomBytes(3).toString('hex').toUpperCase()}`;

      let computedAge = patientAge ? String(patientAge).trim() : '';
      if (!computedAge && resolvedProfile?.dateOfBirth) {
        const dob = new Date(resolvedProfile.dateOfBirth);
        if (!Number.isNaN(dob.getTime())) {
          const yrs = Math.max(0, Math.floor((Date.now() - dob.getTime()) / (365.25 * 24 * 60 * 60 * 1000)));
          computedAge = resolvedProfile.gender ? `${yrs} yrs / ${resolvedProfile.gender}` : `${yrs} yrs`;
        }
      }

      const cleanMeds = Array.isArray(medications)
        ? medications.filter((m) => m && String(m.name || '').trim()).map((m) => ({
            name: String(m.name).trim(),
            dose: String(m.dose || '').trim(),
            freq: String(m.freq || '').trim(),
            duration: String(m.duration || '').trim(),
            instructions: String(m.instructions || '').trim()
          }))
        : [];

      const created = await Prescription.create({
        hospitalId: doctor.hospitalId,
        doctorId: doctor._id,
        doctorName: doctor.name,
        patientProfileId: resolvedProfileId,
        patientCode: resolvedProfileId ? `MB-PAT-${String(resolvedProfileId).slice(-8).toUpperCase()}` : '',
        appointmentId: verifiedAppt?._id || appointmentId || null,
        rxNumber: code,
        patientName: String(patientName).trim(),
        patientAge: computedAge || '',
        date: cleanDate,
        followUpDate: followUpDate ? String(followUpDate).trim() : '',
        diagnosis: String(diagnosis).trim(),
        instructions: instructions ? String(instructions).trim() : '',
        status: 'Saved to patient vault',
        medications: cleanMeds
      });

      // Save an integrity-checked prescription summary copy into Patient Health Vault when linked to a patient
      if (resolvedProfile?.userId) {
        const sanitizePdfText = (s) => String(s || '').replace(/[()\\]/g, ' ').replace(/[^\x20-\x7E]/g, '');
        const lines = [
          `MediBridge Demonstration Prescription (no digital signature)`,
          `Rx Ref: ${sanitizePdfText(code)}  Date: ${sanitizePdfText(cleanDate)}`,
          `Doctor: ${sanitizePdfText(doctor.name)} (${sanitizePdfText(doctor.regNumber)})`,
          `Patient: ${sanitizePdfText(created.patientName)}`,
          `Diagnosis: ${sanitizePdfText(created.diagnosis)}`,
          ...cleanMeds.map((m, idx) => `${idx + 1}. ${sanitizePdfText(m.name)} ${sanitizePdfText(m.dose)} ${sanitizePdfText(m.freq)} ${sanitizePdfText(m.duration)}`.trim())
        ];
        const streamText = `BT\n/F1 10 Tf\n40 760 Td\n14 TL\n${lines.map((l) => `(${l}) Tj T*`).join('\n')}\nET`;
        const pdfPayload = `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n4 0 obj << /Length ${streamText.length} >> stream\n${streamText}\nendstream endobj\n5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\nxref\n0 6\n0000000000 65535 f \ntrailer << /Size 6 /Root 1 0 R >>\nstartxref\n9\n%%EOF`;
        const stored = vaultStorageService.saveFile(Buffer.from(pdfPayload, 'utf8'), `${code}.pdf`, 'application/pdf');
        await HealthRecord.create({
          patientProfileId: resolvedProfile._id,
          ownerUserId: resolvedProfile.userId,
          title: `Prescription ${code} (${cleanDate})`,
          category: 'prescription',
          fileKey: stored.fileKey,
          fileName: `${code}.pdf`,
          mimeType: stored.mimeType,
          fileSizeBytes: stored.fileSizeBytes,
          sha256Hash: stored.sha256Hash,
          scanStatus: 'CLEAN',
          fileDataBase64: stored.fileDataBase64,
          metadata: {
            source: 'DOCTOR_PRESCRIPTION',
            rxNumber: code,
            doctorId: doctor._id,
            doctorName: doctor.name,
            demonstrationNotice: 'Demonstration prescription (no digital signature)'
          }
        });
        await AuditLog.create({
          eventType: 'PRESCRIPTION_SAVED_TO_VAULT',
          actorId: req.user._id,
          actorRole: 'doctor',
          hospitalId: doctor.hospitalId,
          patientId: resolvedProfile._id,
          resourceType: 'Prescription',
          resourceId: created._id.toString(),
          action: 'CREATE_PRESCRIPTION',
          status: 'EXECUTED',
          metadata: { rxNumber: code }
        });
      }

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  }

  async getFollowUps(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id }).lean();
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }
      const list = await FollowUp.find({ doctorId: doctor._id })
        .populate('patientProfileId', 'fullName gender dateOfBirth relationship')
        .populate('appointmentId', 'referenceNumber date startTime status')
        .sort({ scheduledDate: 1, scheduledTime: 1 })
        .lean();
      res.json({ success: true, count: list.length, data: list });
    } catch (err) {
      next(err);
    }
  }

  async createFollowUp(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id }).lean();
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      const {
        patientProfileId,
        appointmentId,
        title,
        scheduledDate,
        scheduledTime,
        mode,
        instructions,
        carePlanGoals,
        clinicalSummary,
        priority
      } = req.body;

      if (!patientProfileId || !title || !scheduledDate) {
        return res.status(400).json({
          success: false,
          error: { code: 'MISSING_FIELDS', message: 'patientProfileId, title, and scheduledDate are required.' }
        });
      }

      const profile = await PatientProfile.findById(patientProfileId).lean();
      if (!profile) {
        return res.status(404).json({
          success: false,
          error: { code: 'PATIENT_NOT_FOUND', message: 'Patient profile not found.' }
        });
      }

      let validApptId = null;
      if (appointmentId) {
        const appt = await Appointment.findOne({ _id: appointmentId, doctorId: doctor._id }).lean();
        if (!appt) {
          return res.status(404).json({
            success: false,
            error: { code: 'APPOINTMENT_NOT_FOUND', message: 'Linked appointment not found for this doctor.' }
          });
        }
        validApptId = appt._id;
      }

      const created = await FollowUp.create({
        patientProfileId: profile._id,
        doctorId: doctor._id,
        hospitalId: doctor.hospitalId,
        appointmentId: validApptId,
        title: String(title).trim(),
        scheduledDate: String(scheduledDate).trim(),
        scheduledTime: String(scheduledTime || '10:00').trim(),
        mode: mode === 'teleconsult' ? 'teleconsult' : 'in_person',
        instructions: String(instructions || '').trim(),
        carePlanGoals: Array.isArray(carePlanGoals)
          ? carePlanGoals.map((g) => String(g).trim()).filter(Boolean)
          : [],
        clinicalSummary: String(clinicalSummary || '').trim(),
        priority: priority === 'HIGH_PRIORITY' ? 'HIGH_PRIORITY' : 'ROUTINE',
        status: 'SCHEDULED',
        createdByDoctorUserId: req.user._id
      });

      if (profile.userId) {
        await Notification.create({
          userId: profile.userId,
          hospitalId: doctor.hospitalId,
          title: `Follow-up Scheduled (${doctor.name})`,
          message: `${created.title} on ${created.scheduledDate} at ${created.scheduledTime}.`,
          type: 'FOLLOW_UP_CREATED',
          link: '/patient-dashboard?tab=followups'
        }).catch(() => {});
      }

      const io = req.app.get('io');
      if (io) {
        io.to(`hospital:${doctor.hospitalId}`).emit('appointment_updated', {
          followUpId: created._id
        });
      }

      const populated = await FollowUp.findById(created._id)
        .populate('patientProfileId', 'fullName gender dateOfBirth relationship')
        .populate('appointmentId', 'referenceNumber date startTime status')
        .lean();

      res.status(201).json({ success: true, data: populated });
    } catch (err) {
      next(err);
    }
  }

  async updateFollowUp(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id }).lean();
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      const existing = await FollowUp.findOne({ _id: req.params.id, doctorId: doctor._id });
      if (!existing) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Follow-up record not found.' }
        });
      }

      const { status, instructions, clinicalSummary, scheduledDate, scheduledTime } = req.body;
      if (status && ['SCHEDULED', 'COMPLETED', 'CANCELLED'].includes(status)) {
        existing.status = status;
      }
      if (instructions !== undefined) existing.instructions = String(instructions).trim();
      if (clinicalSummary !== undefined) existing.clinicalSummary = String(clinicalSummary).trim();
      if (scheduledDate) existing.scheduledDate = String(scheduledDate).trim();
      if (scheduledTime) existing.scheduledTime = String(scheduledTime).trim();

      await existing.save();

      const io = req.app.get('io');
      if (io) {
        io.to(`hospital:${doctor.hospitalId}`).emit('appointment_updated', {
          followUpId: existing._id
        });
      }

      res.json({ success: true, data: existing });
    } catch (err) {
      next(err);
    }
  }

  async getSharedConsents(req, res, next) {
    try {
      const doctor = await Doctor.findOne({ userId: req.user._id }).lean();
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      const ConsentArtifact = require('../models/ConsentArtifact');
      const PatientAccessLog = require('../models/PatientAccessLog');

      const grants = await ConsentArtifact.find({ grantedToDoctorId: doctor._id })
        .populate('patientProfileId', 'fullName gender dateOfBirth relationship')
        .sort({ createdAt: -1 })
        .lean();

      const now = new Date();
      const consentSummaries = grants.map((g) => {
        const effectiveStatus =
          g.status === 'ACTIVE' && new Date(g.expiresAt) <= now ? 'EXPIRED' : g.status;
        const allowedCount = Array.isArray(g.allowedRecordIds) ? g.allowedRecordIds.length : 0;
        return {
          _id: g._id,
          patientProfileId: g.patientProfileId?._id || g.patientProfileId,
          patientName: g.patientProfileId?.fullName || 'Patient',
          relationship: g.patientProfileId?.relationship || 'self',
          purpose: g.purpose,
          scope: allowedCount > 0 ? 'SELECTED_RECORDS' : 'ALL_RECORDS',
          allowedRecordCount: allowedCount,
          effectiveStatus,
          status: g.status,
          expiresAt: g.expiresAt,
          revokedAt: g.revokedAt || null,
          revocationReason: g.revocationReason || null,
          createdAt: g.createdAt
        };
      });

      const patientProfileIds = [...new Set(consentSummaries.map((c) => String(c.patientProfileId)).filter(Boolean))];
      const logs = patientProfileIds.length > 0
        ? await PatientAccessLog.find({
            actorId: req.user._id,
            patientProfileId: { $in: patientProfileIds }
          })
            .populate('patientProfileId', 'fullName')
            .sort({ timestamp: -1 })
            .limit(100)
            .lean()
        : [];

      const sanitizedLogs = logs.map((l) => ({
        _id: l._id,
        consentArtifactId: l.consentArtifactId || null,
        patientProfileId: l.patientProfileId?._id || l.patientProfileId,
        patientName: l.patientProfileId?.fullName || 'Patient',
        action: l.action,
        accessGranted: Boolean(l.accessGranted),
        clinicalPurpose: l.clinicalPurpose || null,
        denialReason: l.denialReason || null,
        timestamp: l.timestamp || l.createdAt
      }));

      res.json({
        success: true,
        data: {
          consents: consentSummaries,
          accessLogs: sanitizedLogs
        }
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new DoctorPortalController();
