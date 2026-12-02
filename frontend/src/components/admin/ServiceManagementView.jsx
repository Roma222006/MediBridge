import React, { useState } from 'react';
import {
  ClipboardList,
  PlusCircle,
  Search,
  Check,
  X,
  Stethoscope,
  Video,
  DollarSign,
  Clock,
  Activity,
  Layers
} from 'lucide-react';
import Modal from '../ui/Modal';
import { useTranslation } from 'react-i18next';
import { translateTerm } from '../../i18n/terms';
import { formatCurrencyINR } from '../../utils/formatters';

export default function ServiceManagementView({ onToast }) {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('All');
  const [typeFilter, setTypeFilter] = useState('All');

  const [services, setServices] = useState(() => {
    const saved = localStorage.getItem('medibridge_hospital_services');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {}
    }
    return [
      { id: 'srv-1', name: 'Comprehensive Cardiology OPD Consultation', code: 'SRV-CARD-01', department: 'Cardiology', type: 'Specialist Consultation', fee: 800, duration: '20 mins', dailyCapacity: 25, status: 'Active' },
      { id: 'srv-2', name: 'Telemedicine Follow-up Cardiology Consult', code: 'SRV-CARD-02', department: 'Cardiology', type: 'Teleconsultation', fee: 500, duration: '15 mins', dailyCapacity: 20, status: 'Active' },
      { id: 'srv-3', name: 'Neurology Clinical Evaluation', code: 'SRV-NEUR-01', department: 'Neurology', type: 'Specialist Consultation', fee: 900, duration: '30 mins', dailyCapacity: 18, status: 'Active' },
      { id: 'srv-4', name: 'Orthopedic Joint & Spine Assessment', code: 'SRV-ORTH-01', department: 'Orthopedics', type: 'Specialist Consultation', fee: 750, duration: '20 mins', dailyCapacity: 25, status: 'Active' },
      { id: 'srv-5', name: 'General Medicine & Diabetology Check', code: 'SRV-GMED-01', department: 'General Medicine', type: 'General Consultation', fee: 500, duration: '15 mins', dailyCapacity: 35, status: 'Active' },
      { id: 'srv-6', name: 'Pediatric Well-Baby & Developmental Review', code: 'SRV-PEDI-01', department: 'Pediatrics', type: 'Specialist Consultation', fee: 600, duration: '20 mins', dailyCapacity: 30, status: 'Active' },
      { id: 'srv-7', name: 'Emergency Trauma Triage & Acute Stabilization', code: 'SRV-EMER-01', department: 'Emergency & Trauma', type: 'Emergency Service', fee: 1200, duration: 'Immediate', dailyCapacity: 999, status: 'Active' },
      { id: 'srv-8', name: 'Minor Surgical Wound Debridement & Suturing', code: 'SRV-SURG-01', department: 'General Surgery', type: 'Day Care Procedure', fee: 1500, duration: '45 mins', dailyCapacity: 12, status: 'Active' }
    ];
  });

  const [showAddModal, setShowAddModal] = useState(false);
  const [newService, setNewService] = useState({
    name: '',
    code: '',
    department: 'Cardiology',
    type: 'Specialist Consultation',
    fee: 800,
    duration: '20 mins',
    dailyCapacity: 25
  });

  const persistServices = (updated) => {
    setServices(updated);
    localStorage.setItem('medibridge_hospital_services', JSON.stringify(updated));
  };

  const handleToggleStatus = (id) => {
    const updated = services.map((s) => {
      if (s.id === id) {
        return { ...s, status: s.status === 'Active' ? 'Disabled' : 'Active' };
      }
      return s;
    });
    persistServices(updated);
    if (onToast) {
      onToast({
        type: 'success',
        text: t('admin.serviceManagement.serviceAvailabilityStatusUpdated')
      });
    }
  };

  const handleAddSubmit = (e) => {
    e.preventDefault();
    const entry = {
      id: `srv-${Date.now()}`,
      ...newService,
      status: 'Active'
    };
    const updated = [entry, ...services];
    persistServices(updated);
    setShowAddModal(false);
    setNewService({ name: '', code: '', department: 'Cardiology', type: 'Specialist Consultation', fee: 800, duration: '20 mins', dailyCapacity: 25 });
    if (onToast) {
      onToast({
        type: 'success',
        text: `Medical service ${entry.name} created and registered in hospital catalog.`
      });
    }
  };

  const filtered = services.filter((s) => {
    const matchesSearch =
      !searchQuery ||
      s.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.department.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesDept = deptFilter === 'All' || s.department === deptFilter;
    const matchesType = typeFilter === 'All' || s.type === typeFilter;
    return matchesSearch && matchesDept && matchesType;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}> {t('admin.serviceManagement.medicalServiceConsultationCatalog')} </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}> {t('admin.serviceManagement.configureClinicalOfferingsConsultationFees')} </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAddModal(true)}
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
          <PlusCircle size={16} /> {t('admin.serviceManagement.addMedicalService')} </button>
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
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('admin.serviceManagement.searchServiceByNameService')}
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

        <select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          style={{
            padding: '9px 16px',
            borderRadius: '9999px',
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
          <option value="Pediatrics">{t('admin.serviceManagement.pediatrics')}</option>
          <option value="Emergency & Trauma">{t('admin.serviceManagement.emergencyTrauma')}</option>
        </select>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          style={{
            padding: '9px 16px',
            borderRadius: '9999px',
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
          <option value="General Consultation">{t('admin.serviceManagement.generalConsultation')}</option>
          <option value="Teleconsultation">{t('admin.serviceManagement.teleconsultation')}</option>
          <option value="Emergency Service">{t('admin.serviceManagement.emergencyService')}</option>
          <option value="Day Care Procedure">{t('admin.serviceManagement.dayCareProcedure')}</option>
        </select>
      </div>

      {/* Services Table */}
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
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.serviceManagement.serviceCode')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.serviceManagement.department')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.serviceManagement.serviceType')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.serviceManagement.consultationFee')}</th>
                <th style={{ padding: '12px 18px', fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--color-heading)', fontWeight: '700' }}>{t('admin.serviceManagement.durationCapacity')}</th>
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
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}> {t('admin.serviceManagement.code')} <strong>{s.code}</strong>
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
                        borderRadius: '9999px',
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
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}> {t('admin.serviceManagement.perSession')} </div>
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <div style={{ fontSize: '0.8125rem', fontWeight: '600', color: 'var(--color-heading)' }}>
                      {s.duration}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {s.dailyCapacity > 100 ? t('admin.serviceManagement.k24x7Emergency') : `${s.dailyCapacity} tokens / day`}
                    </div>
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '3px 10px',
                        borderRadius: '9999px',
                        fontSize: '0.75rem',
                        fontWeight: '700',
                        backgroundColor: s.status === 'Active' ? '#DCFCE7' : '#FEE2E2',
                        color: s.status === 'Active' ? '#15803D' : '#B83245'
                      }}
                    >
                      {'●'} {translateTerm(s.status)}
                    </span>
                  </td>
                  <td style={{ padding: '14px 18px' }}>
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(s.id)}
                      style={{
                        padding: '5px 12px',
                        borderRadius: '9999px',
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

      {/* Add Service Modal */}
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
                style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                required
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.serviceManagement.serviceCode2')}</label>
                <input
                  type="text"
                  value={newService.code}
                  onChange={(e) => setNewService({ ...newService, code: e.target.value.toUpperCase() })}
                  placeholder={t('admin.serviceManagement.eGSrvEcho01')}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                  required
                />
              </div>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.serviceManagement.department')}</label>
                <select
                  value={newService.department}
                  onChange={(e) => setNewService({ ...newService, department: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                >
                  <option value="Cardiology">{t('admin.serviceManagement.cardiology')}</option>
                  <option value="Neurology">{t('admin.serviceManagement.neurology')}</option>
                  <option value="Orthopedics">{t('admin.serviceManagement.orthopedics')}</option>
                  <option value="General Medicine">{t('admin.serviceManagement.generalMedicine')}</option>
                  <option value="Pediatrics">{t('admin.serviceManagement.pediatrics')}</option>
                  <option value="Emergency & Trauma">{t('admin.serviceManagement.emergencyTrauma')}</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.serviceManagement.serviceType')}</label>
                <select
                  value={newService.type}
                  onChange={(e) => setNewService({ ...newService, type: e.target.value })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                >
                  <option value="Specialist Consultation">{t('admin.serviceManagement.specialistConsultation')}</option>
                  <option value="General Consultation">{t('admin.serviceManagement.generalConsultation')}</option>
                  <option value="Teleconsultation">{t('admin.serviceManagement.teleconsultation')}</option>
                  <option value="Emergency Service">{t('admin.serviceManagement.emergencyService')}</option>
                  <option value="Day Care Procedure">{t('admin.serviceManagement.dayCareProcedure')}</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.serviceManagement.fee')}</label>
                <input
                  type="number"
                  min="0"
                  step="50"
                  value={newService.fee}
                  onChange={(e) => setNewService({ ...newService, fee: Number(e.target.value) })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                  required
                />
              </div>
              <div>
                <label style={{ fontSize: '0.8125rem', fontWeight: '700', display: 'block', marginBottom: '4px' }}>{t('admin.serviceManagement.dailyTokens')}</label>
                <input
                  type="number"
                  min="1"
                  value={newService.dailyCapacity}
                  onChange={(e) => setNewService({ ...newService, dailyCapacity: Number(e.target.value) })}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }}
                  required
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '10px' }}>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                style={{ padding: '8px 16px', borderRadius: '9999px', border: '1px solid var(--border)', background: '#FFFFFF', cursor: 'pointer' }}
              > {t('admin.serviceManagement.cancel')} </button>
              <button
                type="submit"
                style={{ padding: '8px 20px', borderRadius: '9999px', border: 'none', backgroundColor: 'var(--color-primary)', color: '#FFFFFF', fontWeight: '700', cursor: 'pointer' }}
              > {t('admin.serviceManagement.registerService')} </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
