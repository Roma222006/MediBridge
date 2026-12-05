const mongoose = require('mongoose');
const demoPlugin = require('../plugins/demoPlugin');

const prescriptionSchema = new mongoose.Schema(
  {
    hospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Hospital',
      required: true,
      index: true
    },
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Doctor',
      required: true,
      index: true
    },
    patientProfileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PatientProfile',
      default: null,
      index: true
    },
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      default: null
    },
    rxNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    doctorName: {
      type: String,
      trim: true,
      default: ''
    },
    patientCode: {
      type: String,
      trim: true,
      default: ''
    },
    patientName: {
      type: String,
      required: true,
      trim: true
    },
    patientAge: {
      type: String,
      default: 'Adult'
    },
    date: {
      type: String,
      required: true
    },
    followUpDate: {
      type: String,
      trim: true,
      default: ''
    },
    diagnosis: {
      type: String,
      required: true,
      trim: true
    },
    instructions: {
      type: String,
      trim: true,
      default: ''
    },
    status: {
      type: String,
      default: 'Saved to patient vault'
    },
    medications: [
      {
        name: { type: String, required: true },
        dose: { type: String, default: '' },
        freq: { type: String, default: '' },
        duration: { type: String, default: '' },
        instructions: { type: String, default: '' }
      }
    ],
    seedKey: {
      type: String,
      default: null,
      index: true
    }
  },
  { timestamps: true }
);

prescriptionSchema.plugin(demoPlugin);
module.exports = mongoose.model('Prescription', prescriptionSchema);
