import React, { useState, useEffect } from 'react';
import {
  Bed,
  Activity,
  AlertTriangle,
  RefreshCw,
  Check,
  Clock,
  ShieldCheck,
  Edit2,
  Radio,
  PlusCircle
} from 'lucide-react';
import Modal from '../ui/Modal';
import { useTranslation } from 'react-i18next';
import { api } from '../../services/api';

function buildWardsFromCapacity(bedCapacity) {
  const gen = bedCapacity?.general || { total: 0, occupied: 0, reserved: 0, available: 0 };
  const icu = bedCapacity?.icu || { total: 0, occupied: 0, reserved: 0, available: 0 };
  return [
    {
      id: 'ward-general',
      key: 'general',
      name: 'General & Inpatient Wards',
      code: 'GEN-WARD',
      total: Number(gen.total || 0),
      occupied: Number(gen.occupied || 0),
      reserved: Number(gen.reserved || 0),
      available: Number(gen.available ?? Math.max(0, Number(gen.total || 0) - Number(gen.occupied || 0) - Number(gen.reserved || 0))),
      floor: 'Main Inpatient Blocks',
      type: 'General'
    },
    {
      id: 'ward-icu',
      key: 'icu',
      name: 'Intensive Critical Care Unit (ICU / CCU)',
      code: 'ICU-MAIN',
      total: Number(icu.total || 0),
      occupied: Number(icu.occupied || 0),
      reserved: Number(icu.reserved || 0),
      available: Number(icu.available ?? Math.max(0, Number(icu.total || 0) - Number(icu.occupied || 0) - Number(icu.reserved || 0))),
      floor: 'Critical Care Wing',
      type: 'Critical Care'
    }
  ];
}

