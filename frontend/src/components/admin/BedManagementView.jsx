import React, { useState, useEffect } from 'react';
import {
  Bed,
  Activity,
  AlertTriangle,
  RefreshCw,
  Clock,
  ShieldCheck,
  Edit2
} from 'lucide-react';
import Modal from '../ui/Modal';
import { useTranslation } from 'react-i18next';
import { api } from '../../services/api';
import { publishSync, subscribeSync } from '../../utils/syncBus';

function buildWardsFromSummary(summary) {
  const gen = summary?.general || { total: 0, occupied: 0, available: 0, occupancyPct: 0 };
  const icu = summary?.icu || { total: 0, occupied: 0, available: 0, occupancyPct: 0 };
  return [
    {
      id: 'ward-general',
      key: 'general',
      name: 'General & Inpatient Wards',
      code: 'GEN-WARD',
      total: Number(gen.total || 0),
      occupied: Number(gen.occupied ?? Math.max(0, Number(gen.total || 0) - Number(gen.available || 0))),
      available: Number(gen.available || 0),
      occupancyPct: Number(gen.occupancyPct || 0),
      floor: 'Main Inpatient Blocks',
      type: 'General'
    },
    {
      id: 'ward-icu',
      key: 'icu',
      name: 'Intensive Critical Care Unit (ICU / CCU)',
      code: 'ICU-MAIN',
      total: Number(icu.total || 0),
      occupied: Number(icu.occupied ?? Math.max(0, Number(icu.total || 0) - Number(icu.available || 0))),
      available: Number(icu.available || 0),
      occupancyPct: Number(icu.occupancyPct || 0),
      floor: 'Critical Care Wing',
      type: 'Critical Care'
    }
  ];
}

