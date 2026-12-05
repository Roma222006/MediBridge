const jwt = require('jsonwebtoken');
const Appointment = require('../models/Appointment');
const Doctor = require('../models/Doctor');
const PatientProfile = require('../models/PatientProfile');
const config = require('../config');
const { computeTwoStageSummary } = require('../utils/doctorVerification');
const { parseSlotStartTimestampMs } = require('../utils/dateTime');
const { isDemoModeEnabled } = require('../utils/demoGuard');

function computeAgeDisplay(dateOfBirth, gender) {
  let ageStr = '';
  if (dateOfBirth) {
    const dob = new Date(dateOfBirth);
    if (!Number.isNaN(dob.getTime())) {
      const diff = Date.now() - dob.getTime();
      const years = Math.max(0, Math.floor(diff / (365.25 * 24 * 60 * 60 * 1000)));
      ageStr = `${years} yrs`;
    }
  }
  const cleanGender = gender ? String(gender).trim() : '';
  return [ageStr, cleanGender].filter(Boolean).join(' / ') || 'Adult';
}

function getConfiguredIceServers() {
  if (process.env.WEBRTC_ICE_SERVERS_JSON) {
    try {
      const parsed = JSON.parse(process.env.WEBRTC_ICE_SERVERS_JSON);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // Fallback safely if JSON is malformed
    }
  }
  const servers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ];
  if (process.env.TURN_URL && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
    servers.push({
      urls: process.env.TURN_URL,
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_CREDENTIAL
    });
  }
  return servers;
}

