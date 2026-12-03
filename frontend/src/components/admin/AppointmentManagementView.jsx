import React, { useState, useEffect } from 'react';
import {
  Calendar,
  Clock,
  Search,
  Check,
  X,
  Stethoscope,
  Video,
  UserCheck,
  Filter,
  Download,
  AlertCircle,
  Eye,
  User,
  Phone,
  FileText
} from 'lucide-react';
import Modal from '../ui/Modal';
import { useTranslation } from 'react-i18next';
import { api } from '../../services/api';

function mapApptStatus(rawStatus) {
  switch (rawStatus) {
    case 'COMPLETED':
      return 'Completed';
    case 'IN_CONSULTATION':
      return 'In Consultation';
    case 'CHECKED_IN':
      return 'Arrived at Clinic';
    case 'CANCELLED':
    case 'NO_SHOW':
      return 'Cancelled';
    case 'REASSIGNMENT_PENDING':
      return 'Pending';
    default:
      return 'Confirmed';
  }
}

export default function AppointmentManagementView({ onToast, defaultPendingOnly = false }) {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState(defaultPendingOnly ? 'Pending' : 'All');
  const [deptFilter, setDeptFilter] = useState('All');
  const [modeFilter, setModeFilter] = useState('All');

  const [appointments, setAppointments] = useState([]);

  const [selectedApt, setSelectedApt] = useState(null);
  const [showRescheduleModal, setShowRescheduleModal] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [newDate, setNewDate] = useState('2026-12-05');
  const [newTime, setNewTime] = useState('10:30 AM');

  const loadAppointments = async () => {
    try {
      const res = await api.get('/admin/appointments');
      if (res.data?.success) {
        const mapped = (res.data.data || []).map((a) => ({
          id: a._id,
          token: a.referenceNumber || a._id?.slice(-6),
          patientName: a.patientProfileId?.fullName || 'Patient',
          age: a.patientProfileId?.age || '—',
          gender: a.patientProfileId?.gender || '',
          phone: a.patientProfileId?.phone || '',
          doctor: a.doctorId?.name || 'Consulting Specialist',
          department: a.doctorId?.specialty || a.serviceId?.specialty || 'General',
          date: a.date,
          time: a.startTime,
          mode: a.type === 'consultation_tele' || a.type === 'TELECONSULT' ? 'Online' : 'In-Person',
          status: mapApptStatus(a.status),
          rawStatus: a.status,
          reason: a.serviceId?.name || 'Clinical Consultation'
        }));
        setAppointments(mapped);
      }
    } catch (err) {
      console.warn('[AppointmentManagement] Fetch warning:', err.message);
    }
  };

  useEffect(() => {
    loadAppointments();
  }, []);

  const handleConfirmPending = async (id) => {
    try {
      await api.patch(`/admin/appointments/${id}/status`, { status: 'CHECKED_IN' });
      await loadAppointments();
      if (onToast) {
        onToast({
          type: 'success',
          text: t('admin.appointmentManagement.appointmentConfirmedAndSlotLocked')
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({ type: 'error', text: err.response?.data?.error?.message || 'Update failed.' });
      }
    }
  };

  const handleMarkArrived = async (id) => {
    try {
      await api.patch(`/admin/appointments/${id}/status`, { status: 'CHECKED_IN' });
      await loadAppointments();
      if (onToast) {
        onToast({
          type: 'success',
          text: t('admin.appointmentManagement.patientMarkedAsArrivedToken')
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({ type: 'error', text: err.response?.data?.error?.message || 'Check-in failed.' });
      }
    }
  };

  const handleOpenReschedule = (apt) => {
    setSelectedApt(apt);
    setShowRescheduleModal(true);
  };

  const handleConfirmReschedule = (e) => {
    e.preventDefault();
    if (!selectedApt) return;
    setShowRescheduleModal(false);
    if (onToast) {
      onToast({
        type: 'success',
        text: `Appointment for ${selectedApt.patientName} noted for ${newDate} at ${newTime}.`
      });
    }
  };

  const handleCancelApt = async (id) => {
    try {
      await api.patch(`/admin/appointments/${id}/status`, { status: 'CANCELLED', reason: 'Cancelled by hospital desk' });
      await loadAppointments();
      if (onToast) {
        onToast({
          type: 'error',
          text: t('admin.appointmentManagement.appointmentCancelledCancellationAlertDispatched')
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({ type: 'error', text: err.response?.data?.error?.message || 'Cancellation failed.' });
      }
    }
  };

  const filtered = appointments.filter((a) => {
    const matchesSearch =
      !searchQuery ||
      a.patientName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      a.doctor.toLowerCase().includes(searchQuery.toLowerCase()) ||
      a.token.toLowerCase().includes(searchQuery.toLowerCase()) ||
      a.department.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (a.phone && a.phone.includes(searchQuery));
    const matchesDept = deptFilter === 'All' || a.department === deptFilter;
    const matchesStatus = statusFilter === 'All' || a.status === statusFilter;
    const matchesMode = modeFilter === 'All' || a.mode === modeFilter;
    return matchesSearch && matchesDept && matchesStatus && matchesMode;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}>
            {defaultPendingOnly ? t('admin.appointmentManagement.pendingAppointmentConfirmations') : t('admin.appointmentManagement.centralHospitalAppointmentRegister')}
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('admin.appointmentManagement.realTimeOutpatientConsultationRegistry')} </p>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            type="button"
            onClick={() => {
              if (onToast) onToast({ type: 'success', text: t('admin.appointmentManagement.appointmentRegisterExportedToCsv') });
            }}
            style={{
              padding: '8px 18px',
              borderRadius: '9999px',
              border: '1px solid var(--border)',
              backgroundColor: '#FFFFFF',
              fontSize: '0.8125rem',
              fontWeight: '700',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
          >
            <Download size={14} /> {t('admin.appointmentManagement.exportRegisterCsv')} </button>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px' }}>
        <div className="ref-metric-card" style={{ padding: '16px' }}>
          <div className="ref-metric-icon pink" style={{ width: '42px', height: '42px' }}>
            <Calendar size={18} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value" style={{ fontSize: '1.35rem' }}>{appointments.length}</span>
            <span className="ref-metric-label">{t('admin.appointmentManagement.totalScheduled')}</span>
          </div>
        </div>

        <div className="ref-metric-card" style={{ padding: '16px' }}>
          <div className="ref-metric-icon pink" style={{ width: '42px', height: '42px' }}>
            <Stethoscope size={18} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value" style={{ fontSize: '1.35rem' }}>{appointments.filter((a) => a.mode === 'In-Person').length}</span>
            <span className="ref-metric-label">{t('admin.appointmentManagement.inPersonOpd')}</span>
          </div>
        </div>

        <div className="ref-metric-card" style={{ padding: '16px' }}>
          <div className="ref-metric-icon pink" style={{ width: '42px', height: '42px' }}>
            <Video size={18} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value" style={{ fontSize: '1.35rem' }}>{appointments.filter((a) => a.mode === 'Online').length}</span>
            <span className="ref-metric-label">{t('admin.appointmentManagement.teleconsultations')}</span>
          </div>
        </div>

        <div className="ref-metric-card" style={{ padding: '16px' }}>
          <div className="ref-metric-icon pink" style={{ width: '42px', height: '42px' }}>
            <Clock size={18} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value" style={{ fontSize: '1.35rem' }}>{appointments.filter((a) => a.status === 'Pending').length}</span>
            <span className="ref-metric-label">{t('admin.appointmentManagement.pendingRequests')}</span>
          </div>
        </div>
      </div>

      {/* Filter Tabs / Quick Counts */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {[
          { key: 'All', label: `All (${appointments.length})` },
          { key: 'Pending', label: `Pending Requests (${appointments.filter((a) => a.status === 'Pending').length})` },
          { key: 'Confirmed', label: `Confirmed (${appointments.filter((a) => a.status === 'Confirmed').length})` },
          { key: 'In Consultation', label: `In Consultation (${appointments.filter((a) => a.status === 'In Consultation').length})` },
          { key: 'Completed', label: `Completed (${appointments.filter((a) => a.status === 'Completed').length})` }
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStatusFilter(tab.key)}
            style={{
              padding: '6px 16px',
              borderRadius: '9999px',
              border: 'none',
              backgroundColor: statusFilter === tab.key ? 'var(--color-primary)' : '#FFFFFF',
              color: statusFilter === tab.key ? '#FFFFFF' : 'var(--color-heading)',
              fontSize: '0.8125rem',
              fontWeight: '700',
              cursor: 'pointer',
              boxShadow: statusFilter === tab.key ? '0 2px 4px rgba(184, 61, 131, 0.2)' : 'none'
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Filter Bar */}
      <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: '1 1 300px' }}>
          <Search
            size={16}
            style={{
              position: 'absolute',
              left: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-muted)'
            }}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('admin.appointmentManagement.searchPatientNameTokenNumber')}
            style={{
              width: '100%',
              padding: '9px 12px 9px 36px',
              borderRadius: '9999px',
              border: '1px solid var(--border)',
              backgroundColor: '#FFFFFF',
              fontSize: '0.875rem',
              outline: 'none'
            }}
          />
        </div>

        <select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          style={{
            padding: '9px 16px',
            borderRadius: '9999px',
            border: '1px solid var(--border)',
            backgroundColor: '#FFFFFF',
            fontSize: '0.8125rem',
            fontWeight: '600',
            color: 'var(--text)',
            cursor: 'pointer',
            outline: 'none'
          }}
        >
          <option value="All">{t('admin.appointmentManagement.allDepartments')}</option>
          <option value="Cardiology">{t('admin.appointmentManagement.cardiology')}</option>
          <option value="Neurology">{t('admin.appointmentManagement.neurology')}</option>
          <option value="Orthopedics">{t('admin.appointmentManagement.orthopedics')}</option>
          <option value="General Medicine">{t('admin.appointmentManagement.generalMedicine')}</option>
          <option value="Pediatrics">{t('admin.appointmentManagement.pediatrics')}</option>
        </select>

        <select
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value)}
          style={{
            padding: '9px 16px',
            borderRadius: '9999px',
            border: '1px solid var(--border)',
            backgroundColor: '#FFFFFF',
            fontSize: '0.8125rem',
            fontWeight: '600',
            color: 'var(--text)',
            cursor: 'pointer',
            outline: 'none'
          }}
        >
          <option value="All">{t('admin.appointmentManagement.allModes')}</option>
          <option value="In-Person">{t('admin.appointmentManagement.inPersonOpd')}</option>
          <option value="Online">{t('admin.appointmentManagement.onlineVideoTeleconsult')}</option>
        </select>
      </div>

      {/* Spacious, Highly Readable Table */}
      <div
        className="card"
        style={{
          padding: 0,
          overflow: 'hidden',
          backgroundColor: '#FFFFFF',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-card)',
          boxShadow: 'var(--shadow-card)'
        }}
      >
        <div className="table-container" style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead style={{ backgroundColor: '#FAF6F7', borderBottom: '1px solid var(--border)' }}>
              <tr>
                <th style={{ padding: '14px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700', minWidth: '220px' }}>{t('admin.appointmentManagement.tokenPatient')}</th>
                <th style={{ padding: '14px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700', minWidth: '190px' }}>{t('admin.appointmentManagement.doctorDepartment')}</th>
                <th style={{ padding: '14px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700', minWidth: '150px' }}>{t('admin.appointmentManagement.dateSlot')}</th>
                <th style={{ padding: '14px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700', minWidth: '120px' }}>{t('admin.appointmentManagement.mode')}</th>
                <th style={{ padding: '14px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700', minWidth: '200px' }}>{t('admin.appointmentManagement.chiefComplaint')}</th>
                <th style={{ padding: '14px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700', minWidth: '150px' }}>{t('admin.appointmentManagement.status')}</th>
                <th style={{ padding: '14px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700', minWidth: '190px' }}>{t('admin.appointmentManagement.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((a) => (
                <tr key={a.id} style={{ borderBottom: '1px solid var(--border)', transition: 'background-color 0.15s' }}>
                  <td style={{ padding: '16px 20px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '4px 8px',
                          borderRadius: '6px',
                          backgroundColor: 'var(--surface-subtle)',
                          fontSize: '0.8125rem',
                          fontWeight: '800',
                          color: 'var(--color-primary)',
                          fontFamily: 'monospace',
                          whiteSpace: 'nowrap',
                          letterSpacing: '0.04em'
                        }}
                      >
                        {a.token}
                      </span>
                      <div>
                        <div style={{ fontWeight: '800', fontSize: '0.9375rem', color: 'var(--color-heading)', whiteSpace: 'nowrap' }}>
                          {a.patientName}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px', whiteSpace: 'nowrap' }}>
                          {a.age} {t('admin.appointmentManagement.yrs')} {a.gender} {a.phone ? `• ${a.phone}` : ''}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td style={{ padding: '16px 20px' }}>
                    <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)', whiteSpace: 'nowrap' }}>
                      {a.doctor}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-primary)', fontWeight: '600', marginTop: '2px', whiteSpace: 'nowrap' }}>
                      {a.department}
                    </div>
                  </td>
                  <td style={{ padding: '16px 20px', whiteSpace: 'nowrap' }}>
                    <div style={{ fontSize: '0.875rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                      {a.time}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      {a.date}
                    </div>
                  </td>
                  <td style={{ padding: '16px 20px', whiteSpace: 'nowrap' }}>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '4px 10px',
                        borderRadius: '9999px',
                        fontSize: '0.75rem',
                        fontWeight: '700',
                        backgroundColor: a.mode === 'Online' ? '#F3E8FF' : '#FCEFED',
                        color: a.mode === 'Online' ? '#7E22CE' : 'var(--color-primary)'
                      }}
                    >
                      {a.mode === 'Online' ? <Video size={13} /> : <Stethoscope size={13} />}
                      {a.mode}
                    </span>
                  </td>
                  <td style={{ padding: '16px 20px', fontSize: '0.8125rem', color: 'var(--text)' }}>
                    <div style={{ fontWeight: '500', lineHeight: '1.4' }}>
                      {a.reason}
                    </div>
                  </td>
                  <td style={{ padding: '16px 20px', whiteSpace: 'nowrap' }}>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '4px 12px',
                        borderRadius: '9999px',
                        fontSize: '0.75rem',
                        fontWeight: '700',
                        backgroundColor:
                          a.status === 'Completed' || a.status === 'Confirmed'
                            ? '#DCFCE7'
                            : a.status === 'Pending'
                              ? '#FEF3C7'
                              : a.status === 'In Consultation'
                                ? '#E0E7FF'
                                : a.status === 'Arrived at Clinic'
                                  ? '#CFFAFE'
                                  : '#FEE2E2',
                        color:
                          a.status === 'Completed' || a.status === 'Confirmed'
                            ? '#15803D'
                            : a.status === 'Pending'
                              ? '#B77A32'
                              : a.status === 'In Consultation'
                                ? '#4338CA'
                                : a.status === 'Arrived at Clinic'
                                  ? '#0369A1'
                                  : '#B83245'
                      }}
                    >
                      {a.status === 'Confirmed' || a.status === 'Completed' ? <Check size={12} strokeWidth={2.5} /> : '●'} {a.status}
                    </span>
                  </td>
                  <td style={{ padding: '16px 20px', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {a.status === 'Pending' && (
                        <button
                          type="button"
                          onClick={() => handleConfirmPending(a.id)}
                          style={{
                            padding: '5px 12px',
                            borderRadius: '9999px',
                            border: 'none',
                            backgroundColor: 'var(--color-primary)',
                            color: '#FFFFFF',
                            fontSize: '0.75rem',
                            fontWeight: '700',
                            cursor: 'pointer',
                            boxShadow: '0 1px 3px rgba(184, 61, 131, 0.2)'
                          }}
                        > {t('admin.appointmentManagement.confirm')} </button>
                      )}
                      {a.status === 'Confirmed' && a.mode === 'In-Person' && (
                        <button
                          type="button"
                          onClick={() => handleMarkArrived(a.id)}
                          style={{
                            padding: '5px 11px',
                            borderRadius: '9999px',
                            border: '1px solid var(--border)',
                            backgroundColor: '#FFFFFF',
                            color: 'var(--color-heading)',
                            fontSize: '0.75rem',
                            fontWeight: '700',
                            cursor: 'pointer'
                          }}
                        > {t('admin.appointmentManagement.markArrived')} </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleOpenReschedule(a)}
                        style={{
                          padding: '5px 11px',
                          borderRadius: '9999px',
                          border: '1px solid var(--border)',
                          backgroundColor: '#FFFFFF',
                          color: 'var(--color-heading)',
                          fontSize: '0.75rem',
                          fontWeight: '600',
                          cursor: 'pointer'
                        }}
                      > {t('admin.appointmentManagement.reschedule')} </button>
                      {a.status !== 'Cancelled' && a.status !== 'Completed' && (
                        <button
                          type="button"
                          onClick={() => handleCancelApt(a.id)}
                          style={{
                            padding: '5px 10px',
                            borderRadius: '9999px',
                            border: '1px solid #FCA5A5',
                            backgroundColor: '#FFFFFF',
                            color: '#B83245',
                            fontSize: '0.75rem',
                            fontWeight: '600',
                            cursor: 'pointer'
                          }}
                        > {t('admin.appointmentManagement.cancel')} </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Reschedule Modal */}
      {showRescheduleModal && selectedApt && (
        <Modal
          isOpen={showRescheduleModal}
          onClose={() => setShowRescheduleModal(false)}
          title={`Reschedule Consultation: ${selectedApt.patientName}`}
        >
          <form onSubmit={handleConfirmReschedule} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ padding: '12px', backgroundColor: 'var(--surface-subtle)', borderRadius: 'var(--radius-sm)' }}>
              <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>
                {selectedApt.patientName} {'•'} {selectedApt.token}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('admin.appointmentManagement.doctor')} {selectedApt.doctor} ({selectedApt.department})
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.appointmentManagement.newDate')}</label>
                <input
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                  required
                />
              </div>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.appointmentManagement.newSlotWindow')}</label>
                <select
                  value={newTime}
                  onChange={(e) => setNewTime(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                >
                  <option value="09:30 AM">{t('admin.appointmentManagement.k0930Am')}</option>
                  <option value="10:30 AM">{t('admin.appointmentManagement.k1030Am')}</option>
                  <option value="11:45 AM">{t('admin.appointmentManagement.k1145Am')}</option>
                  <option value="02:30 PM">{t('admin.appointmentManagement.k0230Pm')}</option>
                  <option value="04:00 PM">{t('admin.appointmentManagement.k0400Pm')}</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '10px' }}>
              <button
                type="button"
                onClick={() => setShowRescheduleModal(false)}
                style={{ padding: '8px 16px', borderRadius: '9999px', border: '1px solid var(--border)', background: '#FFFFFF', cursor: 'pointer' }}
              > {t('admin.appointmentManagement.cancel')} </button>
              <button
                type="submit"
                style={{ padding: '8px 20px', borderRadius: '9999px', border: 'none', backgroundColor: 'var(--color-primary)', color: '#FFFFFF', fontWeight: '700', cursor: 'pointer' }}
              > {t('admin.appointmentManagement.confirmRescheduledSlot')} </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
