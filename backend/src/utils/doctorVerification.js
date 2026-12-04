function formatBadgeDateIST(dateValue) {
  if (!dateValue) return '';
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata'
  });
}

function computeVerificationBadge(doctor) {
  if (!doctor) return 'Profile incomplete';
  if (doctor.verificationStatus === 'DEMO_NOT_VERIFIED') {
    return 'Demo, not verified';
  }
  if (doctor.verificationStatus === 'VERIFIED') {
    const dateStr = formatBadgeDateIST(doctor.registrationCheckedAt || doctor.verifiedAt || doctor.updatedAt);
    return dateStr ? `Registration checked on ${dateStr}` : 'Registration checked';
  }
  if (doctor.verificationStatus === 'UNDER_REVIEW') {
    if (doctor.employmentConfirmedAt) {
      return `Employment confirmed on ${formatBadgeDateIST(doctor.employmentConfirmedAt)}`;
    }
    return 'Under administrative review';
  }
  if (doctor.verificationStatus === 'SUBMITTED') {
    return 'Verification submitted — pending review';
  }
  if (doctor.verificationStatus === 'ADDITIONAL_INFO_REQUIRED') {
    return 'Additional information required';
  }
  if (doctor.verificationStatus === 'REJECTED') {
    return 'Verification rejected';
  }
  return 'Profile incomplete';
}

function computeTwoStageSummary(doctor) {
  const empDate = doctor?.employmentConfirmedAt ? formatBadgeDateIST(doctor.employmentConfirmedAt) : '';
  const regTimestamp =
    doctor?.registrationCheckedAt || (doctor?.verificationStatus === 'VERIFIED' ? doctor?.verifiedAt : null);
  const regDate = regTimestamp ? formatBadgeDateIST(regTimestamp) : '';

  const employmentStatusLabel = empDate
    ? `Employment confirmed on ${empDate}`
    : doctor?.verificationStatus === 'VERIFIED'
      ? 'Employment confirmed'
      : 'Pending hospital confirmation';

  let registrationStatusLabel = 'Pending registration check';
  if (doctor?.verificationStatus === 'VERIFIED') {
    registrationStatusLabel = regDate ? `Registration checked on ${regDate}` : 'Registration checked';
  } else if (doctor?.verificationStatus === 'DEMO_NOT_VERIFIED') {
    registrationStatusLabel = 'Demo, not verified';
  } else if (doctor?.verificationStatus === 'ADDITIONAL_INFO_REQUIRED') {
    registrationStatusLabel = 'Additional information required';
  } else if (doctor?.verificationStatus === 'REJECTED') {
    registrationStatusLabel = 'Verification rejected';
  }

  return {
    verificationBadgeText: computeVerificationBadge(doctor),
    employmentStatusLabel,
    registrationStatusLabel,
    employmentConfirmedAt: doctor?.employmentConfirmedAt || null,
    registrationCheckedAt: regTimestamp || null
  };
}

module.exports = {
  formatBadgeDateIST,
  computeVerificationBadge,
  computeTwoStageSummary
};
