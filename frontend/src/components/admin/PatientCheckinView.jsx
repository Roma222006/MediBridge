import React, { useState } from 'react';
import {
  UserCheck,
  Search,
  Check,
  X,
  Clock,
  Printer,
  Activity,
  User,
  Stethoscope,
  ChevronRight
} from 'lucide-react';
import Modal from '../ui/Modal';
import { useTranslation } from 'react-i18next';
import { translateTerm } from '../../i18n/terms';
import { useAdminWorkspaceState } from '../../hooks/useAdminWorkspaceState';

export default function PatientCheckinView({ onToast }) {
  const { t } = useTranslation();
  const [searchToken, setSearchToken] = useState('');
  const [filterStatus, setFilterStatus] = useState('All');

  const [checkins, persistCheckins] = useAdminWorkspaceState('checkins', [
    { id: 'chk-1', token: 'MB-DEMO-0101', patientLabel: 'P. R. (30-44)', doctor: 'Dr. Meera Raman', department: 'Cardiology', room: 'OPD 204', slot: '09:00', status: 'Completed', arrivalTime: '08:45' },
    { id: 'chk-2', token: 'MB-DEMO-0102', patientLabel: 'A. K. (45-59)', doctor: 'Dr. Karthik Subramanian', department: 'Cardiology', room: 'OPD 206', slot: '10:00', status: 'In Consultation', arrivalTime: '09:50' },
    { id: 'chk-3', token: 'MB-DEMO-0103', patientLabel: 'S. V. (18-29)', doctor: 'Dr. Lavanya Iyer', department: 'Neurology', room: 'OPD 310', slot: '11:00', status: 'Not Arrived', arrivalTime: '—' }
  ]);

  const handleMarkArrived = (id) => {
    const updated = checkins.map((c) =>
      c.id === id ? { ...c, status: 'Checked In', arrivalTime: 'Just now' } : c
    );
    persistCheckins(updated);
    if (onToast) {
      onToast({ type: 'success', text: 'Patient arrival recorded at reception desk.' });
    }
  };

  const filtered = checkins.filter((c) => {
    const matchesSearch =
      !searchToken ||
      c.token.toLowerCase().includes(searchToken.toLowerCase()) ||
      c.patientLabel.toLowerCase().includes(searchToken.toLowerCase()) ||
      c.doctor.toLowerCase().includes(searchToken.toLowerCase());
    const matchesStatus = filterStatus === 'All' || c.status === filterStatus;
    return matchesSearch && matchesStatus;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}> {t('admin.patientCheckin.receptionDeskPatientCheckIn')} </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('admin.patientCheckin.realTimePatientArrivalVerification')} </p>
        </div>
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
            value={searchToken}
            onChange={(e) => setSearchToken(e.target.value)}
            placeholder={t('admin.patientCheckin.searchPatientNameTokenNumber')}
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
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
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
          <option value="All">{t('admin.patientCheckin.allCheckInStatuses')}</option>
          <option value="Not Arrived">{t('admin.patientCheckin.notArrived')}</option>
          <option value="Checked In">{t('admin.patientCheckin.checkedIn')}</option>
          <option value="Waiting Lounge">{t('admin.patientCheckin.waitingLounge')}</option>
          <option value="In Consultation">{t('admin.patientCheckin.inConsultation')}</option>
          <option value="Completed">{t('admin.patientCheckin.completed')}</option>
        </select>
      </div>

      {/* Check-in Queue Table */}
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
        <div className="table-container">
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead style={{ backgroundColor: '#FAF6F7', borderBottom: '1px solid var(--border)' }}>
              <tr>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.patientCheckin.tokenPatient')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.patientCheckin.consultantRoom')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.patientCheckin.scheduledSlot')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.patientCheckin.currentStage')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.patientCheckin.receptionAction')}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => (
                <tr key={c.id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '14px 18px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        style={{
                          padding: '3px 8px',
                          borderRadius: '4px',
                          backgroundColor: 'var(--surface-subtle)',
                          fontSize: '0.8125rem',
                          fontWeight: '800',
                          color: 'var(--color-primary)'
                        }}
                      >
                        {c.token}
                      </span>
                      <span style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>
                        {c.patientLabel}
                      </span>
                    </div>
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <div style={{ fontWeight: '700', fontSize: '0.8125rem', color: 'var(--color-heading)' }}>
                      {c.doctor}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-primary)', fontWeight: '700' }}>
                      {c.room} ({c.department})
                    </div>
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <div style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)' }}>
                      {c.slot}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}> {t('admin.patientCheckin.arrived')} {c.arrivalTime}
                    </div>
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
                        backgroundColor:
                          c.status === 'Completed'
                            ? '#DCFCE7'
                            : c.status === 'In Consultation'
                            ? '#E0E7FF'
                            : c.status === 'Waiting Lounge'
                            ? '#CFFAFE'
                            : c.status === 'Checked In'
                            ? '#FEF3C7'
                            : '#FEE2E2',
                        color:
                          c.status === 'Completed'
                            ? '#15803D'
                            : c.status === 'In Consultation'
                            ? '#4338CA'
                            : c.status === 'Waiting Lounge'
                            ? '#0369A1'
                            : c.status === 'Checked In'
                            ? '#B77A32'
                            : '#B83245'
                      }}
                    >
                      {'●'} {translateTerm(c.status)}
                    </span>
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {c.status === 'Not Arrived' ? (
                        <button
                          type="button"
                          onClick={() => handleMarkArrived(c.id)}
                          style={{
                            padding: '5px 12px',
                            borderRadius: '6px',
                            border: 'none',
                            backgroundColor: 'var(--color-primary)',
                            color: '#FFFFFF',
                            fontSize: '0.75rem',
                            fontWeight: '700',
                            cursor: 'pointer'
                          }}
                        > {t('admin.appointmentManagement.markArrived')} </button>
                      ) : (
                        <span style={{ fontSize: '0.75rem', color: '#15803D', fontWeight: '700' }}> {c.status} </span>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
