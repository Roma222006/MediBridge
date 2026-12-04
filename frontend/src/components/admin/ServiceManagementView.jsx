import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../services/api';
import { PlusCircle, Search } from 'lucide-react';
import Modal from '../ui/Modal';
import { useTranslation } from 'react-i18next';
import { translateTerm } from '../../i18n/terms';
import { formatCurrencyINR } from '../../utils/formatters';

export default function ServiceManagementView({ onToast, embedded = false }) {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('All');
  const [typeFilter, setTypeFilter] = useState('All');
  const [services, setServices] = useState([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newService, setNewService] = useState({
    name: '',
    code: '',
    department: 'Cardiology',
    type: 'Specialist Consultation',
    fee: 800
  });

  const loadServices = useCallback(async () => {
    try {
      const res = await api.get('/admin/services');
      if (res.data?.success) {
        const mapped = (res.data.data || []).map((s) => ({
          id: s._id,
          name: s.name,
          code: s.code,
          department: s.specialty || 'General',
          type:
            s.category === 'emergency'
              ? 'Emergency Service'
              : 'Specialist Consultation',
          fee: s.price || 500,
          status: s.isActive === false ? 'Disabled' : 'Active'
        }));
        setServices(mapped);
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || t('admin.serviceManagement.loadFailed')
        });
      }
    }
  }, [onToast, t]);

  useEffect(() => {
    loadServices();
  }, [loadServices]);

  const handleToggleStatus = async (srv) => {
    try {
      await api.patch(`/admin/services/${srv.id}`, {
        isActive: srv.status !== 'Active'
      });
      await loadServices();
      if (onToast) {
        onToast({
          type: 'success',
          text: t('admin.serviceManagement.serviceAvailabilityStatusUpdated')
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || t('admin.serviceManagement.updateFailed')
        });
      }
    }
  };

  const handleAddSubmit = async (e) => {
    e.preventDefault();
    const mappedCategory =
      newService.type === 'Emergency Service' ? 'emergency' : 'consultation';
    const generatedCode = (newService.code || `DEMO-SRV-${Date.now().toString().slice(-3)}`).trim().toUpperCase();
    try {
      await api.post('/admin/services', {
        name: newService.name.trim(),
        code: generatedCode,
        category: mappedCategory,
        specialty: newService.department || 'Cardiology',
        price: Number(newService.fee) || 500
      });
      await loadServices();
      setShowAddModal(false);
      setNewService({
        name: '',
        code: '',
        department: 'Cardiology',
        type: 'Specialist Consultation',
        fee: 800
      });
      if (onToast) {
        onToast({
          type: 'success',
          text: t('admin.serviceManagement.serviceCreatedSuccess')
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || t('admin.serviceManagement.createFailed')
        });
      }
    }
  };

  const filtered = services.filter((s) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      !searchQuery ||
      s.name.toLowerCase().includes(q) ||
      s.code.toLowerCase().includes(q) ||
      s.department.toLowerCase().includes(q);
    const matchesDept = deptFilter === 'All' || s.department === deptFilter;
    const matchesType = typeFilter === 'All' || s.type === typeFilter;
    return matchesSearch && matchesDept && matchesType;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        {!embedded ? (
          <div>
            <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}>
              {t('admin.serviceManagement.medicalServiceConsultationCatalog')}
            </h1>
            <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>
              {t('admin.serviceManagement.configureClinicalOfferingsConsultationFees')}
            </p>
          </div>
        ) : (
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>
            {t('admin.serviceManagement.configureClinicalOfferingsConsultationFees')}
          </p>
        )}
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
          <PlusCircle size={16} /> {t('admin.serviceManagement.addMedicalService')}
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
            placeholder={t('admin.serviceManagement.searchServiceByNameService')}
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
          <option value="All">{t('admin.serviceManagement.allDepartments')}</option>
          <option value="Cardiology">{t('admin.serviceManagement.cardiology')}</option>
          <option value="Neurology">{t('admin.serviceManagement.neurology')}</option>
          <option value="Orthopedics">{t('admin.serviceManagement.orthopedics')}</option>
          <option value="General Medicine">{t('admin.serviceManagement.generalMedicine')}</option>
        </select>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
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
          <option value="All">{t('admin.serviceManagement.allServiceTypes')}</option>
          <option value="Specialist Consultation">{t('admin.serviceManagement.specialistConsultation')}</option>
          <option value="Teleconsultation">{t('admin.serviceManagement.teleconsultation')}</option>
        </select>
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
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.serviceManagement.serviceCode')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.serviceManagement.department')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.serviceManagement.serviceType')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.serviceManagement.consultationFee')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.serviceManagement.status')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.serviceManagement.action')}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <tr key={s.id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '14px 18px' }}>
                    <div style={{ fontWeight: '700', fontSize: '0.875rem', color: 'var(--color-heading)' }}>
                      {s.name}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {t('admin.serviceManagement.code')} <strong>{s.code}</strong>
                    </div>
                  </td>
                  <td style={{ padding: '14px 18px', fontSize: '0.8125rem', color: 'var(--text)', fontWeight: '600' }}>
                    {s.department}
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
                        backgroundColor: s.type.includes('Teleconsult') ? '#F3E8FF' : '#FCEFED',
                        color: s.type.includes('Teleconsult') ? '#7E22CE' : 'var(--color-primary)'
                      }}
                    >
                      {s.type}
                    </span>
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <div style={{ fontWeight: '800', fontSize: '0.9375rem', color: 'var(--color-heading)' }}>
                      {formatCurrencyINR(s.fee)}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                      {t('admin.serviceManagement.perSession')}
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
                        backgroundColor: s.status === 'Active' ? '#DCFCE7' : '#FEE2E2',
                        color: s.status === 'Active' ? '#15803D' : '#B83245'
                      }}
                    >
                      {translateTerm(s.status)}
                    </span>
                  </td>
                  <td style={{ padding: '14px 18px' }}>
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
                      {s.status === 'Active' ? t('admin.serviceManagement.disable') : t('admin.serviceManagement.enable')}
                    </button>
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
          title={t('admin.serviceManagement.addNewMedicalServiceTo')}
        >
          <form onSubmit={handleAddSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.serviceManagement.serviceName')}</label>
              <input
                type="text"
                value={newService.name}
                onChange={(e) => setNewService({ ...newService, name: e.target.value })}
                placeholder={t('admin.serviceManagement.eGComprehensiveCardiacEcho')}
                style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                required
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.serviceManagement.serviceCodeLabel')}</label>
                <input
                  type="text"
                  value={newService.code}
                  onChange={(e) => setNewService({ ...newService, code: e.target.value })}
                  placeholder={t('admin.serviceManagement.codePlaceholder')}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                />
              </div>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.serviceManagement.department')}</label>
                <select
                  value={newService.department}
                  onChange={(e) => setNewService({ ...newService, department: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                >
                  <option value="Cardiology">{t('admin.serviceManagement.cardiology')}</option>
                  <option value="Neurology">{t('admin.serviceManagement.neurology')}</option>
                  <option value="Orthopedics">{t('admin.serviceManagement.orthopedics')}</option>
                  <option value="General Medicine">{t('admin.serviceManagement.generalMedicine')}</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.serviceManagement.serviceType')}</label>
                <select
                  value={newService.type}
                  onChange={(e) => setNewService({ ...newService, type: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                >
                  <option value="Specialist Consultation">{t('admin.serviceManagement.specialistConsultation')}</option>
                  <option value="Teleconsultation">{t('admin.serviceManagement.teleconsultation')}</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.serviceManagement.fee')}</label>
                <input
                  type="number"
                  value={newService.fee}
                  onChange={(e) => setNewService({ ...newService, fee: Number(e.target.value) })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: '6px', border: '1px solid var(--border)' }}
                  required
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '10px' }}>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                style={{ padding: '8px 16px', borderRadius: '6px', border: '1px solid var(--border)', background: '#FFFFFF', cursor: 'pointer' }}
              >
                {t('admin.serviceManagement.cancel')}
              </button>
              <button
                type="submit"
                style={{ padding: '8px 20px', borderRadius: '6px', border: 'none', backgroundColor: 'var(--color-primary)', color: '#FFFFFF', fontWeight: '700', cursor: 'pointer' }}
              >
                {t('admin.serviceManagement.registerService')}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
