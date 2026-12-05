const mongoose = require('mongoose');
const demoPlugin = require('../plugins/demoPlugin');

const doctorLeaveRequestSchema = new mongoose.Schema(
  {
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Doctor',
      required: true,
      index: true
    },
    hospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Hospital',
      required: true,
      index: true
    },
    startDate: {
      type: String, // 'YYYY-MM-DD'
      required: true
    },
    endDate: {
      type: String, // 'YYYY-MM-DD'
      required: true
    },
    daysCount: {
      type: Number,
      default: 1,
      min: 1
    },
    reason: {
      type: String,
      required: true,
      trim: true
    },
    leaveType: {
      type: String,
      default: 'Casual / Personal Leave',
      trim: true
    },
    coveringDoctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Doctor',
      default: null
    },
    coveringDoctorName: {
      type: String,
      default: ''
    },
    emergencyContact: {
      type: String,
      default: ''
    },
    affectedAppointmentsCount: {
      type: Number,
      default: 0
    },
    status: {
      type: String,
      enum: ['SUBMITTED', 'RECORDED_BY_ADMIN', 'DECLINED'],
      default: 'SUBMITTED',
      index: true
    },
    idempotencyKey: {
      type: String,
      unique: true,
      sparse: true,
      index: true
    },
    adminActionIdempotencyKey: {
      type: String,
      sparse: true
    },
    coverAssignIdempotencyKey: {
      type: String,
      sparse: true
    },
    processingCoverLock: {
      type: Boolean,
      default: false
    },
    adminNotes: {
      type: String,
      trim: true
    },
    recordedEventId: {
      type: String,
      default: null
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    reviewedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

doctorLeaveRequestSchema.plugin(demoPlugin);
doctorLeaveRequestSchema.index({ doctorId: 1, startDate: 1 });

module.exports = mongoose.model('DoctorLeaveRequest', doctorLeaveRequestSchema);
