const { v4: uuidv4 } = require('uuid');
const Referral = require('../models/Referral');
const Hospital = require('../models/Hospital');
const Doctor = require('../models/Doctor');
const PatientProfile = require('../models/PatientProfile');
const OutboxEvent = require('../models/OutboxEvent');
const AuditLog = require('../models/AuditLog');
const Notification = require('../models/Notification');
const User = require('../models/User');
const notificationTemplateService = require('./notificationTemplateService');
const { runWithOptionalTransaction } = require('../utils/mongoTransaction');

const REFERRAL_TRANSITIONS = {
  SENT: ['RECEIVED', 'UNDER_REVIEW', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'EXPIRED'],
  RECEIVED: ['UNDER_REVIEW', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'EXPIRED'],
  UNDER_REVIEW: ['ACCEPTED', 'REJECTED', 'WITHDRAWN', 'EXPIRED'],
  ACCEPTED: ['PATIENT_NOTIFIED', 'ARRIVED', 'REJECTED'],
  PATIENT_NOTIFIED: ['ARRIVED', 'COMPLETED'],
  ARRIVED: ['COMPLETED'],
  COMPLETED: [],
  REJECTED: [],
  WITHDRAWN: [],
  EXPIRED: [],
  TRANSFERRED: []
};

function generateReferralNumber(dateStr) {
  const cleanDate = (dateStr || new Date().toISOString().split('T')[0]).replace(/-/g, '');
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let rand = '';
  for (let i = 0; i < 4; i++) {
    rand += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `REF-${cleanDate}-${rand}`;
}

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildError(message, code, statusCode) {
  const err = new Error(message);
  err.code = code;
  err.statusCode = statusCode;
  return err;
}

function assertTransition(currentStatus, nextStatus, { conflictOnError = false } = {}) {
  const allowed = REFERRAL_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(nextStatus)) {
    throw buildError(
      `Invalid referral transition from '${currentStatus}' to '${nextStatus}'.`,
      'INVALID_TRANSITION',
      conflictOnError ? 409 : 422
    );
  }
}

async function assertReceivingActor({ referralId, receivingHospitalId, actorUserId, actorRole, session }) {
  const query = Referral.findOne({ _id: referralId, receivingHospitalId });
  if (session) query.session(session);
  const referral = await query;

  if (!referral) {
    throw buildError('Referral not found or belongs to another hospital.', 'RESOURCE_NOT_FOUND', 404);
  }

  if (actorRole === 'doctor' && actorUserId) {
    const docQuery = Doctor.findOne({ userId: actorUserId }).lean();
    if (session) docQuery.session(session);
    const doctor = await docQuery;
    if (doctor) {
      if (referral.assignedCityDoctorId && referral.assignedCityDoctorId.toString() !== doctor._id.toString()) {
        throw buildError('Referral is assigned to a different specialist.', 'RESOURCE_NOT_FOUND', 404);
      }
      if (doctor.specialty && referral.targetSpecialty) {
        const docSpec = doctor.specialty.trim().toLowerCase();
        const refSpec = referral.targetSpecialty.trim().toLowerCase();
        if (docSpec && refSpec && !refSpec.includes(docSpec) && !docSpec.includes(refSpec)) {
          throw buildError('Referral specialty does not match your specialty.', 'RESOURCE_NOT_FOUND', 404);
        }
      }
    }
  }

  return referral;
}

