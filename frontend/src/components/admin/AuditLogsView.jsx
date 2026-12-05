import React, { useState, useEffect, useCallback } from 'react';
import { ScrollText, Search, ShieldCheck, Download, Eye, Bed, Stethoscope, RefreshCw, Send, CheckCircle, AlertTriangle } from 'lucide-react';
import Modal from '../ui/Modal';
import { useTranslation } from 'react-i18next';
import { api } from '../../services/api';

function mapAuditCategory(eventType, resourceType) {
  if (eventType?.includes('EMPLOYMENT') || eventType?.includes('DOCTOR_CREATED')) return 'Doctor Employment';
  if (eventType?.includes('BED_') || resourceType === 'BedReport') return 'Bed Reports';
  if (eventType?.includes('LEAVE') || eventType?.includes('COVER')) return 'Leave & Cover';
  if (resourceType === 'Referral') return 'Referrals';
  return 'Operations';
}

function summarizeStateDiff(beforeState, afterState, fallbackStatus) {
  if (beforeState && afterState) {
    const keys = Object.keys(afterState).slice(0, 2);
    if (keys.length > 0) {
      return keys.map((k) => `${k}: ${String(beforeState[k] ?? '—')} -> ${String(afterState[k] ?? '—')}`).join(', ');
    }
  }
  if (afterState) {
    const keys = Object.keys(afterState).slice(0, 2);
    if (keys.length > 0) {
      return keys.map((k) => `${k}: ${String(afterState[k])}`).join(', ');
    }
  }
  return fallbackStatus || 'ALLOWED';
}

