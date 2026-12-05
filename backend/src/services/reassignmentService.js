const { v4: uuidv4 } = require('uuid');
const DoctorLeave = require('../models/DoctorLeave');
const DoctorLeaveRequest = require('../models/DoctorLeaveRequest');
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

async function rollbackCompensation(journal) {
  if (!journal) return;
  try {
    if (journal.createdAuditLogIds.length > 0) {
      await AuditLog.deleteMany({ _id: { $in: journal.createdAuditLogIds } });
    }
    if (journal.createdLeaveIds.length > 0) {
      await DoctorLeave.deleteMany({ _id: { $in: journal.createdLeaveIds } });
    }
    if (journal.createdOutboxIds.length > 0) {
      await OutboxEvent.deleteMany({ _id: { $in: journal.createdOutboxIds } });
    }
    if (journal.createdNotificationIds.length > 0) {
      await Notification.deleteMany({ _id: { $in: journal.createdNotificationIds } });
    }
    for (const prevSlot of journal.slotSnapshots.reverse()) {
      await Slot.updateOne(
        { _id: prevSlot._id },
        {
          $set: {
            status: prevSlot.status,
            bookedAppointmentId: prevSlot.bookedAppointmentId ?? null,
            heldByPatientId: prevSlot.heldByPatientId ?? null,
            holdExpiresAt: prevSlot.holdExpiresAt ?? null,
            version: prevSlot.version ?? 0
          }
        }
      );
    }
    for (const prevAppt of journal.appointmentSnapshots.reverse()) {
      await Appointment.updateOne(
        { _id: prevAppt._id },
        {
          $set: {
            doctorId: prevAppt.doctorId,
            coveringForDoctorId: prevAppt.coveringForDoctorId ?? null,
            slotId: prevAppt.slotId,
            date: prevAppt.date,
            startTime: prevAppt.startTime,
            endTime: prevAppt.endTime,
            status: prevAppt.status,
            version: prevAppt.version ?? 0,
            reassignmentDetails: prevAppt.reassignmentDetails,
            statusHistory: prevAppt.statusHistory
          }
        }
      );
    }
  } catch (rollbackErr) {
    console.error('[ReassignmentService] Compensating rollback failed:', rollbackErr.message);
  }
}

function matchAppointmentsToCoverPool(appointments, availableSlots) {
  const pool = [...availableSlots];
  const matchedPairs = [];
  const unmatchedAppointments = [];

  for (const appt of appointments) {
    // Prefer same date + exact startTime, then same date, then earliest open slot in leave range
    let idx = pool.findIndex((s) => s.date === appt.date && s.startTime === appt.startTime);
    if (idx === -1) {
      idx = pool.findIndex((s) => s.date === appt.date);
    }
    if (idx === -1) {
      idx = 0 < pool.length ? 0 : -1;
    }
    if (idx === -1) {
      unmatchedAppointments.push({
        _id: appt._id,
        referenceNumber: appt.referenceNumber,
        date: appt.date,
        startTime: appt.startTime
      });
    } else {
      const [chosen] = pool.splice(idx, 1);
      matchedPairs.push({ appt, targetSlot: chosen });
    }
  }

  return { matchedPairs, unmatchedAppointments };
}