class ReferralService {
  async createReferral({
    patientProfileId,
    referringHospitalId,
    referringDoctorId,
    receivingHospitalId,
    targetSpecialty,
    clinicalSummary,
    priority = 'ROUTINE',
    initialTeleconsultAppointmentId = null,
    dedupeKey,
    userId,
    io
  }) {
    // Prevent duplicate submission with dedupeKey
    const cleanDedupeKey =
      dedupeKey ||
      `${referringDoctorId}_${patientProfileId}_${targetSpecialty}_${new Date().toISOString().split('T')[0]}`;

    const existing = await Referral.findOne({ dedupeKey: cleanDedupeKey });
    if (existing) {
      return existing; // Idempotent return of existing referral
    }

    const patient = await PatientProfile.findById(patientProfileId);
    if (!patient) {
      throw buildError('Patient profile not found.', 'PATIENT_NOT_FOUND', 404);
    }

    let resolvedDoctorId = referringDoctorId || userId;
    if (referringDoctorId || userId) {
      const doctor = await Doctor.findOne({
        $or: [
          ...(referringDoctorId ? [{ _id: referringDoctorId }, { userId: referringDoctorId }] : []),
          ...(userId ? [{ userId }] : [])
        ]
      });
      if (doctor) {
        const isVerified =
          doctor.verificationStatus === 'VERIFIED' || doctor.verificationStatus === 'DEMO_NOT_VERIFIED';
        if (!isVerified) {
          throw buildError(
            'Doctors without a completed registration check cannot create referrals.',
            'DOCTOR_NOT_VERIFIED',
            403
          );
        }
        resolvedDoctorId = doctor._id;
      }
    }

    const receivingHospital = await Hospital.findById(receivingHospitalId);
    if (!receivingHospital) {
      throw buildError('Receiving hospital not found.', 'HOSPITAL_NOT_FOUND', 404);
    }

    const referralNumber = generateReferralNumber();
    const deadlineHours = priority === 'CRITICAL' ? 12 : priority === 'URGENT' ? 24 : 48;
    const responseDeadlineAt = new Date(Date.now() + deadlineHours * 60 * 60 * 1000);

    const referral = await runWithOptionalTransaction(async (session) => {
      const sessionOpts = session ? { session } : {};
      const [created] = await Referral.create(
        [
          {
            referralNumber,
            dedupeKey: cleanDedupeKey,
            patientProfileId,
            referringHospitalId,
            referringDoctorId: resolvedDoctorId,
            receivingHospitalId,
            targetSpecialty,
            clinicalSummary,
            priority,
            initialTeleconsultAppointmentId,
            responseDeadlineAt,
            status: 'SENT',
            journeyMetrics: { sentAt: new Date() },
            statusHistory: [
              {
                fromStatus: 'INITIATED',
                toStatus: 'SENT',
                reason: 'Referral dispatched by referring physician',
                changedBy: userId,
                timestamp: new Date()
              }
            ]
          }
        ],
        sessionOpts
      );

      const refRecipient = patient?.userId
        ? await User.findById(patient.userId).select('preferredLanguage').lean()
        : null;
      const refLang = notificationTemplateService.normalizeLanguage(refRecipient?.preferredLanguage);
      const refChannels = notificationTemplateService.renderMultiChannelNotification(
        'REFERRAL_DISPATCHED',
        { referralNumber: created.referralNumber, targetSpecialty, priority },
        refLang
      );

      await OutboxEvent.create(
        [
          {
            eventType: 'REFERRAL_DISPATCHED',
            aggregateId: created._id.toString(),
            payload: {
              referralNumber: created.referralNumber,
              referringHospitalId,
              receivingHospitalId,
              priority,
              targetSpecialty,
              recipientLanguage: refLang,
              renderedChannels: refChannels
            }
          }
        ],
        sessionOpts
      );

      await AuditLog.create(
        [
          {
            eventType: 'REFERRAL_CREATED',
            actorId: userId,
            actorRole: 'doctor',
            hospitalId: referringHospitalId,
            patientId: patientProfileId,
            resourceType: 'Referral',
            resourceId: created._id.toString(),
            action: 'DISPATCH_REFERRAL',
            status: 'ALLOWED',
            metadata: { referralNumber, priority }
          }
        ],
        sessionOpts
      );

      const receivingAdmins = await User.find({
        hospitalId: receivingHospitalId,
        role: 'hospital_admin',
        isActive: true
      })
        .select('_id')
        .lean();
      if (receivingAdmins.length > 0) {
        await Notification.create(
          receivingAdmins.map((adm) => ({
            userId: adm._id,
            hospitalId: receivingHospitalId,
            title: `Inbound Referral Received (${created.referralNumber})`,
            message: `New ${priority} ${targetSpecialty} referral ${created.referralNumber} awaiting hospital response.`,
            type: 'REFERRAL_NEW',
            priority: priority === 'CRITICAL' ? 'CRITICAL' : priority === 'URGENT' ? 'URGENT' : 'ROUTINE',
            link: '/admin-console?tab=referrals',
            metadata: { audience: 'hospital_admin', referralNumber: created.referralNumber }
          })),
          sessionOpts
        );
      }

      return created;
    });

    if (io) {
      io.to(`hospital:${receivingHospitalId}`).emit('new_referral_received', {
        referralId: referral._id,
        referralNumber,
        priority,
        targetSpecialty
      });
    }

    return referral;
  }