export default function BedManagementView({ onToast }) {
  const { t } = useTranslation();
  const [summary, setSummary] = useState(null);
  const [wards, setWards] = useState([]);
  const [isSaving, setIsSaving] = useState(false);

  const [selectedWard, setSelectedWard] = useState(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editTotal, setEditTotal] = useState(0);
  const [editAvailable, setEditAvailable] = useState(0);

  const totalCapacity = wards.reduce((acc, w) => acc + w.total, 0);
  const totalOccupied = wards.reduce((acc, w) => acc + w.occupied, 0);
  const totalAvailable = wards.reduce((acc, w) => acc + w.available, 0);
  const totalIcuBeds = wards.filter((w) => w.type === 'Critical Care').reduce((acc, w) => acc + w.total, 0);
  const availableIcuBeds = wards.filter((w) => w.type === 'Critical Care').reduce((acc, w) => acc + w.available, 0);

  const loadBedCapacity = async () => {
    try {
      const res = await api.get('/admin/beds');
      if (res.data?.success && res.data.data) {
        setSummary(res.data.data);
        setWards(buildWardsFromSummary(res.data.data));
      }
    } catch (err) {
      console.warn('[BedManagement] Failed to load hospital bed capacity:', err.message);
    }
  };

  useEffect(() => {
    loadBedCapacity();
    const unsub = subscribeSync(['beds', 'dashboard', 'hospital'], loadBedCapacity);
    return () => unsub();
  }, []);

  const submitBedReport = async (payload) => {
    const idempotencyKey = `bed_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const res = await api.post('/admin/beds', payload, {
      headers: { 'Idempotency-Key': idempotencyKey }
    });
    if (res.data?.success && res.data.data) {
      setSummary(res.data.data);
      setWards(buildWardsFromSummary(res.data.data));
      window.dispatchEvent(new Event('storage'));
      publishSync(['beds', 'dashboard', 'reports', 'hospital', 'audit']);
      return res.data.data;
    }
    return null;
  };

  const handleConfirmCurrent = async () => {
    setIsSaving(true);
    try {
      const genWard = wards.find((w) => w.key === 'general') || { total: 0, available: 0 };
      const icuWard = wards.find((w) => w.key === 'icu') || { total: 0, available: 0 };
      await submitBedReport({
        general: { total: genWard.total, available: genWard.available },
        icu: { total: icuWard.total, available: icuWard.available }
      });
      if (onToast) {
        onToast({
          type: 'success',
          text: `Bed report saved: ${genWard.available}/${genWard.total} General, ${icuWard.available}/${icuWard.total} ICU available.`
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({ type: 'error', text: err.response?.data?.error?.message || 'Failed to record bed report.' });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleOpenEdit = (ward) => {
    setSelectedWard(ward);
    setEditTotal(ward.total);
    setEditAvailable(ward.available);
    setShowEditModal(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!selectedWard) return;

    const totalNum = Number(editTotal);
    const availNum = Number(editAvailable);
    if (!Number.isFinite(totalNum) || !Number.isFinite(availNum) || availNum < 0 || totalNum < 0 || availNum > totalNum) {
      if (onToast) {
        onToast({
          type: 'error',
          text: 'Available beds must be between 0 and total beds.'
        });
      }
      return;
    }

    try {
      await submitBedReport({
        ward: selectedWard.key === 'general' ? 'GENERAL' : 'ICU',
        total: totalNum,
        available: availNum
      });
      setShowEditModal(false);
      if (onToast) {
        onToast({
          type: 'success',
          text: `Ward ${selectedWard.name} updated: ${availNum} / ${totalNum} available.`
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({ type: 'error', text: err.response?.data?.error?.message || 'Failed to save bed report.' });
      }
    }
  };

  const ageHeadline = summary?.general?.ageDisplay || summary?.icu?.ageDisplay || 'No bed report recorded yet';
  const occOverallPct = totalCapacity > 0 ? Math.round((totalOccupied / totalCapacity) * 100) : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}> {t('admin.bedManagement.hospitalBedCriticalCareCapacity')} </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>
            {t('admin.bedManagement.liveWardOccupancyRegisterIcu')}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span data-testid="bed-report-age" style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: '600' }}>
            {ageHeadline}
          </span>
          <button
            type="button"
            onClick={handleConfirmCurrent}
            disabled={isSaving}
            style={{
              backgroundColor: 'var(--color-primary)',
              color: '#FFFFFF',
              border: 'none',
              borderRadius: 'var(--radius-button)',
              padding: '10px 20px',
              fontSize: '0.875rem',
              fontWeight: '700',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              cursor: 'pointer'
            }}
          >
            <RefreshCw size={16} /> {isSaving ? t('admin.hospitalProfile.saving') : t('admin.bedManagement.broadcastTo108Network')}
          </button>
        </div>
      </div>

      {/* Stale Banner (T-04) */}
      {summary?.isStale && summary?.staleBannerText && (
        <div
          role="alert"
          data-testid="beds-stale-banner"
          style={{
            padding: '12px 16px',
            borderRadius: '6px',
            backgroundColor: '#FFFBEB',
            border: '1px solid #FDE68A',
            color: '#92400E',
            fontSize: '0.875rem',
            fontWeight: '700',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}
        >
          <AlertTriangle size={16} />
          <span>{summary.staleBannerText}</span>
        </div>
      )}

      {/* Low-Capacity In-App Warning Threshold Banner (T-08) */}
      {(summary?.warnings?.icuLow || summary?.warnings?.generalLow) && (
        <div
          role="status"
          data-testid="beds-threshold-warning"
          style={{
            padding: '12px 16px',
            borderRadius: '6px',
            backgroundColor: '#FEF2F2',
            border: '1px solid #FCA5A5',
            color: '#B83245',
            fontSize: '0.875rem',
            fontWeight: '700',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}
        >
          <AlertTriangle size={16} />
          <span>
            {[
              summary.warnings.icuLow
                ? `ICU available beds (${summary.icu?.available}) at or below threshold (${summary.warnings.icuWarningThreshold}).`
                : null,
              summary.warnings.generalLow
                ? `General bed availability (${summary.general?.availablePct}%) below threshold (${summary.warnings.generalWarningBelowPct}%).`
                : null
            ]
              .filter(Boolean)
              .join(' ')}
          </span>
        </div>
      )}

      {/* 4 Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
        <div className="ref-metric-card">
          <div className="ref-metric-icon pink">
            <Bed size={22} strokeWidth={2} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value">{totalCapacity}</span>
            <span className="ref-metric-label">{t('admin.bedManagement.totalLicensedBeds')}</span>
          </div>
        </div>

        <div className="ref-metric-card">
          <div className="ref-metric-icon pink">
            <Activity size={22} strokeWidth={2} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value">{totalAvailable}</span>
            <span className="ref-metric-label">{t('admin.bedManagement.availableBeds')}</span>
          </div>
        </div>

        <div className="ref-metric-card">
          <div className="ref-metric-icon pink">
            <ShieldCheck size={22} strokeWidth={2} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value">{availableIcuBeds} / {totalIcuBeds}</span>
            <span className="ref-metric-label">{t('admin.bedManagement.availableIcuBeds')}</span>
          </div>
        </div>

        <div className="ref-metric-card">
          <div className="ref-metric-icon pink">
            <Clock size={22} strokeWidth={2} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value">{occOverallPct}%</span>
            <span className="ref-metric-label">{t('admin.bedManagement.hospitalOccupancyRate')}</span>
          </div>
        </div>
      </div>

      {/* Ward Breakdown Table (Reserved 108 removed per T-05) */}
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
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.bedManagement.wardNameLocation')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.bedManagement.wardClassification')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.bedManagement.totalCapacity')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.bedManagement.occupied')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.bedManagement.availableBeds')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.bedManagement.occupancy')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.bedManagement.action')}</th>
              </tr>
            </thead>
            <tbody>
              {wards.map((w) => {
                const occPercent = w.total > 0 ? Math.round((w.occupied / w.total) * 100) : 0;
                return (
                  <tr key={w.id} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td style={{ padding: '14px 18px' }}>
                      <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>
                        {w.name}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        {w.floor} {'•'} <strong>{w.code}</strong>
                      </div>
                    </td>
                    <td style={{ padding: '14px 18px' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '2px 8px',
                          borderRadius: '9999px',
                          fontSize: '0.75rem',
                          fontWeight: '700',
                          backgroundColor: w.type === 'Critical Care' ? '#FEE2E2' : '#DCFCE7',
                          color: w.type === 'Critical Care' ? '#B83245' : '#15803D'
                        }}
                      >
                        {w.type}
                      </span>
                    </td>
                    <td style={{ padding: '14px 18px', fontSize: '0.875rem', fontWeight: '700', color: 'var(--color-heading)' }}>
                      {w.total} {t('admin.bedManagement.beds')}
                    </td>
                    <td style={{ padding: '14px 18px', fontSize: '0.875rem', fontWeight: '600', color: 'var(--text)' }}>
                      {w.occupied}
                    </td>
                    <td style={{ padding: '14px 18px' }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '3px 10px',
                          borderRadius: '9999px',
                          fontSize: '0.8125rem',
                          fontWeight: '800',
                          backgroundColor: w.available > 2 ? '#DCFCE7' : '#FEE2E2',
                          color: w.available > 2 ? '#15803D' : '#B83245'
                        }}
                      >
                        {w.available} {t('admin.bedManagement.open')}
                      </span>
                    </td>
                    <td style={{ padding: '14px 18px' }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--color-heading)' }}>
                        {occPercent}%
                      </div>
                      <div style={{ width: '70px', height: '5px', backgroundColor: '#E8E3E5', borderRadius: '9999px', marginTop: '4px', overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${occPercent}%`,
                            height: '100%',
                            backgroundColor: occPercent > 90 ? '#B83245' : occPercent > 75 ? '#B77A32' : '#477B67'
                          }}
                        />
                      </div>
                    </td>
                    <td style={{ padding: '14px 18px' }}>
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(w)}
                        style={{
                          padding: '5px 12px',
                          borderRadius: '9999px',
                          border: '1px solid var(--border)',
                          backgroundColor: '#FFFFFF',
                          fontSize: '0.75rem',
                          fontWeight: '700',
                          color: 'var(--color-heading)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          cursor: 'pointer'
                        }}
                      >
                        <Edit2 size={12} /> {t('admin.bedManagement.update')}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Capacity Modal */}
      {showEditModal && selectedWard && (
        <Modal
          isOpen={showEditModal}
          onClose={() => setShowEditModal(false)}
          title={`Update Bed Report: ${selectedWard.name}`}
        >
          <form onSubmit={handleSaveEdit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ padding: '12px', backgroundColor: 'var(--surface-subtle)', borderRadius: 'var(--radius-sm)' }}>
              <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>
                {selectedWard.name} ({selectedWard.code})
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {selectedWard.floor} {t('admin.bedManagement.classification')} {selectedWard.type}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.bedManagement.totalBeds')}</label>
                <input
                  type="number"
                  min="0"
                  value={editTotal}
                  onChange={(e) => setEditTotal(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                  required
                />
              </div>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.bedManagement.availableBeds')}</label>
                <input
                  type="number"
                  min="0"
                  value={editAvailable}
                  onChange={(e) => setEditAvailable(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                  required
                />
              </div>
            </div>

            <div style={{ padding: '10px 14px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)' }}>
                {`${t('admin.bedManagement.occupied')}: ${Math.max(0, Number(editTotal) - Number(editAvailable))} ${t('admin.bedManagement.beds')}`}
              </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                {t('admin.bedManagement.validationRuleOccupiedReservedMust')}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                style={{ padding: '8px 16px', borderRadius: '9999px', border: '1px solid var(--border)', background: '#FFFFFF', cursor: 'pointer' }}
              > {t('admin.bedManagement.cancel')} </button>
              <button
                type="submit"
                style={{ padding: '8px 20px', borderRadius: '9999px', border: 'none', backgroundColor: 'var(--color-primary)', color: '#FFFFFF', fontWeight: '700', cursor: 'pointer' }}
              > {t('admin.bedManagement.broadcastTo108Network')} </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
