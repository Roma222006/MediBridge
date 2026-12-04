const fs = require('fs');
const vaultService = require('../services/vaultService');
const vaultStorageService = require('../services/vaultStorageService');
const Doctor = require('../models/Doctor');
const HealthRecord = require('../models/HealthRecord');

class VaultController {
  async upload(req, res, next) {
    try {
      const { patientProfileId, title, category } = req.body;
      if (!patientProfileId || !title) {
        return res.status(400).json({
          success: false,
          error: { code: 'MISSING_FIELDS', message: 'patientProfileId and title are required.' }
        });
      }

      const record = await vaultService.uploadRecord({
        patientProfileId,
        title,
        category,
        file: req.file,
        userId: req.user._id,
        ipAddress: req.ip
      });

      res.status(201).json({
        success: true,
        data: record
      });
    } catch (err) {
      next(err);
    }
  }

  async grantConsent(req, res, next) {
    try {
      const { patientProfileId, doctorId, allowedRecordIds, purpose, durationHours, idempotencyKey: bodyKey } = req.body;
      const idempotencyKey = req.headers['idempotency-key'] || bodyKey;
      if (!patientProfileId || !doctorId || !purpose) {
        return res.status(400).json({
          success: false,
          error: { code: 'MISSING_FIELDS', message: 'patientProfileId, doctorId, and purpose are required.' }
        });
      }

      const consent = await vaultService.grantConsent({
        patientProfileId,
        doctorId,
        allowedRecordIds,
        purpose,
        durationHours: durationHours ? parseInt(durationHours, 10) : 24,
        userId: req.user._id,
        ipAddress: req.ip,
        idempotencyKey
      });

      res.status(201).json({
        success: true,
        data: consent
      });
    } catch (err) {
      next(err);
    }
  }

  async revokeConsent(req, res, next) {
    try {
      const { reason } = req.body;
      const consent = await vaultService.revokeConsent({
        consentId: req.params.id,
        reason,
        userId: req.user._id,
        ipAddress: req.ip
      });

      const io = req.app.get('io');
      if (io && consent.grantedToDoctorId) {
        io.to(`doctor:${consent.grantedToDoctorId}`).emit('consent_revoked', {
          consentId: consent._id,
          patientProfileId: consent.patientProfileId,
          reason
        });
      }

      res.json({
        success: true,
        message: 'Consent revoked successfully. Immediate effect applied.',
        data: consent
      });
    } catch (err) {
      next(err);
    }
  }

  async getRecords(req, res, next) {
    try {
      const { patientProfileId } = req.query;
      if (!patientProfileId) {
        return res.status(400).json({
          success: false,
          error: { code: 'MISSING_PARAMS', message: 'patientProfileId query parameter is required.' }
        });
      }

      let doctorId = null;
      if (req.user.role === 'doctor') {
        const doc = await Doctor.findOne({ userId: req.user._id });
        doctorId = doc ? doc._id : null;
      }

      const records = await vaultService.getPatientRecords(
        patientProfileId,
        req.user,
        doctorId,
        req.ip
      );

      res.json({
        success: true,
        count: records.length,
        data: records
      });
    } catch (err) {
      next(err);
    }
  }

  async requestDownloadUrl(req, res, next) {
    try {
      let doctorId = null;
      if (req.user.role === 'doctor') {
        const doc = await Doctor.findOne({ userId: req.user._id });
        doctorId = doc ? doc._id : null;
      }

      const result = await vaultService.requestSignedDownloadUrl({
        recordId: req.params.id,
        user: req.user,
        doctorId,
        ipAddress: req.ip
      });

      res.json({
        success: true,
        data: result
      });
    } catch (err) {
      next(err);
    }
  }

  async downloadFile(req, res, next) {
    try {
      const { token } = req.query;
      if (!token) {
        return res.status(400).json({
          success: false,
          error: { code: 'TOKEN_REQUIRED', message: 'Signed download token is required.' }
        });
      }

      const decoded = vaultStorageService.verifyDownloadToken(token);
      const dbRecord = await HealthRecord.findById(decoded.recordId)
        .select('+fileDataBase64 mimeType fileName sha256Hash isDeleted')
        .lean();

      if (!dbRecord || dbRecord.isDeleted) {
        return res.status(404).json({
          success: false,
          error: {
            code: 'RECORD_NOT_FOUND',
            message: 'Health record not found or has been deleted.'
          }
        });
      }

      let fileBuffer = null;
      try {
        const filePath = vaultStorageService.getFilePath(decoded.fileKey);
        fileBuffer = fs.readFileSync(filePath);
      } catch (diskErr) {
        if (dbRecord.fileDataBase64) {
          fileBuffer = Buffer.from(dbRecord.fileDataBase64, 'base64');
        } else {
          throw diskErr;
        }
      }

      const crypto = require('crypto');
      const actualSha256 = crypto.createHash('sha256').update(fileBuffer).digest('hex');
      if (dbRecord.sha256Hash && actualSha256 !== dbRecord.sha256Hash) {
        return res.status(409).json({
          success: false,
          error: {
            code: 'FILE_INTEGRITY_MISMATCH',
            message: 'File integrity check failed: stored SHA-256 checksum does not match file contents.',
            expectedSha256: dbRecord.sha256Hash,
            actualSha256
          }
        });
      }

      const safeName = (dbRecord.fileName || decoded.fileKey || 'record.pdf').replace(/["\r\n]/g, '');
      res.setHeader('Content-Type', dbRecord.mimeType || 'application/octet-stream');
      res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
      res.setHeader('X-Content-Sha256', actualSha256);
      res.setHeader('Access-Control-Expose-Headers', 'X-Content-Sha256, Content-Disposition');
      return res.send(fileBuffer);
    } catch (err) {
      next(err);
    }
  }

  async deleteRecord(req, res, next) {
    try {
      await vaultService.softDeleteRecord({
        recordId: req.params.id,
        userId: req.user._id,
        ipAddress: req.ip
      });

      res.json({
        success: true,
        message: 'Record soft-deleted and all linked active consents revoked.'
      });
    } catch (err) {
      next(err);
    }
  }

  async getAccessLogs(req, res, next) {
    try {
      const { patientProfileId } = req.query;
      if (!patientProfileId) {
        return res.status(400).json({
          success: false,
          error: { code: 'MISSING_PARAMS', message: 'patientProfileId query parameter is required.' }
        });
      }

      const logs = await vaultService.getPatientAccessLogs(patientProfileId, req.user._id);
      res.json({
        success: true,
        count: logs.length,
        data: logs
      });
    } catch (err) {
      next(err);
    }
  }

  async getConsents(req, res, next) {
    try {
      const { patientProfileId } = req.query;
      if (!patientProfileId) {
        return res.status(400).json({
          success: false,
          error: { code: 'MISSING_PARAMS', message: 'patientProfileId query parameter is required.' }
        });
      }

      const consents = await vaultService.getPatientConsents(patientProfileId, req.user._id);
      res.json({
        success: true,
        count: consents.length,
        data: consents
      });
    } catch (err) {
      next(err);
    }
  }

  async listDoctors(req, res, next) {
    try {
      const doctors = await vaultService.listConsentedDoctors();
      res.json({
        success: true,
        count: doctors.length,
        data: doctors
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new VaultController();