  async receiveReferral(referralId, userId, receivingHospitalId, { actorRole, idempotencyKey } = {}) {
    return runWithOptionalTransaction(async (session) => {
      const sessionOpts = session ? { session } : {};
      const referral = await assertReceivingActor({
        referralId,
        receivingHospitalId,
        actorUserId: userId,
        actorRole,
        session
      });

      if (idempotencyKey && referral.processedIdempotencyKeys?.includes(idempotencyKey)) {
        return referral;
      }

      if (referral.status === 'RECEIVED') {
        return referral;
      }

      assertTransition(referral.status, 'RECEIVED');

      const now = new Date();
      const sentTime = referral.journeyMetrics.sentAt || referral.createdAt;
      const sentToReceivedMinutes = Math.round((now.getTime() - new Date(sentTime).getTime()) / (60 * 1000));

      referral.status = 'RECEIVED';
      referral.journeyMetrics.receivedAt = now;
      referral.journeyMetrics.sentToReceivedMinutes = sentToReceivedMinutes;
      if (idempotencyKey) {
        referral.processedIdempotencyKeys = [...(referral.processedIdempotencyKeys || []), idempotencyKey];
      }
      referral.statusHistory.push({
        fromStatus: 'SENT',
        toStatus: 'RECEIVED',
        reason: 'Referral acknowledged in receiving hospital queue',
        changedBy: userId,
        timestamp: now
      });

      await referral.save(sessionOpts);
      await AuditLog.create(
        [
          {
            eventType: 'REFERRAL_RECEIVED',
            actorId: userId,
            actorRole: actorRole || 'doctor',
            hospitalId: receivingHospitalId,
            patientId: referral.patientProfileId,
            resourceType: 'Referral',
            resourceId: referral._id.toString(),
            action: 'RECEIVE_REFERRAL',
            status: 'EXECUTED',
            metadata: { referralNumber: referral.referralNumber }
          }
        ],
        sessionOpts
      );
      return referral;
    });
  }

  async reviewReferral(referralId, userId, receivingHospitalId, { actorRole, idempotencyKey } = {}) {
    return runWithOptionalTransaction(async (session) => {
      const sessionOpts = session ? { session } : {};
      const referral = await assertReceivingActor({
        referralId,
        receivingHospitalId,
        actorUserId: userId,
        actorRole,
        session
      });

      if (idempotencyKey && referral.processedIdempotencyKeys?.includes(idempotencyKey)) {
        return referral;
      }

      assertTransition(referral.status, 'UNDER_REVIEW');

      const prev = referral.status;
      referral.status = 'UNDER_REVIEW';
      if (idempotencyKey) {
        referral.processedIdempotencyKeys = [...(referral.processedIdempotencyKeys || []), idempotencyKey];
      }
      referral.statusHistory.push({
        fromStatus: prev,
        toStatus: 'UNDER_REVIEW',
        reason: 'Clinical specialist assigned to evaluate referral',
        changedBy: userId,
        timestamp: new Date()
      });

      await referral.save(sessionOpts);
      await AuditLog.create(
        [
          {
            eventType: 'REFERRAL_UNDER_REVIEW',
            actorId: userId,
            actorRole: actorRole || 'doctor',
            hospitalId: receivingHospitalId,
            patientId: referral.patientProfileId,
            resourceType: 'Referral',
            resourceId: referral._id.toString(),
            action: 'REVIEW_REFERRAL',
            status: 'EXECUTED',
            metadata: { referralNumber: referral.referralNumber, fromStatus: prev }
          }
        ],
        sessionOpts
      );
      return referral;
    });
  }

