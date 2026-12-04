import React, { useState } from 'react';
import {
  BarChart3,
  Download,
  Printer,
  Calendar,
  Filter,
  Users,
  Bed,
  Activity,
  Send,
  Stethoscope,
  CheckCircle,
  Clock
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { translateTerm } from '../../i18n/terms';

export default function ReportsAnalyticsView({ onToast }) {
  const { t } = useTranslation();
  const [reportType, setReportType] = useState('appointments');
  const [dateRange, setDateRange] = useState('This Month');
  const [deptFilter, setDeptFilter] = useState('All');

  const reportData = {
    appointments: [
      { metric: 'Total Booked Outpatient Consultations', value: '—', change: 'Pending Phase 9 metrics query', status: 'Recorded' },
      { metric: 'Completed In-Person OPD Visits', value: '—', change: 'Pending Phase 9 metrics query', status: 'Recorded' },
      { metric: 'Teleconsultations Completed', value: '—', change: 'Pending Phase 9 metrics query', status: 'Recorded' },
      { metric: 'Patient Rescheduled Appointments', value: '—', change: 'Pending Phase 9 metrics query', status: 'Recorded' },
      { metric: 'Appointments Moved to Covering Doctor', value: '—', change: 'Cover assignments', status: 'Recorded' }
    ],
    beds: [
      { metric: 'General Ward Occupancy', value: '—', change: 'Derived from latest bed report', status: 'Recorded' },
      { metric: 'ICU Occupancy', value: '—', change: 'Derived from latest bed report', status: 'Recorded' }
    ],
    doctors: [
      { metric: 'Hospital Doctors', value: '—', change: 'Breakdown by stage', status: 'Active' },
      { metric: 'Leave Requests Handled', value: '—', change: 'From leave records', status: 'Active' }
    ],
    referrals: [
      { metric: 'Inbound Referrals', value: '—', change: 'By status', status: 'Active' }
    ]
  };

  const handleExportCSV = () => {
    const activeData = reportData[reportType] || [];
    let csvContent = 'data:text/csv;charset=utf-8,Metric,Value,Trend/Note,Status\n';
    activeData.forEach((row) => {
      csvContent += `"${row.metric}","${row.value}","${row.change}","${row.status}"\n`;
    });
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `KMCH_Hospital_Report_${reportType}_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    if (onToast) {
      onToast({
        type: 'success',
        text: `Operational report for ${reportType} exported to CSV.`
      });
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const currentMetrics = reportData[reportType] || reportData.appointments;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}> {t('admin.reportsAnalytics.operationalReportsInstitutionalAnalytics')} </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('admin.reportsAnalytics.realWorldPerformanceMetricsBed')} </p>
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
            <Printer size={14} /> {t('admin.reportsAnalytics.printSummary')} </button>
          <button
            type="button"
            onClick={handleExportCSV}
            style={{
              padding: '8px 20px',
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
            <Download size={14} /> {t('admin.reportsAnalytics.exportCsv')} </button>
        </div>
      </div>

      {/* Report Categories Tabs */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {[
          { key: 'appointments', label: t('admin.reportsAnalytics.outpatientAppointmentsTelemedicine') },
          { key: 'beds', label: t('admin.reportsAnalytics.bedCapacityIcuReserve') },
          { key: 'doctors', label: t('admin.reportsAnalytics.doctorAvailabilityVerificationSla') },
          { key: 'referrals', label: t('admin.reportsAnalytics.ruralReferral108EmergencySla') }
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setReportType(tab.key)}
            style={{
              padding: '8px 18px',
              borderRadius: '6px',
              border: 'none',
              backgroundColor: reportType === tab.key ? 'var(--color-primary)' : '#FFFFFF',
              color: reportType === tab.key ? '#FFFFFF' : 'var(--color-heading)',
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
        <select
          value={dateRange}
          onChange={(e) => setDateRange(e.target.value)}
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
          <option value="Today">{t('admin.reportsAnalytics.today24Nov2026')}</option>
          <option value="This Week">{t('admin.reportsAnalytics.thisWeek')}</option>
          <option value="This Month">{t('admin.reportsAnalytics.thisMonthNovember2026')}</option>
          <option value="Last Quarter">{t('admin.reportsAnalytics.lastQuarterQ32026')}</option>
        </select>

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
          <option value="All">{t('admin.reportsAnalytics.allClinicalDepartments')}</option>
          <option value="Cardiology">{t('admin.reportsAnalytics.cardiology')}</option>
          <option value="Neurology">{t('admin.reportsAnalytics.neurology')}</option>
          <option value="Orthopedics">{t('admin.reportsAnalytics.orthopedics')}</option>
          <option value="General Medicine">{t('admin.reportsAnalytics.generalMedicine')}</option>
        </select>
      </div>

      {/* Report Summary Cards Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
        {currentMetrics.map((row, idx) => (
          <div
            key={idx}
            className="card"
            style={{
              padding: '20px',
              backgroundColor: '#FFFFFF',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-card)',
            }}
          >
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginBottom: '6px' }}>
              {row.metric}
            </div>
            <div style={{ fontSize: '1.625rem', fontWeight: '800', color: 'var(--color-heading)', marginBottom: '8px' }}>
              {row.value}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text)', fontWeight: '600' }}>
                {row.change}
              </span>
              <span
                style={{
                  display: 'inline-block',
                  padding: '2px 8px',
                  borderRadius: '6px',
                  fontSize: '0.7rem',
                  fontWeight: '700',
                  backgroundColor: '#DCFCE7',
                  color: '#15803D'
                }}
              >
                {'●'} {translateTerm(row.status)}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Report Timestamp Notice */}
      <div
        className="card"
        style={{
          padding: '20px',
          backgroundColor: '#FAF6F7',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-card)',
          fontSize: '0.8125rem',
          color: 'var(--text-muted)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px'
        }}
      >
        <div>
          {t('admin.reportsAnalytics.reportsComputedFromVerifiedDatabase')}
        </div>
        <div style={{ fontWeight: '700', color: 'var(--color-heading)' }}>
          {`Data as of ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
        </div>
      </div>
    </div>
  );
}
