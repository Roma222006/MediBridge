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
    diagnosis: {
      type: String,
      required: true,
      trim: true
    },
    status: {
      type: String,
      default: 'Signed & Sent to Vault'
    },
    medications: [
      {
        name: { type: String, required: true },
        dose: { type: String, default: '' },
        freq: { type: String, default: '' },
        duration: { type: String, default: '' }
      }
    ]
  },
  { timestamps: true }
);

prescriptionSchema.plugin(demoPlugin);
module.exports = mongoose.model('Prescription', prescriptionSchema);