  async acceptReferral(
    referralId,
    { assignedCityDoctorId, assignedCitySlotId, idempotencyKey } = {},
    userId,
    receivingHospitalId,
    io,
    actorRole
  ) {
    const updated = await runWithOptionalTransaction(async (session) => {
      const sessionOpts = session ? { session } : {};
      const referral = await assertReceivingActor({
        referralId,
        receivingHospitalId,
        actorUserId: userId,
        actorRole,
        session
      });

      if (idempotencyKey && referral.processedIdempotencyKeys?.includes(idempotencyKey)) {
        return referral;
      }

      if (actorRole === 'hospital_admin' && referral.status !== 'SENT') {
        throw buildError(
          `Hospital admin accept is allowed only on SENT referrals (current status: '${referral.status}').`,
          'REFERRAL_STATUS_CONFLICT',
          409
        );
      }

      assertTransition(referral.status, 'ACCEPTED', { conflictOnError: true });

      let resolvedCityDocId = assignedCityDoctorId || referral.assignedCityDoctorId || null;
      if (!resolvedCityDocId && actorRole === 'doctor' && userId) {
        const doc = await Doctor.findOne({ userId }).select('_id').lean();
        if (doc) resolvedCityDocId = doc._id;
      }

      const prev = referral.status;
      referral.status = 'ACCEPTED';
      referral.assignedCityDoctorId = resolvedCityDocId;
      referral.assignedCitySlotId = assignedCitySlotId || null;
      referral.journeyMetrics.acceptedAt = new Date();
      if (idempotencyKey) {
        referral.processedIdempotencyKeys = [...(referral.processedIdempotencyKeys || []), idempotencyKey];
      }
      referral.statusHistory.push({
        fromStatus: prev,
        toStatus: 'ACCEPTED',
        reason: 'Receiving hospital accepted referral and scheduled care intake',
        changedBy: userId,
        timestamp: new Date()
      });

      await referral.save(sessionOpts);

      const acceptProfile = await PatientProfile.findById(referral.patientProfileId).select('userId').lean();
      const acceptRecipient = acceptProfile?.userId
        ? await User.findById(acceptProfile.userId).select('preferredLanguage').lean()
        : null;
      const acceptLang = notificationTemplateService.normalizeLanguage(acceptRecipient?.preferredLanguage);
      const acceptChannels = notificationTemplateService.renderMultiChannelNotification(
        'REFERRAL_ACCEPTED',
        { referralNumber: referral.referralNumber, status: 'ACCEPTED' },
        acceptLang
      );

      await OutboxEvent.create(
        [
          {
            eventType: 'REFERRAL_ACCEPTED',
            aggregateId: referral._id.toString(),
            payload: {
              referralNumber: referral.referralNumber,
              patientProfileId: referral.patientProfileId,
              receivingHospitalId,
              recipientLanguage: acceptLang,
              renderedChannels: acceptChannels
            }
          }
        ],
        sessionOpts
      );

      await AuditLog.create(
        [
          {
            eventType: 'REFERRAL_ACCEPTED',
            actorId: userId,
            actorRole: actorRole || 'doctor',
            hospitalId: receivingHospitalId,
            patientId: referral.patientProfileId,
            resourceType: 'Referral',
            resourceId: referral._id.toString(),
            action: 'ACCEPT_REFERRAL',
            status: 'ALLOWED',
            beforeState: { status: prev },
            afterState: { status: 'ACCEPTED' },
            metadata: { referralNumber: referral.referralNumber, fromStatus: prev }
          }
        ],
        sessionOpts
      );

      // Notify referring clinician/sender once referral commit succeeds (R-06)
      if (referral.referringDoctorId) {
        await Notification.create(
          [
            {
              userId: referral.referringDoctorId,
              hospitalId: referral.referringHospitalId,
              title: `Referral Accepted (${referral.referralNumber})`,
              message: `Referral ${referral.referralNumber} (${referral.targetSpecialty}) was accepted by the receiving hospital.`,
              type: 'REFERRAL_STATUS',
              link: '/doctor-portal?tab=referrals',
              metadata: { referralNumber: referral.referralNumber }
            }
          ],
          sessionOpts
        );
      }

      return referral;
    });

    if (io) {
      io.to(`hospital:${receivingHospitalId}`).emit('appointment_updated', { referralId: updated._id });
      if (updated.referringHospitalId) {
        io.to(`hospital:${updated.referringHospitalId}`).emit('referral_updated', {
          referralId: updated._id,
          status: 'ACCEPTED'
        });
      }
    }
    return updated;
  }

