import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import {
  Activity,
  Server,
  Database,
  CheckCircle,
  AlertTriangle,
  XCircle,
  Clock,
  RefreshCw,
  PlusCircle,
  ShieldAlert,
  ArrowUpRight,
  UserCheck,
  Check,
  X,
  FileText
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDate, formatTime } from '../../utils/formatters';
import { formatEnumLabel } from '../../utils/superAdminLabels';

export default function PlatformMonitoringView({ onToast }) {
  const { t } = useTranslation();
  const [telemetry, setTelemetry] = useState(null);
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [lastCheckTime, setLastCheckTime] = useState(new Date());

  // Incident Filtering
  const [incidentFilter, setIncidentFilter] = useState('ALL');

  // Open Incident Modal
  const [showOpenModal, setShowOpenModal] = useState(false);
  const [newIncident, setNewIncident] = useState({
    service: 'API Server (Rolling Window)',
    severity: 'MEDIUM',
    title: '',
    description: '',
    assignedTo: 'Platform Operations'
  });
  const [submittingIncident, setSubmittingIncident] = useState(false);

  // Manage Incident Modal (Scenario 5)
  const [selectedIncident, setSelectedIncident] = useState(null);
  const [showManageModal, setShowManageModal] = useState(false);
  const [manageStatus, setManageStatus] = useState('ACKNOWLEDGED');
  const [newNote, setNewNote] = useState('');
  const [resolutionDetails, setResolutionDetails] = useState('');
  const [updatingIncident, setUpdatingIncident] = useState(false);

  const fetchHealthAndIncidents = async () => {
    try {
      setLoading(true);
      const [healthRes, incidentsRes] = await Promise.all([
        api.get('/super-admin/monitoring'),
        api.get('/super-admin/incidents', { params: { status: incidentFilter !== 'ALL' ? incidentFilter : undefined } })
      ]);

      if (healthRes.data?.success) {
        setTelemetry(healthRes.data.data);
        setLastCheckTime(new Date());
      }
      if (incidentsRes.data?.success) {
        setIncidents(incidentsRes.data.data);
      }
    } catch (err) {
      console.error('[Platform Monitoring] Error:', err);
      if (onToast) onToast(t('superAdmin.platformMonitoring.failedToPollPlatformHealth'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHealthAndIncidents();
  }, [incidentFilter]);

  const handleOpenIncidentSubmit = async (e) => {
    e.preventDefault();
    if (!newIncident.title.trim() || !newIncident.description.trim()) {
      if (onToast) onToast(t('superAdmin.platformMonitoring.pleaseProvideAnIncidentTitle'));
      return;
    }

    setSubmittingIncident(true);
    try {
      const idempotencyKey = `inc-create-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const res = await api.post('/super-admin/incidents', newIncident, {
        headers: { 'Idempotency-Key': idempotencyKey }
      });
      if (res.data?.success) {
        if (onToast) onToast(`Incident ${res.data.data.incidentNumber} logged.`);
        setShowOpenModal(false);
        setNewIncident({
          service: 'API Server (Rolling Window)',
          severity: 'MEDIUM',
          title: '',
          description: '',
          assignedTo: 'Platform Operations'
        });
        fetchHealthAndIncidents();
      }
    } catch (err) {
      console.error('[Open Incident] Error:', err);
      if (onToast) onToast(err.response?.data?.error?.message || 'Failed to open incident.');
    } finally {
      setSubmittingIncident(false);
    }
  };

  const handleOpenManageIncident = (inc) => {
    setSelectedIncident(inc);
    setManageStatus(inc.status === 'OPEN' ? 'ACKNOWLEDGED' : inc.status);
    setNewNote('');
    setResolutionDetails(inc.resolutionDetails || '');
    setShowManageModal(true);
  };

  const handleUpdateIncidentSubmit = async (e) => {
    e.preventDefault();
    setUpdatingIncident(true);
    try {
      const payload = {
        status: manageStatus,
        note: newNote.trim() || undefined,
        resolutionDetails: manageStatus === 'RESOLVED' || manageStatus === 'CLOSED' ? resolutionDetails.trim() : undefined
      };

      const idempotencyKey = `inc-upd-${selectedIncident._id}-${manageStatus}-${Date.now()}`;
      const res = await api.patch(`/super-admin/incidents/${selectedIncident._id}`, payload, {
        headers: { 'Idempotency-Key': idempotencyKey }
      });
      if (res.data?.success) {
        if (onToast) onToast(`Incident ${selectedIncident.incidentNumber} updated to ${manageStatus}.`);
        setShowManageModal(false);
        fetchHealthAndIncidents();
      }
    } catch (err) {
      console.error('[Update Incident] Error:', err);
      if (onToast) onToast(err.response?.data?.error?.message || 'Failed to update incident.');
    } finally {
      setUpdatingIncident(false);
    }
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'OPERATIONAL':
        return { label: t('superAdmin.platformMonitoring.operational'), bg: '#DCFCE7', color: '#15803D', icon: CheckCircle };
      case 'DEGRADED':
        return { label: t('superAdmin.platformMonitoring.degraded'), bg: '#FEF3C7', color: '#B77A32', icon: AlertTriangle };
      case 'UNAVAILABLE':
        return { label: t('superAdmin.platformMonitoring.unavailable'), bg: '#FEE2E2', color: '#B83245', icon: XCircle };
      default:
        return { label: status, bg: '#F3F4F6', color: '#4B5563', icon: Activity };
    }
  };

  const getSeverityBadge = (sev) => {
    switch (sev) {
      case 'CRITICAL':
        return { bg: '#FEE2E2', color: '#B83245' };
      case 'HIGH':
        return { bg: '#FEF3C7', color: '#B77A32' };
      case 'MEDIUM':
        return { bg: '#EFF6FF', color: '#1E40AF' };
      case 'LOW':
        return { bg: '#F3F4F6', color: '#4B5563' };
      default:
        return { bg: '#F3F4F6', color: '#4B5563' };
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1
            style={{
              margin: '0 0 4px 0',
              fontFamily: 'var(--font-heading, "Manrope", sans-serif)',
              fontSize: '1.625rem',
              fontWeight: '800',
              color: 'var(--color-heading, #702B59)'
            }}
          > {t('superAdmin.platformMonitoring.platformHealthOperationsMonitoring')} </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted, #702B59)' }}> {t('superAdmin.platformMonitoring.componentStatusChecksSubtitle')} </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            type="button"
            onClick={() => setShowOpenModal(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: '8px',
              backgroundColor: 'var(--color-primary, #B83D83)',
              color: '#FFFFFF',
              border: 'none',
              fontSize: '0.8125rem',
              fontWeight: '700',
              cursor: 'pointer'
            }}
          >
            <PlusCircle size={14} />
            <span>{t('superAdmin.platformMonitoring.openIncident')}</span>
          </button>

          <button
            type="button"
            onClick={fetchHealthAndIncidents}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: '8px',
              border: '1px solid var(--border, #E8E3E5)',
              backgroundColor: '#FFFFFF',
              color: 'var(--color-heading, #702B59)',
              fontSize: '0.8125rem',
              fontWeight: '700',
              cursor: 'pointer'
            }}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            <span>{t('superAdmin.platformMonitoring.pollTelemetry')}</span>
          </button>
        </div>
      </div>

      {/* Top Telemetry KPI Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))',
          gap: '14px'
        }}
      >
        <div style={{ backgroundColor: '#FFFFFF', padding: '18px', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.platformMonitoring.systemStatus')}</div>
          <div
            style={{
              fontSize: '1.5rem',
              fontWeight: '800',
              color: telemetry?.metrics?.overallStatus === 'OPERATIONAL' ? '#15803D' : '#B77A32',
              marginTop: '4px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}
          >
            <span
              style={{
                width: '10px',
                height: '10px',
                borderRadius: '4px',
                backgroundColor: telemetry?.metrics?.overallStatus === 'OPERATIONAL' ? '#15803D' : '#B77A32'
              }}
            />
            {telemetry?.metrics?.overallStatus || '—'}
          </div>
          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted, #702B59)', marginTop: '4px' }}>
            {t('superAdmin.platformMonitoring.measuredLiveProbes')}
          </div>
        </div>

        <div style={{ backgroundColor: '#FFFFFF', padding: '18px', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.platformMonitoring.avgApiLatency')}</div>
          <div style={{ fontSize: '1.5rem', fontWeight: '800', color: 'var(--color-heading, #702B59)', marginTop: '4px' }}>
            {telemetry?.metrics?.averageResponseTimeMs ?? 0} {t('superAdmin.platformMonitoring.ms')}
          </div>
          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted, #702B59)', marginTop: '4px' }}>
            {t('superAdmin.platformMonitoring.databasePing')} {telemetry?.metrics?.dbLatencyMs ?? 0} {t('superAdmin.platformMonitoring.ms')}
          </div>
        </div>

        <div style={{ backgroundColor: '#FFFFFF', padding: '18px', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.platformMonitoring.errorRate')}</div>
          <div style={{ fontSize: '1.5rem', fontWeight: '800', color: telemetry?.metrics?.errorRatePercent > 2 ? '#B83245' : '#15803D', marginTop: '4px' }}>
            {telemetry?.metrics?.errorRatePercent ?? 0}%
          </div>
          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted, #702B59)', marginTop: '4px' }}>
            {telemetry?.metrics?.requestVolumeTotal ?? 0} {t('superAdmin.platformMonitoring.rollingWindowSamples')}
          </div>
        </div>

        <div style={{ backgroundColor: '#FFFFFF', padding: '18px', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.platformMonitoring.outboxBacklogLabel')}</div>
          <div style={{ fontSize: '1.5rem', fontWeight: '800', color: (telemetry?.metrics?.pendingOutboxCount || 0) > 0 ? '#B77A32' : '#15803D', marginTop: '4px' }}>
            {telemetry?.metrics?.pendingOutboxCount ?? 0}
          </div>
          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted, #702B59)', marginTop: '4px' }}>
            {t('superAdmin.platformMonitoring.oldestPendingPrefix')} {`${telemetry?.metrics?.oldestPendingAgeMinutes ?? 0}m`} {'•'} {t('superAdmin.platformMonitoring.staleBedsPrefix')} {telemetry?.metrics?.staleHospitalsCount ?? 0}
          </div>
        </div>

        <div style={{ backgroundColor: '#FFFFFF', padding: '18px', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)' }}>
          <div style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.platformMonitoring.activeSessions')}</div>
          <div style={{ fontSize: '1.5rem', fontWeight: '800', color: 'var(--color-heading, #702B59)', marginTop: '4px' }}>
            {telemetry?.metrics?.activeSessions ?? 0}
          </div>
          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted, #702B59)', marginTop: '4px' }}> {t('superAdmin.platformMonitoring.activeVerifiedJwtRefreshFamilies')} </div>
        </div>
      </div>

      {/* Platform Component Checks Table */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '8px',
          border: '1px solid var(--border, #E8E3E5)',
          padding: '24px',
          minWidth: 0,
          overflow: 'hidden'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid var(--border, #E8E3E5)', paddingBottom: '12px' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}> {t('superAdmin.platformMonitoring.componentChecksTitle')} </h2>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)' }}> {t('superAdmin.platformMonitoring.actualLiveEndpointProbesConducted')} {formatTime(lastCheckTime, { includeSeconds: true })}
            </div>
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.8125rem' }}>
            <thead>
              <tr style={{ backgroundColor: '#FAF6F7', borderBottom: '1px solid var(--border, #E8E3E5)' }}>
                <th style={{ padding: '12px 14px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.platformMonitoring.serviceName')}</th>
                <th style={{ padding: '12px 14px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.platformMonitoring.operationalState')}</th>
                <th style={{ padding: '12px 14px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.platformMonitoring.responseLatency')}</th>
                <th style={{ padding: '12px 14px', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{t('superAdmin.platformMonitoring.diagnosticStatus')}</th>
              </tr>
            </thead>
            <tbody>
              {(!telemetry?.services || telemetry.services.length === 0) ? (
                <tr>
                  <td colSpan={4} style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted, #702B59)' }}> {t('superAdmin.platformMonitoring.checkingComponentStatus')} </td>
                </tr>
              ) : (
                telemetry.services.map((svc, idx) => {
                  const badge = getStatusBadge(svc.status);
                  const Icon = badge.icon;
                  return (
                    <tr key={idx} style={{ borderBottom: '1px solid var(--border, #E8E3E5)' }}>
                      <td style={{ padding: '12px 14px', fontWeight: '700', color: 'var(--color-heading, #702B59)' }}>
                        {svc.name}
                      </td>
                      <td style={{ padding: '12px 14px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '3px 8px',
                            borderRadius: '6px',
                            backgroundColor: badge.bg,
                            color: badge.color,
                            fontSize: '0.75rem',
                            fontWeight: '800'
                          }}
                        >
                          <Icon size={12} />
                          <span>{badge.label}</span>
                        </span>
                      </td>
                      <td style={{ padding: '12px 14px', fontFamily: 'monospace', color: 'var(--text, #29252A)' }}>
                        {svc.responseTimeMs} {t('superAdmin.platformMonitoring.ms')} </td>
                      <td style={{ padding: '12px 14px', color: 'var(--text-muted, #702B59)' }}>
                        {svc.details}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Incident Management Section (Scenario 5) */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '8px',
          border: '1px solid var(--border, #E8E3E5)',
          padding: '24px',
          minWidth: 0,
          overflow: 'hidden'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid var(--border, #E8E3E5)', paddingBottom: '12px', flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}> {t('superAdmin.platformMonitoring.operationalIncidentManagement')}{incidents.length})
            </h2>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #702B59)' }}> {t('superAdmin.platformMonitoring.trackTriageAcknowledgeAndResolve')} </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.platformMonitoring.filter')}</span>
            <select
              value={incidentFilter}
              onChange={(e) => setIncidentFilter(e.target.value)}
              style={{
                height: '34px',
                padding: '0 10px',
                borderRadius: '6px',
                border: '1px solid var(--border, #E8E3E5)',
                fontSize: '0.75rem',
                backgroundColor: '#FFFFFF'
              }}
            >
              <option value="ALL">{t('superAdmin.platformMonitoring.allIncidents')}</option>
              <option value="OPEN">{t('superAdmin.platformMonitoring.open')}</option>
              <option value="INVESTIGATING">{t('superAdmin.platformMonitoring.investigating')}</option>
              <option value="ACKNOWLEDGED">{t('superAdmin.platformMonitoring.acknowledged')}</option>
              <option value="RESOLVED">{t('superAdmin.platformMonitoring.resolved')}</option>
              <option value="CLOSED">{t('superAdmin.platformMonitoring.closed')}</option>
            </select>
          </div>
        </div>

        {incidents.length === 0 ? (
          <div style={{ padding: '28px', textAlign: 'center', color: 'var(--text-muted, #702B59)', fontSize: '0.875rem' }}> {t('superAdmin.platformMonitoring.noOperationalIncidentsFound')} </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {incidents.map((inc) => {
              const sevBadge = getSeverityBadge(inc.severity);
              return (
                <div
                  key={inc._id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '16px',
                    borderRadius: '8px',
                    border: '1px solid var(--border, #E8E3E5)',
                    backgroundColor: inc.status === 'OPEN' ? '#FFFBEB' : '#FFFFFF',
                    flexWrap: 'wrap',
                    gap: '12px'
                  }}
                >
                  <div style={{ flex: '1 1 min(260px, 100%)', minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                      <span style={{ fontFamily: 'monospace', fontWeight: '800', fontSize: '0.8125rem', color: 'var(--color-heading, #702B59)' }}>
                        {inc.incidentNumber}
                      </span>
                      <span
                        style={{
                          padding: '2px 8px',
                          borderRadius: '4px',
                          fontSize: '0.7rem',
                          fontWeight: '800',
                          backgroundColor: sevBadge.bg,
                          color: sevBadge.color
                        }}
                      >
                        {formatEnumLabel(t, 'severity', inc.severity)}
                      </span>
                      <span
                        style={{
                          padding: '2px 8px',
                          borderRadius: '4px',
                          fontSize: '0.7rem',
                          fontWeight: '800',
                          backgroundColor: inc.status === 'RESOLVED' ? '#DCFCE7' : inc.status === 'OPEN' ? '#FEE2E2' : '#EFF6FF',
                          color: inc.status === 'RESOLVED' ? '#15803D' : inc.status === 'OPEN' ? '#B83245' : '#1E40AF'
                        }}
                      >
                        {formatEnumLabel(t, 'incidentStatus', inc.status)}
                      </span>
                    </div>

                    <div style={{ fontWeight: '700', fontSize: '0.9375rem', color: 'var(--color-heading, #702B59)' }}>
                      {inc.title}
                    </div>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text, #29252A)', marginTop: '4px' }}>
                      {inc.description}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted, #702B59)', marginTop: '4px' }}> {t('superAdmin.platformMonitoring.service')} {inc.service} {t('superAdmin.platformMonitoring.assigned')} {inc.assignedTo} {t('superAdmin.platformMonitoring.firstDetected')} {formatDate(inc.firstDetectedAt)} {formatTime(inc.firstDetectedAt)}
                    </div>
                  </div>

                  <div>
                    <button
                      type="button"
                      onClick={() => handleOpenManageIncident(inc)}
                      style={{
                        padding: '6px 14px',
                        borderRadius: '6px',
                        border: '1px solid var(--color-primary, #B83D83)',
                        backgroundColor: '#FFFFFF',
                        color: 'var(--color-primary, #B83D83)',
                        fontSize: '0.75rem',
                        fontWeight: '700',
                        cursor: 'pointer'
                      }}
                    > {t('superAdmin.platformMonitoring.manageIncident')} </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* =====================================================================
          MODAL 1: OPEN NEW INCIDENT MODAL
          ===================================================================== */}
      {showOpenModal && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
          <div style={{ backgroundColor: '#FFFFFF', borderRadius: '8px', maxWidth: '560px', width: '100%', padding: '28px', position: 'relative' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid var(--border, #E8E3E5)', paddingBottom: '12px' }}>
              <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}> {t('superAdmin.platformMonitoring.logOperationalIncident')} </h2>
              <button type="button" onClick={() => setShowOpenModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleOpenIncidentSubmit}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '700', color: 'var(--color-heading, #702B59)', marginBottom: '4px' }}> {t('superAdmin.platformMonitoring.affectedService')} </label>
                    <select
                      value={newIncident.service}
                      onChange={(e) => setNewIncident({ ...newIncident, service: e.target.value })}
                      style={{ width: '100%', height: '38px', padding: '0 10px', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', fontSize: '0.8125rem' }}
                    >
                      <option value="API Server (Rolling Window)">{t('superAdmin.platformMonitoring.apiServerComponent')}</option>
                      <option value="Outbox Queue & Worker">{t('superAdmin.platformMonitoring.outboxWorkerComponent')}</option>
                      <option value="Appointments & Booking Queries">{t('superAdmin.platformMonitoring.appointmentSlotService')}</option>
                      <option value="MongoDB Database">{t('superAdmin.platformMonitoring.databaseConnectionMongodb')}</option>
                      <option value="Hospital Bed Capacity Sync">{t('superAdmin.platformMonitoring.bedCapacitySyncComponent')}</option>
                      <option value="File Vault Storage">{t('superAdmin.platformMonitoring.vaultStorageComponent')}</option>
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '700', color: 'var(--color-heading, #702B59)', marginBottom: '4px' }}> {t('superAdmin.platformMonitoring.severity')} </label>
                    <select
                      value={newIncident.severity}
                      onChange={(e) => setNewIncident({ ...newIncident, severity: e.target.value })}
                      style={{ width: '100%', height: '38px', padding: '0 10px', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', fontSize: '0.8125rem' }}
                    >
                      <option value="LOW">{t('superAdmin.platformMonitoring.lowCosmeticLatency')}</option>
                      <option value="MEDIUM">{t('superAdmin.platformMonitoring.mediumDegradedPerformance')}</option>
                      <option value="HIGH">{t('superAdmin.platformMonitoring.highPartialServiceInterruption')}</option>
                      <option value="CRITICAL">{t('superAdmin.platformMonitoring.criticalServiceDown')}</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '700', color: 'var(--color-heading, #702B59)', marginBottom: '4px' }}> {t('superAdmin.platformMonitoring.incidentTitle')} </label>
                  <input
                    type="text"
                    value={newIncident.title}
                    onChange={(e) => setNewIncident({ ...newIncident, title: e.target.value })}
                    placeholder={t('superAdmin.platformMonitoring.eGTeleconsultationAudioStream')}
                    required
                    style={{ width: '100%', height: '38px', padding: '0 12px', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', fontSize: '0.8125rem' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '700', color: 'var(--color-heading, #702B59)', marginBottom: '4px' }}> {t('superAdmin.platformMonitoring.detailedOperationalDescription')} </label>
                  <textarea
                    rows={3}
                    value={newIncident.description}
                    onChange={(e) => setNewIncident({ ...newIncident, description: e.target.value })}
                    placeholder={t('superAdmin.platformMonitoring.provideDiagnosticSymptomsAffectedHospital')}
                    required
                    style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', fontSize: '0.8125rem', resize: 'vertical' }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
                <button type="button" onClick={() => setShowOpenModal(false)} style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', backgroundColor: '#FFFFFF', fontSize: '0.8125rem', fontWeight: '700' }}> {t('superAdmin.platformMonitoring.cancel')} </button>
                <button type="submit" disabled={submittingIncident} style={{ padding: '8px 18px', borderRadius: '8px', backgroundColor: 'var(--color-primary, #B83D83)', color: '#FFFFFF', border: 'none', fontSize: '0.8125rem', fontWeight: '800' }}>
                  {submittingIncident ? t('superAdmin.platformMonitoring.logging') : t('superAdmin.platformMonitoring.createPlatformIncident')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 2: MANAGE & RESOLVE INCIDENT MODAL (Scenario 5)
          ===================================================================== */}
      {showManageModal && selectedIncident && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
          <div style={{ backgroundColor: '#FFFFFF', borderRadius: '8px', maxWidth: '640px', width: '100%', maxHeight: '90vh', overflowY: 'auto', padding: '28px', position: 'relative' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px', borderBottom: '1px solid var(--border, #E8E3E5)', paddingBottom: '12px' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}> {t('superAdmin.platformMonitoring.manageIncident2')} {selectedIncident.incidentNumber}
                </h2>
                <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted, #702B59)', marginTop: '2px' }}>
                  {selectedIncident.title}
                </div>
              </div>
              <button type="button" onClick={() => setShowManageModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleUpdateIncidentSubmit}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {/* Incident History Notes */}
                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '800', color: 'var(--color-heading, #702B59)', marginBottom: '8px', textTransform: 'uppercase' }}> {t('superAdmin.platformMonitoring.incidentInternalTimeline')} </label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '160px', overflowY: 'auto', backgroundColor: '#FAF6F7', padding: '12px', borderRadius: '8px' }}>
                    {selectedIncident.internalNotes?.map((n, i) => (
                      <div key={i} style={{ fontSize: '0.8125rem', borderBottom: '1px solid rgba(0,0,0,0.05)', paddingBottom: '6px' }}>
                        <div style={{ color: 'var(--text, #29252A)' }}>{n.note}</div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-muted, #702B59)', marginTop: '2px' }}> {t('superAdmin.platformMonitoring.by')} {n.authorName} {'•'} {formatTime(n.timestamp)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Status Transition Selector */}
                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '700', color: 'var(--color-heading, #702B59)', marginBottom: '6px' }}> {t('superAdmin.platformMonitoring.lifecycleStatusTransition')} </label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px' }}>
                    {['ACKNOWLEDGED', 'INVESTIGATING', 'RESOLVED', 'CLOSED'].map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setManageStatus(st)}
                        style={{
                          padding: '10px 4px',
                          borderRadius: '8px',
                          border: manageStatus === st ? '2px solid var(--color-primary, #B83D83)' : '1px solid var(--border, #E8E3E5)',
                          backgroundColor: manageStatus === st ? 'var(--color-blush-pink, #F8DDE3)' : '#FFFFFF',
                          color: manageStatus === st ? 'var(--color-primary, #B83D83)' : 'var(--text, #29252A)',
                          fontSize: '0.75rem',
                          fontWeight: '800',
                          cursor: 'pointer'
                        }}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Add Internal Triage Note */}
                <div>
                  <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '700', color: 'var(--color-heading, #702B59)', marginBottom: '4px' }}> {t('superAdmin.platformMonitoring.addInternalNote')} </label>
                  <input
                    type="text"
                    value={newNote}
                    onChange={(e) => setNewNote(e.target.value)}
                    placeholder={t('superAdmin.platformMonitoring.eGSwitchedToSecondary')}
                    style={{ width: '100%', height: '38px', padding: '0 12px', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', fontSize: '0.8125rem' }}
                  />
                </div>

                {/* Resolution Details (if marking resolved or closed) */}
                {(manageStatus === 'RESOLVED' || manageStatus === 'CLOSED') && (
                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: '700', color: '#15803D', marginBottom: '4px' }}> {t('superAdmin.platformMonitoring.resolutionSummaryPostMortemActions')} </label>
                    <textarea
                      rows={2}
                      value={resolutionDetails}
                      onChange={(e) => setResolutionDetails(e.target.value)}
                      placeholder={t('superAdmin.platformMonitoring.explainHowTheIncidentWas')}
                      required
                      style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #86EFAC', fontSize: '0.8125rem' }}
                    />
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
                <button type="button" onClick={() => setShowManageModal(false)} style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', backgroundColor: '#FFFFFF', fontSize: '0.8125rem', fontWeight: '700' }}> {t('superAdmin.platformMonitoring.cancel')} </button>
                <button type="submit" disabled={updatingIncident} style={{ padding: '8px 18px', borderRadius: '8px', backgroundColor: 'var(--color-primary, #B83D83)', color: '#FFFFFF', border: 'none', fontSize: '0.8125rem', fontWeight: '800' }}>
                  {updatingIncident ? t('superAdmin.platformMonitoring.updating') : `Save ${manageStatus} Status`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
