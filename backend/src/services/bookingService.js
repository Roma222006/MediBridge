const mongoose = require('mongoose');
const Slot = require('../models/Slot');
const Appointment = require('../models/Appointment');
const PatientProfile = require('../models/PatientProfile');
const Service = require('../models/Service');
const Doctor = require('../models/Doctor');
const Hospital = require('../models/Hospital');
const FollowUp = require('../models/FollowUp');
const ConsultationNote = require('../models/ConsultationNote');
const OutboxEvent = require('../models/OutboxEvent');
const AuditLog = require('../models/AuditLog');
const User = require('../models/User');
const DoctorLeave = require('../models/DoctorLeave');
const Notification = require('../models/Notification');
const notificationTemplateService = require('./notificationTemplateService');
const config = require('../config');
const { getBookingCutoffMinutes } = require('../utils/operationalSettings');
const { invalidatePublicSearchCache } = require('../utils/publicCache');
const {
  addDaysToDateStr,
  intervalsOverlap,
  datedIntervalsOverlap,
  isSlotBookable,
  validateSlotAgainstDoctorSchedule
} = require('../utils/dateTime');

function generateReferenceNumber(dateStr) {
  const cleanDate = (dateStr || new Date().toISOString().split('T')[0]).replace(/-/g, '');
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let randomCode = '';
  for (let i = 0; i < 4; i++) {
    randomCode += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `MB-${cleanDate}-${randomCode}`;
}

class BookingService {
  async _findScheduleConflicts({ patientProfileId, doctorId, slot, excludeAppointmentId = null, excludeSlotId = null }) {
    const adjacentDates = [
      addDaysToDateStr(slot.date, -1),
      slot.date,
      addDaysToDateStr(slot.date, 1)
    ];
    const activeStatuses = ['RESERVED', 'CONFIRMED', 'CHECKED_IN', 'IN_CONSULTATION'];
    const baseFilter = {
      date: { $in: adjacentDates },
      status: { $in: activeStatuses }
    };
    if (excludeAppointmentId) {
      baseFilter._id = { $ne: excludeAppointmentId };
    }

    const existingAppointments = await Appointment.find({
      ...baseFilter,
      patientProfileId
    }).lean();

    for (const appt of existingAppointments) {
      if (excludeSlotId && appt.slotId && appt.slotId.toString() === excludeSlotId.toString()) continue;
      if (datedIntervalsOverlap(slot.date, slot.startTime, slot.endTime, appt.date, appt.startTime, appt.endTime)) {
        return { type: 'PATIENT_SCHEDULE_CONFLICT', appt };
      }
    }

    if (doctorId) {
      const doctorAppointments = await Appointment.find({
        ...baseFilter,
        doctorId
      }).lean();

      for (const docAppt of doctorAppointments) {
        if (excludeSlotId && docAppt.slotId && docAppt.slotId.toString() === excludeSlotId.toString()) continue;
        if (datedIntervalsOverlap(slot.date, slot.startTime, slot.endTime, docAppt.date, docAppt.startTime, docAppt.endTime)) {
          return { type: 'DOCTOR_SCHEDULE_CONFLICT', appt: docAppt };
        }
      }
    }

    return null;
  }

  async holdSlot({ slotId, patientProfileId, userId }) {
    // Verify patient profile belongs to logged-in user
    const profile = await PatientProfile.findOne({ _id: patientProfileId, userId });
    if (!profile) {
      const err = new Error('Patient profile not found or does not belong to your account.');
      err.code = 'PROFILE_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    const candidateSlot = await Slot.findById(slotId);
    if (!candidateSlot) {
      const err = new Error('Slot not found.');
      err.code = 'SLOT_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    const slotHospital = await Hospital.findById(candidateSlot.hospitalId)
      .select('approvalStatus accountStatus name')
      .lean();
    if (!slotHospital || slotHospital.approvalStatus !== 'APPROVED' || slotHospital.accountStatus !== 'ACTIVE') {
      const err = new Error('This hospital is currently suspended or not active for bookings.');
      err.code = 'HOSPITAL_SUSPENDED_OR_INACTIVE';
      err.statusCode = 403;
      throw err;
    }

    const cutoffMinutes = await getBookingCutoffMinutes();
    if (!isSlotBookable(candidateSlot.date, candidateSlot.startTime, cutoffMinutes)) {
      const err = new Error(
        `This slot cannot be booked because it is in the past or within the ${cutoffMinutes}-minute booking cutoff.`
      );
      err.code = 'SLOT_IN_PAST';
      err.statusCode = 400;
      throw err;
    }

    if (candidateSlot.doctorId) {
      const doctor = await Doctor.findById(candidateSlot.doctorId);
      if (doctor) {
        const isVerified =
          doctor.verificationStatus === 'VERIFIED' || doctor.verificationStatus === 'DEMO_NOT_VERIFIED';
        if (!isVerified) {
          const err = new Error('Doctor must be verified to accept appointments.');
          err.code = 'DOCTOR_NOT_VERIFIED';
          err.statusCode = 403;
          throw err;
        }
        const scheduleCheck = validateSlotAgainstDoctorSchedule({ doctor, slot: candidateSlot });
        if (!scheduleCheck.valid) {
          const err = new Error(scheduleCheck.message);
          err.code = scheduleCheck.code;
          err.statusCode = scheduleCheck.statusCode || 400;
          throw err;
        }
      }
    }

    // Atomic conditional slot reservation
    const slot = await Slot.findOneAndUpdate(
      {
        _id: slotId,
        $or: [
          { status: 'AVAILABLE' },
          { status: 'HOLD', holdExpiresAt: { $lt: new Date() } }
        ]
      },
      {
        $set: {
          status: 'HOLD',
          holdExpiresAt: new Date(Date.now() + 10 * 60 * 1000), // 10 minute hold
          heldByPatientId: patientProfileId
        },
        $inc: { version: 1 }
      },
      { new: true }
    );

    if (!slot) {
      const err = new Error('The selected slot is currently reserved or taken by another patient.');
      err.code = 'SLOT_TAKEN';
      err.statusCode = 409;
      throw err;
    }

    await AuditLog.create({
      eventType: 'SLOT_HELD',
      actorId: userId,
      actorRole: 'patient',
      hospitalId: slot.hospitalId,
      patientId: profile._id,
      resourceType: 'Slot',
      resourceId: slot._id.toString(),
      action: 'HOLD',
      status: 'ALLOWED'
    });

    return {
      slotId: slot._id,
      holdExpiresAt: slot.holdExpiresAt,
      expiresInSeconds: 600
    };
  }

  async confirmBooking({
    slotId,
    patientProfileId,
    schemeApplied = 'none',
    isFollowUp = false,
    parentAppointmentId = null,
    followUpNotes = '',
    consultationMode = null,
    userId,
    io
  }) {
    const profile = await PatientProfile.findOne({ _id: patientProfileId, userId });
    if (!profile) {
      const err = new Error('Patient profile not found or does not belong to your account.');
      err.code = 'PROFILE_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    let validParentAppointment = null;
    if (parentAppointmentId) {
      if (!mongoose.Types.ObjectId.isValid(parentAppointmentId)) {
        const err = new Error('Referenced parent appointment not found.');
        err.code = 'APPOINTMENT_NOT_FOUND';
        err.statusCode = 404;
        throw err;
      }
      const parentAppt = await Appointment.findById(parentAppointmentId);
      const ownedProfiles = await PatientProfile.find({ userId }).distinct('_id');
      if (
        !parentAppt ||
        !ownedProfiles.some((pid) => pid.toString() === parentAppt.patientProfileId?.toString())
      ) {
        const err = new Error('Referenced parent appointment not found.');
        err.code = 'APPOINTMENT_NOT_FOUND';
        err.statusCode = 404;
        throw err;
      }
      validParentAppointment = parentAppt;
    }

    // Pre-check slot existence & reservation state cleanly before claiming
    const existingSlot = await Slot.findById(slotId);
    if (!existingSlot) {
      const err = new Error('Slot not found.');
      err.code = 'SLOT_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    const slotHospital = await Hospital.findById(existingSlot.hospitalId)
      .select('approvalStatus accountStatus name')
      .lean();
    if (!slotHospital || slotHospital.approvalStatus !== 'APPROVED' || slotHospital.accountStatus !== 'ACTIVE') {
      const err = new Error('This hospital is currently suspended or not active for bookings.');
      err.code = 'HOSPITAL_SUSPENDED_OR_INACTIVE';
      err.statusCode = 403;
      throw err;
    }

    const isValidHoldForPatient =
      existingSlot.status === 'HOLD' &&
      existingSlot.heldByPatientId &&
      existingSlot.heldByPatientId.toString() === patientProfileId.toString() &&
      existingSlot.holdExpiresAt &&
      existingSlot.holdExpiresAt > new Date();

    const isDirectlyAvailable =
      existingSlot.status === 'AVAILABLE' ||
      (existingSlot.status === 'HOLD' && existingSlot.holdExpiresAt && existingSlot.holdExpiresAt < new Date());

    if (!isValidHoldForPatient && !isDirectlyAvailable) {
      const err = new Error('Slot reservation has expired or is no longer available.');
      err.code = 'SLOT_RESERVATION_EXPIRED';
      err.statusCode = 409;
      throw err;
    }

    const cutoffMinutes = await getBookingCutoffMinutes();
    if (!isSlotBookable(existingSlot.date, existingSlot.startTime, cutoffMinutes)) {
      if (isValidHoldForPatient) {
        await Slot.findByIdAndUpdate(slotId, {
          $set: { status: 'AVAILABLE', heldByPatientId: null, holdExpiresAt: null }
        });
      }
      const err = new Error(
        `This slot cannot be booked because it is in the past or within the ${cutoffMinutes}-minute booking cutoff.`
      );
      err.code = 'SLOT_IN_PAST';
      err.statusCode = 400;
      throw err;
    }

    if (existingSlot.type === 'consultation_tele' || consultationMode === 'teleconsult') {
      const hospDoc = await Hospital.findById(existingSlot.hospitalId).select('workspaceData').lean();
      if (hospDoc?.workspaceData?.settings?.enableTelemedicine === false) {
        const err = new Error('Teleconsultation is currently disabled for this hospital.');
        err.code = 'TELEMEDICINE_DISABLED';
        err.statusCode = 422;
        throw err;
      }
    }

    // Check for patient & doctor schedule overlap (across adjacent dates for midnight-crossing support)
    const conflict = await this._findScheduleConflicts({
      patientProfileId,
      doctorId: existingSlot.doctorId,
      slot: existingSlot,
      excludeSlotId: slotId
    });
    if (conflict) {
      if (isValidHoldForPatient) {
        await Slot.findByIdAndUpdate(slotId, {
          $set: { status: 'AVAILABLE', heldByPatientId: null, holdExpiresAt: null }
        });
      }
      const msg =
        conflict.type === 'DOCTOR_SCHEDULE_CONFLICT'
          ? `Doctor schedule conflict: Attending specialist already has an active appointment (${conflict.appt.referenceNumber}) between ${conflict.appt.startTime} and ${conflict.appt.endTime} on ${conflict.appt.date}.`
          : `Schedule conflict: Patient already has a confirmed appointment (${conflict.appt.referenceNumber}) between ${conflict.appt.startTime} and ${conflict.appt.endTime} on ${conflict.appt.date}.`;
      const err = new Error(msg);
      err.code = conflict.type;
      err.statusCode = 409;
      throw err;
    }

    // Determine consultation fee and verify doctor eligibility + active leave status
    let fee = 0;
    let doctorRecord = null;
    if (existingSlot.serviceId) {
      const service = await Service.findById(existingSlot.serviceId);
      if (service) fee = service.price;
    }
    if (existingSlot.doctorId) {
      const doctor = await Doctor.findById(existingSlot.doctorId);
      doctorRecord = doctor;
      if (doctor) {
        const isVerified =
          doctor.verificationStatus === 'VERIFIED' || doctor.verificationStatus === 'DEMO_NOT_VERIFIED';
        if (!isVerified) {
          const err = new Error('Doctor must be verified to receive new bookings.');
          err.code = 'DOCTOR_NOT_VERIFIED';
          err.statusCode = 403;
          throw err;
        }
        const scheduleCheck = validateSlotAgainstDoctorSchedule({
          doctor,
          slot: existingSlot,
          consultationMode
        });
        if (!scheduleCheck.valid) {
          if (isValidHoldForPatient) {
            await Slot.findByIdAndUpdate(slotId, {
              $set: { status: 'AVAILABLE', heldByPatientId: null, holdExpiresAt: null }
            });
          }
          const err = new Error(scheduleCheck.message);
          err.code = scheduleCheck.code;
          err.statusCode = scheduleCheck.statusCode || 400;
          throw err;
        }
        if (fee === 0) fee = doctor.consultationFee;

        const overlappingLeaves = await DoctorLeave.find({
          doctorId: existingSlot.doctorId,
          status: 'ACTIVE',
          startDate: { $lte: existingSlot.date },
          endDate: { $gte: existingSlot.date }
        }).lean();
        const blockedByLeave = overlappingLeaves.some((lv) =>
          intervalsOverlap(
            lv.startTime || '00:00',
            lv.endTime || '23:59',
            existingSlot.startTime,
            existingSlot.endTime
          )
        );
        if (blockedByLeave) {
          const err = new Error('Selected doctor is on approved leave during this slot window.');
          err.code = 'DOCTOR_ON_LEAVE';
          err.statusCode = 409;
          throw err;
        }
      }
    }

    // Atomic slot lock BEFORE creating the appointment (prevents double-booking in concurrent confirm calls)
    const now = new Date();
    const slot = await Slot.findOneAndUpdate(
      {
        _id: slotId,
        $or: [
          { status: 'HOLD', heldByPatientId: patientProfileId, holdExpiresAt: { $gt: now } },
          { status: 'AVAILABLE' },
          { status: 'HOLD', holdExpiresAt: { $lt: now } }
        ]
      },
      {
        $set: {
          status: 'BOOKED',
          heldByPatientId: null,
          holdExpiresAt: null
        },
        $inc: { version: 1 }
      },
      { new: true }
    );

    if (!slot) {
      const err = new Error('Slot reservation has expired or is no longer available.');
      err.code = 'SLOT_TAKEN';
      err.statusCode = 409;
      throw err;
    }

    // Generate unique reference
    let referenceNumber = generateReferenceNumber(slot.date);
    let attempts = 0;
    while (await Appointment.findOne({ referenceNumber })) {
      referenceNumber = generateReferenceNumber(slot.date);
      attempts++;
      if (attempts > 5) break;
    }

    // Create Appointment (rollback slot claim if creation fails)
    const resolvedType =
      slot.type === 'procedure_scan'
        ? 'procedure_scan'
        : consultationMode === 'teleconsult'
          ? 'consultation_tele'
          : consultationMode === 'in_person'
            ? 'consultation_in_person'
            : slot.type;

    if (resolvedType === 'consultation_tele') {
      const hospDoc = await Hospital.findById(slot.hospitalId).select('workspaceData').lean();
      if (hospDoc?.workspaceData?.settings?.enableTelemedicine === false) {
        const err = new Error('Teleconsultation is currently disabled for this hospital.');
        err.code = 'TELEMEDICINE_DISABLED';
        err.statusCode = 422;
        throw err;
      }
    }

    let appointment;
    try {
      appointment = await Appointment.create({
        referenceNumber,
        hospitalId: slot.hospitalId,
        patientProfileId: profile._id,
        doctorId: slot.doctorId || null,
        serviceId: slot.serviceId,
        slotId: slot._id,
        date: slot.date,
        startTime: slot.startTime,
        endTime: slot.endTime,
        type: resolvedType,
        consultationFee: fee,
        schemeApplied,
        isFollowUp: Boolean(isFollowUp || validParentAppointment),
        parentAppointmentId: validParentAppointment?._id || null,
        followUpNotes: String(followUpNotes || '').trim().slice(0, 500),
        status: 'CONFIRMED',
        statusHistory: [
          {
            fromStatus: 'RESERVED',
            toStatus: 'CONFIRMED',
            reason: isFollowUp ? 'Follow-up consultation scheduled by patient' : 'Initial patient booking confirmation',
            changedBy: userId,
            timestamp: new Date()
          }
        ],
        version: 1
      });
    } catch (createErr) {
      await Slot.findByIdAndUpdate(slot._id, {
        $set: { status: 'AVAILABLE', bookedAppointmentId: null, heldByPatientId: null, holdExpiresAt: null },
        $inc: { version: 1 }
      }).catch(() => {});
      throw createErr;
    }

    // Link Appointment ID onto claimed Slot
    await Slot.findByIdAndUpdate(slot._id, {
      $set: { bookedAppointmentId: appointment._id }
    });
    invalidatePublicSearchCache();

    const recipientUser = profile?.userId
      ? await User.findById(profile.userId).select('preferredLanguage').lean()
      : null;
    const recipientLang = notificationTemplateService.normalizeLanguage(recipientUser?.preferredLanguage);
    const renderedChannels = notificationTemplateService.renderMultiChannelNotification(
      'BOOKING_CONFIRMED',
      {
        referenceNumber: appointment.referenceNumber,
        date: slot.date,
        startTime: slot.startTime
      },
      recipientLang
    );

    // Transactional Outbox write
    await OutboxEvent.create({
      eventType: 'BOOKING_CONFIRMED',
      aggregateId: appointment._id.toString(),
      payload: {
        appointmentId: appointment._id,
        referenceNumber: appointment.referenceNumber,
        patientPhone: profile.phone || profile.emergencyContact?.phone,
        patientName: profile.fullName,
        hospitalId: slot.hospitalId,
        date: slot.date,
        startTime: slot.startTime,
        recipientLanguage: recipientLang,
        renderedChannels
      }
    });

    await AuditLog.create({
      eventType: 'APPOINTMENT_CONFIRMED',
      actorId: userId,
      actorRole: 'patient',
      hospitalId: slot.hospitalId,
      patientId: profile._id,
      resourceType: 'Appointment',
      resourceId: appointment._id.toString(),
      action: 'BOOK',
      status: 'ALLOWED',
      metadata: { referenceNumber: appointment.referenceNumber }
    });

    // Broadcast live slot + appointment update to connected clients
    await Promise.all([
      Notification.create({
        userId: profile.userId,
        hospitalId: slot.hospitalId,
        title: `Appointment Confirmed (${appointment.referenceNumber})`,
        message: `${doctorRecord?.name || 'Consultation'} scheduled for ${slot.date} at ${slot.startTime}.`,
        type: 'APPOINTMENT_NEW',
        link: '/patient-dashboard?tab=appointments'
      }).catch(() => {}),
      doctorRecord?.userId
        ? Notification.create({
            userId: doctorRecord.userId,
            hospitalId: slot.hospitalId,
            title: `New Booking (${appointment.referenceNumber})`,
            message: `${profile.fullName} booked ${slot.date} at ${slot.startTime}.`,
            type: 'APPOINTMENT_NEW',
            link: '/doctor-portal?tab=desk'
          }).catch(() => {})
        : Promise.resolve()
    ]);

    if (io) {
      io.to(`hospital:${slot.hospitalId}`).emit('slot_status_changed', {
        slotId: slot._id,
        status: 'BOOKED'
      });
      io.to(`hospital:${slot.hospitalId}`).emit('appointment_updated', {
        appointmentId: appointment._id,
        referenceNumber: appointment.referenceNumber,
        status: 'CONFIRMED'
      });
      io.emit('global_slot_booked', {
        hospitalId: slot.hospitalId,
        slotId: slot._id
      });
    }

    return {
      appointment,
      referenceNumber: appointment.referenceNumber
    };
  }

  async getBookingByReference(referenceNumber, userId, userRole, hospitalId = null) {
    const appointment = await Appointment.findOne({ referenceNumber })
      .populate('hospitalId', 'name address phone emergencyPhone')
      .populate('doctorId', 'name specialty qualifications regNumber consultationFee')
      .populate('serviceId', 'name specialty price category')
      .populate('patientProfileId', 'fullName dateOfBirth gender phone relationship')
      .lean();

    if (!appointment) {
      const err = new Error('Booking not found with this reference number.');
      err.code = 'BOOKING_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    // Role-based ownership check
    if (userRole === 'patient') {
      const profile = await PatientProfile.findOne({
        _id: appointment.patientProfileId._id,
        userId
      });
      if (!profile) {
        const err = new Error('Access denied. You do not own this appointment.');
        err.code = 'UNAUTHORIZED_BOOKING_ACCESS';
        err.statusCode = 404;
        throw err;
      }
    } else if (userRole === 'hospital_admin' || userRole === 'doctor') {
      if (hospitalId && appointment.hospitalId._id.toString() !== hospitalId.toString()) {
        const err = new Error('Access denied. Appointment belongs to another hospital.');
        err.code = 'RESOURCE_NOT_FOUND';
        err.statusCode = 404;
        throw err;
      }
    }

    return appointment;
  }

  async getPatientBookings(userId) {
    const profiles = await PatientProfile.find({ userId }).select('_id');
    const profileIds = profiles.map((p) => p._id);

    return Appointment.find({ patientProfileId: { $in: profileIds } })
      .populate('hospitalId', 'name address phone')
      .populate('doctorId', 'name specialty qualifications')
      .populate('serviceId', 'name specialty price')
      .populate('patientProfileId', 'fullName relationship')
      .sort({ createdAt: -1, date: -1, startTime: -1 })
      .lean();
  }

  async getPatientFollowUps(userId) {
    const profiles = await PatientProfile.find({ userId }).select('_id');
    const profileIds = profiles.map((p) => p._id);
    if (profileIds.length === 0) return [];

    const followUps = await FollowUp.find({ patientProfileId: { $in: profileIds } })
      .populate('doctorId', 'name specialty qualifications')
      .populate('hospitalId', 'name address phone')
      .populate('patientProfileId', 'fullName relationship')
      .populate('appointmentId', 'referenceNumber date startTime type status')
      .sort({ scheduledDate: 1, scheduledTime: 1 })
      .lean();

    const linkedApptIds = followUps
      .map((f) => f.appointmentId?._id || f.appointmentId)
      .filter(Boolean);

    const notesByApptId = new Map();
    if (linkedApptIds.length > 0) {
      const notes = await ConsultationNote.find({
        appointmentId: { $in: linkedApptIds },
        isDraft: false
      })
        .select('appointmentId content savedAt')
        .lean();
      for (const n of notes) {
        if (n.content && n.content.trim()) {
          notesByApptId.set(String(n.appointmentId), n.content.trim());
        }
      }
    }

    return followUps.map((fu) => {
      const apptRef = fu.appointmentId?.referenceNumber || null;
      const linkedApptId = fu.appointmentId?._id || fu.appointmentId || null;
      const noteSummary = linkedApptId ? notesByApptId.get(String(linkedApptId)) : '';
      const rawInstructions = fu.instructions ? String(fu.instructions).trim() : '';
      const safeInstructions =
        rawInstructions && rawInstructions !== apptRef ? rawInstructions : '';
      const summaryText =
        (fu.clinicalSummary ? String(fu.clinicalSummary).trim() : '') || noteSummary || '';

      return {
        ...fu,
        instructions: safeInstructions,
        clinicalSummaryText: summaryText,
        hasClinicalSummary: Boolean(summaryText)
      };
    });
  }

  async _assertAppointmentAccess(appointment, { userId, userRole, hospitalId }) {
    if (!appointment) {
      const err = new Error('Appointment not found.');
      err.code = 'APPOINTMENT_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    const effectiveRole = userRole || 'patient';
    if (effectiveRole === 'super_admin') {
      return;
    }

    if (effectiveRole === 'hospital_admin' || effectiveRole === 'doctor') {
      if (!hospitalId || appointment.hospitalId.toString() !== hospitalId.toString()) {
        const err = new Error('Appointment not found.');
        err.code = 'APPOINTMENT_NOT_FOUND';
        err.statusCode = 404;
        throw err;
      }
      return;
    }

    const ownerProfile = await PatientProfile.findOne({
      _id: appointment.patientProfileId,
      userId
    }).select('_id').lean();
    if (!ownerProfile) {
      const err = new Error('Appointment not found.');
      err.code = 'APPOINTMENT_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }
  }

  async cancelBooking({ appointmentId, reason = 'Patient cancellation', userId, userRole, hospitalId, io }) {
    const appointment = await Appointment.findById(appointmentId);
    await this._assertAppointmentAccess(appointment, { userId, userRole, hospitalId });

    if (appointment.status === 'CANCELLED' || appointment.status === 'COMPLETED') {
      const err = new Error(`Cannot cancel an appointment that is already ${appointment.status}.`);
      err.code = 'INVALID_STATE_TRANSITION';
      err.statusCode = 400;
      throw err;
    }

    // Enforce hospital cancellation window (hours before scheduled slot start, default 2h) for patient & hospital_admin
    if (userRole !== 'super_admin' && appointment.date && appointment.startTime) {
      const hosp = await Hospital.findById(appointment.hospitalId).select('workspaceData').lean();
      const rawWindow = hosp?.workspaceData?.settings?.cancellationWindow;
      const windowHours =
        rawWindow !== undefined && rawWindow !== null && Number.isFinite(Number(rawWindow))
          ? Number(rawWindow)
          : 2;
      if (windowHours > 0) {
        const slotStart = new Date(`${appointment.date}T${appointment.startTime}:00+05:30`);
        if (!Number.isNaN(slotStart.getTime())) {
          const diffMs = slotStart.getTime() - Date.now();
          if (diffMs < windowHours * 3600 * 1000) {
            const err = new Error(
              `Appointments cannot be cancelled within ${windowHours} hour(s) of the scheduled slot time.`
            );
            err.code = 'CANCELLATION_WINDOW_EXPIRED';
            err.statusCode = 422;
            throw err;
          }
        }
      }
    }

    const previousStatus = appointment.status;
    appointment.status = 'CANCELLED';
    appointment.statusHistory.push({
      fromStatus: previousStatus,
      toStatus: 'CANCELLED',
      reason,
      changedBy: userId,
      timestamp: new Date()
    });
    appointment.version += 1;
    await appointment.save();
    invalidatePublicSearchCache();

    // Release slot back to AVAILABLE
    if (appointment.slotId) {
      await Slot.findByIdAndUpdate(appointment.slotId, {
        $set: {
          status: 'AVAILABLE',
          bookedAppointmentId: null,
          heldByPatientId: null,
          holdExpiresAt: null
        }
      });
      invalidatePublicSearchCache();

      if (io) {
        io.to(`hospital:${appointment.hospitalId}`).emit('slot_status_changed', {
          slotId: appointment.slotId,
          status: 'AVAILABLE'
        });
      }
    }

    const cancelProfile = await PatientProfile.findById(appointment.patientProfileId).select('userId').lean();
    const cancelRecipient = cancelProfile?.userId
      ? await User.findById(cancelProfile.userId).select('preferredLanguage').lean()
      : null;
    const cancelLang = notificationTemplateService.normalizeLanguage(cancelRecipient?.preferredLanguage);
    const cancelChannels = notificationTemplateService.renderMultiChannelNotification(
      'BOOKING_CANCELLED',
      {
        referenceNumber: appointment.referenceNumber
      },
      cancelLang
    );

    await OutboxEvent.create({
      eventType: 'BOOKING_CANCELLED',
      aggregateId: appointment._id.toString(),
      payload: {
        appointmentId: appointment._id,
        referenceNumber: appointment.referenceNumber,
        reason,
        recipientLanguage: cancelLang,
        renderedChannels: cancelChannels
      }
    });

    if (cancelProfile?.userId) {
      await Notification.create({
        userId: cancelProfile.userId,
        hospitalId: appointment.hospitalId,
        title: `Appointment Cancelled (${appointment.referenceNumber})`,
        message: `Appointment on ${appointment.date} at ${appointment.startTime} was cancelled (${reason}).`,
        type: 'APPOINTMENT_CANCELLED',
        link: '/patient-dashboard?tab=appointments'
      }).catch(() => {});
    }
    if (appointment.doctorId) {
      const cancelDoc = await Doctor.findById(appointment.doctorId).select('userId').lean();
      if (cancelDoc?.userId) {
        await Notification.create({
          userId: cancelDoc.userId,
          hospitalId: appointment.hospitalId,
          title: `Appointment Cancelled (${appointment.referenceNumber})`,
          message: `Slot ${appointment.date} at ${appointment.startTime} has been released.`,
          type: 'APPOINTMENT_CANCELLED',
          link: '/doctor-portal?tab=desk'
        }).catch(() => {});
      }
    }

    if (io) {
      io.to(`hospital:${appointment.hospitalId}`).emit('appointment_updated', {
        appointmentId: appointment._id,
        referenceNumber: appointment.referenceNumber,
        status: 'CANCELLED'
      });
    }

    return appointment;
  }

  async rescheduleBooking({ appointmentId, newSlotId, userId, userRole, hospitalId, io }) {
    const appointment = await Appointment.findById(appointmentId);
    await this._assertAppointmentAccess(appointment, { userId, userRole, hospitalId });

    if (appointment.status === 'COMPLETED' || appointment.status === 'CANCELLED') {
      const err = new Error(`Cannot reschedule an appointment in status ${appointment.status}.`);
      err.code = 'INVALID_STATE_TRANSITION';
      err.statusCode = 400;
      throw err;
    }

    const previewNewSlot = await Slot.findById(newSlotId).lean();
    if (!previewNewSlot) {
      const err = new Error('Replacement slot not found.');
      err.code = 'SLOT_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    const slotHospital = await Hospital.findById(previewNewSlot.hospitalId)
      .select('approvalStatus accountStatus name')
      .lean();
    if (!slotHospital || slotHospital.approvalStatus !== 'APPROVED' || slotHospital.accountStatus !== 'ACTIVE') {
      const err = new Error('This hospital is currently suspended or not active for bookings.');
      err.code = 'HOSPITAL_SUSPENDED_OR_INACTIVE';
      err.statusCode = 403;
      throw err;
    }

    const cutoffMinutes = await getBookingCutoffMinutes();
    if (!isSlotBookable(previewNewSlot.date, previewNewSlot.startTime, cutoffMinutes)) {
      const err = new Error(
        `Replacement slot cannot be booked because it is in the past or within the ${cutoffMinutes}-minute booking cutoff.`
      );
      err.code = 'SLOT_IN_PAST';
      err.statusCode = 400;
      throw err;
    }

    const targetDoctorId = previewNewSlot.doctorId || appointment.doctorId;
    if (previewNewSlot.doctorId) {
      const targetDoc = await Doctor.findById(previewNewSlot.doctorId).lean();
      if (targetDoc) {
        const scheduleCheck = validateSlotAgainstDoctorSchedule({
          doctor: targetDoc,
          slot: previewNewSlot
        });
        if (!scheduleCheck.valid) {
          const err = new Error(scheduleCheck.message);
          err.code = scheduleCheck.code;
          err.statusCode = scheduleCheck.statusCode || 400;
          throw err;
        }
      }
    }
    const conflict = await this._findScheduleConflicts({
      patientProfileId: appointment.patientProfileId,
      doctorId: targetDoctorId,
      slot: previewNewSlot,
      excludeAppointmentId: appointment._id
    });
    if (conflict) {
      const msg =
        conflict.type === 'DOCTOR_SCHEDULE_CONFLICT'
          ? `Doctor schedule conflict: Attending specialist already has another appointment (${conflict.appt.referenceNumber}) between ${conflict.appt.startTime} and ${conflict.appt.endTime} on ${conflict.appt.date}.`
          : `Schedule conflict: Patient already has another appointment (${conflict.appt.referenceNumber}) between ${conflict.appt.startTime} and ${conflict.appt.endTime} on ${conflict.appt.date}.`;
      const err = new Error(msg);
      err.code = conflict.type;
      err.statusCode = 409;
      throw err;
    }

    // Step 1: ATOMIC RESERVE NEW BEFORE RELEASING OLD
    // Try to atomically claim the new slot
    const newSlot = await Slot.findOneAndUpdate(
      {
        _id: newSlotId,
        $or: [
          { status: 'AVAILABLE' },
          { status: 'HOLD', holdExpiresAt: { $lt: new Date() } }
        ]
      },
      {
        $set: {
          status: 'BOOKED',
          bookedAppointmentId: appointment._id,
          heldByPatientId: null,
          holdExpiresAt: null
        },
        $inc: { version: 1 }
      },
      { new: true }
    );

    // If new slot is taken, ROLLBACK! Old appointment remains intact!
    if (!newSlot) {
      const err = new Error('The requested replacement slot is no longer available. Original appointment remains unchanged.');
      err.code = 'NEW_SLOT_UNAVAILABLE';
      err.statusCode = 409;
      throw err;
    }

    // Step 2: New slot is secured! Release old slot
    const oldSlotId = appointment.slotId;
    if (oldSlotId && oldSlotId.toString() !== newSlotId.toString()) {
      await Slot.findByIdAndUpdate(oldSlotId, {
        $set: {
          status: 'AVAILABLE',
          bookedAppointmentId: null,
          heldByPatientId: null,
          holdExpiresAt: null
        }
      });

      if (io) {
        io.to(`hospital:${appointment.hospitalId}`).emit('slot_status_changed', {
          slotId: oldSlotId,
          status: 'AVAILABLE'
        });
      }
    }

    // Step 3: Update appointment to new slot (including doctor/service/type sync) & record history/audit/outbox
    const previousStatus = appointment.status;
    appointment.slotId = newSlot._id;
    appointment.date = newSlot.date;
    appointment.startTime = newSlot.startTime;
    appointment.endTime = newSlot.endTime;
    if (newSlot.doctorId) appointment.doctorId = newSlot.doctorId;
    if (newSlot.serviceId) appointment.serviceId = newSlot.serviceId;
    if (newSlot.type) appointment.type = newSlot.type;
    appointment.status = 'CONFIRMED';
    appointment.statusHistory.push({
      fromStatus: previousStatus,
      toStatus: 'CONFIRMED',
      reason: `Rescheduled to ${newSlot.date} at ${newSlot.startTime}`,
      changedBy: userId,
      timestamp: new Date()
    });
    appointment.version += 1;
    await appointment.save();
    invalidatePublicSearchCache();

    await AuditLog.create({
      eventType: 'APPOINTMENT_RESCHEDULED',
      actorId: userId,
      actorRole: userRole || 'patient',
      hospitalId: appointment.hospitalId,
      resourceType: 'Appointment',
      resourceId: appointment._id.toString(),
      action: 'RESCHEDULE',
      status: 'EXECUTED',
      metadata: { oldSlotId, newSlotId: newSlot._id, date: newSlot.date, startTime: newSlot.startTime }
    });

    const reschedProfile = await PatientProfile.findById(appointment.patientProfileId).select('userId').lean();
    const reschedRecipient = reschedProfile?.userId
      ? await User.findById(reschedProfile.userId).select('preferredLanguage').lean()
      : null;
    const reschedLang = notificationTemplateService.normalizeLanguage(reschedRecipient?.preferredLanguage);
    const reschedChannels = notificationTemplateService.renderMultiChannelNotification(
      'BOOKING_CONFIRMED',
      {
        referenceNumber: appointment.referenceNumber,
        date: newSlot.date,
        startTime: newSlot.startTime
      },
      reschedLang
    );

    await OutboxEvent.create({
      eventType: 'BOOKING_CONFIRMED',
      aggregateId: appointment._id.toString(),
      payload: {
        appointmentId: appointment._id,
        referenceNumber: appointment.referenceNumber,
        date: newSlot.date,
        startTime: newSlot.startTime,
        rescheduled: true,
        recipientLanguage: reschedLang,
        renderedChannels: reschedChannels
      }
    });

    if (reschedProfile?.userId) {
      await Notification.create({
        userId: reschedProfile.userId,
        hospitalId: appointment.hospitalId,
        title: `Appointment Rescheduled (${appointment.referenceNumber})`,
        message: `Rescheduled to ${newSlot.date} at ${newSlot.startTime}.`,
        type: 'APPOINTMENT_RESCHEDULED',
        link: '/patient-dashboard?tab=appointments'
      }).catch(() => {});
    }
    if (appointment.doctorId) {
      const reschedDoc = await Doctor.findById(appointment.doctorId).select('userId').lean();
      if (reschedDoc?.userId) {
        await Notification.create({
          userId: reschedDoc.userId,
          hospitalId: appointment.hospitalId,
          title: `Appointment Rescheduled (${appointment.referenceNumber})`,
          message: `Moved to ${newSlot.date} at ${newSlot.startTime}.`,
          type: 'APPOINTMENT_RESCHEDULED',
          link: '/doctor-portal?tab=desk'
        }).catch(() => {});
      }
    }

    if (io) {
      io.to(`hospital:${appointment.hospitalId}`).emit('slot_status_changed', {
        slotId: newSlot._id,
        status: 'BOOKED'
      });
      io.to(`hospital:${appointment.hospitalId}`).emit('appointment_updated', {
        appointmentId: appointment._id,
        referenceNumber: appointment.referenceNumber,
        status: 'CONFIRMED'
      });
    }

    return appointment;
  }

  async runReconciler() {
    // 1. Release expired slot holds back to AVAILABLE
    const expiredSlots = await Slot.updateMany(
      {
        status: 'HOLD',
        holdExpiresAt: { $lt: new Date() }
      },
      {
        $set: {
          status: 'AVAILABLE',
          heldByPatientId: null,
          holdExpiresAt: null
        }
      }
    );

    // 2. Deliver pending outbox events (simulated notification delivery)
    const pendingEvents = await OutboxEvent.find({
      status: 'PENDING',
      nextRunAt: { $lte: new Date() }
    }).limit(20);

    for (const ev of pendingEvents) {
      ev.status = 'DELIVERED';
      ev.attempts += 1;
      await ev.save();
    }

    this.lastReconcilerRunAt = new Date();
    this.lastReconcilerProcessed = pendingEvents.length;

    return {
      releasedHoldsCount: expiredSlots.modifiedCount || 0,
      processedOutboxCount: pendingEvents.length
    };
  }

  getWorkerStatus() {
    return {
      lastRunAt: this.lastReconcilerRunAt || null,
      lastProcessedCount: this.lastReconcilerProcessed || 0
    };
  }
}

module.exports = new BookingService();