export default function AuditLogsView({ onToast }) {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [selectedLog, setSelectedLog] = useState(null);
  const [showDetailModal, setShowDetailModal] = useState(false);

  const [logs, setLogs] = useState([]);
  const [summary, setSummary] = useState({ total: 0, employmentConfirmations: 0, bedReports: 0 });
  const [chainCheck, setChainCheck] = useState({ status: 'UNCHECKED', checkedAtDisplay: null, checkedCount: 0 });

  const fetchAuditLogs = useCallback(async () => {
    try {
      const res = await api.get('/admin/audit-logs');
      if (res.data?.success) {
        const mapped = (res.data.data || []).map((entry) => ({
          id: entry._id,
          timestamp: entry.timestampDisplay || '',
          category: mapAuditCategory(entry.eventType, entry.resourceType),
          eventType: entry.eventType,
          actor: entry.actorLabel || entry.actorRole || 'System',
          action: entry.action,
          target: entry.resourceId || entry.resourceType || 'Hospital',
          diffSummary: summarizeStateDiff(entry.beforeState, entry.afterState, entry.status),
          beforeState: entry.beforeState,
          afterState: entry.afterState,
          status: entry.status === 'DENIED' || entry.status === 'FAILED' ? 'DENIED' : 'ALLOWED',
          hash: entry.hash || '',
          prevHash: entry.prevHash || ''
        }));
        setLogs(mapped);
        if (res.data.summary) setSummary(res.data.summary);
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || t('admin.auditLogs.loadFailed')
        });
      }
    }
  }, [onToast, t]);

  useEffect(() => {
    fetchAuditLogs();
  }, [fetchAuditLogs]);

  const handleVerifyChain = async () => {
    try {
      const res = await api.get('/admin/audit-logs/verify');
      if (res.data?.success) {
        const d = res.data.data;
        setChainCheck({
          status: d.valid ? 'VALID' : 'BROKEN',
          checkedAtDisplay: d.checkedAtDisplay,
          checkedCount: d.checkedCount,
          brokenAtId: d.brokenAtId
        });
        if (onToast) {
          onToast({
            type: d.valid ? 'success' : 'error',
            text: d.valid ? t('admin.auditLogs.chainVerifyPassedToast') : t('admin.auditLogs.chainVerifyFailedToast')
          });
        }
      }
    } catch (err) {
      if (onToast) {
        onToast({ type: 'error', text: err.response?.data?.error?.message || t('admin.auditLogs.verifyFailed') });
      }
    }
  };

  const handleExportCSV = async () => {
    await api.post('/admin/audit-logs/export', { rowCount: logs.length }).catch(() => {});
    let csvContent = 'data:text/csv;charset=utf-8,Audit ID,Timestamp,Category,Event Type,Actor,Target,Change,Status,SHA256 Hash\n';
    logs.forEach((l) => {
      csvContent += `"${l.id}","${l.timestamp}","${l.category}","${l.eventType}","${l.actor}","${l.target}","${l.diffSummary}","${l.status}","${l.hash}"\n`;
    });
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `medibridge_audit_trail_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    await fetchAuditLogs();
    if (onToast) onToast({ type: 'success', text: t('admin.auditLogs.hospitalOperationsAuditTrailExported') });
  };

  const filteredLogs = logs.filter((log) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      !searchQuery ||
      log.id.toLowerCase().includes(q) ||
      log.actor.toLowerCase().includes(q) ||
      log.target.toLowerCase().includes(q) ||
      log.diffSummary.toLowerCase().includes(q) ||
      log.eventType.toLowerCase().includes(q);
    const matchesCat = categoryFilter === 'All' || log.category === categoryFilter;
    return matchesSearch && matchesCat;
  });

  const getEventIcon = (cat) => {
    switch (cat) {
      case 'Doctor Employment':
        return <Stethoscope size={16} style={{ color: 'var(--color-primary)' }} />;
      case 'Bed Reports':
        return <Bed size={16} style={{ color: '#0284C7' }} />;
      case 'Leave & Cover':
        return <RefreshCw size={16} style={{ color: '#B77A32' }} />;
      case 'Referrals':
        return <Send size={16} style={{ color: '#15803D' }} />;
      default:
        return <ScrollText size={16} style={{ color: 'var(--color-heading)' }} />;
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}>
            {t('admin.auditLogs.hospitalOperationsAuditTrailSecurity')}
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>
            {t('admin.auditLogs.tamperEvidentSystemActivityLedger')}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleVerifyChain}
            style={{
              padding: '8px 18px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: 'var(--color-primary)',
              color: '#FFFFFF',
              fontSize: '0.8125rem',
              fontWeight: '700',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
          >
            <ShieldCheck size={14} /> {t('admin.auditLogs.verifyHashChainBtn')}
          </button>
          <button
            type="button"
            onClick={handleExportCSV}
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
            <Download size={14} /> {t('admin.auditLogs.exportAuditTrailCsv')}
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
        <div className="ref-metric-card">
          <div className="ref-metric-icon pink">
            <ScrollText size={22} strokeWidth={2} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value">{summary.total || logs.length}</span>
            <span className="ref-metric-label">{t('admin.auditLogs.loggedAuditEvents')}</span>
          </div>
        </div>

        <div className="ref-metric-card">
          <div className="ref-metric-icon pink">
            <Stethoscope size={22} strokeWidth={2} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value">{summary.employmentConfirmations ?? 0}</span>
            <span className="ref-metric-label">{t('admin.auditLogs.employmentConfirmationsTile')}</span>
          </div>
        </div>

        <div className="ref-metric-card">
          <div className="ref-metric-icon pink">
            <Bed size={22} strokeWidth={2} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value">{summary.bedReports ?? 0}</span>
            <span className="ref-metric-label">{t('admin.auditLogs.bedReportsTile')}</span>
          </div>
        </div>

        <div className="ref-metric-card">
          <div className="ref-metric-icon pink">
            {chainCheck.status === 'VALID' ? (
              <CheckCircle size={22} strokeWidth={2} />
            ) : chainCheck.status === 'BROKEN' ? (
              <AlertTriangle size={22} strokeWidth={2} />
            ) : (
              <ShieldCheck size={22} strokeWidth={2} />
            )}
          </div>
          <div className="ref-metric-info">
            <span
              className="ref-metric-value"
              style={{
                fontSize: '0.95rem',
                color: chainCheck.status === 'VALID' ? '#15803D' : chainCheck.status === 'BROKEN' ? '#B83245' : 'var(--text-muted)'
              }}
            >
              {chainCheck.status === 'VALID'
                ? `${t('admin.auditLogs.chainPassedAt')} ${chainCheck.checkedAtDisplay}`
                : chainCheck.status === 'BROKEN'
                  ? t('admin.auditLogs.chainMismatch')
                  : t('admin.auditLogs.notChecked')}
            </span>
            <span className="ref-metric-label">{t('admin.auditLogs.cryptographicHashChain')}</span>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {[
          { key: 'All', label: `${t('admin.auditLogs.allEvents')} (${logs.length})` },
          { key: 'Doctor Employment', label: t('admin.auditLogs.employmentConfirmationsTile') },
          { key: 'Bed Reports', label: t('admin.auditLogs.bedReportsTile') },
          { key: 'Leave & Cover', label: t('admin.auditLogs.doctorCoverage') },
          { key: 'Referrals', label: t('admin.auditLogs.referrals') }
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setCategoryFilter(tab.key)}
            style={{
              padding: '7px 14px',
              borderRadius: '6px',
              border: categoryFilter === tab.key ? 'none' : '1px solid var(--border)',
              backgroundColor: categoryFilter === tab.key ? 'var(--color-primary)' : '#FFFFFF',
              color: categoryFilter === tab.key ? '#FFFFFF' : 'var(--color-heading)',
              fontSize: '0.8rem',
              fontWeight: '700',
              cursor: 'pointer'
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div style={{ position: 'relative' }}>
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
          placeholder={t('admin.auditLogs.searchAuditEventsPlaceholder')}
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
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>
                  {t('admin.auditLogs.colTimeEvent')}
                </th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>
                  {t('admin.auditLogs.colActor')}
                </th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>
                  {t('admin.auditLogs.colStateChange')}
                </th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>
                  {t('admin.auditLogs.colHash')}
                </th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>
                  {t('admin.auditLogs.colInspect')}
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.map((l) => (
                <tr key={l.id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '12px 18px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: '700', fontSize: '0.8125rem', color: 'var(--color-heading)' }}>
                      {getEventIcon(l.category)}
                      <span>{l.eventType}</span>
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      {l.timestamp}
                    </div>
                  </td>
                  <td style={{ padding: '12px 18px', fontSize: '0.8125rem', fontWeight: '600', color: 'var(--color-heading)' }}>
                    {l.actor}
                  </td>
                  <td style={{ padding: '12px 18px', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    {l.diffSummary}
                  </td>
                  <td style={{ padding: '12px 18px', fontFamily: 'monospace', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    {l.hash ? `${l.hash.slice(0, 12)}...` : '—'}
                  </td>
                  <td style={{ padding: '12px 18px' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedLog(l);
                        setShowDetailModal(true);
                      }}
                      style={{
                        padding: '5px 10px',
                        borderRadius: '6px',
                        border: '1px solid var(--border)',
                        backgroundColor: '#FFFFFF',
                        fontSize: '0.75rem',
                        fontWeight: '600',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        cursor: 'pointer'
                      }}
                    >
                      <Eye size={13} /> {t('admin.auditLogs.viewDetailBtn')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showDetailModal && selectedLog && (
        <Modal
          isOpen={showDetailModal}
          onClose={() => setShowDetailModal(false)}
          title={selectedLog.eventType}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.8125rem' }}>
            <div><strong>{`${t('admin.auditLogs.colTimeEvent')}:`}</strong> {selectedLog.timestamp}</div>
            <div><strong>{`${t('admin.auditLogs.colActor')}:`}</strong> {selectedLog.actor}</div>
            <div><strong>{`${t('admin.auditLogs.colStateChange')}:`}</strong> {selectedLog.diffSummary}</div>
            <div>
              <strong>{'SHA-256:'}</strong>
              <div style={{ fontFamily: 'monospace', wordBreak: 'break-all', fontSize: '0.75rem', padding: '6px', backgroundColor: '#FAF6F7', borderRadius: '6px', marginTop: '4px' }}>
                {selectedLog.hash || '—'}
              </div>
            </div>
            <div>
              <strong>{'Previous Hash:'}</strong>
              <div style={{ fontFamily: 'monospace', wordBreak: 'break-all', fontSize: '0.75rem', padding: '6px', backgroundColor: '#FAF6F7', borderRadius: '6px', marginTop: '4px' }}>
                {selectedLog.prevHash || '—'}
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