  async patientConfirm(referralId, userId, idempotencyKey) {
    return runWithOptionalTransaction(async (session) => {
      const sessionOpts = session ? { session } : {};
      const referral = await Referral.findById(referralId).populate('patientProfileId');
      if (
        !referral ||
        !referral.patientProfileId?.userId ||
        referral.patientProfileId.userId.toString() !== userId.toString()
      ) {
        throw buildError('Referral not found.', 'RESOURCE_NOT_FOUND', 404);
      }

      if (idempotencyKey && referral.processedIdempotencyKeys?.includes(idempotencyKey)) {
        return referral;
      }

      assertTransition(referral.status, 'PATIENT_NOTIFIED');

      const prev = referral.status;
      referral.status = 'PATIENT_NOTIFIED';
      referral.patientConfirmedAt = new Date();
      if (idempotencyKey) {
        referral.processedIdempotencyKeys = [...(referral.processedIdempotencyKeys || []), idempotencyKey];
      }
      referral.statusHistory.push({
        fromStatus: prev,
        toStatus: 'PATIENT_NOTIFIED',
        reason: 'Patient confirmed travel and acceptance of city intake',
        changedBy: userId,
        timestamp: new Date()
      });

      await referral.save(sessionOpts);
      await AuditLog.create(
        [
          {
            eventType: 'REFERRAL_PATIENT_CONFIRMED',
            actorId: userId,
            actorRole: 'patient',
            hospitalId: referral.receivingHospitalId,
            patientId: referral.patientProfileId._id,
            resourceType: 'Referral',
            resourceId: referral._id.toString(),
            action: 'PATIENT_CONFIRM_REFERRAL',
            status: 'EXECUTED',
            metadata: { referralNumber: referral.referralNumber }
          }
        ],
        sessionOpts
      );
      return referral;
    });
  }

  async markPatientArrived(referralId, userId, receivingHospitalId, { actorRole, idempotencyKey } = {}) {
    return runWithOptionalTransaction(async (session) => {
      const sessionOpts = session ? { session } : {};
      const referral = await assertReceivingActor({
        referralId,
        receivingHospitalId,
        actorUserId: userId,
        actorRole,
        session
      });

      if (idempotencyKey && referral.processedIdempotencyKeys?.includes(idempotencyKey)) {
        return referral;
      }

      assertTransition(referral.status, 'ARRIVED');

      const prev = referral.status;
      referral.status = 'ARRIVED';
      referral.journeyMetrics.arrivedAt = new Date();
      if (idempotencyKey) {
        referral.processedIdempotencyKeys = [...(referral.processedIdempotencyKeys || []), idempotencyKey];
      }
      referral.statusHistory.push({
        fromStatus: prev,
        toStatus: 'ARRIVED',
        reason: 'Patient arrived and checked in at receiving hospital triage',
        changedBy: userId,
        timestamp: new Date()
      });

      await referral.save(sessionOpts);
      await AuditLog.create(
        [
          {
            eventType: 'REFERRAL_ARRIVED',
            actorId: userId,
            actorRole: actorRole || 'doctor',
            hospitalId: receivingHospitalId,
            patientId: referral.patientProfileId,
            resourceType: 'Referral',
            resourceId: referral._id.toString(),
            action: 'MARK_ARRIVED',
            status: 'EXECUTED',
            metadata: { referralNumber: referral.referralNumber, fromStatus: prev }
          }
        ],
        sessionOpts
      );
      return referral;
    });
  }

