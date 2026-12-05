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
  if (!this.timestamp) {
    this.timestamp = new Date();
  }
  next();
});

const crypto = require('crypto');

function canonicalStringify(value) {
  if (value === null || value === undefined) return 'null';
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalStringify(v)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(value[k])}`).join(',')}}`;
}

function buildAuditChainPayload(doc) {
  return {
    eventType: doc.eventType || '',
    actorRole: doc.actorRole || 'system',
    actorId: doc.actorId ? String(doc.actorId) : '',
    hospitalId: doc.hospitalId ? String(doc.hospitalId) : '',
    resourceType: doc.resourceType || '',
    resourceId: doc.resourceId ? String(doc.resourceId) : '',
    action: doc.action || '',
    status: doc.status || 'ALLOWED',
    beforeState: doc.beforeState ?? null,
    afterState: doc.afterState ?? null,
    timestamp: doc.timestamp ? new Date(doc.timestamp).toISOString() : ''
  };
}

function computeAuditHash(prevHash, doc) {
  const preimage = `${prevHash || 'GENESIS'}|${canonicalStringify(buildAuditChainPayload(doc))}`;
  return crypto.createHash('sha256').update(preimage).digest('hex');
}

auditLogSchema.pre('save', async function computeAuditChainHash(next) {
  try {
    if (!this.isNew) return next();
    if (!this.timestamp) this.timestamp = new Date();
    const session = typeof this.$session === 'function' ? this.$session() : null;
    const scopeQuery = this.hospitalId ? { hospitalId: this.hospitalId } : { hospitalId: null };
    const latest = await this.constructor
      .findOne({ ...scopeQuery, _id: { $ne: this._id }, hash: { $ne: null } })
      .sort({ timestamp: -1, _id: -1 })
      .select('hash')
      .session(session || null)
      .lean();
    this.prevHash = latest?.hash || 'GENESIS';
    this.hash = computeAuditHash(this.prevHash, this);
    next();
  } catch (err) {
    next(err);
  }
});

auditLogSchema.statics.verifyHospitalAuditChain = async function verifyHospitalAuditChain(hospitalId) {
  const checkedAt = new Date().toISOString();
  const rows = await this.find({ hospitalId, hash: { $ne: null } })
    .sort({ timestamp: 1, _id: 1 })
    .lean();

  if (rows.length === 0) {
    return {
      valid: true,
      checkedCount: 0,
      brokenAtId: null,
      reason: null,
      checkedAt
    };
  }

  let expectedPrev = 'GENESIS';
  for (const row of rows) {
    if ((row.prevHash || 'GENESIS') !== expectedPrev) {
      return {
        valid: false,
        checkedCount: rows.length,
        brokenAtId: row._id.toString(),
        reason: 'PREV_HASH_MISMATCH',
        checkedAt
      };
    }
    const expectedHash = computeAuditHash(expectedPrev, row);
    if (row.hash !== expectedHash) {
      return {
        valid: false,
        checkedCount: rows.length,
        brokenAtId: row._id.toString(),
        reason: 'HASH_TAMPER_DETECTED',
        checkedAt
      };
    }
    expectedPrev = row.hash;
  }

  return {
    valid: true,
    checkedCount: rows.length,
    brokenAtId: null,
    reason: null,
    checkedAt
  };
};

auditLogSchema.statics.computeAuditHash = computeAuditHash;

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
