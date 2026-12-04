const mongoose = require('mongoose');
const tenantPlugin = require('../plugins/tenantPlugin');
const demoPlugin = require('../plugins/demoPlugin');

const bedReportSchema = new mongoose.Schema(
  {
    hospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Hospital',
      required: true,
      index: true
    },
    ward: {
      type: String,
      enum: ['GENERAL', 'ICU'],
      required: true
    },
    total: {
      type: Number,
      required: true,
      min: 0
    },
    available: {
      type: Number,
      required: true,
      min: 0
    },
    occupied: {
      type: Number,
      required: true,
      min: 0
    },
    reportedAt: {
      type: Date,
      required: true,
      default: Date.now,
      index: true
    },
    reportedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    reportedByLabel: {
      type: String,
      default: 'Hospital Admin'
    },
    idempotencyKey: {
      type: String,
      default: null
    }
  },
  { timestamps: true }
);

bedReportSchema.plugin(tenantPlugin);
bedReportSchema.plugin(demoPlugin);

bedReportSchema.index({ hospitalId: 1, ward: 1, reportedAt: -1 });
bedReportSchema.index(
  { hospitalId: 1, ward: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

module.exports = mongoose.model('BedReport', bedReportSchema);