  async completeReferral(
    referralId,
    { outcomeSummary, idempotencyKey } = {},
    userId,
    receivingHospitalId,
    actorRole
  ) {
    return runWithOptionalTransaction(async (session) => {
      const sessionOpts = session ? { session } : {};
      const referral = await assertReceivingActor({
        referralId,
        receivingHospitalId,
        actorUserId: userId,
        actorRole,
        session
      });

      if (idempotencyKey && referral.processedIdempotencyKeys?.includes(idempotencyKey)) {
        return referral;
      }

      assertTransition(referral.status, 'COMPLETED');

      const now = new Date();
      const arrivedAt = referral.journeyMetrics.arrivedAt || referral.journeyMetrics.acceptedAt || referral.createdAt;
      const arrivalToCompletionMinutes = Math.round((now.getTime() - new Date(arrivedAt).getTime()) / (60 * 1000));

      const prev = referral.status;
      referral.status = 'COMPLETED';
      referral.journeyMetrics.completedAt = now;
      referral.journeyMetrics.arrivalToCompletionMinutes = arrivalToCompletionMinutes;
      if (idempotencyKey) {
        referral.processedIdempotencyKeys = [...(referral.processedIdempotencyKeys || []), idempotencyKey];
      }
      referral.statusHistory.push({
        fromStatus: prev,
        toStatus: 'COMPLETED',
        reason: outcomeSummary || 'Patient treatment course successfully completed',
        changedBy: userId,
        timestamp: now
      });

      await referral.save(sessionOpts);
      await AuditLog.create(
        [
          {
            eventType: 'REFERRAL_COMPLETED',
            actorId: userId,
            actorRole: actorRole || 'doctor',
            hospitalId: receivingHospitalId,
            patientId: referral.patientProfileId,
            resourceType: 'Referral',
            resourceId: referral._id.toString(),
            action: 'COMPLETE_REFERRAL',
            status: 'EXECUTED',
            metadata: { referralNumber: referral.referralNumber, fromStatus: prev }
          }
        ],
        sessionOpts
      );
      return referral;
    });
  }

  async rejectReferral(
    referralId,
    { reason, alternativeHospitalIds = [], idempotencyKey } = {},
    userId,
    receivingHospitalId,
    actorRole
  ) {
    return runWithOptionalTransaction(async (session) => {
      const sessionOpts = session ? { session } : {};
      const referral = await assertReceivingActor({
        referralId,
        receivingHospitalId,
        actorUserId: userId,
        actorRole,
        session
      });

      if (idempotencyKey && referral.processedIdempotencyKeys?.includes(idempotencyKey)) {
        return referral;
      }

      if (actorRole === 'hospital_admin' && referral.status !== 'SENT') {
        throw buildError(
          `Hospital admin decline is allowed only on SENT referrals (current status: '${referral.status}').`,
          'REFERRAL_STATUS_CONFLICT',
          409
        );
      }

      assertTransition(referral.status, 'REJECTED', { conflictOnError: true });

      let alternatives = alternativeHospitalIds;
      if (!alternatives || alternatives.length === 0) {
        const altHospitals = await Hospital.find({
          _id: { $ne: receivingHospitalId },
          isVerified: true
        })
          .limit(3)
          .select('_id name address');
        alternatives = altHospitals.map((h) => h._id);
      }

      const prev = referral.status;
      referral.status = 'REJECTED';
      referral.alternativeHospitals = alternatives.map((hId) => ({
        hospitalId: hId,
        suggestedReason: 'Alternative active hospital with matching specialty'
      }));
      if (idempotencyKey) {
        referral.processedIdempotencyKeys = [...(referral.processedIdempotencyKeys || []), idempotencyKey];
      }

      referral.statusHistory.push({
        fromStatus: prev,
        toStatus: 'REJECTED',
        reason: reason || 'Capacity or resource limitation at receiving hospital',
        changedBy: userId,
        timestamp: new Date()
      });

      await referral.save(sessionOpts);
      await AuditLog.create(
        [
          {
            eventType: 'REFERRAL_REJECTED',
            actorId: userId,
            actorRole: actorRole || 'doctor',
            hospitalId: receivingHospitalId,
            patientId: referral.patientProfileId,
            resourceType: 'Referral',
            resourceId: referral._id.toString(),
            action: 'REJECT_REFERRAL',
            status: 'ALLOWED',
            beforeState: { status: prev },
            afterState: { status: 'REJECTED' },
            metadata: { referralNumber: referral.referralNumber, fromStatus: prev }
          }
        ],
        sessionOpts
      );
      if (referral.referringDoctorId) {
        await Notification.create(
          [
            {
              userId: referral.referringDoctorId,
              hospitalId: referral.referringHospitalId,
              title: `Referral Declined (${referral.referralNumber})`,
              message: `Referral ${referral.referralNumber} was declined by the receiving hospital.`,
              type: 'REFERRAL_STATUS',
              link: '/doctor-portal?tab=referrals',
              metadata: { referralNumber: referral.referralNumber }
            }
          ],
          sessionOpts
        );
      }
      return referral;
    });
  }