class ReassignmentService {
  async validateCoveringDoctor({ hospitalId, leavingDoctor, coveringDoctorId, startDate, endDate }) {
    if (coveringDoctorId.toString() === leavingDoctor._id.toString()) {
      const err = new Error('Leaving doctor cannot cover their own leave.');
      err.code = 'VALIDATION_FAILED';
      err.statusCode = 422;
      throw err;
    }
    const approvedCoverDoctor = await Doctor.findOne({
      _id: coveringDoctorId,
      hospitalId,
      isActive: true
    }).lean();
    if (!approvedCoverDoctor) {
      const err = new Error('Selected covering doctor is not available in this hospital.');
      err.code = 'VALIDATION_FAILED';
      err.statusCode = 422;
      throw err;
    }
    if (
      leavingDoctor.specialty &&
      approvedCoverDoctor.specialty &&
      approvedCoverDoctor.specialty.trim().toLowerCase() !== leavingDoctor.specialty.trim().toLowerCase()
    ) {
      const err = new Error('Covering doctor must belong to the same clinical specialty.');
      err.code = 'CROSS_SPECIALTY_REJECTED';
      err.statusCode = 422;
      throw err;
    }
    const conflictingCoverLeave = await DoctorLeave.findOne({
      doctorId: approvedCoverDoctor._id,
      hospitalId,
      status: 'ACTIVE',
      startDate: { $lte: endDate },
      endDate: { $gte: startDate }
    }).lean();
    if (conflictingCoverLeave) {
      const err = new Error('Selected covering doctor already has approved leave overlapping these dates.');
      err.code = 'COVER_DOCTOR_ON_LEAVE';
      err.statusCode = 422;
      throw err;
    }
    return approvedCoverDoctor;
  }