export default function BedManagementView({ onToast }) {
  const { t } = useTranslation();
  const [hospitalId, setHospitalId] = useState(null);
  const [lastUpdated, setLastUpdated] = useState('—');
  const [isBroadcasting, setIsBroadcasting] = useState(false);

  const [wards, setWards] = useState([]);

  const [selectedWard, setSelectedWard] = useState(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editTotal, setEditTotal] = useState(0);
  const [editOccupied, setEditOccupied] = useState(0);
  const [editReserved, setEditReserved] = useState(0);

  const totalCapacity = wards.reduce((acc, w) => acc + w.total, 0);
  const totalOccupied = wards.reduce((acc, w) => acc + w.occupied, 0);
  const totalAvailable = wards.reduce((acc, w) => acc + w.available, 0);
  const totalIcuBeds = wards.filter((w) => w.type === 'Critical Care').reduce((acc, w) => acc + w.total, 0);
  const availableIcuBeds = wards.filter((w) => w.type === 'Critical Care').reduce((acc, w) => acc + w.available, 0);

  const loadBedCapacity = async () => {
    try {
      const res = await api.get('/admin/overview');
      const hosp = res.data?.data?.hospital;
      if (hosp?.id) {
        setHospitalId(hosp.id);
        setWards(buildWardsFromCapacity(hosp.bedCapacity));
        setLastUpdated(hosp.updatedAt ? new Date(hosp.updatedAt).toLocaleTimeString('en-IN') : 'Live');
      }
    } catch (err) {
      console.warn('[BedManagement] Failed to load hospital bed capacity:', err.message);
    }
  };

  useEffect(() => {
    loadBedCapacity();
  }, []);

  const syncCapacityToBackend = async (nextWards) => {
    if (!hospitalId) return false;
    const genWard = nextWards.find((w) => w.key === 'general') || { total: 0, occupied: 0, reserved: 0 };
    const icuWard = nextWards.find((w) => w.key === 'icu') || { total: 0, occupied: 0, reserved: 0 };
    const res = await api.patch(`/search/hospitals/${hospitalId}/bed-capacity`, {
      general: { total: genWard.total, occupied: genWard.occupied, reserved: genWard.reserved },
      icu: { total: icuWard.total, occupied: icuWard.occupied, reserved: icuWard.reserved }
    });
    if (res.data?.success && res.data?.data?.bedCapacity) {
      setWards(buildWardsFromCapacity(res.data.data.bedCapacity));
      setLastUpdated(new Date().toLocaleTimeString('en-IN'));
      window.dispatchEvent(new Event('storage'));
      return true;
    }
    return false;
  };

  const handleBroadcastTo108 = async () => {
    setIsBroadcasting(true);
    try {
      await syncCapacityToBackend(wards);
      if (onToast) {
        onToast({
          type: 'success',
          text: `Live bed availability (${totalAvailable} General, ${availableIcuBeds} ICU) broadcasted to Tamil Nadu 108 Emergency Network.`
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({ type: 'error', text: err.response?.data?.error?.message || 'Bed capacity broadcast failed.' });
      }
    } finally {
      setIsBroadcasting(false);
    }
  };

  const handleOpenEdit = (ward) => {
    setSelectedWard(ward);
    setEditTotal(ward.total);
    setEditOccupied(ward.occupied);
    setEditReserved(ward.reserved);
    setShowEditModal(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!selectedWard) return;

    if (Number(editOccupied) + Number(editReserved) > Number(editTotal)) {
      if (onToast) {
        onToast({
          type: 'error',
          text: t('admin.bedManagement.occupiedAndReservedBedsCannot')
        });
      }
      return;
    }

    const calculatedAvail = Math.max(0, Number(editTotal) - Number(editOccupied) - Number(editReserved));
    const updated = wards.map((w) =>
      w.id === selectedWard.id
        ? {
            ...w,
            total: Number(editTotal),
            occupied: Number(editOccupied),
            reserved: Number(editReserved),
            available: calculatedAvail
          }
        : w
    );

    try {
      await syncCapacityToBackend(updated);
      setShowEditModal(false);
      if (onToast) {
        onToast({
          type: 'success',
          text: `Ward ${selectedWard.name} capacity updated. Available beds: ${calculatedAvail}.`
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({ type: 'error', text: err.response?.data?.error?.message || 'Failed to update bed capacity.' });
      }
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}> {t('admin.bedManagement.hospitalBedCriticalCareCapacity')} </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('admin.bedManagement.liveWardOccupancyRegisterIcu')} </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('admin.bedManagement.lastVerified')} <strong>{lastUpdated}</strong>
          </span>
          <button
            type="button"
            onClick={handleBroadcastTo108}
            disabled={isBroadcasting}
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
            <Radio size={16} /> {isBroadcasting ? t('admin.bedManagement.broadcasting') : t('admin.bedManagement.broadcastTo108Network')}
          </button>
        </div>
      </div>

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
            <span className="ref-metric-value">{Math.round((totalOccupied / totalCapacity) * 100)}%</span>
            <span className="ref-metric-label">{t('admin.bedManagement.hospitalOccupancyRate')}</span>
          </div>
        </div>
      </div>

      {/* Ward Breakdown Table */}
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
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.bedManagement.wardNameLocation')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.bedManagement.wardClassification')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.bedManagement.totalCapacity')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.bedManagement.occupied')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.bedManagement.reserved108')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.bedManagement.availableBeds')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.bedManagement.occupancy')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.bedManagement.action')}</th>
              </tr>
            </thead>
            <tbody>
              {wards.map((w) => {
                const occPercent = Math.round((w.occupied / w.total) * 100);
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
                          backgroundColor: w.type === 'Critical Care' ? '#FEE2E2' : w.type === 'Emergency' ? '#FEF3C7' : '#DCFCE7',
                          color: w.type === 'Critical Care' ? '#B83245' : w.type === 'Emergency' ? '#B77A32' : '#15803D'
                        }}
                      >
                        {w.type}
                      </span>
                    </td>
                    <td style={{ padding: '14px 18px', fontSize: '0.875rem', fontWeight: '700', color: 'var(--color-heading)' }}>
                      {w.total} {t('admin.bedManagement.beds')} </td>
                    <td style={{ padding: '14px 18px', fontSize: '0.875rem', fontWeight: '600', color: 'var(--text)' }}>
                      {w.occupied}
                    </td>
                    <td style={{ padding: '14px 18px', fontSize: '0.875rem', color: '#B77A32', fontWeight: '700' }}>
                      {w.reserved}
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
                          backgroundColor: w.available > 3 ? '#DCFCE7' : '#FEE2E2',
                          color: w.available > 3 ? '#15803D' : '#B83245'
                        }}
                      >
                        {w.available} {t('admin.bedManagement.open')} </span>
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
                        <Edit2 size={12} /> {t('admin.bedManagement.update')} </button>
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
          title={`Update Bed Capacity: ${selectedWard.name}`}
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

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.bedManagement.totalBeds')}</label>
                <input
                  type="number"
                  min="1"
                  value={editTotal}
                  onChange={(e) => setEditTotal(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                  required
                />
              </div>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.bedManagement.occupiedBeds')}</label>
                <input
                  type="number"
                  min="0"
                  value={editOccupied}
                  onChange={(e) => setEditOccupied(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                  required
                />
              </div>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.bedManagement.reservedFor108')}</label>
                <input
                  type="number"
                  min="0"
                  value={editReserved}
                  onChange={(e) => setEditReserved(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                  required
                />
              </div>
            </div>

            <div style={{ padding: '10px 14px', backgroundColor: '#FAF6F7', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)' }}> {t('admin.bedManagement.calculatedAvailableCapacity')} {Math.max(0, Number(editTotal) - Number(editOccupied) - Number(editReserved))} {t('admin.bedManagement.beds')} </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}> {t('admin.bedManagement.validationRuleOccupiedReservedMust')} </div>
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
              > {t('admin.bedManagement.saveBroadcastUpdate')} </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
