import React, { useState, useEffect, useCallback } from 'react';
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
import StatusBadge from '../StatusBadge';
import { useTranslation } from 'react-i18next';
import { api } from '../../services/api';
import { socket } from '../../services/socket';
import { isSlotBookableClient } from '../../utils/slotTime';
import { subscribeSync, publishSync } from '../../utils/syncBus';

function getISTTodayDateStr() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split('T')[0];
}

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
      return 'Needs Cover';
    default:
      return 'Confirmed';
  }
}

export default function AppointmentManagementView({ onToast }) {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('Today');
  const [deptFilter, setDeptFilter] = useState('All');
  const [modeFilter, setModeFilter] = useState('All');
  const [serverDateIST, setServerDateIST] = useState(() => getISTTodayDateStr());
  const [todayCountFromServer, setTodayCountFromServer] = useState(null);

  const [appointments, setAppointments] = useState([]);
  const [doctorFilter, setDoctorFilter] = useState('All');
  const [sortOrder, setSortOrder] = useState('asc');
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 20;

  const [selectedApt, setSelectedApt] = useState(null);
  const [showRescheduleModal, setShowRescheduleModal] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [newDate, setNewDate] = useState(() => getISTTodayDateStr());
  const [newTime, setNewTime] = useState('09:00');
  const [availableRescheduleSlots, setAvailableRescheduleSlots] = useState([]);
  const [selectedNewSlotId, setSelectedNewSlotId] = useState('');
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [savingReschedule, setSavingReschedule] = useState(false);
  const [rescheduleError, setRescheduleError] = useState('');

  const loadAppointments = useCallback(async () => {
    try {
      const res = await api.get('/admin/appointments');
      if (res.data?.success) {
        if (res.data.meta?.serverDateIST) setServerDateIST(res.data.meta.serverDateIST);
        if (res.data.meta?.todayCount !== undefined) setTodayCountFromServer(res.data.meta.todayCount);
        const mapped = (res.data.data || []).map((a) => ({
          id: a._id,
          hospitalId: a.hospitalId?._id || a.hospitalId || '',
          doctorId: a.doctorId?._id || a.doctorId || '',
          token: a.token || a.referenceNumber || a._id?.slice(-6),
          patientLabel:
            a.patientLabel ||
            (a.patientInitials ? `${a.patientInitials} (${a.patientAgeBand || 'Unknown'})` : 'Patient'),
          doctor: a.doctorName || a.doctorId?.name || 'Consulting Specialist',
          department:
            a.doctorDepartment ||
            a.doctorSpecialty ||
            a.doctorId?.specialty ||
            a.serviceName ||
            'General Medicine',
          date: a.date,
          time: a.startTime,
          mode:
            a.mode === 'tele' || a.type === 'consultation_tele' || a.type === 'TELECONSULT'
              ? 'Online'
              : 'In-Person',
          status: mapApptStatus(a.status),
          rawStatus: a.status
        }));
        setAppointments(mapped);
      }
    } catch (err) {
      console.warn('[AppointmentManagement] Fetch warning:', err.message);
    }
  }, []);

  useEffect(() => {
    loadAppointments();
    const unsubSync = subscribeSync(['appointments', 'schedules', 'leaves', 'dashboard'], () => {
      loadAppointments();
    });
    const onFocus = () => loadAppointments();
    window.addEventListener('focus', onFocus);

    if (socket) {
      socket.on('appointment_updated', loadAppointments);
    }
    return () => {
      unsubSync();
      window.removeEventListener('focus', onFocus);
      if (socket) {
        socket.off('appointment_updated', loadAppointments);
      }
    };
  }, [loadAppointments]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, deptFilter, doctorFilter, modeFilter, sortOrder]);

  const fetchSlotsForAdminReschedule = async (doctorId, targetDate) => {
    if (!targetDate) {
      setAvailableRescheduleSlots([]);
      setSelectedNewSlotId('');
      return;
    }
    setLoadingSlots(true);
    setRescheduleError('');
    try {
      const res = await api.get('/admin/slots', {
        params: {
          doctorId: doctorId || undefined,
          date: targetDate,
          status: 'AVAILABLE'
        }
      });
      const slots = (res.data?.data || []).filter(
        (s) => s.status === 'AVAILABLE' && isSlotBookableClient(s)
      );
      setAvailableRescheduleSlots(slots);
      if (slots[0]) {
        setSelectedNewSlotId(slots[0]._id);
        setNewTime(`${slots[0].startTime}${slots[0].endTime ? ` - ${slots[0].endTime}` : ''}`);
      } else {
        setSelectedNewSlotId('');
      }
    } catch {
      setAvailableRescheduleSlots([]);
      setSelectedNewSlotId('');
    } finally {
      setLoadingSlots(false);
    }
  };

  const handleMarkArrived = async (id) => {
    try {
      const idempotencyKey = `admin_arrived_${id}`;
      await api.patch(
        `/admin/appointments/${id}/status`,
        { status: 'CHECKED_IN' },
        { headers: { 'Idempotency-Key': idempotencyKey } }
      );
      await loadAppointments();
      publishSync(['appointments', 'schedules', 'dashboard', 'notifications', 'reports', 'audit']);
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

  const handleOpenReschedule = async (apt) => {
    setSelectedApt(apt);
    const initialDate = apt.date && /^\d{4}-\d{2}-\d{2}$/.test(apt.date) ? apt.date : getISTTodayDateStr();
    setNewDate(initialDate);
    setRescheduleError('');
    setShowRescheduleModal(true);
    await fetchSlotsForAdminReschedule(apt.doctorId, initialDate);
  };

  const handleRescheduleDateChange = async (nextDate) => {
    setNewDate(nextDate);
    if (selectedApt) {
      await fetchSlotsForAdminReschedule(selectedApt.doctorId, nextDate);
    }
  };

  const handleConfirmReschedule = async (e) => {
    e.preventDefault();
    if (!selectedApt) return;
    if (!selectedNewSlotId) {
      setRescheduleError('Please select an available slot before confirming.');
      return;
    }
    setSavingReschedule(true);
    setRescheduleError('');
    try {
      await api.post(
        `/bookings/${selectedApt.id}/reschedule`,
        {
          newSlotId: selectedNewSlotId,
          reason: 'Rescheduled via Hospital Operations Console'
        },
        { headers: { 'Idempotency-Key': `admin_resched_${selectedApt.id}_${selectedNewSlotId}_${Date.now()}` } }
      );
      await loadAppointments();
      publishSync(['appointments', 'schedules', 'dashboard', 'notifications', 'reports', 'audit']);
      setShowRescheduleModal(false);
      if (onToast) {
        onToast({
          type: 'success',
          text: `Appointment ${selectedApt.token} (${selectedApt.patientLabel}) rescheduled to ${newDate} (${newTime}).`
        });
      }
    } catch (err) {
      const apiMsg = err.response?.data?.error?.message || 'Unable to reschedule appointment.';
      setRescheduleError(apiMsg);
      if (onToast) {
        onToast({ type: 'error', text: apiMsg });
      }
    } finally {
      setSavingReschedule(false);
    }
  };

  const handleCancelApt = async (id) => {
    try {
      const idempotencyKey = `admin_cancel_${id}`;
      await api.post(
        `/bookings/${id}/cancel`,
        { reason: 'Cancelled by hospital desk' },
        { headers: { 'Idempotency-Key': idempotencyKey } }
      );
      await loadAppointments();
      publishSync(['appointments', 'schedules', 'dashboard', 'notifications', 'reports', 'audit']);
      if (onToast) {
        onToast({
          type: 'success',
          text: t('admin.appointmentManagement.appointmentCancelledCancellationAlertDispatched')
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({ type: 'error', text: err.response?.data?.error?.message || 'Cancellation failed.' });
      }
    }
  };

  const todayIST = serverDateIST || getISTTodayDateStr();
  const uniqueDoctors = Array.from(new Set(appointments.map((a) => a.doctor).filter(Boolean))).sort();
  const uniqueDepartments = Array.from(
    new Set([
      'Cardiology',
      'Neurology',
      'Orthopaedics',
      'General Medicine',
      'Paediatrics',
      ...appointments.map((a) => a.department).filter(Boolean)
    ])
  ).sort();
  const todayActiveCount =
    todayCountFromServer !== null
      ? todayCountFromServer
      : appointments.filter((a) => a.date === todayIST && a.rawStatus !== 'CANCELLED').length;

  const filtered = appointments
    .filter((a) => {
      const matchesSearch =
        !searchQuery ||
        a.patientLabel.toLowerCase().includes(searchQuery.toLowerCase()) ||
        a.doctor.toLowerCase().includes(searchQuery.toLowerCase()) ||
        a.token.toLowerCase().includes(searchQuery.toLowerCase()) ||
        a.department.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesDept =
        deptFilter === 'All' ||
        (a.department || '').toLowerCase() === deptFilter.toLowerCase();
      const matchesDoctor = doctorFilter === 'All' || a.doctor === doctorFilter;
      const matchesStatus =
        statusFilter === 'All' ||
        (statusFilter === 'Today' ? a.date === todayIST && a.rawStatus !== 'CANCELLED' : a.status === statusFilter);
      const matchesMode = modeFilter === 'All' || a.mode === modeFilter;
      return matchesSearch && matchesDept && matchesDoctor && matchesStatus && matchesMode;
    })
    .sort((a, b) => {
      const left = `${a.date || ''} ${a.time || ''}`;
      const right = `${b.date || ''} ${b.time || ''}`;
      return sortOrder === 'desc' ? right.localeCompare(left) : left.localeCompare(right);
    });

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginated = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}>
            {t('admin.appointmentManagement.centralHospitalAppointmentRegister')}
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('admin.appointmentManagement.realTimeOutpatientConsultationRegistry')} </p>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            type="button"
            onClick={() => {
              const csvSafe = (val) => {
                const str = String(val ?? '').replace(/"/g, '""');
                return /^[=+\-@]/.test(str) ? `"'${str}"` : `"${str}"`;
              };
              api.post('/admin/appointments/export', { rowCount: filtered.length }).catch(() => {});
              const header = 'Token,Doctor,Date,Slot,Mode,Status\n';
              const rows = filtered
                .map((row) =>
                  [row.token, row.doctor, row.date, row.time, row.mode, row.status].map(csvSafe).join(',')
                )
                .join('\n');
              const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.setAttribute('href', url);
              link.setAttribute('download', `Hospital_Appointment_Register_${Date.now()}.csv`);
              document.body.appendChild(link);
              link.click();
              document.body.removeChild(link);
              URL.revokeObjectURL(url);
              if (onToast) onToast({ type: 'success', text: t('admin.appointmentManagement.appointmentRegisterExportedToCsv') });
            }}
            style={{
              padding: '8px 18px',
              borderRadius: '6px',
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
            <span className="ref-metric-value" style={{ fontSize: '1.35rem' }}>{todayActiveCount}</span>
            <span className="ref-metric-label">{t('admin.console.todaySAppointments')}</span>
          </div>
        </div>
      </div>

      {/* Filter Tabs / Quick Counts (Pending removed per A-01; Today default per A-02/A-04) */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {[
          { key: 'Today', label: `Today (${todayActiveCount})` },
          { key: 'All', label: `All (${appointments.length})` },
          { key: 'Confirmed', label: `Confirmed (${appointments.filter((a) => a.status === 'Confirmed').length})` },
          { key: 'Arrived at Clinic', label: `Arrived (${appointments.filter((a) => a.status === 'Arrived at Clinic').length})` },
          { key: 'In Consultation', label: `In Consultation (${appointments.filter((a) => a.status === 'In Consultation').length})` },
          { key: 'Completed', label: `Completed (${appointments.filter((a) => a.status === 'Completed').length})` },
          { key: 'Cancelled', label: `Cancelled (${appointments.filter((a) => a.status === 'Cancelled').length})` }
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStatusFilter(tab.key)}
            style={{
              padding: '6px 16px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: statusFilter === tab.key ? 'var(--color-primary)' : '#FFFFFF',
              color: statusFilter === tab.key ? '#FFFFFF' : 'var(--color-heading)',
              fontSize: '0.8125rem',
              fontWeight: '700',
              cursor: 'pointer'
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
              borderRadius: '6px',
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
            borderRadius: 'var(--radius-control)',
            border: '1px solid var(--border)',
            backgroundColor: 'var(--surface)',
            fontSize: '0.8125rem',
            fontWeight: '600',
            color: 'var(--text)',
            cursor: 'pointer',
            outline: 'none'
          }}
        >
          <option value="All">{t('admin.appointmentManagement.allDepartments')}</option>
          {uniqueDepartments.map((dept) => (
            <option key={dept} value={dept}>{dept}</option>
          ))}
        </select>

        <select
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value)}
          style={{
            padding: '9px 16px',
            borderRadius: 'var(--radius-control)',
            border: '1px solid var(--border)',
            backgroundColor: 'var(--surface)',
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

        <select
          value={doctorFilter}
          onChange={(e) => setDoctorFilter(e.target.value)}
          style={{
            padding: '9px 16px',
            borderRadius: 'var(--radius-control)',
            border: '1px solid var(--border)',
            backgroundColor: 'var(--surface)',
            fontSize: '0.8125rem',
            fontWeight: '600',
            color: 'var(--text)',
            cursor: 'pointer',
            outline: 'none'
          }}
        >
          <option value="All">{`${t('common.actions.all')} — ${t('admin.appointmentManagement.doctorDepartment')}`}</option>
          {uniqueDoctors.map((docName) => (
            <option key={docName} value={docName}>{docName}</option>
          ))}
        </select>

        <select
          value={sortOrder}
          onChange={(e) => setSortOrder(e.target.value)}
          style={{
            padding: '9px 16px',
            borderRadius: 'var(--radius-control)',
            border: '1px solid var(--border)',
            backgroundColor: 'var(--surface)',
            fontSize: '0.8125rem',
            fontWeight: '600',
            color: 'var(--text)',
            cursor: 'pointer',
            outline: 'none'
          }}
        >
          <option value="asc">{t('admin.appointmentManagement.sortByDateAsc')}</option>
          <option value="desc">{t('admin.appointmentManagement.sortByDateDesc')}</option>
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
                <th style={{ padding: '14px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700', minWidth: '150px' }}>{t('admin.appointmentManagement.status')}</th>
                <th style={{ padding: '14px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700', minWidth: '190px' }}>{t('admin.appointmentManagement.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {paginated.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: '24px 20px', textAlign: 'center', fontSize: '0.875rem', color: 'var(--text-muted)' }}>
                    {t('common.actions.noDataAvailable')}
                  </td>
                </tr>
              ) : (
                paginated.map((a) => (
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
                          {a.patientLabel}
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
                        borderRadius: 'var(--radius-control)',
                        fontSize: '0.75rem',
                        fontWeight: '700',
                        backgroundColor: a.mode === 'Online' ? 'var(--bg-subtle)' : 'var(--bg-app)',
                        color: a.mode === 'Online' ? 'var(--color-heading)' : 'var(--color-primary)'
                      }}
                    >
                      {a.mode === 'Online' ? <Video size={13} /> : <Stethoscope size={13} />}
                      {a.mode}
                    </span>
                  </td>
                  <td style={{ padding: '16px 20px', whiteSpace: 'nowrap' }}>
                    <StatusBadge status={a.rawStatus || 'CONFIRMED'} label={a.status} />
                  </td>
                  <td style={{ padding: '16px 20px', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {a.rawStatus === 'CONFIRMED' && a.mode === 'In-Person' && (
                        <button
                          type="button"
                          onClick={() => handleMarkArrived(a.id)}
                          style={{
                            padding: '5px 11px',
                            borderRadius: 'var(--radius-button)',
                            border: '1px solid var(--border)',
                            backgroundColor: 'var(--surface)',
                            color: 'var(--color-heading)',
                            fontSize: '0.75rem',
                            fontWeight: '700',
                            cursor: 'pointer'
                          }}
                        > {t('admin.appointmentManagement.markArrived')} </button>
                      )}
                      {a.status !== 'Cancelled' && a.status !== 'Completed' && (
                        <button
                          type="button"
                          onClick={() => handleOpenReschedule(a)}
                          style={{
                            padding: '5px 11px',
                            borderRadius: 'var(--radius-button)',
                            border: '1px solid var(--border)',
                            backgroundColor: 'var(--surface)',
                            color: 'var(--color-heading)',
                            fontSize: '0.75rem',
                            fontWeight: '600',
                            cursor: 'pointer'
                          }}
                        > {t('admin.appointmentManagement.reschedule')} </button>
                      )}
                      {a.status !== 'Cancelled' && a.status !== 'Completed' && (
                        <button
                          type="button"
                          onClick={() => handleCancelApt(a.id)}
                          style={{
                            padding: '5px 10px',
                            borderRadius: 'var(--radius-button)',
                            border: '1px solid var(--status-critical-solid)',
                            backgroundColor: 'var(--surface)',
                            color: 'var(--status-critical-text)',
                            fontSize: '0.75rem',
                            fontWeight: '600',
                            cursor: 'pointer'
                          }}
                        > {t('admin.appointmentManagement.cancel')} </button>
                      )}
                    </div>
                  </td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
        {filtered.length > pageSize && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px',
              padding: '12px 20px',
              borderTop: '1px solid var(--border)',
              backgroundColor: 'var(--surface-subtle)'
            }}
          >
            <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', fontWeight: '600' }}>
              {t('admin.appointmentManagement.pageLabel')} {safePage} {t('admin.appointmentManagement.ofLabel')} {totalPages} ({filtered.length})
            </span>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                style={{
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-button)',
                  border: '1px solid var(--border)',
                  backgroundColor: 'var(--surface)',
                  color: 'var(--color-heading)',
                  fontSize: '0.8125rem',
                  fontWeight: '600',
                  cursor: safePage <= 1 ? 'not-allowed' : 'pointer',
                  opacity: safePage <= 1 ? 0.5 : 1
                }}
              >
                {t('admin.appointmentManagement.previous')}
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                style={{
                  padding: '6px 12px',
                  borderRadius: 'var(--radius-button)',
                  border: '1px solid var(--border)',
                  backgroundColor: 'var(--surface)',
                  color: 'var(--color-heading)',
                  fontSize: '0.8125rem',
                  fontWeight: '600',
                  cursor: safePage >= totalPages ? 'not-allowed' : 'pointer',
                  opacity: safePage >= totalPages ? 0.5 : 1
                }}
              >
                {t('admin.appointmentManagement.next')}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Reschedule Modal */}
      {showRescheduleModal && selectedApt && (
        <Modal
          isOpen={showRescheduleModal}
          onClose={() => setShowRescheduleModal(false)}
          title={`Reschedule Consultation: ${selectedApt.token}`}
        >
          <form onSubmit={handleConfirmReschedule} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ padding: '12px', backgroundColor: 'var(--surface-subtle)', borderRadius: 'var(--radius-sm)' }}>
              <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>
                {selectedApt.patientLabel} {'•'} {selectedApt.token}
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
                  onChange={(e) => handleRescheduleDateChange(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                  required
                />
              </div>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.appointmentManagement.newSlotWindow')}</label>
                {loadingSlots ? (
                  <div style={{ padding: '8px 10px', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                    {t('common.actions.loading')}
                  </div>
                ) : availableRescheduleSlots.length === 0 ? (
                  <div style={{ padding: '8px 10px', fontSize: '0.8125rem', color: 'var(--color-danger)' }}>
                    {t('common.actions.noDataAvailable')}
                  </div>
                ) : (
                  <select
                    value={selectedNewSlotId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedNewSlotId(nextId);
                      const chosen = availableRescheduleSlots.find((s) => s._id === nextId);
                      if (chosen) {
                        setNewTime(`${chosen.startTime}${chosen.endTime ? ` - ${chosen.endTime}` : ''}`);
                      }
                    }}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                  >
                    {availableRescheduleSlots.map((slot) => (
                      <option key={slot._id} value={slot._id}>
                        {`${slot.startTime} - ${slot.endTime} (${slot.type === 'teleconsult' ? 'Teleconsult' : 'OPD'})`}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {rescheduleError && (
              <div style={{ padding: '8px 12px', borderRadius: 'var(--radius-sm)', backgroundColor: '#FEE2E2', color: '#B83245', fontSize: '0.8125rem' }}>
                {rescheduleError}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '10px' }}>
              <button
                type="button"
                onClick={() => setShowRescheduleModal(false)}
                style={{ padding: '8px 16px', borderRadius: '6px', border: '1px solid var(--border)', background: '#FFFFFF', cursor: 'pointer' }}
              > {t('admin.appointmentManagement.cancel')} </button>
              <button
                type="submit"
                disabled={savingReschedule || loadingSlots || !selectedNewSlotId}
                style={{
                  padding: '8px 20px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: 'var(--color-primary)',
                  color: '#FFFFFF',
                  fontWeight: '700',
                  cursor: savingReschedule || !selectedNewSlotId ? 'not-allowed' : 'pointer',
                  opacity: savingReschedule || !selectedNewSlotId ? 0.6 : 1
                }}
              > {savingReschedule ? t('common.actions.loading') : t('admin.appointmentManagement.confirmRescheduledSlot')} </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
