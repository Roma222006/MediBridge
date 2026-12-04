const { v4: uuidv4 } = require('uuid');
const DoctorLeave = require('../models/DoctorLeave');
const Doctor = require('../models/Doctor');
const Appointment = require('../models/Appointment');
const Slot = require('../models/Slot');
const OutboxEvent = require('../models/OutboxEvent');
const AuditLog = require('../models/AuditLog');
const Notification = require('../models/Notification');
const PatientProfile = require('../models/PatientProfile');
const User = require('../models/User');
const notificationTemplateService = require('./notificationTemplateService');
const { invalidatePublicSearchCache } = require('../utils/publicCache');
const { runWithOptionalTransaction } = require('../utils/mongoTransaction');

function generateLeaveEventId(dateStr) {
  const cleanDate = (dateStr || new Date().toISOString().split('T')[0]).replace(/-/g, '');
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let rand = '';
  for (let i = 0; i < 4; i++) {
    rand += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `LV-${cleanDate}-${rand}`;
}

class ReassignmentService {
  async recordDoctorLeave({
    hospitalId,
    doctorId,
    startDate,
    endDate,
    startTime = '00:00',
    endTime = '23:59',
    reason,
    coveringDoctorId = null,
    recordedBy,
    io
  }) {
    const doctor = await Doctor.findOne({ _id: doctorId, hospitalId });
    if (!doctor) {
      const err = new Error('Doctor not found in this hospital.');
      err.code = 'DOCTOR_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    let approvedCoverDoctor = null;
    if (coveringDoctorId) {
      approvedCoverDoctor = await Doctor.findOne({
        _id: coveringDoctorId,
        hospitalId,
        _id: { $ne: doctor._id },
        isActive: true
      }).lean();
      if (!approvedCoverDoctor) {
        const err = new Error('Selected covering doctor is not available in this hospital.');
        err.code = 'VALIDATION_FAILED';
        err.statusCode = 422;
        throw err;
      }
      if (
        doctor.specialty &&
        approvedCoverDoctor.specialty &&
        approvedCoverDoctor.specialty.trim().toLowerCase() !== doctor.specialty.trim().toLowerCase()
      ) {
        const err = new Error('Covering doctor must belong to the same clinical specialty.');
        err.code = 'VALIDATION_FAILED';
        err.statusCode = 422;
        throw err;
      }
      const conflictingCoverLeave = await DoctorLeave.findOne({
        doctorId: approvedCoverDoctor._id,
        hospitalId,
        startDate: { $lte: endDate },
        endDate: { $gte: startDate }
      }).lean();
      if (conflictingCoverLeave) {
        const err = new Error('Selected covering doctor already has approved leave overlapping these dates.');
        err.code = 'VALIDATION_FAILED';
        err.statusCode = 422;
        throw err;
      }
    }

    const eventId = generateLeaveEventId(startDate);

    const result = await runWithOptionalTransaction(async (session) => {
      const sessionOpts = session ? { session } : {};

      // 1. Find overlapping confirmed/checked-in appointments
      const affectedAppointments = await Appointment.find({
        hospitalId,
        doctorId,
        date: { $gte: startDate, $lte: endDate },
        status: { $in: ['CONFIRMED', 'CHECKED_IN'] }
      }).session(session || null);

      // 2. Find peer doctors with same specialty for fallback suggestions
      const peerDoctors = await Doctor.find({
        hospitalId,
        specialty: doctor.specialty,
        _id: { $ne: doctor._id },
        isActive: true
      }).session(session || null);
      const peerDoctorIds = peerDoctors.map((d) => d._id);

      let movedToCoverCount = 0;

      // 3. Process each affected appointment atomically
      for (const appt of affectedAppointments) {
        let movedSlot = null;

        if (approvedCoverDoctor) {
          // Prefer matching date first, then any open slot in leave window for approvedCoverDoctor
          const candidateCoverSlots = await Slot.find({
            hospitalId,
            doctorId: approvedCoverDoctor._id,
            date: { $gte: startDate, $lte: endDate },
            status: 'AVAILABLE'
          })
            .sort({ date: 1, startTime: 1 })
            .session(session || null);

          const orderedCandidates = [
            ...candidateCoverSlots.filter((s) => s.date === appt.date),
            ...candidateCoverSlots.filter((s) => s.date !== appt.date)
          ];

          for (const candidate of orderedCandidates) {
            const claimed = await Slot.findOneAndUpdate(
              { _id: candidate._id, status: 'AVAILABLE' },
              { $set: { status: 'BOOKED', bookedAppointmentId: appt._id } },
              { new: true, ...(session ? { session } : {}) }
            );
            if (claimed) {
              movedSlot = claimed;
              break;
            }
          }
        }

        if (movedSlot && approvedCoverDoctor) {
          const prevDocId = appt.doctorId;
          const prevSlotId = appt.slotId;

          appt.doctorId = approvedCoverDoctor._id;
          appt.coveringForDoctorId = prevDocId;
          appt.slotId = movedSlot._id;
          appt.date = movedSlot.date;
          appt.startTime = movedSlot.startTime;
          appt.endTime = movedSlot.endTime;
          appt.version = (appt.version || 0) + 1;
          appt.reassignmentDetails = {
            originalDoctorId: doctor._id,
            eventId,
            reason,
            suggestedDoctorId: approvedCoverDoctor._id,
            suggestedSlotId: movedSlot._id,
            deadlineAt: null,
            resolutionChoice: 'AUTO_COVER_MOVED'
          };
          appt.statusHistory.push({
            fromStatus: appt.status,
            toStatus: appt.status,
            reason: `Transferred to covering physician ${approvedCoverDoctor.name} (${eventId})`,
            changedBy: recordedBy,
            timestamp: new Date()
          });
          await appt.save(sessionOpts);

          if (prevSlotId) {
            await Slot.findByIdAndUpdate(
              prevSlotId,
              { $set: { status: 'BLOCKED_LEAVE', bookedAppointmentId: null } },
              sessionOpts
            );
          }

          movedToCoverCount += 1;

          const profile = await PatientProfile.findById(appt.patientProfileId).lean();
          if (profile?.userId) {
            await Notification.create(
              [
                {
                  userId: profile.userId,
                  hospitalId,
                  title: `Doctor Cover Update (${appt.referenceNumber})`,
                  message: `Your confirmed appointment ${appt.referenceNumber} has been assigned to covering physician ${approvedCoverDoctor.name} on ${movedSlot.date} at ${movedSlot.startTime}.`,
                  type: 'REASSIGNMENT_OUTCOME',
                  link: '/patient-dashboard?tab=appointments'
                }
              ],
              sessionOpts
            );
          }
          if (approvedCoverDoctor.userId) {
            await Notification.create(
              [
                {
                  userId: approvedCoverDoctor.userId,
                  hospitalId,
                  title: `Cover Assignment (${appt.referenceNumber})`,
                  message: `You have been assigned to cover appointment ${appt.referenceNumber} for ${doctor.name} on ${movedSlot.date} at ${movedSlot.startTime}.`,
                  type: 'REASSIGNMENT_OUTCOME',
                  link: '/doctor-portal?tab=desk'
                }
              ],
              sessionOpts
            );
          }

          await OutboxEvent.create(
            [
              {
                eventType: 'PATIENT_APPOINTMENT_COVERED',
                aggregateId: appt._id.toString(),
                payload: {
                  appointmentId: appt._id,
                  referenceNumber: appt.referenceNumber,
                  originalDoctorId: doctor._id,
                  coveringDoctorId: approvedCoverDoctor._id,
                  newSlotId: movedSlot._id,
                  date: movedSlot.date,
                  startTime: movedSlot.startTime
                }
              }
            ],
            sessionOpts
          );
          continue;
        }

        // Fallback when no covering doctor or insufficient cover slots: preserve booking under REASSIGNMENT_PENDING
        const suggestedSlot = await Slot.findOne({
          hospitalId,
          doctorId: { $in: peerDoctorIds },
          date: appt.date,
          status: 'AVAILABLE'
        })
          .sort({ startTime: 1 })
          .session(session || null);

        const prevStatus = appt.status;
        appt.status = 'REASSIGNMENT_PENDING';
        appt.reassignmentDetails = {
          originalDoctorId: doctor._id,
          eventId,
          reason,
          suggestedDoctorId: suggestedSlot ? suggestedSlot.doctorId : null,
          suggestedSlotId: suggestedSlot ? suggestedSlot._id : null,
          deadlineAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          resolutionChoice: 'NONE'
        };

        appt.statusHistory.push({
          fromStatus: prevStatus,
          toStatus: 'REASSIGNMENT_PENDING',
          reason: `Doctor leave [${eventId}]: ${reason}`,
          changedBy: recordedBy,
          timestamp: new Date()
        });

        await appt.save(sessionOpts);

        await Slot.findByIdAndUpdate(
          appt.slotId,
          { $set: { status: 'BLOCKED_LEAVE' } },
          sessionOpts
        );

        const profile = await PatientProfile.findById(appt.patientProfileId).lean();
        const recipientUser = profile?.userId
          ? await User.findById(profile.userId).select('preferredLanguage').lean()
          : null;
        const recipientLang = notificationTemplateService.normalizeLanguage(recipientUser?.preferredLanguage);
        const renderedChannels = notificationTemplateService.renderMultiChannelNotification(
          'DOCTOR_LEAVE_REASSIGNMENT_ALERT',
          {
            referenceNumber: appt.referenceNumber,
            doctorName: doctor.name,
            deadlineAt: appt.reassignmentDetails?.deadlineAt
              ? new Date(appt.reassignmentDetails.deadlineAt).toISOString().split('T')[0]
              : ''
          },
          recipientLang
        );

        await OutboxEvent.create(
          [
            {
              eventType: 'DOCTOR_LEAVE_REASSIGNMENT_ALERT',
              aggregateId: appt._id.toString(),
              payload: {
                appointmentId: appt._id,
                referenceNumber: appt.referenceNumber,
                patientPhone: profile?.phone,
                originalDoctorName: doctor.name,
                reason,
                suggestedDoctorId: suggestedSlot?.doctorId,
                deadlineAt: appt.reassignmentDetails.deadlineAt,
                recipientLanguage: recipientLang,
                renderedChannels
              }
            }
          ],
          sessionOpts
        );
      }

      // Block remaining open slots of the leaving doctor during leave dates
      await Slot.updateMany(
        {
          hospitalId,
          doctorId: doctor._id,
          date: { $gte: startDate, $lte: endDate },
          status: 'AVAILABLE'
        },
        { $set: { status: 'BLOCKED_LEAVE' } },
        sessionOpts
      );

      // 4. Record Leave
      const [leave] = await DoctorLeave.create(
        [
          {
            eventId,
            hospitalId,
            doctorId,
            startDate,
            endDate,
            startTime,
            endTime,
            reason,
            affectedAppointmentsCount: affectedAppointments.length,
            recordedBy
          }
        ],
        sessionOpts
      );

      await AuditLog.create(
        [
          {
            eventType: 'DOCTOR_LEAVE_RECORDED',
            actorId: recordedBy,
            actorRole: 'hospital_admin',
            hospitalId,
            resourceType: 'DoctorLeave',
            resourceId: leave._id.toString(),
            action: 'CREATE_LEAVE',
            status: 'ALLOWED',
            metadata: {
              eventId,
              affectedCount: affectedAppointments.length,
              movedToCoverCount,
              coveringDoctorId: approvedCoverDoctor?._id || null
            }
          }
        ],
        sessionOpts
      );

      return {
        leave,
        affectedAppointmentsCount: affectedAppointments.length,
        movedToCoverCount,
        affectedAppointments
      };
    });

    invalidatePublicSearchCache();

    if (io) {
      io.to(`hospital:${hospitalId}`).emit('doctor_leave_announced', {
        eventId,
        doctorId,
        startDate,
        endDate,
        affectedCount: result.affectedAppointmentsCount,
        movedToCoverCount: result.movedToCoverCount
      });
      io.to(`hospital:${hospitalId}`).emit('appointment_updated', { doctorId, eventId });
      io.to(`hospital:${hospitalId}`).emit('slot_status_changed', { doctorId, eventId });
    }

    return result;
  }

  async resolveReassignment({ appointmentId, choice, replacementSlotId, userId, io }) {
    const appointment = await Appointment.findById(appointmentId);
    if (!appointment) {
      const err = new Error('Appointment not found.');
      err.code = 'APPOINTMENT_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    if (appointment.status !== 'REASSIGNMENT_PENDING') {
      const err = new Error(`Appointment is not pending reassignment (current status: ${appointment.status}).`);
      err.code = 'INVALID_STATE';
      err.statusCode = 400;
      throw err;
    }

    // Urgent Case Emergency Redirect
    if (choice === 'EMERGENCY_REDIRECT') {
      appointment.status = 'CANCELLED';
      appointment.reassignmentDetails.resolutionChoice = 'EMERGENCY_REDIRECT';
      appointment.statusHistory.push({
        fromStatus: 'REASSIGNMENT_PENDING',
        toStatus: 'CANCELLED',
        reason: 'Urgent case redirected to emergency care / 108',
        changedBy: userId,
        timestamp: new Date()
      });
      await appointment.save();

      return {
        appointment,
        resolution: 'EMERGENCY_REDIRECT',
        emergencyInstructions: {
          hotline: '108',
          guidance: 'For acute chest pain, breathlessness, or trauma, proceed directly to the nearest emergency trauma center immediately.'
        }
      };
    }

    // Choice A or Choice B: requires reserving replacement slot
    const targetSlotId = replacementSlotId || appointment.reassignmentDetails.suggestedSlotId;
    if (!targetSlotId) {
      const err = new Error('No valid replacement slot specified.');
      err.code = 'NO_REPLACEMENT_SLOT';
      err.statusCode = 400;
      throw err;
    }

    // Step 1: ATOMIC RESERVE NEW BEFORE RELEASING OLD
    const newSlot = await Slot.findOneAndUpdate(
      {
        _id: targetSlotId,
        $or: [
          { status: 'AVAILABLE' },
          { status: 'HOLD', holdExpiresAt: { $lt: new Date() } }
        ]
      },
      {
        $set: {
          status: 'BOOKED',
          bookedAppointmentId: appointment._id
        },
        $inc: { version: 1 }
      },
      { new: true }
    );

    // Rollback check: If replacement slot is taken, old appointment remains REASSIGNMENT_PENDING!
    if (!newSlot) {
      const err = new Error('The chosen replacement slot was just claimed by another patient. Please select an alternative slot.');
      err.code = 'NEW_SLOT_UNAVAILABLE';
      err.statusCode = 409;
      throw err;
    }

    // Step 2: Release old slot (marked BLOCKED_LEAVE or AVAILABLE)
    if (appointment.slotId) {
      await Slot.findByIdAndUpdate(appointment.slotId, {
        $set: {
          status: 'AVAILABLE',
          bookedAppointmentId: null,
          heldByPatientId: null,
          holdExpiresAt: null
        }
      });
    }

    // Step 3: Update appointment to confirmed with new slot details
    const previousDoctorId = appointment.doctorId;
    appointment.slotId = newSlot._id;
    appointment.date = newSlot.date;
    appointment.startTime = newSlot.startTime;
    appointment.endTime = newSlot.endTime;
    if (newSlot.doctorId) {
      appointment.doctorId = newSlot.doctorId;
    }
    appointment.status = 'CONFIRMED';
    appointment.reassignmentDetails.resolutionChoice = choice;

    appointment.statusHistory.push({
      fromStatus: 'REASSIGNMENT_PENDING',
      toStatus: 'CONFIRMED',
      reason: `Reassignment resolved via choice [${choice}] with slot on ${newSlot.date} at ${newSlot.startTime}`,
      changedBy: userId,
      timestamp: new Date()
    });

    appointment.version += 1;
    await appointment.save();

    await AuditLog.create({
      eventType: 'REASSIGNMENT_RESOLVED',
      actorId: userId,
      actorRole: 'patient',
      hospitalId: appointment.hospitalId,
      patientId: appointment.patientProfileId,
      resourceType: 'Appointment',
      resourceId: appointment._id.toString(),
      action: 'REASSIGNMENT_RESOLUTION',
      status: 'ALLOWED',
      metadata: { choice, newSlotId: newSlot._id }
    });

    if (io) {
      io.to(`hospital:${appointment.hospitalId}`).emit('slot_status_changed', {
        slotId: newSlot._id,
        status: 'BOOKED'
      });
    }
    invalidatePublicSearchCache();

    return {
      appointment,
      resolution: choice
    };
  }

  async getPendingReassignmentsForPatient(userId) {
    const profiles = await PatientProfile.find({ userId }).select('_id');
    const profileIds = profiles.map((p) => p._id);

    return Appointment.find({
      patientProfileId: { $in: profileIds },
      status: 'REASSIGNMENT_PENDING'
    })
      .populate('hospitalId', 'name phone address')
      .populate('doctorId', 'name specialty')
      .populate('reassignmentDetails.suggestedDoctorId', 'name specialty qualifications')
      .populate('reassignmentDetails.suggestedSlotId', 'date startTime endTime')
      .lean();
  }
}

module.exports = new ReassignmentService();
