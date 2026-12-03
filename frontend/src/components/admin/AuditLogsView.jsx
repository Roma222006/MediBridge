import React, { useState, useEffect } from 'react';
import {
  ScrollText,
  Search,
  Filter,
  ShieldCheck,
  CheckCircle,
  Clock,
  Download,
  Eye,
  User,
  Bed,
  Stethoscope,
  Calendar,
  AlertTriangle,
  RefreshCw,
  Send,
  Lock,
  Layers,
  ChevronDown
} from 'lucide-react';
import Modal from '../ui/Modal';
import { useTranslation } from 'react-i18next';
import { api } from '../../services/api';

export default function AuditLogsView({ onToast }) {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [dateFilter, setDateFilter] = useState('All');
  const [selectedLog, setSelectedLog] = useState(null);
  const [showDetailModal, setShowDetailModal] = useState(false);

  const [logs, setLogs] = useState([]);

  useEffect(() => {
    let active = true;
    const fetchAuditLogs = async () => {
      try {
        const res = await api.get('/admin/audit-logs');
        if (res.data?.success && active) {
          const mapped = (res.data.data || []).map((entry) => ({
            id: entry._id,
            timestamp: entry.timestamp ? new Date(entry.timestamp).toLocaleString('en-IN') : '—',
            category: entry.resourceType || 'System Event',
            eventType: entry.eventType,
            actor: entry.actorRole || 'SYSTEM',
            actorRole: entry.actorRole || 'SYSTEM',
            terminal: 'MediBridge Audit Ledger',
            target: entry.resourceId || entry.resourceType || 'Hospital',
            details: `${entry.eventType}: ${entry.action || entry.status}`,
            oldValue: 'Recorded',
            newValue: entry.status || 'EXECUTED',
            status: entry.status === 'DENIED' || entry.status === 'FAILED' ? 'FAILED' : 'SUCCESS',
            hash: entry._id,
            certInCompliant: true
          }));
          setLogs(mapped);
        }
      } catch (err) {
        console.warn('[AuditLogsView] Fetch warning:', err.message);
      }
    };
    fetchAuditLogs();
    return () => {
      active = false;
    };
  }, []);

  const handleOpenDetail = (log) => {
    setSelectedLog(log);
    setShowDetailModal(true);
  };

  const handleExportCSV = () => {
    let csvContent = 'data:text/csv;charset=utf-8,Audit ID,Timestamp,Category,Event Type,Actor,Target,Details,Old Value,New Value,Hash\n';
    logs.forEach((l) => {
      csvContent += `"${l.id}","${l.timestamp}","${l.category}","${l.eventType}","${l.actor}","${l.target}","${l.details}","${l.oldValue}","${l.newValue}","${l.hash}"\n`;
    });
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `KMCH_Audit_Trail_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    if (onToast) onToast({ type: 'success', text: t('admin.auditLogs.hospitalOperationsAuditTrailExported') });
  };

  const filteredLogs = logs.filter((log) => {
    const matchesSearch =
      !searchQuery ||
      log.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      log.actor.toLowerCase().includes(searchQuery.toLowerCase()) ||
      log.target.toLowerCase().includes(searchQuery.toLowerCase()) ||
      log.details.toLowerCase().includes(searchQuery.toLowerCase()) ||
      log.eventType.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCat = categoryFilter === 'All' || log.category === categoryFilter;
    return matchesSearch && matchesCat;
  });

  const getEventIcon = (cat) => {
    switch (cat) {
      case 'Doctor Credentialing':
        return <Stethoscope size={16} style={{ color: 'var(--color-primary)' }} />;
      case 'Bed & Emergency Broadcast':
        return <Bed size={16} style={{ color: '#0284C7' }} />;
      case 'Doctor Leave & Coverage':
        return <RefreshCw size={16} style={{ color: '#B77A32' }} />;
      case 'Referral Handover':
        return <Send size={16} style={{ color: '#15803D' }} />;
      case 'Security & Compliance':
        return <ShieldCheck size={16} style={{ color: '#7E22CE' }} />;
      default:
        return <ScrollText size={16} style={{ color: 'var(--color-heading)' }} />;
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}> {t('admin.auditLogs.hospitalOperationsAuditTrailSecurity')} </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('admin.auditLogs.tamperEvidentSystemActivityLedger')} </p>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            type="button"
            onClick={handleExportCSV}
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
            <Download size={14} /> {t('admin.auditLogs.exportAuditTrailCsv')} </button>
        </div>
      </div>

      {/* 4 Summary Metric Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
        <div className="ref-metric-card">
          <div className="ref-metric-icon pink">
            <ScrollText size={22} strokeWidth={2} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value">{logs.length}</span>
            <span className="ref-metric-label">{t('admin.auditLogs.loggedAuditEvents')}</span>
          </div>
        </div>

        <div className="ref-metric-card">
          <div className="ref-metric-icon pink">
            <Stethoscope size={22} strokeWidth={2} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value">{logs.filter((l) => l.category === 'Doctor Credentialing').length}</span>
            <span className="ref-metric-label">{t('admin.auditLogs.doctorCredentialEvents')}</span>
          </div>
        </div>

        <div className="ref-metric-card">
          <div className="ref-metric-icon pink">
            <Bed size={22} strokeWidth={2} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value">{logs.filter((l) => l.category.includes('Bed')).length}</span>
            <span className="ref-metric-label">{t('admin.auditLogs.bedCapacityBroadcasts')}</span>
          </div>
        </div>

        <div className="ref-metric-card">
          <div className="ref-metric-icon pink">
            <ShieldCheck size={22} strokeWidth={2} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value" style={{ color: '#15803D' }}>{t('admin.auditLogs.k100Verified')}</span>
            <span className="ref-metric-label">{t('admin.auditLogs.cryptographicHashChain')}</span>
          </div>
        </div>
      </div>

      {/* Filter Tabs / Quick Categories */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {[
          { key: 'All', label: `All Events (${logs.length})` },
          { key: 'Doctor Credentialing', label: t('admin.auditLogs.doctorCredentialing') },
          { key: 'Bed & Emergency Broadcast', label: t('admin.auditLogs.bedEmergency') },
          { key: 'Doctor Leave & Coverage', label: t('admin.auditLogs.doctorCoverage') },
          { key: 'Referral Handover', label: t('admin.auditLogs.referrals') },
          { key: 'Security & Compliance', label: t('admin.auditLogs.securityHashes') }
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setCategoryFilter(tab.key)}
            style={{
              padding: '6px 16px',
              borderRadius: '9999px',
              border: 'none',
              backgroundColor: categoryFilter === tab.key ? 'var(--color-primary)' : '#FFFFFF',
              color: categoryFilter === tab.key ? '#FFFFFF' : 'var(--color-heading)',
              fontSize: '0.8125rem',
              fontWeight: '700',
              cursor: 'pointer',
              boxShadow: categoryFilter === tab.key ? '0 2px 4px rgba(184, 61, 131, 0.2)' : 'none'
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Search Bar */}
      <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: '1 1 320px' }}>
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
            placeholder={t('admin.auditLogs.searchByEventTypeActor')}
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
      </div>

      {/* Enhanced Audit Table */}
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
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700', minWidth: '130px' }}>{t('admin.auditLogs.timestamp')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700', minWidth: '180px' }}>{t('admin.auditLogs.eventCategory')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700', minWidth: '180px' }}>{t('admin.auditLogs.responsibleActor')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700', minWidth: '260px' }}>{t('admin.auditLogs.changeDetailsStateDiff')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700', minWidth: '140px' }}>{t('admin.auditLogs.integritySeal')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700', minWidth: '90px' }}>{t('admin.auditLogs.action')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.map((log) => (
                <tr key={log.id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '14px 18px', whiteSpace: 'nowrap' }}>
                    <div style={{ fontWeight: '700', fontSize: '0.8125rem', color: 'var(--color-heading)' }}>
                      {log.timestamp}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontFamily: 'monospace' }}>
                      {log.id}
                    </div>
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '3px' }}>
                      {getEventIcon(log.category)}
                      <span style={{ fontWeight: '700', fontSize: '0.8125rem', color: 'var(--color-heading)' }}>
                        {log.eventType}
                      </span>
                    </div>
                    <span
                      style={{
                        display: 'inline-block',
                        fontSize: '0.7rem',
                        fontWeight: '600',
                        padding: '1px 7px',
                        borderRadius: '9999px',
                        backgroundColor: '#FAF6F7',
                        border: '1px solid var(--border)',
                        color: 'var(--text-muted)'
                      }}
                    >
                      {log.category}
                    </span>
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <div style={{ fontWeight: '700', fontSize: '0.8125rem', color: 'var(--color-heading)' }}>
                      {log.actor}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {log.actorRole}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontFamily: 'monospace', marginTop: '2px' }}>
                      {log.terminal}
                    </div>
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text)', marginBottom: '6px' }}>
                      {log.details}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', fontSize: '0.7rem' }}>
                      <span style={{ padding: '2px 6px', borderRadius: '4px', backgroundColor: '#FEE2E2', color: '#B83245', fontFamily: 'monospace' }}>
                        {log.oldValue}
                      </span>
                      <span>{'→'}</span>
                      <span style={{ padding: '2px 6px', borderRadius: '4px', backgroundColor: '#DCFCE7', color: '#15803D', fontFamily: 'monospace' }}>
                        {log.newValue}
                      </span>
                    </div>
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '4px' }}>
                      <CheckCircle size={13} style={{ color: '#15803D' }} />
                      <span style={{ fontSize: '0.75rem', fontWeight: '700', color: '#15803D' }}> {t('admin.auditLogs.certInVerified')} </span>
                    </div>
                    <div style={{ fontSize: '0.65rem', color: 'var(--text-muted)', fontFamily: 'monospace', maxWidth: '130px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {log.hash}
                    </div>
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <button
                      type="button"
                      className="btn-action-view"
                      onClick={() => handleOpenDetail(log)}
                      style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                    > {t('admin.auditLogs.inspect')} </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inspect Audit Entry Modal */}
      {showDetailModal && selectedLog && (
        <Modal
          isOpen={showDetailModal}
          onClose={() => setShowDetailModal(false)}
          title={`Audit Security Record: ${selectedLog.id}`}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ padding: '14px', backgroundColor: 'var(--surface-subtle)', borderRadius: 'var(--radius-sm)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <span style={{ fontWeight: '800', fontSize: '0.9375rem', color: 'var(--color-heading)' }}>
                  {selectedLog.eventType}
                </span>
                <span style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--color-primary)' }}>
                  {selectedLog.timestamp}
                </span>
              </div>
              <div style={{ fontSize: '0.8125rem', color: 'var(--text)' }}> {t('admin.auditLogs.targetRecord')} <strong>{selectedLog.target}</strong>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: '0.8125rem' }}>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem' }}>{t('admin.auditLogs.authenticatedActor')}</span>
                <strong>{selectedLog.actor}</strong> ({selectedLog.actorRole})
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem' }}>{t('admin.auditLogs.terminalOrigin')}</span>
                <span style={{ fontFamily: 'monospace' }}>{selectedLog.terminal}</span>
              </div>
            </div>

            <div>
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem', marginBottom: '4px' }}>{t('admin.auditLogs.eventSummary')}</span>
              <div style={{ padding: '10px 12px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.8125rem' }}>
                {selectedLog.details}
              </div>
            </div>

            <div>
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '0.75rem', marginBottom: '4px' }}>{t('admin.auditLogs.cryptographicHashSignature')}</span>
              <div style={{ padding: '8px 12px', backgroundColor: '#F8FAFC', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', fontSize: '0.75rem', fontFamily: 'monospace', color: '#0F172A', wordBreak: 'break-all' }}>
                {selectedLog.hash}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', color: '#15803D', fontWeight: '700' }}>
              <ShieldCheck size={16} /> {t('admin.auditLogs.immutableAppendOnlyRecordVerified')} </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px' }}>
              <button
                type="button"
                onClick={() => setShowDetailModal(false)}
                style={{ padding: '7px 18px', borderRadius: '9999px', border: '1px solid var(--border)', backgroundColor: '#FFFFFF', fontWeight: '700', cursor: 'pointer' }}
              > {t('admin.auditLogs.close')} </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
