const mongoose = require('mongoose');
const demoPlugin = require('../plugins/demoPlugin');

const auditLogSchema = new mongoose.Schema(
  {
    eventType: {
      type: String,
      required: true,
      index: true
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true
    },
    actorRole: {
      type: String,
      default: 'system'
    },
    hospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Hospital',
      default: null,
      index: true
    },
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PatientProfile',
      default: null,
      index: true
    },
    resourceType: {
      type: String,
      required: true,
      index: true
    },
    resourceId: {
      type: String,
      default: null,
      index: true
    },
    action: {
      type: String,
      required: true
    },
    status: {
      type: String,
      enum: ['ALLOWED', 'DENIED', 'FAILED'],
      default: 'ALLOWED'
    },
    reason: {
      type: String,
      default: null
    },
    ipAddress: {
      type: String,
      default: null
    },
    userAgent: {
      type: String,
      default: null
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    beforeState: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
    afterState: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
    hash: {
      type: String,
      default: null
    },
    prevHash: {
      type: String,
      default: null
    },
    timestamp: {
      type: Date,
      default: Date.now,
      index: true
    }
  },
  {
    timestamps: false
  }
);

auditLogSchema.pre('validate', function normalizeAuditOutcome(next) {
  if (this.status === 'EXECUTED' || !this.status) {
    this.status = 'ALLOWED';
  }
  if (!this.actorRole) {
    this.actorRole = 'system';
  }
  next();
});

function rejectAuditMutation(next) {
  const err = new Error('AuditLog is append-only and records cannot be modified or deleted.');
  err.code = 'APPEND_ONLY_AUDIT_LOG';
  err.statusCode = 403;
  return next(err);
}

for (const hook of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete']) {
  auditLogSchema.pre(hook, function guardAppendOnlyAudit(next) {
    return rejectAuditMutation(next);
  });
}

auditLogSchema.plugin(demoPlugin);

module.exports = mongoose.model('AuditLog', auditLogSchema);
