export async function generatePrescriptionPDF(rx, doctor = {}) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  // MediBridge Palette
  const deepPlum = [112, 43, 89];      // #702B59
  const roseMagenta = [184, 61, 131];   // #B83D83
  const charcoal = [41, 37, 42];        // #29252A
  const softGrey = [232, 227, 229];     // #E8E3E5
  const blushPink = [248, 221, 227];    // #F8DDE3
  const paleRose = [252, 239, 237];     // #FCEFED

  // 1. TOP ACCENT STRIP
  doc.setFillColor(...deepPlum);
  doc.rect(0, 0, 210, 5, 'F');

  // 2. HOSPITAL LETTERHEAD HEADER
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(...deepPlum);
  doc.text(doctor.hospitalName || 'Hospital Directory (demo)', 105, 16, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(90, 85, 90);
  doc.text('Demonstration prescription (no digital signature)  |  Sample data only', 105, 22, { align: 'center' });

  // Divider Line
  doc.setDrawColor(...roseMagenta);
  doc.setLineWidth(0.6);
  doc.line(14, 28, 196, 28);

  // 3. DOCTOR & PRESCRIPTION METADATA
  const docName = doctor.fullName || 'Attending Clinician';
  const docQual = doctor.qualifications || '';
  const docReg = doctor.regNumber || 'Pending registration check';
  const docCouncil = doctor.councilName || '';
  const docDept = doctor.department || '';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...deepPlum);
  doc.text(docName, 14, 40);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(70, 65, 70);
  doc.text(docQual, 14, 44.5);
  doc.text(`Reg No: ${docReg} (${docCouncil})`, 14, 48.5);
  doc.text(docDept, 14, 52.5);

  // Right side: Rx Number, Date, Visit Type
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...deepPlum);
  doc.text(`Rx Reference: ${rx.rxNumber || 'PENDING'}`, 196, 40, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(70, 65, 70);
  doc.text(`Date of Issue: ${rx.date || new Date().toISOString().split('T')[0]}`, 196, 44.5, { align: 'right' });
  doc.text(`Consultation Mode: ${rx.mode || 'In-Person OPD Consultation'}`, 196, 48.5, { align: 'right' });
  const patPlatformId = rx.patientCode || `MB-PAT-${String(rx.patientProfileId || rx.id || '').slice(-8).toUpperCase() || 'DEMO'}`;
  doc.text(`Patient ID: ${patPlatformId}`, 196, 52.5, { align: 'right' });

  // 4. PATIENT DEMOGRAPHICS & CLINICAL DIAGNOSIS BOX
  doc.setFillColor(...blushPink);
  doc.roundedRect(14, 56, 182, 22, 2, 2, 'F');
  doc.setDrawColor(...softGrey);
  doc.setLineWidth(0.3);
  doc.roundedRect(14, 56, 182, 22, 2, 2, 'D');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...charcoal);
  doc.text(`Patient Name: ${rx.patientName}`, 18, 62.5);
  doc.text(`Age / Gender: ${rx.patientAge || '—'}`, 95, 62.5);
  if (rx.opdRoom) {
    doc.text(`Room: ${rx.opdRoom}`, 160, 62.5);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(...deepPlum);
  doc.text('Clinical Diagnosis:', 18, 71.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(...charcoal);
  doc.text(rx.diagnosis || 'Not recorded', 52, 71.5);

  // 5. VITALS STRIP AT VISIT
  const vitalParts = [];
  if (rx.vitals?.bp) vitalParts.push(`BP: ${rx.vitals.bp}`);
  if (rx.vitals?.pulse) vitalParts.push(`Pulse: ${rx.vitals.pulse}`);
  if (rx.vitals?.spO2) vitalParts.push(`SpO2: ${rx.vitals.spO2}`);
  if (rx.vitals?.temp) vitalParts.push(`Temp: ${rx.vitals.temp}`);
  if (rx.vitals?.weight) vitalParts.push(`Weight: ${rx.vitals.weight}`);

  doc.setFillColor(...paleRose);
  doc.roundedRect(14, 81, 182, 8, 1.5, 1.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...deepPlum);
  doc.text('Triage Vitals:', 18, 86.5);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...charcoal);
  doc.text(vitalParts.length > 0 ? vitalParts.join('   |   ') : 'Not recorded', 40, 86.5);

  // 6. Rx SYMBOL & TABLE HEADER
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...roseMagenta);
  doc.text('Rx', 14, 98);

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.5);
  doc.setTextColor(110, 110, 110);
  doc.text('(Medical Prescription Schedule & Dispensing Orders)', 24, 97.5);

  // Table Header
  let y = 104;
  doc.setFillColor(242, 238, 240);
  doc.rect(14, y - 5, 182, 7, 'F');
  doc.setDrawColor(...softGrey);
  doc.line(14, y + 2, 196, y + 2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...deepPlum);
  doc.text('#', 17, y);
  doc.text('Medication / Brand & Generic Name', 25, y);
  doc.text('Dosage', 95, y);
  doc.text('Frequency & Timing', 125, y);
  doc.text('Duration', 172, y);

  // Medications Table Rows
  y += 7;
  const meds = rx.medications || [
    { name: 'Tab Atorvastatin', dose: '20mg', freq: '0-0-1 (Night, After Food)', duration: '30 Days' },
    { name: 'Tab Metoprolol Succinate', dose: '25mg', freq: '1-0-0 (Morning, Empty Stomach)', duration: '30 Days' },
    { name: 'Tab Ecosprin', dose: '75mg', freq: '0-1-0 (After Lunch)', duration: '30 Days' }
  ];

  meds.forEach((m, idx) => {
    doc.setFillColor(idx % 2 === 0 ? 255 : 252, idx % 2 === 0 ? 255 : 249, idx % 2 === 0 ? 255 : 250);
    doc.rect(14, y - 4.5, 182, 7.5, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...charcoal);
    doc.text(String(idx + 1), 17, y);
    doc.text(m.name || m.drug || 'Medication', 25, y);

    doc.setFont('helvetica', 'normal');
    doc.text(m.dose || '10mg', 95, y);
    doc.text(m.freq || '1-0-0 (Morning)', 125, y);
    doc.text(m.duration || '30 Days', 172, y);

    if (m.instructions) {
      y += 4.5;
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(6.8);
      doc.setTextColor(100, 95, 100);
      doc.text(`Note: ${m.instructions}`, 25, y);
    }

    y += 7.5;
  });

  // 7. CLINICAL ADVICE & DIETARY GUIDELINES
  y += 5;
  doc.setFillColor(...paleRose);
  doc.roundedRect(14, y, 182, 28, 2, 2, 'F');
  doc.setDrawColor(...softGrey);
  doc.roundedRect(14, y, 182, 28, 2, 2, 'D');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...deepPlum);
  doc.text('Clinician Notes & Follow-up:', 18, y + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...charcoal);
  const adviceLines = doc.splitTextToSize(rx.notes || rx.instructions || 'Saved to patient vault as a demonstration record.', 174);
  doc.text(adviceLines.slice(0, 2), 18, y + 11.5);
  if (rx.followUpDate) {
    doc.text(`Scheduled Follow-up Date: ${rx.followUpDate}`, 18, y + 23.5);
  }

  // 8. EMERGENCY PROTOCOL
  y += 32;
  doc.setFillColor(255, 243, 243);
  doc.roundedRect(14, y, 182, 10, 1.5, 1.5, 'F');
  doc.setDrawColor(220, 150, 150);
  doc.roundedRect(14, y, 182, 10, 1.5, 1.5, 'D');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(196, 71, 82);
  doc.text('EMERGENCY NOTICE:', 18, y + 4.5);
  doc.setFont('helvetica', 'normal');
  doc.text('In case of acute symptoms or medical emergency, proceed to the nearest trauma center or dial 108 / 112.', 18, y + 8);

  // 9. DEMONSTRATION NOTICE (NO DIGITAL SIGNATURE)
  y += 15;
  doc.setDrawColor(...softGrey);
  doc.line(14, y, 196, y);

  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...deepPlum);
  doc.text('Demonstration prescription (no digital signature):', 125, y);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...charcoal);
  doc.text(docName, 125, y + 4.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  doc.setTextColor(90, 90, 90);
  doc.text(`${docQual}`, 125, y + 8.5);
  doc.text(`Reg No: ${docReg}`, 125, y + 12);
  doc.text(`Timestamp: ${new Date().toLocaleDateString('en-GB')} at ${new Date().toLocaleTimeString()}`, 125, y + 15.5);

  // Notice
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(130, 125, 130);
  doc.text('Demonstration prescription (no digital signature). Sample output stored in demonstration health vault.', 14, 280);
  doc.text('MediBridge Healthcare Coordination Platform  |  Demonstration Record', 14, 284);

  const cleanName = (rx.patientName || 'Patient').replace(/[^a-zA-Z0-9]/g, '_');
  const filename = `${rx.rxNumber || 'RX-DEMO'}_${cleanName}.pdf`;
  doc.save(filename);
}
