import React, { useState, useEffect, useCallback } from 'react';
import {
  Layers,
  Users,
  ShieldCheck,
  Clock,
  PlusCircle,
  Search,
  UserPlus
} from 'lucide-react';
import Modal from '../ui/Modal';
import StatusBadge from '../StatusBadge';
import { useTranslation } from 'react-i18next';
import { api } from '../../services/api';
import { publishSync, subscribeSync } from '../../utils/syncBus';

export default function DepartmentManagementView({ onToast }) {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [departments, setDepartments] = useState([]);
  const [summary, setSummary] = useState({
    activeDepartmentsCount: 0,
    totalDepartmentsCount: 0,
    uniqueDoctorsTotal: 0,
    verifiedDoctors: 0,
    pendingVerificationDoctors: 0,
    departmentAssociatedDoctors: 0
  });
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);

  const [showAddModal, setShowAddModal] = useState(false);
  const [newDept, setNewDept] = useState({
    name: '',
    code: '',
    hod: '',
    opdRooms: ''
  });

  const [showAssignModal, setShowAssignModal] = useState(false);
  const [assignDeptTarget, setAssignDeptTarget] = useState(null);
  const [selectedDoctorIds, setSelectedDoctorIds] = useState(new Set());
  const [savingAssign, setSavingAssign] = useState(false);

  const loadDepartmentData = useCallback(async () => {
    try {
      setLoading(true);
      const [deptRes, docsRes] = await Promise.all([
        api.get('/admin/departments'),
        api.get('/admin/doctors')
      ]);
      if (deptRes.data?.success) {
        setDepartments(Array.isArray(deptRes.data.data) ? deptRes.data.data : []);
        if (deptRes.data.summary) setSummary(deptRes.data.summary);
      }
      if (docsRes.data?.success && Array.isArray(docsRes.data.data)) {
        setDoctors(docsRes.data.data);
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || 'Failed to load hospital departments.'
        });
      }
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    loadDepartmentData();
    const unsub = subscribeSync(['departments', 'doctors', 'dashboard', 'hospital'], () => {
      loadDepartmentData();
    });
    const onFocus = () => loadDepartmentData();
    window.addEventListener('focus', onFocus);
    return () => {
      unsub();
      window.removeEventListener('focus', onFocus);
    };
  }, [loadDepartmentData]);

  const handleToggleStatus = async (dept) => {
    const nextStatus = dept.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      const res = await api.patch(`/admin/departments/${encodeURIComponent(dept.id)}`, { status: nextStatus });
      if (res.data?.success) {
        setDepartments(res.data.data || []);
        if (res.data.summary) setSummary(res.data.summary);
        publishSync(['departments', 'doctors', 'dashboard', 'hospital', 'audit']);
        if (onToast) {
          onToast({
            type: 'success',
            text: t('admin.departmentManagement.departmentStatusUpdated')
          });
        }
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || 'Unable to update department status.'
        });
      }
    }
  };

  const handleAddSubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/admin/departments', {
        name: newDept.name.trim(),
        code: newDept.code.trim(),
        hod: newDept.hod.trim(),
        opdRooms: newDept.opdRooms.trim()
      });
      if (res.data?.success) {
        setDepartments(res.data.data || []);
        if (res.data.summary) setSummary(res.data.summary);
        publishSync(['departments', 'doctors', 'dashboard', 'hospital', 'audit']);
        setShowAddModal(false);
        setNewDept({ name: '', code: '', hod: '', opdRooms: '' });
        if (onToast) {
          onToast({
            type: 'success',
            text: `${newDept.name.trim()} — ${t('admin.departmentManagement.departmentStatusUpdated')}`
          });
        }
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || 'Failed to create department.'
        });
      }
    }
  };

  const handleOpenAssignModal = (dept) => {
    setAssignDeptTarget(dept);
    const norm = String(dept.name || '').trim().toLowerCase();
    const initialSet = new Set(
      doctors
        .filter((doc) => {
          const docDepts =
            Array.isArray(doc.departments) && doc.departments.length > 0
              ? doc.departments
              : [doc.department || doc.specialty];
          return docDepts.some((d) => String(d || '').trim().toLowerCase() === norm);
        })
        .map((doc) => String(doc._id || doc.id))
    );
    setSelectedDoctorIds(initialSet);
    setShowAssignModal(true);
  };

  const toggleDocSelection = (docId) => {
    setSelectedDoctorIds((prev) => {
      const next = new Set(prev);
      const key = String(docId);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSaveAssignments = async (e) => {
    e.preventDefault();
    if (!assignDeptTarget || savingAssign) return;
    setSavingAssign(true);
    const deptName = assignDeptTarget.name;
    const norm = deptName.trim().toLowerCase();

    try {
      for (const doc of doctors) {
        const docId = String(doc._id || doc.id);
        const currentDepts = (
          Array.isArray(doc.departments) && doc.departments.length > 0
            ? doc.departments
            : [doc.department || doc.specialty]
        )
          .map((x) => String(x || '').trim())
          .filter(Boolean);
        const currentlyHas = currentDepts.some((d) => d.toLowerCase() === norm);
        const shouldHave = selectedDoctorIds.has(docId);
        if (currentlyHas === shouldHave) continue;

        const nextDepts = shouldHave
          ? [...new Set([...currentDepts, deptName])]
          : currentDepts.filter((d) => d.toLowerCase() !== norm);

        await api.patch(`/admin/doctors/${docId}/departments`, { departments: nextDepts });
      }

      await loadDepartmentData();
      publishSync(['departments', 'doctors', 'dashboard', 'hospital', 'audit']);
      setShowAssignModal(false);
      setAssignDeptTarget(null);
      if (onToast) {
        onToast({
          type: 'success',
          text: `${deptName} — ${t('admin.departmentManagement.departmentStatusUpdated')}`
        });
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || 'Failed to update doctor department assignments.'
        });
      }
    } finally {
      setSavingAssign(false);
    }
  };

  const filtered = departments.filter((d) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      !searchQuery ||
      (d.name || '').toLowerCase().includes(q) ||
      (d.code || '').toLowerCase().includes(q) ||
      (d.hod || '').toLowerCase().includes(q);
    const matchesStatus =
      statusFilter === 'All' ||
      (statusFilter === 'Active' && d.status === 'ACTIVE') ||
      (statusFilter === 'Inactive' && d.status === 'INACTIVE');
    return matchesSearch && matchesStatus;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}>
            {t('admin.departmentManagement.clinicalDepartmentManagement')}
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>
            {t('admin.departmentManagement.overseeClinicalSpecialtyDivisionsAssign')}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => setShowAddModal(true)}
        >
          <PlusCircle size={16} aria-hidden="true" />
          <span>{t('admin.departmentManagement.addDepartment')}</span>
        </button>
      </div>

      {/* Synchronized Unique Hospital & Department Metric Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
        <div className="ref-metric-card">
          <div className="ref-metric-icon pink">
            <Layers size={22} strokeWidth={2} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value" data-testid="dept-active-count">{summary.activeDepartmentsCount}</span>
            <span className="ref-metric-label">{t('admin.departmentManagement.activeDepartments')}</span>
          </div>
        </div>

        <div className="ref-metric-card">
          <div className="ref-metric-icon pink">
            <Users size={22} strokeWidth={2} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value" data-testid="dept-unique-doctors">{summary.uniqueDoctorsTotal}</span>
            <span className="ref-metric-label">{t('admin.departmentManagement.uniqueHospitalDoctors')}</span>
          </div>
        </div>

        <div className="ref-metric-card">
          <div className="ref-metric-icon pink">
            <ShieldCheck size={22} strokeWidth={2} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value">{summary.verifiedDoctors}</span>
            <span className="ref-metric-label">{t('admin.departmentManagement.verifiedSpecialists')}</span>
          </div>
        </div>

        <div className="ref-metric-card">
          <div className="ref-metric-icon pink">
            <Clock size={22} strokeWidth={2} />
          </div>
          <div className="ref-metric-info">
            <span className="ref-metric-value">{summary.pendingVerificationDoctors}</span>
            <span className="ref-metric-label">{t('admin.departmentManagement.pendingVerification')}</span>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', flex: '1 1 260px' }}>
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
            className="form-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('admin.departmentManagement.searchDepartmentNameCodeOr')}
            style={{ paddingLeft: '36px' }}
          />
        </div>

        <select
          className="form-select"
          style={{ width: 'auto', minWidth: '170px' }}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="All">{t('admin.departmentManagement.allStatuses')}</option>
          <option value="Active">{t('admin.departmentManagement.active')}</option>
          <option value="Inactive">{t('admin.departmentManagement.inactive')}</option>
        </select>
      </div>

      {/* Departments Table */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="table-container" style={{ border: 'none' }}>
          <table>
            <thead>
              <tr>
                <th>{t('admin.departmentManagement.departmentCode')}</th>
                <th>{t('admin.departmentManagement.headOfDepartmentHod')}</th>
                <th>{t('admin.departmentManagement.doctors')}</th>
                <th>{t('admin.departmentManagement.opdRooms')}</th>
                <th>{t('admin.departmentManagement.status')}</th>
                <th>{t('admin.departmentManagement.action')}</th>
              </tr>
            </thead>
            <tbody>
              {!loading && filtered.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: '24px', color: 'var(--text-muted)' }}>
                    {t('admin.departmentManagement.allStatuses')}
                  </td>
                </tr>
              )}
              {filtered.map((d) => (
                <tr key={d.id}>
                  <td>
                    <div style={{ fontWeight: '700', color: 'var(--color-heading)' }}>{d.name}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {t('admin.departmentManagement.code')} <strong>{d.code}</strong>
                    </div>
                  </td>
                  <td>
                    <div style={{ fontWeight: '600', color: 'var(--color-heading)' }}>{d.hod}</div>
                  </td>
                  <td style={{ fontWeight: '700', color: 'var(--text)' }}>
                    <span data-testid={`dept-doctor-count-${d.code}`}>
                      {d.doctorCount} {t('admin.departmentManagement.specialists')}
                    </span>
                  </td>
                  <td>{d.opdRooms || '-'}</td>
                  <td>
                    <StatusBadge
                      status={d.status === 'ACTIVE' ? 'ACTIVE' : 'CANCELLED'}
                      label={d.status === 'ACTIVE' ? t('admin.departmentManagement.active') : t('admin.departmentManagement.inactive')}
                    />
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn-action-view"
                        onClick={() => handleOpenAssignModal(d)}
                      >
                        <UserPlus size={14} aria-hidden="true" />
                        <span>{t('admin.departmentManagement.assignDoctors')}</span>
                      </button>
                      <button
                        type="button"
                        className="btn-action-view"
                        onClick={() => handleToggleStatus(d)}
                      >
                        {d.status === 'ACTIVE'
                          ? t('admin.departmentManagement.deactivate')
                          : t('admin.departmentManagement.activate')}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Department Modal */}
      {showAddModal && (
        <Modal
          isOpen={showAddModal}
          onClose={() => setShowAddModal(false)}
          title={t('admin.departmentManagement.addNewClinicalDepartment')}
        >
          <form onSubmit={handleAddSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <label className="form-label">{t('admin.departmentManagement.departmentName')}</label>
              <input
                type="text"
                className="form-input"
                value={newDept.name}
                onChange={(e) => setNewDept({ ...newDept, name: e.target.value })}
                placeholder={t('admin.departmentManagement.eGPulmonologyRespiratoryMedicine')}
                required
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
              <div>
                <label className="form-label">{t('admin.departmentManagement.shortCode')}</label>
                <input
                  type="text"
                  className="form-input"
                  value={newDept.code}
                  onChange={(e) => setNewDept({ ...newDept, code: e.target.value.toUpperCase() })}
                  placeholder={t('admin.departmentManagement.eGPulm')}
                  required
                />
              </div>
              <div>
                <label className="form-label">{t('admin.departmentManagement.headOfDepartmentHod')}</label>
                <input
                  type="text"
                  className="form-input"
                  value={newDept.hod}
                  onChange={(e) => setNewDept({ ...newDept, hod: e.target.value })}
                  placeholder={t('admin.departmentManagement.eGDrRameshKumar')}
                  required
                />
              </div>
            </div>

            <div>
              <label className="form-label">{t('admin.departmentManagement.opdClinicRooms')}</label>
              <input
                type="text"
                className="form-input"
                value={newDept.opdRooms}
                onChange={(e) => setNewDept({ ...newDept, opdRooms: e.target.value })}
                placeholder={t('admin.departmentManagement.eGOpdWingB')}
              />
            </div>

            <div className="modal-footer" style={{ padding: '12px 0 0 0', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setShowAddModal(false)}
              >
                {t('admin.departmentManagement.cancel')}
              </button>
              <button type="submit" className="btn btn-primary">
                {t('admin.departmentManagement.createDepartment')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Assign Doctors Modal */}
      {showAssignModal && assignDeptTarget && (
        <Modal
          isOpen={showAssignModal}
          onClose={() => { setShowAssignModal(false); setAssignDeptTarget(null); }}
          title={`${t('admin.departmentManagement.assignDoctorsTitle')} — ${assignDeptTarget.name}`}
        >
          <form onSubmit={handleSaveAssignments} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '320px', overflowY: 'auto' }}>
              {doctors.map((doc) => {
                const docId = String(doc._id || doc.id);
                const checked = selectedDoctorIds.has(docId);
                return (
                  <label
                    key={docId}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                      padding: '10px 12px',
                      minHeight: '44px',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius-control)',
                      backgroundColor: checked ? 'var(--bg-app)' : 'var(--surface)',
                      cursor: 'pointer'
                    }}
                  >
                    <span style={{ fontWeight: '600', color: 'var(--color-heading)', fontSize: '0.875rem' }}>
                      {doc.name} <span style={{ color: 'var(--text-muted)', fontWeight: '400' }}>({doc.specialty})</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleDocSelection(docId)}
                      style={{ width: '18px', height: '18px', accentColor: 'var(--color-primary)' }}
                    />
                  </label>
                );
              })}
            </div>

            <div className="modal-footer" style={{ padding: '12px 0 0 0', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => { setShowAssignModal(false); setAssignDeptTarget(null); }}
              >
                {t('admin.departmentManagement.cancel')}
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingAssign}>
                {t('admin.departmentManagement.saveAssignments')}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
