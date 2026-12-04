import React, { useState, useEffect, useCallback } from 'react';
import { PlusCircle, Search, Stethoscope, Video } from 'lucide-react';
import Modal from '../ui/Modal';
import { useTranslation } from 'react-i18next';
import { translateTerm } from '../../i18n/terms';
import { api } from '../../services/api';
import ServiceManagementView from './ServiceManagementView';

function getTodayIstStr() {
  const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
  return istNow.toISOString().split('T')[0];
}

function formatTomorrowIso() {
  const istNow = new Date(Date.now() + 5.5 * 3600 * 1000);
  istNow.setUTCDate(istNow.getUTCDate() + 1);
  return istNow.toISOString().split('T')[0];
}

export default function DoctorAvailabilityView({ onToast, defaultTab = 'schedules' }) {
  const { t } = useTranslation();
  const [activeSubTab, setActiveSubTab] = useState(defaultTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('All');
  const [showPastSlots, setShowPastSlots] = useState(false);

  const [schedules, setSchedules] = useState([]);
  const [availableDoctors, setAvailableDoctors] = useState([]);
  const [servicesList, setServicesList] = useState([]);
  const [telemedicineEnabled, setTelemedicineEnabled] = useState(true);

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
    mode: 'In-Person OPD'
  });

  useEffect(() => {
    setActiveSubTab(defaultTab);
  }, [defaultTab]);

  const loadAvailabilityData = useCallback(async () => {
    try {
      const [slotsRes, docsRes, srvRes, settingsRes] = await Promise.all([
        api.get('/admin/slots'),
        api.get('/admin/doctors'),
        api.get('/admin/services'),
        api.get('/admin/workspace/settings').catch(() => ({ data: { data: null } }))
      ]);
      const docs = docsRes.data?.data || [];
      const srvs = srvRes.data?.data || [];
      const slots = slotsRes.data?.data || [];
      const teleFlag = settingsRes?.data?.data?.enableTelemedicine !== false;
      setTelemedicineEnabled(teleFlag);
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

      const todayIst = getTodayIstStr();
      setSchedules(
        slots.map((sl) => {
          const isPast = sl.date < todayIst;
          const isTele = sl.type === 'consultation_tele' || sl.type === 'TELECONSULT';
          return {
            id: sl._id,
            doctorName: sl.doctorId?.name || t('admin.doctorAvailability.consultingDoctor'),
            specialty: sl.doctorId?.specialty || sl.serviceId?.specialty || '',
            department: sl.serviceId?.specialty || sl.doctorId?.specialty || '',
            days: sl.date,
            time: `${sl.startTime} - ${sl.endTime}`,
            mode: isTele
              ? t('admin.doctorAvailability.teleconsultationShort')
              : t('admin.doctorAvailability.inPersonOpd'),
            isTele,
            rawStatus: sl.status,
            isPast,
            bookingRef: sl.bookedAppointmentId?.referenceNumber || null,
            statusLabel: isPast
              ? t('admin.doctorAvailability.pastStatus')
              : sl.status === 'AVAILABLE'
                ? 'Active'
                : sl.status === 'BOOKED'
                  ? 'Booked'
                  : 'Paused'
          };
        })
      );
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || t('admin.doctorAvailability.loadFailed')
        });
      }
    }
  }, [newSchedule.doctorId, onToast, t]);

  useEffect(() => {
    loadAvailabilityData();
  }, [loadAvailabilityData]);

  const handleToggleStatus = async (slotRow) => {
    if (slotRow.isPast || slotRow.rawStatus === 'BOOKED') return;
    const nextStatus = slotRow.rawStatus === 'AVAILABLE' ? 'BLOCKED_LEAVE' : 'AVAILABLE';
    try {
      await api.patch(`/admin/slots/${slotRow.id}`, { status: nextStatus });
      await loadAvailabilityData();
      if (onToast) {
        onToast({
          type: 'success',
          text:
            nextStatus === 'BLOCKED_LEAVE'
              ? t('admin.doctorAvailability.slotPaused')
              : t('admin.doctorAvailability.slotActivated')
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || t('admin.doctorAvailability.slotUpdateFailed')
        });
      }
    }
  };

  const handleAddSubmit = async (e) => {
    e.preventDefault();
    if (savingSlot) return;
    const doc =
      availableDoctors.find((d) => d._id === newSchedule.doctorId || d.name === newSchedule.doctorName) ||
      availableDoctors[0];
    const srv =
      servicesList.find((sv) => sv._id === newSchedule.serviceId) ||
      servicesList.find((sv) => sv.specialty === doc?.specialty) ||
      servicesList[0];

    if (!doc) {
      if (onToast) onToast({ type: 'error', text: t('admin.doctorAvailability.noDoctorsFound') });
      return;
    }
    if (!srv) {
      if (onToast) onToast({ type: 'error', text: t('admin.doctorAvailability.noServiceFound') });
      return;
    }

    const slotDate = /^\d{4}-\d{2}-\d{2}$/.test(String(newSchedule.days || '').trim())
      ? String(newSchedule.days).trim()
      : formatTomorrowIso();

    setSavingSlot(true);
    try {
      if (generationMode === 'multi') {
        const res = await api.post(`/admin/doctors/${doc._id}/generate-slots`, {
          serviceId: srv._id,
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
            text: `${t('admin.doctorAvailability.slotsGeneratedSuccess')} (${createdCount})`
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
        type:
          telemedicineEnabled && newSchedule.mode.includes('Tele')
            ? 'consultation_tele'
            : 'consultation_in_person'
      });
      await loadAvailabilityData();
      setShowAddModal(false);
      if (onToast) {
        onToast({
          type: 'success',
          text: t('admin.doctorAvailability.slotPublishedSuccess')
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || t('admin.doctorAvailability.publishFailed')
        });
      }
    } finally {
      setSavingSlot(false);
    }
  };

  const upcomingRows = schedules.filter((s) => showPastSlots || !s.isPast);
  const filtered = upcomingRows.filter((s) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      !searchQuery ||
      s.doctorName.toLowerCase().includes(q) ||
      s.department.toLowerCase().includes(q);
    const matchesDept = deptFilter === 'All' || s.department === deptFilter;
    return matchesSearch && matchesDept;
  });

  const futureTotal = schedules.filter((s) => !s.isPast).length;
  const futureOpen = schedules.filter((s) => !s.isPast && s.rawStatus === 'AVAILABLE').length;
  const futureBooked = schedules.filter((s) => !s.isPast && s.rawStatus === 'BOOKED').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}>
            {t('admin.doctorAvailability.schedulesServicesHeading')}
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>
            {t('admin.doctorAvailability.configureOutpatientClinicWindowsTelemedicine')}
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button
            type="button"
            onClick={() => setActiveSubTab('schedules')}
            style={{
              padding: '8px 16px',
              borderRadius: '6px',
              border: '1px solid var(--border)',
              backgroundColor: activeSubTab === 'schedules' ? 'var(--color-primary)' : '#FFFFFF',
              color: activeSubTab === 'schedules' ? '#FFFFFF' : 'var(--color-heading)',
              fontSize: '0.8125rem',
              fontWeight: '700',
              cursor: 'pointer'
            }}
          >
            {t('admin.doctorAvailability.tabSchedules')}
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('services')}
            style={{
              padding: '8px 16px',
              borderRadius: '6px',
              border: '1px solid var(--border)',
              backgroundColor: activeSubTab === 'services' ? 'var(--color-primary)' : '#FFFFFF',
              color: activeSubTab === 'services' ? '#FFFFFF' : 'var(--color-heading)',
              fontSize: '0.8125rem',
              fontWeight: '700',
              cursor: 'pointer'
            }}
          >
            {t('admin.doctorAvailability.tabServices')}
          </button>
        </div>
      </div>

      {activeSubTab === 'services' ? (
        <ServiceManagementView onToast={onToast} embedded />
      ) : (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <span style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid var(--border)', backgroundColor: '#FFFFFF', fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)' }}>
                {`${t('admin.doctorAvailability.totalUpcomingSlots')}: ${futureTotal}`}
              </span>
              <span style={{ padding: '6px 12px', borderRadius: '6px', backgroundColor: '#DCFCE7', fontSize: '0.8125rem', fontWeight: '700', color: '#15803D' }}>
                {`${t('admin.doctorAvailability.openSlotsCount')}: ${futureOpen}`}
              </span>
              <span style={{ padding: '6px 12px', borderRadius: '6px', backgroundColor: '#FAF6F7', border: '1px solid var(--border)', fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)' }}>
                {`${t('admin.doctorAvailability.bookedSlotsCount')}: ${futureBooked}`}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              style={{
                backgroundColor: 'var(--color-primary)',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '6px',
                padding: '10px 22px',
                fontSize: '0.875rem',
                fontWeight: '700',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                cursor: 'pointer'
              }}
            >
              <PlusCircle size={16} /> {t('admin.doctorAvailability.addOpdSlotWindow')}
            </button>
          </div>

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
                borderRadius: '6px',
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

            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-muted)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={showPastSlots}
                onChange={(e) => setShowPastSlots(e.target.checked)}
              />
              {t('admin.doctorAvailability.showPastDates')}
            </label>
          </div>

          <div
            className="card"
            style={{
              padding: 0,
              overflow: 'hidden',
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-card)'
            }}
          >
            <div className="table-container">
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                <thead style={{ backgroundColor: '#FAF6F7', borderBottom: '1px solid var(--border)' }}>
                  <tr>
                    <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorAvailability.doctorDepartment')}</th>
                    <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorAvailability.daysTiming')}</th>
                    <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorAvailability.consultationMode')}</th>
                    <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorAvailability.bookingSlotState')}</th>
                    <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorAvailability.status')}</th>
                    <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.doctorAvailability.action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((s) => (
                    <tr key={s.id} style={{ borderBottom: '1px solid var(--border)', opacity: s.isPast ? 0.72 : 1 }}>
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
                            borderRadius: '6px',
                            fontSize: '0.75rem',
                            fontWeight: '700',
                            backgroundColor: s.isTele ? '#F3E8FF' : '#FCEFED',
                            color: s.isTele ? '#7E22CE' : 'var(--color-primary)'
                          }}
                        >
                          {s.isTele ? <Video size={13} /> : <Stethoscope size={13} />}
                          {s.mode}
                        </span>
                      </td>
                      <td style={{ padding: '14px 18px', fontSize: '0.8125rem', color: 'var(--text)', fontWeight: '600' }}>
                        {s.bookingRef || t('admin.doctorAvailability.openSlotLabel')}
                      </td>
                      <td style={{ padding: '14px 18px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '3px 10px',
                            borderRadius: '6px',
                            fontSize: '0.75rem',
                            fontWeight: '700',
                            backgroundColor: s.isPast
                              ? '#F3F4F6'
                              : s.rawStatus === 'AVAILABLE'
                                ? '#DCFCE7'
                                : s.rawStatus === 'BOOKED'
                                  ? '#DBEAFE'
                                  : '#FEF3C7',
                            color: s.isPast
                              ? '#4B5563'
                              : s.rawStatus === 'AVAILABLE'
                                ? '#15803D'
                                : s.rawStatus === 'BOOKED'
                                  ? '#1D4ED8'
                                  : '#92400E'
                          }}
                        >
                          {translateTerm(s.statusLabel)}
                        </span>
                      </td>
                      <td style={{ padding: '14px 18px' }}>
                        {!s.isPast && s.rawStatus !== 'BOOKED' ? (
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(s)}
                            style={{
                              padding: '5px 12px',
                              borderRadius: '6px',
                              border: '1px solid var(--border)',
                              backgroundColor: '#FFFFFF',
                              fontSize: '0.75rem',
                              fontWeight: '700',
                              color: 'var(--color-heading)',
                              cursor: 'pointer'
                            }}
                          >
                            {s.rawStatus === 'AVAILABLE'
                              ? t('admin.doctorAvailability.pause')
                              : t('admin.doctorAvailability.activate')}
                          </button>
                        ) : (
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                            {s.isPast ? t('admin.doctorAvailability.readOnlyPast') : t('admin.doctorAvailability.lockedBooked')}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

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
                      borderRadius: '6px',
                      border: '1px solid var(--border)',
                      backgroundColor: generationMode === 'multi' ? 'var(--color-primary)' : '#FFFFFF',
                      color: generationMode === 'multi' ? '#FFFFFF' : 'var(--color-heading)',
                      fontSize: '0.8rem',
                      fontWeight: '700',
                      cursor: 'pointer'
                    }}
                  >
                    {t('admin.doctorAvailability.multiSessionMode')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setGenerationMode('single')}
                    style={{
                      flex: 1,
                      padding: '8px 12px',
                      borderRadius: '6px',
                      border: '1px solid var(--border)',
                      backgroundColor: generationMode === 'single' ? 'var(--color-primary)' : '#FFFFFF',
                      color: generationMode === 'single' ? '#FFFFFF' : 'var(--color-heading)',
                      fontSize: '0.8rem',
                      fontWeight: '700',
                      cursor: 'pointer'
                    }}
                  >
                    {t('admin.doctorAvailability.singleSlotMode')}
                  </button>
                </div>

                <div>
                  <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>
                    {t('admin.doctorAvailability.consultingDoctor')}
                  </label>
                  <select
                    value={newSchedule.doctorId}
                    onChange={(e) => {
                      const doc = availableDoctors.find((d) => d._id === e.target.value);
                      const matchSrv = servicesList.find((sv) => sv.specialty === doc?.specialty) || servicesList[0];
                      setNewSchedule({
                        ...newSchedule,
                        doctorId: e.target.value,
                        doctorName: doc?.name || '',
                        serviceId: matchSrv?._id || newSchedule.serviceId,
                        specialty: doc?.specialty || '',
                        department: doc?.department || doc?.specialty || ''
                      });
                    }}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                  >
                    {availableDoctors.map((doc) => (
                      <option key={doc._id} value={doc._id}>
                        {`${doc.name} (${doc.specialty || doc.department})`}
                      </option>
                    ))}
                  </select>
                </div>

                {generationMode === 'multi' ? (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                      <div>
                        <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>
                          {t('admin.doctorAvailability.daysOfWeek')}
                        </label>
                        <input
                          type="date"
                          value={newSchedule.days}
                          onChange={(e) => setNewSchedule({ ...newSchedule, days: e.target.value })}
                          style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                          required
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>
                          {t('admin.doctorAvailability.daysCountLabel')}
                        </label>
                        <select
                          value={multiConfig.daysCount}
                          onChange={(e) => setMultiConfig({ ...multiConfig, daysCount: Number(e.target.value) })}
                          style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                        >
                          <option value={1}>{'1'}</option>
                          <option value={3}>{'3'}</option>
                          <option value={5}>{'5'}</option>
                          <option value={7}>{'7'}</option>
                        </select>
                      </div>
                      <div>
                        <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>
                          {t('admin.doctorAvailability.slotDurationMinutesLabel')}
                        </label>
                        <select
                          value={multiConfig.slotDurationMinutes}
                          onChange={(e) => setMultiConfig({ ...multiConfig, slotDurationMinutes: Number(e.target.value) })}
                          style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                        >
                          <option value={15}>{'15'}</option>
                          <option value={20}>{'20'}</option>
                          <option value={30}>{'30'}</option>
                          <option value={45}>{'45'}</option>
                        </select>
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', padding: '10px', backgroundColor: 'var(--surface-subtle)', borderRadius: '6px' }}>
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
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>
                        {t('admin.doctorAvailability.daysOfWeek')}
                      </label>
                      <input
                        type="date"
                        value={newSchedule.days}
                        onChange={(e) => setNewSchedule({ ...newSchedule, days: e.target.value })}
                        style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                        required
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>
                        {t('admin.doctorAvailability.timeWindow')}
                      </label>
                      <input
                        type="text"
                        value={newSchedule.time}
                        onChange={(e) => setNewSchedule({ ...newSchedule, time: e.target.value })}
                        placeholder={t('admin.doctorAvailability.eG0900Am')}
                        style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                        required
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>
                        {t('admin.doctorAvailability.consultationMode')}
                      </label>
                      <select
                        value={newSchedule.mode}
                        onChange={(e) => setNewSchedule({ ...newSchedule, mode: e.target.value })}
                        style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                      >
                        <option value="In-Person OPD">{t('admin.doctorAvailability.inPersonOpd')}</option>
                        {telemedicineEnabled && (
                          <option value="Teleconsultation">{t('admin.doctorAvailability.teleconsultationShort')}</option>
                        )}
                      </select>
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '10px' }}>
                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    style={{ padding: '8px 16px', borderRadius: '6px', border: '1px solid var(--border)', background: '#FFFFFF', cursor: 'pointer' }}
                  >
                    {t('admin.doctorAvailability.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={savingSlot}
                    style={{
                      padding: '8px 20px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: 'var(--color-primary)',
                      color: '#FFFFFF',
                      fontWeight: '700',
                      cursor: savingSlot ? 'not-allowed' : 'pointer',
                      opacity: savingSlot ? 0.65 : 1
                    }}
                  >
                    {savingSlot ? t('common.actions.loading') : t('admin.doctorAvailability.publishOpdWindow')}
                  </button>
                </div>
              </form>
            </Modal>
          )}
        </>
      )}
    </div>
  );
}