class TeleconsultController {
  async joinSession(req, res, next) {
    try {
      const { appointmentId } = req.params;
      const user = req.user;

      const appointment = await Appointment.findById(appointmentId)
        .populate('doctorId', 'name specialty qualifications regNumber councilName opdRoom department verificationStatus verifiedAt registrationCheckedAt employmentConfirmedAt userId')
        .populate('patientProfileId', 'fullName dateOfBirth gender userId')
        .populate('hospitalId', 'name');

      if (!appointment) {
        return res.status(404).json({
          success: false,
          error: { code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found.' }
        });
      }

      if (appointment.type !== 'consultation_tele') {
        return res.status(400).json({
          success: false,
          error: { code: 'INVALID_CONSULTATION_TYPE', message: 'This appointment is not scheduled for teleconsultation.' }
        });
      }

      if (!['CONFIRMED', 'CHECKED_IN', 'IN_CONSULTATION'].includes(appointment.status)) {
        return res.status(400).json({
          success: false,
          error: { code: 'INVALID_APPOINTMENT_STATUS', message: `Cannot join teleconsult in status: ${appointment.status}` }
        });
      }

      // Authorization check: Is user either the doctor or the patient owner?
      const isDoctor =
        user.role === 'doctor' &&
        appointment.doctorId &&
        appointment.doctorId.userId.toString() === user._id.toString();

      const isPatient =
        user.role === 'patient' &&
        appointment.patientProfileId &&
        appointment.patientProfileId.userId.toString() === user._id.toString();

      if (!isDoctor && !isPatient) {
        return res.status(403).json({
          success: false,
          error: { code: 'JOIN_UNAUTHORIZED', message: 'You are not an authorized participant in this consultation.' }
        });
      }

      // Enforce 10-minute pre-start join window outside DEMO_MODE=true
      const demoMode = isDemoModeEnabled();
      const startMs = parseSlotStartTimestampMs(appointment.date, appointment.startTime);
      const endMsRaw = parseSlotStartTimestampMs(appointment.date, appointment.endTime);
      const effectiveEndMs = Number.isFinite(endMsRaw) && endMsRaw > startMs ? endMsRaw : startMs + 30 * 60 * 1000;
      const nowMs = Date.now();
      if (!demoMode && Number.isFinite(startMs)) {
        const earliestJoinMs = startMs - 10 * 60 * 1000;
        const latestJoinMs = effectiveEndMs + 60 * 60 * 1000;
        if (nowMs < earliestJoinMs || nowMs > latestJoinMs) {
          return res.status(422).json({
            success: false,
            error: {
              code: 'OUTSIDE_JOIN_WINDOW',
              message: `Teleconsultation room opens 10 minutes before scheduled time (${appointment.date} ${appointment.startTime}).`
            }
          });
        }
      }

      const participantRole = isDoctor ? 'DOCTOR' : 'PATIENT';
      const participantName = isDoctor
        ? appointment.doctorId.name
        : appointment.patientProfileId.fullName;

      // Update joined timestamp
      const now = new Date();
      if (isDoctor) {
        appointment.teleconsultSession.doctorJoinedAt = now;
        if (appointment.status === 'CONFIRMED' || appointment.status === 'CHECKED_IN') {
          appointment.status = 'IN_CONSULTATION';
          appointment.statusHistory.push({
            fromStatus: 'CONFIRMED',
            toStatus: 'IN_CONSULTATION',
            reason: 'Doctor commenced teleconsultation session',
            changedBy: user._id,
            timestamp: now
          });
        }
      } else {
        appointment.teleconsultSession.patientJoinedAt = now;
      }

      await appointment.save();

      // Issue participant-bound session token (valid 1 hour)
      const sessionToken = jwt.sign(
        {
          appointmentId: appointment._id,
          referenceNumber: appointment.referenceNumber,
          participantRole,
          participantName,
          userId: user._id,
          purpose: 'teleconsult_participant'
        },
        config.jwt.accessSecret,
        { expiresIn: '1h' }
      );

      // Socket.IO broadcast: participant joined
      const io = req.app.get('io');
      if (io) {
        io.to(`teleconsult:${appointment._id}`).emit('participant_joined', {
          participantRole,
          participantName,
          joinedAt: now
        });
      }

      // Waiting room check: If patient joined but doctor has not yet joined
      const doctorPresent = !!appointment.teleconsultSession.doctorJoinedAt;
      const isWaiting = isPatient && !doctorPresent;

      const docProfile = appointment.doctorId
        ? {
            id: appointment.doctorId._id,
            name: appointment.doctorId.name,
            specialty: appointment.doctorId.specialty,
            qualifications: appointment.doctorId.qualifications,
            regNumber: appointment.doctorId.regNumber,
            councilName: appointment.doctorId.councilName,
            opdRoom: appointment.doctorId.opdRoom || '',
            department: appointment.doctorId.department || appointment.doctorId.specialty || '',
            hospitalName: appointment.hospitalId?.name || '',
            verificationStatus: appointment.doctorId.verificationStatus,
            ...computeTwoStageSummary(appointment.doctorId)
          }
        : null;

      res.json({
        success: true,
        data: {
          appointmentId: appointment._id,
          patientProfileId: appointment.patientProfileId?._id || null,
          patientAgeDisplay: computeAgeDisplay(appointment.patientProfileId?.dateOfBirth, appointment.patientProfileId?.gender),
          scheduledDate: appointment.date,
          scheduledTime: appointment.startTime,
          referenceNumber: appointment.referenceNumber,
          participantRole,
          participantName,
          patientName: appointment.patientProfileId?.fullName || 'Patient',
          peerName: isDoctor
            ? (appointment.patientProfileId?.fullName || 'Patient')
            : (appointment.doctorId?.name || 'Attending Physician'),
          hospitalName: appointment.hospitalId?.name || '',
          sessionToken,
          status: appointment.status,
          demoMode,
          waitingRoom: isWaiting,
          waitingMessage: isWaiting
            ? 'You have securely entered the waiting room. ' +
              (appointment.doctorId ? appointment.doctorId.name : 'Specialist') +
              ' will join shortly.'
            : 'Teleconsultation bridge active.',
          doctorProfile: docProfile,
          doctorVerificationBadge: docProfile?.verificationBadgeText || 'Demo, not verified',
          iceServers: getConfiguredIceServers(),
          tierDelivered: 'Tier 1 (Booking-linked session, participant-bound token, waiting room state & join authorization)'
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getSessionStatus(req, res, next) {
    try {
      const { appointmentId } = req.params;
      const user = req.user;

      if (user.role !== 'doctor' && user.role !== 'patient') {
        return res.status(403).json({
          success: false,
          error: {
            code: 'FORBIDDEN',
            message: 'Clinical session status is restricted to participating doctor and patient accounts.'
          }
        });
      }

      const appointment = await Appointment.findById(appointmentId)
        .populate('doctorId', 'userId')
        .populate('patientProfileId', 'userId')
        .lean();

      if (!appointment) {
        return res.status(404).json({
          success: false,
          error: { code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found.' }
        });
      }

      const isOwnerDoctor =
        user.role === 'doctor' &&
        appointment.doctorId?.userId &&
        appointment.doctorId.userId.toString() === user._id.toString();
      const isOwnerPatient =
        user.role === 'patient' &&
        appointment.patientProfileId?.userId &&
        appointment.patientProfileId.userId.toString() === user._id.toString();

      if (!isOwnerDoctor && !isOwnerPatient) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Session not found for this account.' }
        });
      }

      res.json({
        success: true,
        data: {
          referenceNumber: appointment.referenceNumber,
          status: appointment.status,
          teleconsultSession: appointment.teleconsultSession,
          doctorPresent: !!appointment.teleconsultSession?.doctorJoinedAt,
          patientPresent: !!appointment.teleconsultSession?.patientJoinedAt
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async saveNotes(req, res, next) {
    try {
      const { appointmentId } = req.params;
      const {
        content,
        chiefComplaint,
        diagnosis,
        examinationFindings,
        vitals,
        isDraft,
        version,
        recommendInPerson,
        convertedToReferral
      } = req.body;
      const user = req.user;

      if (user.role !== 'doctor') {
        return res.status(403).json({
          success: false,
          error: { code: 'FORBIDDEN', message: 'Only attending physicians can document consultation notes.' }
        });
      }

      const doctor = await Doctor.findOne({ userId: user._id });
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      const appointment = await Appointment.findById(appointmentId);
      if (!appointment) {
        return res.status(404).json({
          success: false,
          error: { code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found.' }
        });
      }

      if (!appointment.doctorId || appointment.doctorId.toString() !== doctor._id.toString()) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Appointment not assigned to this doctor.' }
        });
      }

      const cleanChief = chiefComplaint !== undefined ? String(chiefComplaint).trim() : undefined;
      const cleanDiag = diagnosis !== undefined ? String(diagnosis).trim() : undefined;
      const cleanExam = examinationFindings !== undefined ? String(examinationFindings).trim() : undefined;
      const cleanRawContent = content !== undefined ? String(content).trim() : undefined;
      const synthesizedContent =
        cleanRawContent ||
        [cleanChief && `Chief Complaint: ${cleanChief}`, cleanDiag && `Diagnosis: ${cleanDiag}`, cleanExam && `Exam: ${cleanExam}`]
          .filter(Boolean)
          .join('\n');

      if (!isDraft && !synthesizedContent) {
        return res.status(422).json({
          success: false,
          error: { code: 'VALIDATION_FAILED', message: 'Clinical notes content or structured diagnosis/complaint cannot be blank when finalizing consultation.' }
        });
      }

      const ConsultationNote = require('../models/ConsultationNote');
      let note = await ConsultationNote.findOne({ appointmentId, doctorId: doctor._id });

      const cleanVitals =
        vitals && typeof vitals === 'object'
          ? {
              bp: String(vitals.bp || '').trim(),
              pulse: String(vitals.pulse || '').trim(),
              spO2: String(vitals.spO2 || '').trim(),
              temp: String(vitals.temp || '').trim(),
              weight: String(vitals.weight || '').trim()
            }
          : undefined;

      if (note) {
        if (version !== undefined && note.version !== Number(version)) {
          return res.status(409).json({
            success: false,
            error: { code: 'ALREADY_HANDLED', message: `Conflict: Note version mismatch (current v${note.version}, sent v${version}).` }
          });
        }
        if (synthesizedContent) note.content = synthesizedContent;
        if (cleanChief !== undefined) note.chiefComplaint = cleanChief;
        if (cleanDiag !== undefined) note.diagnosis = cleanDiag;
        if (cleanExam !== undefined) note.examinationFindings = cleanExam;
        if (cleanVitals !== undefined) note.vitals = cleanVitals;
        note.isDraft = isDraft !== undefined ? isDraft : false;
        note.version = (note.version || 1) + 1;
        note.savedAt = new Date();
        if (recommendInPerson !== undefined) note.recommendInPerson = recommendInPerson;
        if (convertedToReferral !== undefined) note.convertedToReferral = convertedToReferral;
        await note.save();
      } else {
        note = await ConsultationNote.create({
          appointmentId: appointment._id,
          doctorId: doctor._id,
          patientProfileId: appointment.patientProfileId,
          hospitalId: appointment.hospitalId,
          content: synthesizedContent || '',
          chiefComplaint: cleanChief || '',
          diagnosis: cleanDiag || '',
          examinationFindings: cleanExam || '',
          vitals: cleanVitals || { bp: '', pulse: '', spO2: '', temp: '', weight: '' },
          version: 1,
          isDraft: isDraft !== undefined ? isDraft : false,
          savedAt: new Date(),
          recommendInPerson: !!recommendInPerson,
          convertedToReferral: !!convertedToReferral
        });
      }

      res.json({
        success: true,
        message: isDraft ? 'Draft autosaved' : 'Consultation notes committed',
        data: note
      });
    } catch (err) {
      next(err);
    }
  }

  async getNotes(req, res, next) {
    try {
      const { appointmentId } = req.params;
      const user = req.user;

      if (user.role !== 'doctor') {
        return res.status(403).json({
          success: false,
          error: { code: 'FORBIDDEN', message: 'Clinical consultation notes are restricted to attending physicians.' }
        });
      }

      const doctor = await Doctor.findOne({ userId: user._id });
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      const appointment = await Appointment.findById(appointmentId).select('doctorId').lean();
      if (!appointment || !appointment.doctorId || appointment.doctorId.toString() !== doctor._id.toString()) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Consultation note not found for this doctor.' }
        });
      }

      const ConsultationNote = require('../models/ConsultationNote');
      const note = await ConsultationNote.findOne({ appointmentId, doctorId: doctor._id }).lean();

      res.json({
        success: true,
        data: note || null
      });
    } catch (err) {
      next(err);
    }
  }

  async endSession(req, res, next) {
    try {
      const { appointmentId } = req.params;
      const user = req.user;

      const doctor = await Doctor.findOne({ userId: user._id });
      if (!doctor) {
        return res.status(404).json({
          success: false,
          error: { code: 'DOCTOR_NOT_FOUND', message: 'Doctor profile not found.' }
        });
      }

      const appointment = await Appointment.findById(appointmentId);
      if (!appointment) {
        return res.status(404).json({
          success: false,
          error: { code: 'APPOINTMENT_NOT_FOUND', message: 'Appointment not found.' }
        });
      }

      if (!appointment.doctorId || appointment.doctorId.toString() !== doctor._id.toString()) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Appointment not assigned to this doctor.' }
        });
      }

      // Hard safeguard: Consult cannot be ended until notes are saved (non-draft)
      const ConsultationNote = require('../models/ConsultationNote');
      const savedNote = await ConsultationNote.findOne({
        appointmentId: appointment._id,
        doctorId: doctor._id,
        isDraft: false
      });

      if (!savedNote || !savedNote.content || !savedNote.content.trim()) {
        return res.status(422).json({
          success: false,
          error: {
            code: 'VALIDATION_FAILED',
            message: 'Clinical safety requirement: Consultation notes must be saved and committed before concluding the consultation.'
          }
        });
      }

      if (appointment.status === 'IN_CONSULTATION' || appointment.status === 'CONFIRMED' || appointment.status === 'CHECKED_IN') {
        appointment.status = 'COMPLETED';
        appointment.version = (appointment.version || 0) + 1;
        appointment.statusHistory.push({
          fromStatus: 'IN_CONSULTATION',
          toStatus: 'COMPLETED',
          reason: 'Doctor concluded consultation after saving notes',
          changedBy: user._id,
          timestamp: new Date()
        });
        await appointment.save();
      }

      const io = req.app.get('io');
      if (io) {
        io.to(`teleconsult:${appointment._id}`).emit('session_concluded', {
          appointmentId: appointment._id,
          concludedAt: new Date(),
          status: 'COMPLETED'
        });
      }

      res.json({
        success: true,
        message: 'Consultation concluded and marked completed.',
        data: {
          appointmentId: appointment._id,
          status: appointment.status,
          notesCommitted: true
        }
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new TeleconsultController();
