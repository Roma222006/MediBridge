const mongoose = require('mongoose');

const followUpSchema = new mongoose.Schema(
  {
    patientProfileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PatientProfile',
      required: true,
      index: true
    },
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
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      default: null,
      index: true
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200
    },
    scheduledDate: {
      type: String, // 'YYYY-MM-DD'
      required: true,
      index: true
    },
    scheduledTime: {
      type: String, // 'HH:mm'
      default: '10:00'
    },
    mode: {
      type: String,
      enum: ['in_person', 'teleconsult'],
      default: 'in_person'
    },
    instructions: {
      type: String,
      default: '',
      trim: true,
      maxlength: 1000
    },
    carePlanGoals: {
      type: [String],
      default: []
    },
    clinicalSummary: {
      type: String,
      default: '',
      trim: true,
      maxlength: 4000
    },
    priority: {
      type: String,
      enum: ['ROUTINE', 'HIGH_PRIORITY'],
      default: 'ROUTINE'
    },
    status: {
      type: String,
      enum: ['SCHEDULED', 'COMPLETED', 'CANCELLED'],
      default: 'SCHEDULED',
      index: true
    },
    createdByDoctorUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    isDemo: {
      type: Boolean,
      default: false,
      index: true
    },
    seedKey: {
      type: String,
      trim: true
    },
    seedBatch: {
      type: String,
      trim: true,
      default: null,
      index: true
    }
  },
  {
    timestamps: true
  }
);

followUpSchema.index(
  { seedKey: 1 },
  { unique: true, partialFilterExpression: { seedKey: { $type: 'string' } } }
);
followUpSchema.index({ patientProfileId: 1, scheduledDate: 1 });
followUpSchema.index({ doctorId: 1, scheduledDate: 1 });

module.exports = mongoose.model('FollowUp', followUpSchema);
