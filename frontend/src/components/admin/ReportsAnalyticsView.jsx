import React, { useState, useEffect, useCallback } from 'react';
import { BarChart3, Download, Printer, Calendar, Filter, Users, Bed, Send, Clock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '../../services/api';

export default function ReportsAnalyticsView({ onToast }) {
  const { t } = useTranslation();
  const [reportType, setReportType] = useState('appointments');
  const [period, setPeriod] = useState('30d');
  const [deptFilter, setDeptFilter] = useState('All');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadReports = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get(`/admin/reports?period=${encodeURIComponent(period)}&department=${encodeURIComponent(deptFilter)}`);
      if (res.data?.success) {
        setReport(res.data.data);
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || t('admin.reportsAnalytics.loadFailed')
        });
      }
    } finally {
      setLoading(false);
    }
  }, [deptFilter, onToast, period, t]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const appt = report?.appointments || {};
  const beds = report?.beds || {};
  const docs = report?.doctors || {};
  const refs = report?.referrals || {};

  const rowsByTab = {
    appointments: [
      {
        metric: t('admin.reportsAnalytics.metricCompletedVisits'),
        value: String(appt.completed ?? 0),
        note: `${t('admin.reportsAnalytics.inPersonOpdCount')}: ${appt.inPerson ?? 0}`
      },
      {
        metric: t('admin.reportsAnalytics.metricTeleconsultVisits'),
        value: String(appt.teleconsult ?? 0),
        note: `${t('admin.reportsAnalytics.todayActiveLabel')}: ${appt.todayActive ?? 0}`
      },
      {
        metric: t('admin.reportsAnalytics.metricCancelledVisits'),
        value: String(appt.cancelled ?? 0),
        note: `${t('admin.reportsAnalytics.cancellationRateLabel')}: ${appt.cancellationRatePercent ?? 0}%`
      },
      {
        metric: t('admin.reportsAnalytics.metricRescheduled'),
        value: String(appt.rescheduledCount ?? 0),
        note: `${t('admin.reportsAnalytics.upcomingConfirmedLabel')}: ${appt.upcomingConfirmed ?? 0}`
      },
      {
        metric: t('admin.reportsAnalytics.metricMovedToCover'),
        value: String(appt.movedToCoverCount ?? 0),
        note: t('admin.reportsAnalytics.coverNoteLabel')
      }
    ],
    beds: [
      {
        metric: t('admin.reportsAnalytics.metricGeneralOccupancy'),
        value: `${beds.general?.occupancyPct ?? 0}%`,
        note: `${beds.general?.occupied ?? 0} / ${beds.general?.total ?? 0} ${t('admin.reportsAnalytics.occupiedBedsWord')}`
      },
      {
        metric: t('admin.reportsAnalytics.metricIcuOccupancy'),
        value: `${beds.icu?.occupancyPct ?? 0}%`,
        note: `${beds.icu?.occupied ?? 0} / ${beds.icu?.total ?? 0} ${t('admin.reportsAnalytics.occupiedBedsWord')}`
      }
    ],
    doctors: [
      {
        metric: t('admin.reportsAnalytics.metricTotalDoctors'),
        value: String(docs.total ?? 0),
        note: t('admin.reportsAnalytics.hospitalRosterNote')
      },
      {
        metric: t('admin.reportsAnalytics.metricRegistrationChecked'),
        value: String(docs.registrationChecked ?? 0),
        note: t('admin.reportsAnalytics.stage2CheckedNote')
      },
      {
        metric: t('admin.reportsAnalytics.metricEmploymentConfirmedOnly'),
        value: String(docs.employmentConfirmedOnly ?? 0),
        note: t('admin.reportsAnalytics.stage1OnlyNote')
      },
      {
        metric: t('admin.reportsAnalytics.metricAwaitingEmployment'),
        value: String(docs.awaitingEmploymentConfirmation ?? 0),
        note: t('admin.reportsAnalytics.awaitingStage1Note')
      },
      {
        metric: t('admin.reportsAnalytics.metricLeavesHandled'),
        value: String(docs.leavesHandled ?? 0),
        note: `${t('admin.reportsAnalytics.openLeaveQueueLabel')}: ${docs.pendingLeaveRequests ?? 0}`
      }
    ],
    referrals: [
      {
        metric: t('admin.reportsAnalytics.metricInboundDispatched'),
        value: String(refs.dispatched ?? 0),
        note: `${t('admin.reportsAnalytics.awaitingResponseWord')}: ${refs.sent ?? 0}`
      },
      {
        metric: t('admin.reportsAnalytics.metricReferralsAccepted'),
        value: String(refs.acceptedOrLater ?? 0),
        note: `${t('admin.reportsAnalytics.arrivedWord')}: ${refs.arrived ?? 0}`
      },
      {
        metric: t('admin.reportsAnalytics.metricReferralsCompleted'),
        value: String(refs.completed ?? 0),
        note: `${t('admin.reportsAnalytics.rejectedWord')}: ${refs.rejected ?? 0}`
      },
      {
        metric: t('admin.reportsAnalytics.metricReferralsExpiredWithdrawn'),
        value: String((refs.expired ?? 0) + (refs.withdrawn ?? 0)),
        note: `${t('admin.reportsAnalytics.expiredWord')}: ${refs.expired ?? 0}`
      },
      {
        metric: t('admin.reportsAnalytics.metricTimeToAccept'),
        value: refs.avgSentToAcceptMinutes !== null && refs.avgSentToAcceptMinutes !== undefined ? `${refs.avgSentToAcceptMinutes} min` : '—',
        note: t('admin.reportsAnalytics.avgSentToAcceptNote')
      }
    ]
  };

  const currentMetrics = rowsByTab[reportType] || rowsByTab.appointments;

  const handleExportCSV = async () => {
    try {
      await api.post('/admin/reports/export', { period, department: deptFilter, format: 'csv' });
      let csvContent = 'data:text/csv;charset=utf-8,Metric,Value,Detail\n';
      currentMetrics.forEach((row) => {
        csvContent += `"${row.metric}","${row.value}","${row.note}"\n`;
      });
      const encodedUri = encodeURI(csvContent);
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute('download', `medibridge_hospital_report_${reportType}_${period}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      if (onToast) {
        onToast({
          type: 'success',
          text: `${t('admin.reportsAnalytics.reportExportedSuccess')} (${reportType})`
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || t('admin.reportsAnalytics.exportFailed')
        });
      }
    }
  };

  const handlePrint = async () => {
    await api.post('/admin/reports/export', { period, department: deptFilter, format: 'print' }).catch(() => {});
    window.print();
  };

  const periodRangeDisplay = report?.periodRange?.from
    ? `${report.periodRange.from} – ${report.periodRange.to}`
    : `${t('admin.reportsAnalytics.allTimeRangeLabel')} (≤ ${report?.periodRange?.to || ''})`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}>
            {t('admin.reportsAnalytics.operationalReportsInstitutionalAnalytics')}
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>
            {t('admin.reportsAnalytics.realWorldPerformanceMetricsBed')}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            type="button"
            onClick={handlePrint}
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
            <Printer size={14} /> {t('admin.reportsAnalytics.printSummary')}
          </button>
          <button
            type="button"
            onClick={handleExportCSV}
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
            <Download size={14} /> {t('admin.reportsAnalytics.exportReportCsv')}
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Calendar size={16} style={{ color: 'var(--text-muted)' }} />
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            style={{ padding: '8px 14px', borderRadius: '6px', border: '1px solid var(--border)', backgroundColor: '#FFFFFF', fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text)' }}
          >
            <option value="30d">{t('admin.reportsAnalytics.periodLast30Days')}</option>
            <option value="90d">{t('admin.reportsAnalytics.periodLast90Days')}</option>
            <option value="all">{t('admin.reportsAnalytics.periodAllTime')}</option>
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Filter size={16} style={{ color: 'var(--text-muted)' }} />
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            style={{ padding: '8px 14px', borderRadius: '6px', border: '1px solid var(--border)', backgroundColor: '#FFFFFF', fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text)' }}
          >
            <option value="All">{t('admin.reportsAnalytics.allDepartments')}</option>
            <option value="Cardiology">{t('admin.reportsAnalytics.cardiology')}</option>
            <option value="Neurology">{t('admin.reportsAnalytics.neurology')}</option>
            <option value="Orthopedics">{t('admin.reportsAnalytics.orthopedics')}</option>
            <option value="General Medicine">{t('admin.reportsAnalytics.generalMedicine')}</option>
          </select>
        </div>

        {report && (
          <div style={{ marginLeft: 'auto', fontSize: '0.8rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span>{periodRangeDisplay}</span>
            <span>{'•'}</span>
            <span>{`${t('admin.reportsAnalytics.dataAsOfLabel')} ${report.serverTimeDisplay || report.serverTime}`}</span>
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {[
          { key: 'appointments', label: t('admin.reportsAnalytics.outpatientVolume'), icon: BarChart3 },
          { key: 'beds', label: t('admin.reportsAnalytics.bedOccupancy'), icon: Bed },
          { key: 'doctors', label: t('admin.reportsAnalytics.tabDoctors'), icon: Users },
          { key: 'referrals', label: t('admin.reportsAnalytics.tabReferrals'), icon: Send }
        ].map((tab) => {
          const Icon = tab.icon;
          const active = reportType === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setReportType(tab.key)}
              style={{
                padding: '10px 18px',
                borderRadius: '6px',
                border: active ? 'none' : '1px solid var(--border)',
                backgroundColor: active ? 'var(--color-primary)' : '#FFFFFF',
                color: active ? '#FFFFFF' : 'var(--color-heading)',
                fontSize: '0.8125rem',
                fontWeight: '700',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                cursor: 'pointer'
              }}
            >
              <Icon size={15} /> {tab.label}
            </button>
          );
        })}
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
        <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', backgroundColor: '#FAF6F7', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: '800', color: 'var(--color-heading)' }}>
            {t('admin.reportsAnalytics.hospitalReportBreakdown')}
          </h3>
          <span style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Clock size={12} /> {`${t('admin.reportsAnalytics.dataAsOfLabel')} ${report?.serverTimeDisplay || '—'}`}
          </span>
        </div>

        <div className="table-container">
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead style={{ backgroundColor: '#FAF6F7', borderBottom: '1px solid var(--border)' }}>
              <tr>
                <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>
                  {t('admin.reportsAnalytics.operationalMetric')}
                </th>
                <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>
                  {t('admin.reportsAnalytics.recordedValue')}
                </th>
                <th style={{ padding: '12px 20px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>
                  {t('admin.reportsAnalytics.details')}
                </th>
              </tr>
            </thead>
            <tbody>
              {loading && !report ? (
                <tr>
                  <td colSpan={3} style={{ padding: '20px', textAlign: 'center', fontSize: '0.875rem', color: 'var(--text-muted)' }}>
                    {t('common.actions.loading')}
                  </td>
                </tr>
              ) : (
                currentMetrics.map((m, idx) => (
                  <tr key={idx} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '14px 20px', fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>
                      {m.metric}
                    </td>
                    <td style={{ padding: '14px 20px', fontWeight: '800', fontSize: '1.125rem', color: 'var(--color-primary)' }}>
                      {m.value}
                    </td>
                    <td style={{ padding: '14px 20px', fontSize: '0.8125rem', fontWeight: '600', color: 'var(--text-muted)' }}>
                      {m.note}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {reportType === 'beds' && beds.last5Reports?.length > 0 && (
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
          <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', backgroundColor: '#FAF6F7' }}>
            <h3 style={{ margin: 0, fontSize: '0.9375rem', fontWeight: '800', color: 'var(--color-heading)' }}>
              {t('admin.reportsAnalytics.last5BedReports')}
            </h3>
          </div>
          <div className="table-container">
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead style={{ backgroundColor: '#FAF6F7', borderBottom: '1px solid var(--border)' }}>
                <tr>
                  <th style={{ padding: '10px 20px', fontSize: '0.75rem', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.reportsAnalytics.reportedAtCol')}</th>
                  <th style={{ padding: '10px 20px', fontSize: '0.75rem', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.reportsAnalytics.generalAvailTotalCol')}</th>
                  <th style={{ padding: '10px 20px', fontSize: '0.75rem', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.reportsAnalytics.icuAvailTotalCol')}</th>
                </tr>
              </thead>
              <tbody>
                {beds.last5Reports.map((br) => (
                  <tr key={br._id} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '10px 20px', fontSize: '0.8125rem', fontWeight: '600' }}>{br.reportedAtDisplay}</td>
                    <td style={{ padding: '10px 20px', fontSize: '0.8125rem' }}>{`${br.general?.available ?? 0} / ${br.general?.total ?? 0}`}</td>
                    <td style={{ padding: '10px 20px', fontSize: '0.8125rem' }}>{`${br.icu?.available ?? 0} / ${br.icu?.total ?? 0}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
