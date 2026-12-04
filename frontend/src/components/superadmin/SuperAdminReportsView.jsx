import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import {
  Download,
  Building2,
  Users,
  Stethoscope,
  Calendar,
  Send
} from 'lucide-react';
import { useTranslation } from 'react-i18next';

export default function SuperAdminReportsView({ onToast }) {
  const { t } = useTranslation();
  const [reportData, setReportData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [dateRange, setDateRange] = useState('30d');
  const [exporting, setExporting] = useState(false);

  const fetchReports = async () => {
    try {
      setLoading(true);
      const res = await api.get('/super-admin/reports', { params: { period: dateRange } });
      if (res.data?.success) {
        setReportData(res.data.data);
      }
    } catch (err) {
      console.error('[Reports] Error loading reports:', err);
      if (onToast) onToast(t('superAdmin.superAdminReports.failedToGeneratePlatformReport'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReports();
  }, [dateRange]);

  const handleExportCsv = async () => {
    if (!reportData || exporting) return;
    try {
      setExporting(true);
      const res = await api.get('/super-admin/reports/export', {
        params: { period: dateRange },
        responseType: 'blob'
      });
      const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `medibridge_platform_report_${dateRange}.csv`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      if (onToast) onToast(t('superAdmin.superAdminReports.platformReportExportedSuccessfullyAs'));
    } catch (err) {
      console.error('[Reports Export] Error:', err);
      if (onToast) onToast(t('superAdmin.superAdminReports.failedToGeneratePlatformReport'));
    } finally {
      setExporting(false);
    }
  };

  const hAll = reportData?.hospitals?.allTime || {};
  const hPer = reportData?.hospitals?.inPeriod || {};
  const uAll = reportData?.users?.allTime || {};
  const uPer = reportData?.users?.inPeriod || {};
  const pAll = reportData?.practitioners?.allTime || {};
  const pPer = reportData?.practitioners?.inPeriod || {};
  const aAll = reportData?.appointments?.allTime || {};
  const aPer = reportData?.appointments?.inPeriod || {};
  const rAll = reportData?.referrals?.allTime || {};
  const rPer = reportData?.referrals?.inPeriod || {};
  const cancelFormula = reportData?.appointments?.cancellationRateDefinition || 'cancelled / (completed + cancelled)';

  const renderDualCell = (label, allVal, periodVal, accent = 'var(--color-heading, #702B59)', bg = '#FAF6F7') => (
    <div style={{ padding: '12px', backgroundColor: bg, borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)' }}>
      <div style={{ fontSize: '0.72rem', fontWeight: '700', color: 'var(--text-muted, #702B59)', marginBottom: '6px' }}>{label}</div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px' }}>
        <div>
          <span style={{ fontSize: '0.68rem', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.superAdminReports.allTimeLabel')}</span>
          <div style={{ fontSize: '1.25rem', fontWeight: '800', color: accent }}>{allVal}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <span style={{ fontSize: '0.68rem', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.superAdminReports.inPeriodLabel')}</span>
          <div style={{ fontSize: '1.25rem', fontWeight: '800', color: 'var(--color-primary, #B83D83)' }}>{periodVal}</div>
        </div>
      </div>
    </div>
  );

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
          >
            {t('superAdmin.superAdminReports.platformReportsAnalytics')}
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted, #702B59)' }}>
            {t('superAdmin.superAdminReports.comprehensiveInstitutionalOnboardingTrendsAppointment')}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--text-muted, #702B59)' }}>
              {t('superAdmin.superAdminReports.period')}
            </span>
            <select
              data-testid="reports-period-select"
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value)}
              style={{
                height: '36px',
                padding: '0 10px',
                borderRadius: '8px',
                border: '1px solid var(--border, #E8E3E5)',
                fontSize: '0.8125rem',
                backgroundColor: '#FFFFFF',
                color: 'var(--color-heading, #702B59)',
                fontWeight: '700'
              }}
            >
              <option value="7d">{t('superAdmin.superAdminReports.last7Days')}</option>
              <option value="30d">{t('superAdmin.superAdminReports.last30Days')}</option>
              <option value="90d">{t('superAdmin.superAdminReports.last90Days')}</option>
              <option value="all">{t('superAdmin.superAdminReports.allTimeOption')}</option>
            </select>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!reportData || exporting}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: '6px',
              backgroundColor: 'var(--color-primary, #B83D83)',
              color: '#FFFFFF',
              border: 'none',
              fontSize: '0.8125rem',
              fontWeight: '700',
              cursor: reportData && !exporting ? 'pointer' : 'not-allowed'
            }}
          >
            <Download size={14} />
            <span>{t('superAdmin.superAdminReports.exportCsv')}</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div style={{ backgroundColor: '#FFFFFF', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', padding: '60px', textAlign: 'center', color: 'var(--text-muted, #702B59)' }}>
          {t('superAdmin.superAdminReports.generatingRealAggregatedAnalytics')}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: '20px' }}>
            {/* Hospital Onboarding */}
            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', padding: '24px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', borderBottom: '1px solid var(--border, #E8E3E5)', paddingBottom: '12px' }}>
                <Building2 size={20} style={{ color: 'var(--color-primary, #B83D83)' }} />
                <h2 style={{ margin: 0, fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>
                  {t('superAdmin.superAdminReports.hospitalOnboarding')}
                </h2>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px', marginBottom: '14px' }}>
                {renderDualCell(t('superAdmin.superAdminReports.submittedLabel'), hAll.total ?? 0, hPer.submitted ?? 0)}
                {renderDualCell(t('superAdmin.superAdminReports.empanelled'), hAll.approved ?? 0, hPer.approved ?? 0, '#15803D', '#F0FDF4')}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', fontSize: '0.8125rem', color: 'var(--text, #29252A)' }}>
                <span>
                  {t('superAdmin.superAdminReports.pendingReview')}: <strong>{hAll.pending ?? 0}</strong> {'•'}{' '}
                  {t('superAdmin.superAdminReports.suspended')}: <strong>{hAll.suspended ?? 0}</strong>
                </span>
                <span>
                  <strong>{t('superAdmin.superAdminReports.facilityDistribution')}</strong>{' '}
                  {(hAll.distribution || []).map((d, i) => (
                    <span key={i} style={{ marginRight: '8px' }}>
                      {String(d._id || 'general').replace(/_/g, ' ')}: <strong>{d.count}</strong>
                    </span>
                  ))}
                </span>
              </div>
            </div>

            {/* Platform Users */}
            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', padding: '24px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', borderBottom: '1px solid var(--border, #E8E3E5)', paddingBottom: '12px' }}>
                <Users size={20} style={{ color: 'var(--color-primary, #B83D83)' }} />
                <h2 style={{ margin: 0, fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>
                  {t('superAdmin.superAdminReports.platformDemographicsAdoption')}
                </h2>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px', marginBottom: '14px' }}>
                {renderDualCell(t('superAdmin.superAdminReports.totalUsers'), uAll.total ?? 0, uPer.total ?? 0)}
                {renderDualCell(t('superAdmin.superAdminReports.patients'), uAll.patients ?? 0, uPer.patients ?? 0)}
                {renderDualCell(t('superAdmin.superAdminReports.doctors'), uAll.doctors ?? 0, uPer.doctors ?? 0)}
              </div>

              <div style={{ fontSize: '0.8125rem', color: 'var(--text, #29252A)' }}>
                {t('superAdmin.superAdminReports.admins')}: <strong>{uAll.hospitalAdmins ?? 0}</strong> {'•'}{' '}
                {t('superAdmin.superAdminReports.accountHealth')} <strong style={{ color: '#15803D' }}>{uAll.active ?? 0} {t('superAdmin.superAdminReports.active')}</strong> {'•'}{' '}
                <strong style={{ color: '#B83245' }}>{uAll.suspended ?? 0} {t('superAdmin.superAdminReports.suspended')}</strong>
              </div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: '20px' }}>
            {/* Past Consultations & Breakdown */}
            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', padding: '24px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', borderBottom: '1px solid var(--border, #E8E3E5)', paddingBottom: '12px' }}>
                <Calendar size={20} style={{ color: 'var(--color-primary, #B83D83)' }} />
                <h2 style={{ margin: 0, fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>
                  {t('superAdmin.superAdminReports.opdTeleconsultationOperations')}
                </h2>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px', marginBottom: '14px' }}>
                {renderDualCell(t('superAdmin.superAdminReports.consultations'), aAll.pastTotal ?? 0, aPer.pastTotal ?? 0)}
                {renderDualCell(t('superAdmin.superAdminReports.completedLabel'), aAll.completed ?? 0, aPer.completed ?? 0, '#15803D', '#F0FDF4')}
                {renderDualCell(t('superAdmin.superAdminReports.cancelledLabel'), aAll.cancelled ?? 0, aPer.cancelled ?? 0, '#B83245', '#FEF2F2')}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px', marginBottom: '12px' }}>
                {renderDualCell(t('superAdmin.superAdminReports.inPersonLabel'), aAll.inPerson ?? 0, aPer.inPerson ?? 0)}
                {renderDualCell(t('superAdmin.superAdminReports.teleconsultLabel'), aAll.teleconsult ?? 0, aPer.teleconsult ?? 0)}
              </div>

              <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted, #702B59)' }}>
                {t('superAdmin.superAdminReports.cancellationRate')}{' '}
                <strong data-testid="reports-cancel-rate-all">{aAll.cancellationRatePercent ?? 0}{'%'}</strong>{' '}
                {'('}{t('superAdmin.superAdminReports.allTimeLabel')}{')'}{' / '}
                <strong data-testid="reports-cancel-rate-period">{aPer.cancellationRatePercent ?? 0}{'%'}</strong>{' '}
                {'('}{t('superAdmin.superAdminReports.inPeriodLabel')}{')'}
                <div style={{ fontSize: '0.72rem', marginTop: '4px' }}>
                  {t('superAdmin.superAdminReports.cancellationFormulaLabel')}{': '}<code>{cancelFormula}</code> {'•'}{' '}
                  {t('superAdmin.superAdminReports.confirmed')}{': '}<strong>{aAll.upcomingConfirmed ?? 0}</strong>
                </div>
              </div>
            </div>

            {/* Referrals */}
            <div style={{ backgroundColor: '#FFFFFF', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', padding: '24px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', borderBottom: '1px solid var(--border, #E8E3E5)', paddingBottom: '12px' }}>
                <Send size={20} style={{ color: 'var(--color-primary, #B83D83)' }} />
                <h2 style={{ margin: 0, fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>
                  {t('superAdmin.superAdminReports.interHospitalTertiaryReferrals')}
                </h2>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '12px', marginBottom: '14px' }}>
                {renderDualCell(t('superAdmin.superAdminReports.totalDispatched'), rAll.dispatched ?? 0, rPer.dispatched ?? 0)}
                {renderDualCell(t('superAdmin.superAdminReports.acceptedOrLaterLabel'), rAll.acceptedOrLater ?? 0, rPer.acceptedOrLater ?? 0, '#15803D', '#F0FDF4')}
                {renderDualCell(t('superAdmin.superAdminReports.completedReferralsLabel'), rAll.completed ?? 0, rPer.completed ?? 0, '#1E40AF', '#EFF6FF')}
              </div>

              <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted, #702B59)' }}>
                {t('superAdmin.superAdminReports.openReferralsLabel')}: <strong>{rAll.open ?? 0}</strong>
              </div>
            </div>
          </div>

          {/* Practitioner Verification Stages */}
          <div style={{ backgroundColor: '#FFFFFF', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)', padding: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px', borderBottom: '1px solid var(--border, #E8E3E5)', paddingBottom: '10px' }}>
              <Stethoscope size={20} style={{ color: 'var(--color-primary, #B83D83)' }} />
              <h2 style={{ margin: 0, fontSize: '1.125rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>
                {t('superAdmin.superAdminReports.practitionerStagesTitle')}
              </h2>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
              <div style={{ padding: '12px', backgroundColor: '#FAF6F7', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)' }}>
                <div style={{ fontSize: '0.72rem', fontWeight: '700', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.superAdminReports.totalPractitionersLabel')}</div>
                <div style={{ fontSize: '1.375rem', fontWeight: '800', color: 'var(--color-heading, #702B59)' }}>{pAll.total ?? 0}</div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted, #702B59)' }}>{t('superAdmin.superAdminReports.inPeriodLabel')}: {pPer.newPractitioners ?? 0}</div>
              </div>
              <div style={{ padding: '12px', backgroundColor: '#F0FDF4', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)' }}>
                <div style={{ fontSize: '0.72rem', fontWeight: '700', color: '#15803D' }}>{t('superAdmin.superAdminReports.regCheckedStageLabel')}</div>
                <div style={{ fontSize: '1.375rem', fontWeight: '800', color: '#15803D' }}>{pAll.registrationChecked ?? 0}</div>
                <div style={{ fontSize: '0.72rem', color: '#15803D' }}>{t('superAdmin.superAdminReports.inPeriodLabel')}: {pPer.registrationChecked ?? 0}</div>
              </div>
              <div style={{ padding: '12px', backgroundColor: '#EFF6FF', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)' }}>
                <div style={{ fontSize: '0.72rem', fontWeight: '700', color: '#1E40AF' }}>{t('superAdmin.superAdminReports.awaitingRegCheckStageLabel')}</div>
                <div style={{ fontSize: '1.375rem', fontWeight: '800', color: '#1E40AF' }}>{pAll.awaitingRegistrationCheck ?? 0}</div>
              </div>
              <div style={{ padding: '12px', backgroundColor: '#FFFBEB', borderRadius: '8px', border: '1px solid var(--border, #E8E3E5)' }}>
                <div style={{ fontSize: '0.72rem', fontWeight: '700', color: '#92400E' }}>{t('superAdmin.superAdminReports.awaitingEmpStageLabel')}</div>
                <div style={{ fontSize: '1.375rem', fontWeight: '800', color: '#92400E' }}>{pAll.awaitingEmploymentConfirmation ?? 0}</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
