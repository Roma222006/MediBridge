const mongoose = require('mongoose');
const demoPlugin = require('../plugins/demoPlugin');

const hospitalSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true
    },
    licenseNumber: {
      type: String,
      required: true,
      trim: true
    },
    type: {
      type: String,
      enum: ['district_hq', 'tertiary', 'private', 'phc'],
      default: 'private',
      index: true
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        required: true,
        default: 'Point'
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
        required: true
      }
    },
    address: {
      street: String,
      area: String,
      city: { type: String, required: true, index: true },
      district: { type: String, required: true, index: true },
      state: { type: String, default: 'Tamil Nadu' },
      country: { type: String, default: 'India' },
      pincode: { type: String, required: true }
    },
    phone: {
      type: String,
      required: true
    },
    emergencyPhone: {
      type: String,
      default: null
    },
    email: {
      type: String,
      trim: true
    },
    schemesSupported: [
      {
        type: String,
        enum: ['plan_a', 'plan_b', 'private_star', 'private_hdfc', 'private_icici', 'none'],
        index: true
      }
    ],
    bedCapacity: {
      general: {
        total: { type: Number, default: 0 },
        occupied: { type: Number, default: 0 },
        reserved: { type: Number, default: 0 },
        available: { type: Number, default: 0 },
        version: { type: Number, default: 0 },
        lastUpdated: { type: Date, default: Date.now }
      },
      icu: {
        total: { type: Number, default: 0 },
        occupied: { type: Number, default: 0 },
        reserved: { type: Number, default: 0 },
        available: { type: Number, default: 0 },
        version: { type: Number, default: 0 },
        lastUpdated: { type: Date, default: Date.now }
      }
    },
    logoSvg: {
      type: String,
      default: null
    },
    departments: {
      type: [String],
      default: []
    },
    facilities: {
      type: [String],
      default: []
    },
    emergencyAvailable: {
      type: Boolean,
      default: true
    },
    isVerified: {
      type: Boolean,
      default: true
    },
    approvalStatus: {
      type: String,
      enum: ['APPROVED', 'PENDING', 'UNDER_REVIEW', 'ADDITIONAL_INFO_REQUIRED', 'REJECTED'],
      default: 'APPROVED',
      index: true
    },
    approvedAt: {
      type: Date,
      default: null,
      index: true
    },
    accountStatus: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE', 'SUSPENDED'],
      default: 'ACTIVE',
      index: true
    },
    suspensionReason: {
      type: String,
      default: null
    },
    rejectionReason: {
      type: String,
      default: null
    },
    infoRequiredNote: {
      type: String,
      default: null
    },
    website: {
      type: String,
      default: null
    },
    operatingHours: {
      type: String,
      default: '24/7 Emergency & OPD (08:00 - 20:00)'
    },
    documents: [
      {
        title: { type: String, required: true },
        docType: { type: String, required: true },
        url: { type: String, required: true },
        uploadedAt: { type: Date, default: Date.now },
        status: { type: String, enum: ['VERIFIED', 'PENDING', 'REJECTED'], default: 'PENDING' }
      }
    ],
    statusHistory: [
      {
        status: String,
        actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        actorRole: String,
        reason: String,
        timestamp: { type: Date, default: Date.now }
      }
    ],
    ianaTimezone: {
      type: String,
      default: 'Asia/Kolkata'
    },
    workspaceData: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    }
  },
  {
    timestamps: true
  }
);

hospitalSchema.plugin(demoPlugin);
hospitalSchema.index({ location: '2dsphere' });
hospitalSchema.index({ name: 'text', 'address.city': 'text', 'address.district': 'text' });
hospitalSchema.index({
  isVerified: 1,
  approvalStatus: 1,
  accountStatus: 1,
  'address.district': 1,
  type: 1
});
hospitalSchema.index({
  isVerified: 1,
  approvalStatus: 1,
  accountStatus: 1,
  'address.state': 1,
  'address.district': 1,
  emergencyAvailable: 1
});
hospitalSchema.index({ 'address.area': 1 });
hospitalSchema.index({ departments: 1 });
hospitalSchema.index({ schemesSupported: 1, isVerified: 1, approvalStatus: 1, accountStatus: 1 });
hospitalSchema.index({ 'address.district': 1, type: 1 });

module.exports = mongoose.model('Hospital', hospitalSchema);
