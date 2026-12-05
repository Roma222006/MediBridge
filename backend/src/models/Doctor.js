const mongoose = require('mongoose');
const tenantPlugin = require('../plugins/tenantPlugin');
const demoPlugin = require('../plugins/demoPlugin');

const doctorSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    name: {
      type: String,
      required: true,
      trim: true
    },
    specialty: {
      type: String,
      required: true,
      trim: true,
      index: true
    },
    qualifications: {
      type: String,
      required: true,
      trim: true
    },
    regNumber: {
      type: String,
      required: true,
      default: 'DEMO-REG-0000'
    },
    opdRoom: {
      type: String,
      trim: true,
      default: ''
    },
    councilName: {
      type: String,
      default: 'Tamil Nadu Medical Council'
    },
    councilState: {
      type: String,
      default: 'Tamil Nadu'
    },
    subSpecialty: {
      type: String,
      default: null
    },
    designation: {
      type: String,
      default: 'Consultant'
    },
    languagesSpoken: {
      type: [String],
      default: ['English', 'Tamil']
    },
    department: {
      type: String,
      default: 'General'
    },
    departments: {
      type: [String],
      default: []
    },
    consultModes: {
      inPerson: { type: Boolean, default: true },
      teleconsult: { type: Boolean, default: true }
    },
    verificationStatus: {
      type: String,
      enum: [
        'PROFILE_INCOMPLETE',
        'SUBMITTED',
        'UNDER_REVIEW',
        'ADDITIONAL_INFO_REQUIRED',
        'VERIFIED',
        'REJECTED',
        'DEMO_NOT_VERIFIED',
        'UNVERIFIED'
      ],
      default: 'DEMO_NOT_VERIFIED'
    },
    reviewStage: {
      type: String,
      enum: ['HOSPITAL_STAGE', 'PLATFORM_STAGE', 'COMPLETED', 'NONE'],
      default: 'NONE'
    },
    verifiedAt: {
      type: Date,
      default: null
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    employmentConfirmedAt: {
      type: Date,
      default: null
    },
    employmentConfirmedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    registrationCheckedAt: {
      type: Date,
      default: null
    },
    registrationCheckedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    verificationHistory: [
      {
        stage: { type: String, enum: ['hospital', 'platform'] },
        status: {
          type: String,
          enum: [
            'PROFILE_INCOMPLETE',
            'SUBMITTED',
            'UNDER_REVIEW',
            'ADDITIONAL_INFO_REQUIRED',
            'VERIFIED',
            'REJECTED'
          ]
        },
        reviewerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        reviewerRole: String,
        comments: String,
        lookupSource: String,
        lookupOutcome: String,
        timestamp: { type: Date, default: Date.now }
      }
    ],
    experienceYears: {
      type: Number,
      default: 5
    },
    consultationFee: {
      type: Number,
      required: true,
      min: 0
    },
    availableDays: {
      type: [Number], // [0..6] (Sunday to Saturday)
      default: [1, 2, 3, 4, 5, 6]
    },
    scheduleConfig: {
      slotDurationMinutes: { type: Number, default: 30, min: 10, max: 120 },
      maxDailyCapacity: { type: Number, default: 24, min: 1, max: 100 },
      sessions: {
        morning: {
          enabled: { type: Boolean, default: true },
          start: { type: String, default: '09:00' },
          end: { type: String, default: '12:00' }
        },
        afternoon: {
          enabled: { type: Boolean, default: true },
          start: { type: String, default: '12:00' },
          end: { type: String, default: '16:00' }
        },
        evening: {
          enabled: { type: Boolean, default: true },
          start: { type: String, default: '16:00' },
          end: { type: String, default: '18:00' }
        }
      },
      breaks: {
        type: [
          {
            start: { type: String, default: '13:00' },
            end: { type: String, default: '14:00' }
          }
        ],
        default: [{ start: '13:00', end: '14:00' }]
      },
      unavailableDates: {
        type: [String],
        default: []
      }
    },
    teleconsultAvailable: {
      type: Boolean,
      default: true
    },
    inPersonAvailable: {
      type: Boolean,
      default: true
    },
    avatarSvg: {
      type: String,
      default: null
    },
    isActive: {
      type: Boolean,
      default: true
    },
    isOnDuty: {
      type: Boolean,
      default: true
    }
  },
  {
    timestamps: true
  }
);

doctorSchema.pre('save', function syncDoctorDepartments(next) {
  const list = Array.isArray(this.departments)
    ? [...new Set(this.departments.map((d) => String(d || '').trim()).filter(Boolean))]
    : [];
  const primary = String(this.department || this.specialty || '').trim();
  if (list.length === 0 && primary) {
    this.departments = [primary];
  } else if (list.length > 0) {
    this.departments = list;
    if (!this.department || !list.includes(this.department)) {
      this.department = list[0];
    }
  }
  next();
});

doctorSchema.plugin(tenantPlugin);
doctorSchema.plugin(demoPlugin);
doctorSchema.index({ hospitalId: 1, specialty: 1, isActive: 1, verificationStatus: 1 });
doctorSchema.index({ hospitalId: 1, department: 1, isActive: 1 });
doctorSchema.index({ hospitalId: 1, departments: 1, isActive: 1 });

module.exports = mongoose.model('Doctor', doctorSchema);
