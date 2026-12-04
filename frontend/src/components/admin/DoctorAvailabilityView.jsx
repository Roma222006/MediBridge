import React, { useState, useEffect } from 'react';
import {
  CalendarCheck,
  Clock,
  PlusCircle,
  Search,
  Check,
  X,
  Stethoscope,
  Video,
  Users,
  Calendar,
  AlertCircle
} from 'lucide-react';
import Modal from '../ui/Modal';
import { useTranslation } from 'react-i18next';
import { translateTerm } from '../../i18n/terms';
import { api } from '../../services/api';
import { socket } from '../../services/socket';

function formatTomorrowIso() {
  const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
  istNow.setUTCDate(istNow.getUTCDate() + 1);
  return istNow.toISOString().split('T')[0];
}

export default function DoctorAvailabilityView({ onToast }) {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [dayFilter, setDayFilter] = useState('All');
  const [deptFilter, setDeptFilter] = useState('All');

  const [schedules, setSchedules] = useState([]);
  const [availableDoctors, setAvailableDoctors] = useState([]);
  const [servicesList, setServicesList] = useState([]);

  const [showAddModal, setShowAddModal] = useState(false);
  const [generationMode, setGenerationMode] = useState('multi');
  const [savingSlot, setSavingSlot] = useState(false);
  const [multiConfig, setMultiConfig] = useState({
    morning: true,
    afternoon: true,
    evening: true,
    slotDurationMinutes: 30,
    daysCount: 3
  });
  const [newSchedule, setNewSchedule] = useState({
    doctorName: '',
    doctorId: '',
    serviceId: '',
    specialty: '',
    department: '',
    days: formatTomorrowIso(),
    time: '15:00 - 15:30',
    mode: 'In-Person OPD',
    room: 'OPD',
    maxTokens: 1
  });

  const loadAvailabilityData = async () => {
    try {
      const [slotsRes, docsRes, srvRes] = await Promise.all([
        api.get('/admin/slots'),
        api.get('/admin/doctors'),
        api.get('/admin/services')
      ]);
      const docs = docsRes.data?.data || [];
      const srvs = srvRes.data?.data || [];
      const slots = slotsRes.data?.data || [];
      setAvailableDoctors(docs);
      setServicesList(srvs);
      if (docs.length && !newSchedule.doctorId) {
        const firstDoc = docs[0];
        const matchSrv = srvs.find((sv) => sv.specialty === firstDoc.specialty) || srvs[0];
        setNewSchedule((prev) => ({
          ...prev,
          doctorName: firstDoc.name,
          doctorId: firstDoc._id,
          serviceId: matchSrv?._id || '',
          specialty: firstDoc.specialty || '',
          department: firstDoc.department || firstDoc.specialty || ''
        }));
      }
      setSchedules(
        slots.map((sl) => ({
          id: sl._id,
          doctorName: sl.doctorId?.name || 'OPD Consultant',
          specialty: sl.doctorId?.specialty || sl.serviceId?.specialty || 'General',
          department: sl.serviceId?.specialty || sl.doctorId?.specialty || 'OPD',
          days: sl.date,
          time: `${sl.startTime} - ${sl.endTime}`,
          mode: sl.type === 'consultation_tele' || sl.type === 'TELECONSULT' ? 'Teleconsultation' : 'In-Person OPD',
          room: sl.type === 'consultation_tele' || sl.type === 'TELECONSULT' ? 'Virtual Desk' : 'OPD Wing',
          maxTokens: 1,
          booked: sl.status === 'BOOKED' ? 1 : 0,
          status: sl.status === 'AVAILABLE' ? 'Active' : sl.status === 'BOOKED' ? 'Booked' : 'Paused'
        }))
      );
    } catch (err) {
      console.warn('[DoctorAvailability] Fetch warning:', err.message);
    }
  };

  useEffect(() => {
    loadAvailabilityData();
    if (!socket) return undefined;
    const onSync = () => loadAvailabilityData();
    socket.on('slot_status_changed', onSync);
    socket.on('appointment_updated', onSync);
    return () => {
      socket.off('slot_status_changed', onSync);
      socket.off('appointment_updated', onSync);
    };
  }, []);

  const handleToggleStatus = async (id) => {
    const target = schedules.find((s) => s.id === id);
    if (!target || target.status === 'Booked') {
      if (onToast) {
        onToast({ type: 'error', text: 'Booked slots cannot be paused directly; cancel or reschedule the booking first.' });
      }
      return;
    }
    const nextStatus = target.status === 'Active' ? 'BLOCKED_LEAVE' : 'AVAILABLE';
    try {
      await api.patch(`/admin/slots/${id}`, { status: nextStatus });
      await loadAvailabilityData();
      if (onToast) {
        onToast({
          type: 'success',
          text: t('admin.doctorAvailability.doctorDutyWindowStatusUpdated')
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({ type: 'error', text: err.response?.data?.error?.message || 'Failed to update slot status.' });
      }
    }
  };

  const handleAddSubmit = async (e) => {
    e.preventDefault();
    const doc = availableDoctors.find((d) => d.name === newSchedule.doctorName || d._id === newSchedule.doctorId) || availableDoctors[0];
    if (!doc?._id) {
      if (onToast) onToast({ type: 'error', text: 'Select a valid doctor profile first.' });
      return;
    }
    const srv = servicesList.find((sv) => sv._id === newSchedule.serviceId || sv.specialty === doc?.specialty) || servicesList[0];
    if (!srv?._id && generationMode === 'single') {
      if (onToast) onToast({ type: 'error', text: 'Create at least one hospital service before adding slots.' });
      return;
    }
    const slotDate = /^\d{4}-\d{2}-\d{2}$/.test(String(newSchedule.days || '').trim())
      ? String(newSchedule.days).trim()
      : formatTomorrowIso();

    setSavingSlot(true);
    try {
      if (generationMode === 'multi') {
        const res = await api.post(`/admin/doctors/${doc._id}/generate-slots`, {
          startDate: slotDate,
          daysCount: Number(multiConfig.daysCount) || 3,
          scheduleConfig: {
            slotDurationMinutes: Number(multiConfig.slotDurationMinutes) || 30,
            sessions: {
              morning: { enabled: multiConfig.morning, startTime: '08:30', endTime: '12:00' },
              afternoon: { enabled: multiConfig.afternoon, startTime: '13:30', endTime: '16:00' },
              evening: { enabled: multiConfig.evening, startTime: '17:00', endTime: '20:00' }
            }
          }
        });
        await loadAvailabilityData();
        setShowAddModal(false);
        const createdCount = res.data?.data?.createdCount ?? 0;
        if (onToast) {
          onToast({
            type: 'success',
            text: `Generated ${createdCount} multi-session slots for ${doc.name} starting ${slotDate}.`
          });
        }
        return;
      }

      const timeParts = String(newSchedule.time || '15:00 - 15:30').split('-').map((p) => p.trim());
      const startTime = /^\d{2}:\d{2}$/.test(timeParts[0]) ? timeParts[0] : '15:00';
      const endTime = /^\d{2}:\d{2}$/.test(timeParts[1]) ? timeParts[1] : '15:30';
      await api.post('/admin/slots', {
        doctorId: doc._id,
        serviceId: srv._id,
        date: slotDate,
        startTime,
        endTime,
        type: newSchedule.mode.includes('Teleconsult') ? 'consultation_tele' : 'consultation_in_person'
      });
      await loadAvailabilityData();
      setShowAddModal(false);
      if (onToast) {
        onToast({
          type: 'success',
          text: `New OPD availability slot published for ${doc.name} on ${slotDate}.`
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({ type: 'error', text: err.response?.data?.error?.message || 'Failed to publish schedule.' });
      }
    } finally {
      setSavingSlot(false);
    }
  };

  const filtered = schedules.filter((s) => {
    const matchesSearch =
      !searchQuery ||
      s.doctorName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.department.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.room.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesDept = deptFilter === 'All' || s.department === deptFilter;
    return matchesSearch && matchesDept;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}> {t('admin.doctorAvailability.doctorAvailabilityOpdDutyManagement')} </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('admin.doctorAvailability.configureOutpatientClinicWindowsTelemedicine')} </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAddModal(true)}
          style={{
            backgroundColor: 'var(--color-primary)',
            color: '#FFFFFF',
            border: 'none',
            borderRadius: '9999px',
            padding: '10px 22px',
            fontSize: '0.875rem',
            fontWeight: '700',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            cursor: 'pointer',
            boxShadow: '0 2px 6px rgba(184, 61, 131, 0.25)'
          }}
        >
          <PlusCircle size={16} /> {t('admin.doctorAvailability.addOpdSlotWindow')} </button>
      </div>

      {/* Filter Bar */}
      <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: '1 1 280px' }}>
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
            placeholder={t('admin.doctorAvailability.searchByDoctorNameDepartment')}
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
          <option value="All">{t('admin.doctorAvailability.allDepartments')}</option>
          <option value="Cardiology">{t('admin.doctorAvailability.cardiology')}</option>
          <option value="Neurology">{t('admin.doctorAvailability.neurology')}</option>
          <option value="Orthopedics">{t('admin.doctorAvailability.orthopedics')}</option>
          <option value="General Medicine">{t('admin.doctorAvailability.generalMedicine')}</option>
        </select>
      </div>

      {/* Table */}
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
        <div className="table-container">
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead style={{ backgroundColor: '#FAF6F7', borderBottom: '1px solid var(--border)' }}>
              <tr>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorAvailability.doctorDepartment')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorAvailability.daysTiming')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorAvailability.consultationMode')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorAvailability.clinicRoom')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorAvailability.tokenCapacity')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorAvailability.status')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorAvailability.action')}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <tr key={s.id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '14px 18px' }}>
                    <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>
                      {s.doctorName}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {s.specialty}
                    </div>
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <div style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--color-heading)' }}>
                      {s.days}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {s.time}
                    </div>
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '3px 10px',
                        borderRadius: '9999px',
                        fontSize: '0.75rem',
                        fontWeight: '700',
                        backgroundColor: s.mode.includes('Teleconsult') ? '#F3E8FF' : '#FCEFED',
                        color: s.mode.includes('Teleconsult') ? '#7E22CE' : 'var(--color-primary)'
                      }}
                    >
                      {s.mode.includes('Teleconsult') ? <Video size={13} /> : <Stethoscope size={13} />}
                      {s.mode}
                    </span>
                  </td>
                  <td style={{ padding: '14px 18px', fontSize: '0.8125rem', color: 'var(--text)', fontWeight: '600' }}>
                    {s.room}
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <div style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)' }}>
                      {s.booked} / {s.maxTokens}
                    </div>
                    <div style={{ width: '80px', height: '5px', backgroundColor: '#E8E3E5', borderRadius: '9999px', marginTop: '4px', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${(s.booked / s.maxTokens) * 100}%`,
                          height: '100%',
                          backgroundColor: s.booked / s.maxTokens > 0.85 ? '#B83245' : 'var(--color-primary)'
                        }}
                      />
                    </div>
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '3px 10px',
                        borderRadius: '9999px',
                        fontSize: '0.75rem',
                        fontWeight: '700',
                        backgroundColor: s.status === 'Active' ? '#DCFCE7' : '#FEF3C7',
                        color: s.status === 'Active' ? '#15803D' : '#B77A32'
                      }}
                    >
                      {'●'} {translateTerm(s.status)}
                    </span>
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(s.id)}
                      style={{
                        padding: '5px 12px',
                        borderRadius: '9999px',
                        border: '1px solid var(--border)',
                        backgroundColor: '#FFFFFF',
                        fontSize: '0.75rem',
                        fontWeight: '700',
                        color: 'var(--color-heading)',
                        cursor: 'pointer'
                      }}
                    >
                      {s.status === 'Active' ? t('admin.doctorAvailability.pause') : t('admin.doctorAvailability.activate')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Modal */}
      {showAddModal && (
        <Modal
          isOpen={showAddModal}
          onClose={() => setShowAddModal(false)}
          title={t('admin.doctorAvailability.addOutpatientDutySlotWindow')}
        >
          <form onSubmit={handleAddSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setGenerationMode('multi')}
                style={{
                  flex: 1,
                  padding: '8px 12px',
                  borderRadius: '9999px',
                  border: '1px solid var(--border)',
                  backgroundColor: generationMode === 'multi' ? 'var(--color-primary)' : '#FFFFFF',
                  color: generationMode === 'multi' ? '#FFFFFF' : 'var(--color-heading)',
                  fontSize: '0.8rem',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                {`${t('admin.doctorAvailability.publishOpdWindow')} (Multi-Session)`}
              </button>
              <button
                type="button"
                onClick={() => setGenerationMode('single')}
                style={{
                  flex: 1,
                  padding: '8px 12px',
                  borderRadius: '9999px',
                  border: '1px solid var(--border)',
                  backgroundColor: generationMode === 'single' ? 'var(--color-primary)' : '#FFFFFF',
                  color: generationMode === 'single' ? '#FFFFFF' : 'var(--color-heading)',
                  fontSize: '0.8rem',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                {`${t('admin.doctorAvailability.timeWindow')} (Single)`}
              </button>
            </div>

            <div>
              <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.doctorAvailability.consultingDoctor')}</label>
              <select
                value={newSchedule.doctorName}
                onChange={(e) => {
                  const doc = availableDoctors.find((d) => d.name === e.target.value);
                  setNewSchedule({
                    ...newSchedule,
                    doctorName: e.target.value,
                    doctorId: doc?._id || '',
                    specialty: doc?.specialty || 'Cardiology',
                    department: doc?.department || doc?.specialty || 'Cardiology'
                  });
                }}
                style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
              >
                {availableDoctors.map((doc, idx) => (
                  <option key={doc._id || idx} value={doc.name}>
                    {doc.name} ({doc.specialty || doc.department})
                  </option>
                ))}
              </select>
            </div>

            {generationMode === 'multi' ? (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.doctorAvailability.daysOfWeek')}</label>
                    <input
                      type="date"
                      value={newSchedule.days}
                      onChange={(e) => setNewSchedule({ ...newSchedule, days: e.target.value })}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                      required
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{`${t('common.nav.availability')} (Days)`}</label>
                    <select
                      value={multiConfig.daysCount}
                      onChange={(e) => setMultiConfig({ ...multiConfig, daysCount: Number(e.target.value) })}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                    >
                      <option value={1}>{'1'}</option>
                      <option value={3}>{'3'}</option>
                      <option value={5}>{'5'}</option>
                      <option value={7}>{'7'}</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{`${t('admin.doctorAvailability.timeWindow')} (Min)`}</label>
                    <select
                      value={multiConfig.slotDurationMinutes}
                      onChange={(e) => setMultiConfig({ ...multiConfig, slotDurationMinutes: Number(e.target.value) })}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                    >
                      <option value={15}>{'15m'}</option>
                      <option value={20}>{'20m'}</option>
                      <option value={30}>{'30m'}</option>
                      <option value={45}>{'45m'}</option>
                    </select>
                  </div>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', padding: '10px', backgroundColor: 'var(--surface-subtle)', borderRadius: 'var(--radius-sm)' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8125rem', fontWeight: '600', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={multiConfig.morning}
                      onChange={(e) => setMultiConfig({ ...multiConfig, morning: e.target.checked })}
                    />
                    <span>{t('patient.hospitalDetails.morningSlots')}</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8125rem', fontWeight: '600', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={multiConfig.afternoon}
                      onChange={(e) => setMultiConfig({ ...multiConfig, afternoon: e.target.checked })}
                    />
                    <span>{t('patient.hospitalDetails.afternoonSlots')}</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8125rem', fontWeight: '600', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={multiConfig.evening}
                      onChange={(e) => setMultiConfig({ ...multiConfig, evening: e.target.checked })}
                    />
                    <span>{t('patient.hospitalDetails.eveningSlots')}</span>
                  </label>
                </div>
              </>
            ) : (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.doctorAvailability.daysOfWeek')}</label>
                    <input
                      type="date"
                      value={newSchedule.days}
                      onChange={(e) => setNewSchedule({ ...newSchedule, days: e.target.value })}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                      required
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.doctorAvailability.timeWindow')}</label>
                    <input
                      type="text"
                      value={newSchedule.time}
                      onChange={(e) => setNewSchedule({ ...newSchedule, time: e.target.value })}
                      placeholder={t('admin.doctorAvailability.eG0900Am')}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                      required
                    />
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.doctorAvailability.consultationMode')}</label>
                    <select
                      value={newSchedule.mode}
                      onChange={(e) => setNewSchedule({ ...newSchedule, mode: e.target.value })}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                    >
                      <option value="In-Person OPD">{t('admin.doctorAvailability.inPersonOpd')}</option>
                      <option value="Teleconsultation">{t('admin.doctorAvailability.teleconsultationWebrtc')}</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.doctorAvailability.clinicOpdRoom')}</label>
                    <input
                      type="text"
                      value={newSchedule.room}
                      onChange={(e) => setNewSchedule({ ...newSchedule, room: e.target.value })}
                      placeholder={t('admin.doctorAvailability.eGOpdRoom204')}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                      required
                    />
                  </div>
                </div>
              </>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '10px' }}>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                style={{ padding: '8px 16px', borderRadius: '9999px', border: '1px solid var(--border)', background: '#FFFFFF', cursor: 'pointer' }}
              > {t('admin.doctorAvailability.cancel')} </button>
              <button
                type="submit"
                disabled={savingSlot}
                style={{ padding: '8px 20px', borderRadius: '9999px', border: 'none', backgroundColor: 'var(--color-primary)', color: '#FFFFFF', fontWeight: '700', cursor: savingSlot ? 'not-allowed' : 'pointer', opacity: savingSlot ? 0.65 : 1 }}
              > {savingSlot ? t('common.actions.loading') : t('admin.doctorAvailability.publishOpdWindow')} </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