  async getCoveringCandidates({ hospitalId, doctorId, startDate, endDate, leaveRequestId = null }) {
    let targetDoctorId = doctorId;
    let rangeStart = startDate;
    let rangeEnd = endDate;
    let reqDoc = null;

    if (leaveRequestId) {
      reqDoc = await DoctorLeaveRequest.findOne({ _id: leaveRequestId, hospitalId }).lean();
      if (!reqDoc) {
        const err = new Error('Doctor leave request not found.');
        err.code = 'RESOURCE_NOT_FOUND';
        err.statusCode = 404;
        throw err;
      }
      targetDoctorId = reqDoc.doctorId;
      rangeStart = reqDoc.startDate;
      rangeEnd = reqDoc.endDate;
    }

    const leavingDoctor = await Doctor.findOne({ _id: targetDoctorId, hospitalId }).lean();
    if (!leavingDoctor) {
      const err = new Error('Doctor not found in this hospital.');
      err.code = 'DOCTOR_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    const activeStatuses =
      reqDoc?.status === 'RECORDED_BY_ADMIN'
        ? ['CONFIRMED', 'CHECKED_IN', 'REASSIGNMENT_PENDING']
        : ['CONFIRMED', 'CHECKED_IN'];

    const affectedAppointments = await Appointment.find({
      hospitalId,
      doctorId: leavingDoctor._id,
      date: { $gte: rangeStart, $lte: rangeEnd },
      status: { $in: activeStatuses }
    })
      .select('_id referenceNumber date startTime endTime status')
      .sort({ date: 1, startTime: 1 })
      .lean();

    const peers = await Doctor.find({
      hospitalId,
      _id: { $ne: leavingDoctor._id },
      isActive: true
    })
      .select('name specialty subSpecialty department opdRoom consultationFee')
      .lean();

    const targetSpec = String(leavingDoctor.specialty || '').trim().toLowerCase();
    const sameSpecPeers = peers.filter(
      (p) => String(p.specialty || '').trim().toLowerCase() === targetSpec
    );

    const overlappingLeaves = await DoctorLeave.find({
      hospitalId,
      doctorId: { $in: sameSpecPeers.map((p) => p._id) },
      status: 'ACTIVE',
      startDate: { $lte: rangeEnd },
      endDate: { $gte: rangeStart }
    })
      .select('doctorId startDate endDate')
      .lean();
    const leaveOverlapSet = new Set(overlappingLeaves.map((lv) => lv.doctorId.toString()));

    const freeSlots = await Slot.find({
      hospitalId,
      doctorId: { $in: sameSpecPeers.map((p) => p._id) },
      date: { $gte: rangeStart, $lte: rangeEnd },
      status: 'AVAILABLE'
    })
      .select('_id doctorId date startTime endTime')
      .sort({ date: 1, startTime: 1 })
      .lean();

    const slotsByDoc = new Map();
    for (const s of freeSlots) {
      const key = s.doctorId.toString();
      if (!slotsByDoc.has(key)) slotsByDoc.set(key, []);
      slotsByDoc.get(key).push(s);
    }

    const candidates = [];
    const excludedCandidates = [];
    const neededCount = affectedAppointments.length;

    for (const peer of sameSpecPeers) {
      const key = peer._id.toString();
      if (leaveOverlapSet.has(key)) {
        excludedCandidates.push({
          _id: peer._id,
          id: peer._id,
          name: peer.name,
          specialty: peer.specialty,
          reason: 'LEAVE_OVERLAP',
          freeSlotsCount: 0,
          neededSlotsCount: neededCount
        });
        continue;
      }

      const peerPool = slotsByDoc.get(key) || [];
      const { unmatchedAppointments } = matchAppointmentsToCoverPool(affectedAppointments, peerPool);
      if (unmatchedAppointments.length > 0) {
        excludedCandidates.push({
          _id: peer._id,
          id: peer._id,
          name: peer.name,
          specialty: peer.specialty,
          reason: 'INSUFFICIENT_SLOTS',
          freeSlotsCount: peerPool.length,
          neededSlotsCount: neededCount,
          unmatchedCount: unmatchedAppointments.length
        });
        continue;
      }

      candidates.push({
        _id: peer._id,
        id: peer._id,
        name: peer.name,
        specialty: peer.specialty,
        department: peer.department || peer.specialty,
        freeSlotsCount: peerPool.length,
        neededSlotsCount: neededCount,
        canCoverAll: true
      });
    }

    return {
      doctor: {
        _id: leavingDoctor._id,
        name: leavingDoctor.name,
        specialty: leavingDoctor.specialty
      },
      startDate: rangeStart,
      endDate: rangeEnd,
      affectedAppointmentsCount: neededCount,
      affectedAppointments,
      candidates,
      excludedCandidates
    };
  }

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
    io,
    requireFullCoverage = false,
    injectFailureAfterFirstMove = false
  }) {
    const doctor = await Doctor.findOne({ _id: doctorId, hospitalId });
    if (!doctor) {
      const err = new Error('Doctor not found in this hospital.');
      err.code = 'DOCTOR_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    if (!startDate || !endDate || String(endDate) < String(startDate)) {
      const err = new Error('Leave end date cannot precede start date.');
      err.code = 'INVALID_DATE_RANGE';
      err.statusCode = 422;
      throw err;
    }

    const overlappingLeave = await DoctorLeave.findOne({
      hospitalId,
      doctorId,
      status: 'ACTIVE',
      startDate: { $lte: endDate },
      endDate: { $gte: startDate }
    }).lean();
    if (overlappingLeave) {
      const err = new Error(
        `Doctor already has an active approved leave overlapping ${overlappingLeave.startDate} to ${overlappingLeave.endDate}.`
      );
      err.code = 'OVERLAPPING_LEAVE_EXISTS';
      err.statusCode = 409;
      throw err;
    }

    let approvedCoverDoctor = null;
    if (coveringDoctorId) {
      approvedCoverDoctor = await this.validateCoveringDoctor({
        hospitalId,
        leavingDoctor: doctor,
        coveringDoctorId,
        startDate,
        endDate
      });
    }

    const eventId = generateLeaveEventId(startDate);

    const result = await runWithOptionalTransaction(async (session) => {
      const sessionOpts = session ? { session } : {};
      const journal = {
        slotSnapshots: [],
        appointmentSnapshots: [],
        createdNotificationIds: [],
        createdOutboxIds: [],
        createdLeaveIds: [],
        createdAuditLogIds: []
      };

      // 1. Find overlapping confirmed/checked-in appointments (exclude IN_CONSULTATION from reassignment)
      const [affectedAppointments, inConsultationConflictCount] = await Promise.all([
        Appointment.find({
          hospitalId,
          doctorId,
          date: { $gte: startDate, $lte: endDate },
          status: { $in: ['CONFIRMED', 'CHECKED_IN'] }
        })
          .sort({ date: 1, startTime: 1 })
          .session(session || null),
        Appointment.countDocuments({
          hospitalId,
          doctorId,
          date: { $gte: startDate, $lte: endDate },
          status: 'IN_CONSULTATION'
        }).session(session || null)
      ]);

      if (requireFullCoverage && affectedAppointments.length > 0 && !approvedCoverDoctor) {
        const err = new Error(
          `Cover assignment required: ${affectedAppointments.length} affected appointment(s) have no covering doctor.`
        );
        err.code = 'INSUFFICIENT_COVER_SLOTS';
        err.statusCode = 422;
        err.details = {
          unmatchedAppointments: affectedAppointments.map((a) => ({
            _id: a._id,
            referenceNumber: a.referenceNumber,
            date: a.date,
            startTime: a.startTime
          }))
        };
        throw err;
      }

      if (approvedCoverDoctor && requireFullCoverage && affectedAppointments.length > 0) {
        const coverPool = await Slot.find({
          hospitalId,
          doctorId: approvedCoverDoctor._id,
          date: { $gte: startDate, $lte: endDate },
          status: 'AVAILABLE'
        })
          .sort({ date: 1, startTime: 1 })
          .session(session || null)
          .lean();
        const { unmatchedAppointments } = matchAppointmentsToCoverPool(affectedAppointments, coverPool);
        if (unmatchedAppointments.length > 0) {
          const refs = unmatchedAppointments.map((u) => `${u.referenceNumber} (${u.date} ${u.startTime})`).join(', ');
          const err = new Error(
            `Cover approval blocked: covering doctor ${approvedCoverDoctor.name} lacks free matching slots for: ${refs}.`
          );
          err.code = 'INSUFFICIENT_COVER_SLOTS';
          err.statusCode = 422;
          err.details = { unmatchedAppointments };
          throw err;
        }
      }

      // 2. Find peer doctors with same specialty for fallback suggestions
      const peerDoctors = await Doctor.find({
        hospitalId,
        specialty: doctor.specialty,
        _id: { $ne: doctor._id },
        isActive: true
      }).session(session || null);
      const peerDoctorIds = peerDoctors.map((d) => d._id);

      let movedToCoverCount = 0;

      try {
        // 3. Process each affected appointment atomically
        for (let idx = 0; idx < affectedAppointments.length; idx++) {
          const appt = affectedAppointments[idx];
          const apptSnapshot = {
            _id: appt._id,
            doctorId: appt.doctorId,
            coveringForDoctorId: appt.coveringForDoctorId || null,
            slotId: appt.slotId,
            date: appt.date,
            startTime: appt.startTime,
            endTime: appt.endTime,
            status: appt.status,
            version: appt.version || 0,
            reassignmentDetails: appt.reassignmentDetails
              ? JSON.parse(JSON.stringify(appt.reassignmentDetails))
              : undefined,
            statusHistory: JSON.parse(JSON.stringify(appt.statusHistory || []))
          };

          let movedSlot = null;

          if (approvedCoverDoctor) {
            const candidateCoverSlots = await Slot.find({
              hospitalId,
              doctorId: approvedCoverDoctor._id,
              date: { $gte: startDate, $lte: endDate },
              status: 'AVAILABLE'
            })
              .sort({ date: 1, startTime: 1 })
              .session(session || null);

            const orderedCandidates = [
              ...candidateCoverSlots.filter((s) => s.date === appt.date && s.startTime === appt.startTime),
              ...candidateCoverSlots.filter((s) => s.date === appt.date && s.startTime !== appt.startTime),
              ...candidateCoverSlots.filter((s) => s.date !== appt.date)
            ];

            for (const candidate of orderedCandidates) {
              const prevTargetSnap = {
                _id: candidate._id,
                status: candidate.status,
                bookedAppointmentId: candidate.bookedAppointmentId || null,
                heldByPatientId: candidate.heldByPatientId || null,
                holdExpiresAt: candidate.holdExpiresAt || null,
                version: candidate.version || 0
              };
              const claimed = await Slot.findOneAndUpdate(
                { _id: candidate._id, status: 'AVAILABLE' },
                { $set: { status: 'BOOKED', bookedAppointmentId: appt._id }, $inc: { version: 1 } },
                { new: true, ...(session ? { session } : {}) }
              );
              if (claimed) {
                journal.slotSnapshots.push(prevTargetSnap);
                movedSlot = claimed;
                break;
              }
            }
          }

          if (movedSlot && approvedCoverDoctor) {
            const prevDocId = appt.doctorId;
            const prevSlotId = appt.slotId;

            journal.appointmentSnapshots.push(apptSnapshot);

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
              const prevSlotBefore = await Slot.findById(prevSlotId).session(session || null).lean();
              if (prevSlotBefore) {
                journal.slotSnapshots.push(prevSlotBefore);
              }
              await Slot.findByIdAndUpdate(
                prevSlotId,
                { $set: { status: 'BLOCKED_LEAVE', bookedAppointmentId: null } },
                sessionOpts
              );
            }

            movedToCoverCount += 1;

            const profile = await PatientProfile.findById(appt.patientProfileId).lean();
            if (profile?.userId) {
              const [patNotif] = await Notification.create(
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
              if (patNotif) journal.createdNotificationIds.push(patNotif._id);
            }
            if (approvedCoverDoctor.userId) {
              const [covNotif] = await Notification.create(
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
              if (covNotif) journal.createdNotificationIds.push(covNotif._id);
            }

            const [outboxDoc] = await OutboxEvent.create(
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
            if (outboxDoc) journal.createdOutboxIds.push(outboxDoc._id);

            if (injectFailureAfterFirstMove && idx === 0) {
              const crash = new Error('Induced mid-transaction failure after moving first booking.');
              crash.code = 'TXN_INJECTED_FAILURE';
              crash.statusCode = 500;
              throw crash;
            }
            continue;
          }

          if (requireFullCoverage && approvedCoverDoctor) {
            const err = new Error(
              `Concurrent slot conflict: covering doctor ${approvedCoverDoctor.name} no longer has a free matching slot for ${appt.referenceNumber}.`
            );
            err.code = 'INSUFFICIENT_COVER_SLOTS';
            err.statusCode = 409;
            err.details = {
              unmatchedAppointments: [
                {
                  _id: appt._id,
                  referenceNumber: appt.referenceNumber,
                  date: appt.date,
                  startTime: appt.startTime
                }
              ]
            };
            throw err;
          }

          // Fallback when no covering doctor or insufficient cover slots (legacy leave without requireFullCoverage)
          const suggestedSlot = await Slot.findOne({
            hospitalId,
            doctorId: { $in: peerDoctorIds },
            date: appt.date,
            status: 'AVAILABLE'
          })
            .sort({ startTime: 1 })
            .session(session || null);

          journal.appointmentSnapshots.push(apptSnapshot);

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

          if (appt.slotId) {
            const prevSlotBefore = await Slot.findById(appt.slotId).session(session || null).lean();
            if (prevSlotBefore) {
              journal.slotSnapshots.push(prevSlotBefore);
            }
            await Slot.findByIdAndUpdate(
              appt.slotId,
              { $set: { status: 'BLOCKED_LEAVE' } },
              sessionOpts
            );
          }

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

          const [outboxDoc] = await OutboxEvent.create(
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
          if (outboxDoc) journal.createdOutboxIds.push(outboxDoc._id);

          if (injectFailureAfterFirstMove && idx === 0) {
            const crash = new Error('Induced mid-transaction failure after moving first booking.');
            crash.code = 'TXN_INJECTED_FAILURE';
            crash.statusCode = 500;
            throw crash;
          }
        }

        // Snapshot open slots before blocking
        const openSlotsBeforeBlock = await Slot.find({
          hospitalId,
          doctorId: doctor._id,
          date: { $gte: startDate, $lte: endDate },
          status: 'AVAILABLE'
        })
          .session(session || null)
          .lean();
        for (const s of openSlotsBeforeBlock) {
          journal.slotSnapshots.push(s);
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
        if (leave) journal.createdLeaveIds.push(leave._id);

        const [auditDoc] = await AuditLog.create(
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
                inConsultationConflictCount,
                coveringDoctorId: approvedCoverDoctor?._id || null
              }
            }
          ],
          sessionOpts
        );
        if (auditDoc) journal.createdAuditLogIds.push(auditDoc._id);

        if (doctor.userId) {
          const [docNotif] = await Notification.create(
            [
              {
                userId: doctor.userId,
                hospitalId,
                type: 'LEAVE_STATUS',
                priority: inConsultationConflictCount > 0 ? 'URGENT' : 'ROUTINE',
                title: 'Leave Approved & Schedule Updated',
                message: `Your leave (${startDate} to ${endDate}) was approved. ${movedToCoverCount} appointment(s) covered${inConsultationConflictCount > 0 ? `; ${inConsultationConflictCount} active consultation(s) unaffected.` : '.'}`,
                link: '/doctor-portal?tab=leave',
                metadata: { eventId, leaveId: String(leave._id), audience: 'doctor' }
              }
            ],
            sessionOpts
          );
          if (docNotif) journal.createdNotificationIds.push(docNotif._id);
        }

        return {
          leave,
          affectedAppointmentsCount: affectedAppointments.length,
          movedToCoverCount,
          inConsultationConflictCount,
          affectedAppointments
        };
      } catch (innerErr) {
        if (!session) {
          await rollbackCompensation(journal);
        }
        throw innerErr;
      }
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

  async assignCoverToLeaveRequest({
    hospitalId,
    leaveRequest,
    coveringDoctorId,
    assignedBy,
    io,
    injectFailureAfterFirstMove = false
  }) {
    if (!coveringDoctorId) {
      const err = new Error('coveringDoctorId is required.');
      err.code = 'MISSING_COVER_DOCTOR';
      err.statusCode = 400;
      throw err;
    }

    if (leaveRequest.status === 'SUBMITTED') {
      return this.recordDoctorLeave({
        hospitalId,
        doctorId: leaveRequest.doctorId,
        startDate: leaveRequest.startDate,
        endDate: leaveRequest.endDate,
        reason: leaveRequest.reason,
        coveringDoctorId,
        recordedBy: assignedBy,
        io,
        requireFullCoverage: true,
        injectFailureAfterFirstMove
      });
    }

    if (leaveRequest.status !== 'RECORDED_BY_ADMIN') {
      const err = new Error(`Cannot assign cover for leave request in status '${leaveRequest.status}'.`);
      err.code = 'INVALID_STATE';
      err.statusCode = 422;
      throw err;
    }

    const doctor = await Doctor.findOne({ _id: leaveRequest.doctorId, hospitalId });
    if (!doctor) {
      const err = new Error('Doctor not found in this hospital.');
      err.code = 'DOCTOR_NOT_FOUND';
      err.statusCode = 404;
      throw err;
    }

    const approvedCoverDoctor = await this.validateCoveringDoctor({
      hospitalId,
      leavingDoctor: doctor,
      coveringDoctorId,
      startDate: leaveRequest.startDate,
      endDate: leaveRequest.endDate
    });

    const eventId = leaveRequest.recordedEventId || generateLeaveEventId(leaveRequest.startDate);

    const result = await runWithOptionalTransaction(async (session) => {
      const sessionOpts = session ? { session } : {};
      const journal = {
        slotSnapshots: [],
        appointmentSnapshots: [],
        createdNotificationIds: [],
        createdOutboxIds: [],
        createdLeaveIds: [],
        createdAuditLogIds: []
      };

      const affectedAppointments = await Appointment.find({
        hospitalId,
        doctorId: doctor._id,
        date: { $gte: leaveRequest.startDate, $lte: leaveRequest.endDate },
        status: { $in: ['CONFIRMED', 'CHECKED_IN', 'REASSIGNMENT_PENDING'] }
      })
        .sort({ date: 1, startTime: 1 })
        .session(session || null);

      const coverPool = await Slot.find({
        hospitalId,
        doctorId: approvedCoverDoctor._id,
        date: { $gte: leaveRequest.startDate, $lte: leaveRequest.endDate },
        status: 'AVAILABLE'
      })
        .sort({ date: 1, startTime: 1 })
        .session(session || null)
        .lean();

      const { unmatchedAppointments } = matchAppointmentsToCoverPool(affectedAppointments, coverPool);
      if (unmatchedAppointments.length > 0) {
        const refs = unmatchedAppointments.map((u) => `${u.referenceNumber} (${u.date} ${u.startTime})`).join(', ');
        const err = new Error(
          `Cover assignment blocked: ${approvedCoverDoctor.name} lacks free matching slots for: ${refs}.`
        );
        err.code = 'INSUFFICIENT_COVER_SLOTS';
        err.statusCode = 422;
        err.details = { unmatchedAppointments };
        throw err;
      }

      let movedToCoverCount = 0;

      try {
        for (let idx = 0; idx < affectedAppointments.length; idx++) {
          const appt = affectedAppointments[idx];
          const apptSnapshot = {
            _id: appt._id,
            doctorId: appt.doctorId,
            coveringForDoctorId: appt.coveringForDoctorId || null,
            slotId: appt.slotId,
            date: appt.date,
            startTime: appt.startTime,
            endTime: appt.endTime,
            status: appt.status,
            version: appt.version || 0,
            reassignmentDetails: appt.reassignmentDetails
              ? JSON.parse(JSON.stringify(appt.reassignmentDetails))
              : undefined,
            statusHistory: JSON.parse(JSON.stringify(appt.statusHistory || []))
          };

          const candidateCoverSlots = await Slot.find({
            hospitalId,
            doctorId: approvedCoverDoctor._id,
            date: { $gte: leaveRequest.startDate, $lte: leaveRequest.endDate },
            status: 'AVAILABLE'
          })
            .sort({ date: 1, startTime: 1 })
            .session(session || null);

          const orderedCandidates = [
            ...candidateCoverSlots.filter((s) => s.date === appt.date && s.startTime === appt.startTime),
            ...candidateCoverSlots.filter((s) => s.date === appt.date && s.startTime !== appt.startTime),
            ...candidateCoverSlots.filter((s) => s.date !== appt.date)
          ];

          let movedSlot = null;
          for (const candidate of orderedCandidates) {
            const prevTargetSnap = {
              _id: candidate._id,
              status: candidate.status,
              bookedAppointmentId: candidate.bookedAppointmentId || null,
              heldByPatientId: candidate.heldByPatientId || null,
              holdExpiresAt: candidate.holdExpiresAt || null,
              version: candidate.version || 0
            };
            const claimed = await Slot.findOneAndUpdate(
              { _id: candidate._id, status: 'AVAILABLE' },
              { $set: { status: 'BOOKED', bookedAppointmentId: appt._id }, $inc: { version: 1 } },
              { new: true, ...(session ? { session } : {}) }
            );
            if (claimed) {
              journal.slotSnapshots.push(prevTargetSnap);
              movedSlot = claimed;
              break;
            }
          }

          if (!movedSlot) {
            const err = new Error(
              `Concurrent slot conflict while moving ${appt.referenceNumber} to ${approvedCoverDoctor.name}.`
            );
            err.code = 'INSUFFICIENT_COVER_SLOTS';
            err.statusCode = 409;
            throw err;
          }

          const prevDocId = appt.doctorId;
          const prevSlotId = appt.slotId;
          const prevStatus = appt.status;

          journal.appointmentSnapshots.push(apptSnapshot);

          appt.doctorId = approvedCoverDoctor._id;
          appt.coveringForDoctorId = prevDocId;
          appt.slotId = movedSlot._id;
          appt.date = movedSlot.date;
          appt.startTime = movedSlot.startTime;
          appt.endTime = movedSlot.endTime;
          appt.status = prevStatus === 'CHECKED_IN' ? 'CHECKED_IN' : 'CONFIRMED';
          appt.version = (appt.version || 0) + 1;
          appt.reassignmentDetails = {
            originalDoctorId: doctor._id,
            eventId,
            reason: leaveRequest.reason,
            suggestedDoctorId: approvedCoverDoctor._id,
            suggestedSlotId: movedSlot._id,
            deadlineAt: null,
            resolutionChoice: 'AUTO_COVER_MOVED'
          };
          appt.statusHistory.push({
            fromStatus: prevStatus,
            toStatus: appt.status,
            reason: `Transferred to covering physician ${approvedCoverDoctor.name} (${eventId})`,
            changedBy: assignedBy,
            timestamp: new Date()
          });
          await appt.save(sessionOpts);

          if (prevSlotId) {
            const prevSlotBefore = await Slot.findById(prevSlotId).session(session || null).lean();
            if (prevSlotBefore) {
              journal.slotSnapshots.push(prevSlotBefore);
            }
            await Slot.findByIdAndUpdate(
              prevSlotId,
              { $set: { status: 'BLOCKED_LEAVE', bookedAppointmentId: null } },
              sessionOpts
            );
          }

          movedToCoverCount += 1;

          const profile = await PatientProfile.findById(appt.patientProfileId).lean();
          if (profile?.userId) {
            const [patNotif] = await Notification.create(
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
            if (patNotif) journal.createdNotificationIds.push(patNotif._id);
          }

          const [outboxDoc] = await OutboxEvent.create(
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
          if (outboxDoc) journal.createdOutboxIds.push(outboxDoc._id);

          if (injectFailureAfterFirstMove && idx === 0) {
            const crash = new Error('Induced mid-transaction failure after moving first booking.');
            crash.code = 'TXN_INJECTED_FAILURE';
            crash.statusCode = 500;
            throw crash;
          }
        }

        const [auditDoc] = await AuditLog.create(
          [
            {
              eventType: 'COVER_ASSIGNED',
              actorId: assignedBy,
              actorRole: 'hospital_admin',
              hospitalId,
              resourceType: 'DoctorLeaveRequest',
              resourceId: leaveRequest._id.toString(),
              action: 'ASSIGN_COVER',
              status: 'ALLOWED',
              metadata: {
                eventId,
                movedToCoverCount,
                coveringDoctorId: approvedCoverDoctor._id
              }
            }
          ],
          sessionOpts
        );
        if (auditDoc) journal.createdAuditLogIds.push(auditDoc._id);

        return {
          leave: await DoctorLeave.findOne({ eventId, hospitalId }).lean(),
          affectedAppointmentsCount: affectedAppointments.length,
          movedToCoverCount,
          coveringDoctor: {
            _id: approvedCoverDoctor._id,
            name: approvedCoverDoctor.name,
            specialty: approvedCoverDoctor.specialty
          }
        };
      } catch (innerErr) {
        if (!session) {
          await rollbackCompensation(journal);
        }
        throw innerErr;
      }
    });

    invalidatePublicSearchCache();
    if (io) {
      io.to(`hospital:${hospitalId}`).emit('appointment_updated', { doctorId: doctor._id, eventId });
      io.to(`hospital:${hospitalId}`).emit('slot_status_changed', { doctorId: doctor._id, eventId });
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
          guidance: 'For acute chest pain or breathlessness, proceed directly to the nearest hospital emergency department immediately.'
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