  async withdrawReferral(referralId, userId, reason = 'Withdrawn by referring clinician', { actorRole, idempotencyKey } = {}) {
    return runWithOptionalTransaction(async (session) => {
      const sessionOpts = session ? { session } : {};
      const referral = await Referral.findById(referralId).populate('patientProfileId', 'userId');
      if (!referral) {
        throw buildError('Referral not found.', 'RESOURCE_NOT_FOUND', 404);
      }

      if (actorRole === 'patient') {
        if (!referral.patientProfileId?.userId || referral.patientProfileId.userId.toString() !== userId.toString()) {
          throw buildError('Referral not found.', 'RESOURCE_NOT_FOUND', 404);
        }
      } else {
        const doctor = await Doctor.findOne({ userId }).lean();
        const isSenderUser = referral.referringDoctorId?.toString() === userId.toString();
        const isSenderDoc = doctor && referral.referringDoctorId?.toString() === doctor._id.toString();
        if (!isSenderUser && !isSenderDoc) {
          throw buildError('Referral not found or belongs to another clinician.', 'RESOURCE_NOT_FOUND', 404);
        }
      }

      if (idempotencyKey && referral.processedIdempotencyKeys?.includes(idempotencyKey)) {
        return referral;
      }

      assertTransition(referral.status, 'WITHDRAWN');

      const prev = referral.status;
      referral.status = 'WITHDRAWN';
      if (idempotencyKey) {
        referral.processedIdempotencyKeys = [...(referral.processedIdempotencyKeys || []), idempotencyKey];
      }
      referral.statusHistory.push({
        fromStatus: prev,
        toStatus: 'WITHDRAWN',
        reason,
        changedBy: userId,
        timestamp: new Date()
      });

      await referral.save(sessionOpts);
      await AuditLog.create(
        [
          {
            eventType: 'REFERRAL_WITHDRAWN',
            actorId: userId,
            actorRole: actorRole || 'doctor',
            hospitalId: referral.referringHospitalId,
            patientId: referral.patientProfileId?._id || referral.patientProfileId,
            resourceType: 'Referral',
            resourceId: referral._id.toString(),
            action: 'WITHDRAW_REFERRAL',
            status: 'EXECUTED',
            metadata: { referralNumber: referral.referralNumber, fromStatus: prev }
          }
        ],
        sessionOpts
      );
      return referral;
    });
  }

  async getHospitalReferrals(hospitalId, type = 'incoming', { userId, role } = {}) {
    let query;
    if (type === 'incoming') {
      query = { receivingHospitalId: hospitalId };
      if (role === 'doctor' && userId) {
        const doctor = await Doctor.findOne({ userId }).select('specialty').lean();
        if (doctor?.specialty) {
          query.targetSpecialty = { $regex: escapeRegex(doctor.specialty), $options: 'i' };
        }
      }
    } else {
      query = { referringHospitalId: hospitalId };
      if (role === 'doctor' && userId) {
        const doctor = await Doctor.findOne({ userId }).select('_id').lean();
        const allowedIds = doctor ? [doctor._id, userId] : [userId];
        query.referringDoctorId = { $in: allowedIds };
      }
    }

    const rows = await Referral.find(query)
      .populate('patientProfileId', 'fullName age dateOfBirth')
      .populate('referringHospitalId', 'name address')
      .populate('receivingHospitalId', 'name address')
      .populate('referringDoctorId', 'name specialty')
      .sort({ createdAt: -1 })
      .lean();

    if (role === 'hospital_admin' || role === 'super_admin') {
      const { toAdminReferralDto } = require('../utils/adminDto');
      return rows.map(toAdminReferralDto);
    }
    return rows;
  }
}

module.exports = new ReferralService();
