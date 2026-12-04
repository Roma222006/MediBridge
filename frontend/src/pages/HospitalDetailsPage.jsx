import React, { useState, useEffect, useRef } from 'react';
import { useParams, useLocation, useSearchParams, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { translateTerm, localizeDisplayName } from '../i18n/terms';
import { formatRelativeTime, formatNumber, formatSchemeList } from '../utils/formatters';
import { isSlotBookableClient } from '../utils/slotTime';
import { api } from '../services/api';
import { socket } from '../services/socket';
import {
  MapPin,
  Phone,
  Clock,
  ArrowLeft,
  Check,
  Mail,
  ShieldAlert,
  Bed,
  Stethoscope
} from 'lucide-react';
import BookingReviewModal from '../components/BookingReviewModal';

export default function HospitalDetailsPage() {
  const { id } = useParams();
  const { hash } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const preselectedDoctorId = searchParams.get('doctorId');
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState(new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split('T')[0]);
  const [selectedDoctor, setSelectedDoctor] = useState(null);
  const [selectedService, setSelectedService] = useState(null);
  const [slots, setSlots] = useState([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [activeBookingSlot, setActiveBookingSlot] = useState(null);
  const [bookingSuccessMsg, setBookingSuccessMsg] = useState(null);
  const slotsAbortRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    api
      .get(`/search/hospitals/${id}`, { signal: controller.signal })
      .then((res) => {
        if (res.data?.success) {
          const payload = res.data.data;
          setData(payload);
          const availList = Array.isArray(payload.availabilitySummary) ? payload.availabilitySummary : [];
          if (payload.doctors?.length > 0) {
            const matchedByQuery = preselectedDoctorId
              ? payload.doctors.find((doc) => String(doc._id) === String(preselectedDoctorId))
              : null;
            const firstWithSlot = payload.doctors.find((doc) =>
              availList.some((a) => String(a._id?.doctorId || '') === String(doc._id))
            );
            const chosenDoc = matchedByQuery || firstWithSlot || payload.doctors[0];
            setSelectedDoctor(chosenDoc);
            setSelectedService(null);
            const matchSummary = availList.find((a) => String(a._id?.doctorId || '') === String(chosenDoc._id));
            if (matchSummary?.earliestDate) {
              setSelectedDate(matchSummary.earliestDate);
            }
          } else if (payload.services?.length > 0) {
            setSelectedService(payload.services[0]);
            setSelectedDoctor(null);
            if (availList[0]?.earliestDate) {
              setSelectedDate(availList[0].earliestDate);
            }
          }
        }
      })
      .catch((err) => {
        if (err?.code !== 'ERR_CANCELED') {
          console.warn('[HospitalDetails] Fetch note:', err.message);
        }
      })
      .finally(() => setLoading(false));

    if (socket) {
      socket.emit('subscribe_hospital', id);
      const handleSlotChange = ({ slotId, status }) => {
        setSlots((prev) => prev.map((s) => (s._id === slotId ? { ...s, status } : s)));
      };
      const handleBedUpdate = ({ hospitalId, bedCapacity }) => {
        if (hospitalId === id) {
          setData((prev) => (prev ? { ...prev, hospital: { ...prev.hospital, bedCapacity } } : prev));
        }
      };
      socket.on('slot_status_changed', handleSlotChange);
      socket.on('availability_updated', handleBedUpdate);
      return () => {
        controller.abort();
        socket.off('slot_status_changed', handleSlotChange);
        socket.off('availability_updated', handleBedUpdate);
      };
    }

    return () => controller.abort();
  }, [id]);

  useEffect(() => {
    if (!loading && hash === '#book-appointment') {
      const target = document.getElementById('book-appointment');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [loading, hash]);

  const fetchSlots = async () => {
    if (slotsAbortRef.current) slotsAbortRef.current.abort();
    const controller = new AbortController();
    slotsAbortRef.current = controller;

    setSlotsLoading(true);
    try {
      const params = { hospitalId: id, date: selectedDate, includeAll: 'true' };
      if (selectedDoctor) params.doctorId = selectedDoctor._id;
      if (selectedService) params.serviceId = selectedService._id;

      const res = await api.get('/search/slots', { params, signal: controller.signal });
      setSlots(res.data?.success && Array.isArray(res.data.data) ? res.data.data : []);
    } catch (err) {
      if (err?.code !== 'ERR_CANCELED') {
        setSlots([]);
      }
    } finally {
      if (slotsAbortRef.current === controller) {
        setSlotsLoading(false);
      }
    }
  };

  useEffect(() => {
    if (data && (selectedDoctor || selectedService)) {
      fetchSlots();
    }
    return () => {
      if (slotsAbortRef.current) slotsAbortRef.current.abort();
    };
  }, [data, selectedDate, selectedDoctor, selectedService]);

  if (loading) {
    return (
      <div style={{ maxWidth: '1200px', margin: '40px auto', padding: '0 24px', textAlign: 'center' }}>
        <div className="spinner" style={{ width: '42px', height: '42px', border: '3px solid var(--border)', borderTopColor: 'var(--color-primary)', borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 16px' }} />
        <p style={{ color: 'var(--text-muted)', fontSize: '0.9375rem' }}>{t('patient.hospitalDetails.loading')}</p>
      </div>
    );
  }

  if (!data?.hospital) {
    return (
      <div style={{ maxWidth: '1200px', margin: '40px auto', padding: '32px 24px', textAlign: 'center', backgroundColor: '#FFFFFF', borderRadius: '18px', border: '1px solid var(--border)', boxShadow: 'var(--shadow-card)' }}>
        <h3 style={{ color: 'var(--color-heading)', fontSize: '1.25rem', marginBottom: '8px' }}>{t('patient.hospitalDetails.notFoundTitle')}</h3>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem', marginBottom: '20px' }}>{t('patient.hospitalDetails.notFoundDesc')}</p>
        <Link
          to="/discover"
          style={{
            display: 'inline-block',
            backgroundColor: 'var(--color-primary)',
            color: '#FFFFFF',
            padding: '10px 24px',
            borderRadius: '9999px',
            fontWeight: '700',
            fontSize: '0.875rem',
            textDecoration: 'none'
          }}
        >
          {t('patient.hospitalDetails.returnDiscovery')}
        </Link>
      </div>
    );
  }

  const { hospital, doctors = [], services = [] } = data;
  const lastUpdatedTs = hospital.bedCapacity?.lastUpdated || hospital.bedCapacity?.general?.lastUpdated || hospital.updatedAt;
  const lastUpdatedText = lastUpdatedTs ? formatRelativeTime(lastUpdatedTs) : '-';
  const genCap = hospital.bedCapacity?.general || { total: 0, occupied: 0, available: 0 };
  const icuCap = hospital.bedCapacity?.icu || { total: 0, occupied: 0, available: 0 };
  const departments = Array.isArray(hospital.departments) && hospital.departments.length > 0
    ? hospital.departments
    : Array.from(new Set([...services.map((s) => s.specialty), ...doctors.map((d) => d.specialty)].filter(Boolean)));

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto', padding: '24px 20px 48px 20px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Top Breadcrumb & Back Row */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8125rem' }}>
          <Link to="/discover" style={{ color: 'var(--color-primary)', fontWeight: '600', textDecoration: 'none' }}>
            {t('patient.hospitalDetails.breadcrumbDiscovery')}
          </Link>
          <span style={{ color: 'var(--text-muted)' }}>/</span>
          <span style={{ color: 'var(--text)', fontWeight: '600' }}>{localizeDisplayName(hospital.name)}</span>
        </div>

        <Link
          to="/discover"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '7px 16px',
            borderRadius: '9999px',
            border: '1px solid var(--border)',
            backgroundColor: '#FFFFFF',
            color: 'var(--text)',
            fontSize: '0.8125rem',
            fontWeight: '600',
            textDecoration: 'none'
          }}
        >
          <ArrowLeft size={14} /> {t('patient.hospitalDetails.backToDiscovery')}
        </Link>
      </div>

      {/* Booking Confirmation Toast */}
      {bookingSuccessMsg && (
        <div
          role="status"
          style={{
            backgroundColor: '#DCFCE7',
            border: '1px solid #86EFAC',
            borderRadius: '14px',
            padding: '14px 20px',
            color: '#15803D',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <Check size={18} strokeWidth={2.5} />
            <span style={{ fontSize: '0.875rem', fontWeight: '600' }}>{bookingSuccessMsg}</span>
            <Link
              to="/patient-dashboard?tab=appointments"
              style={{
                fontSize: '0.8125rem',
                fontWeight: '700',
                color: '#15803D',
                textDecoration: 'underline'
              }}
            >
              {t('patient.booking.viewAppointments')}
            </Link>
          </div>
          <button
            type="button"
            onClick={() => setBookingSuccessMsg(null)}
            aria-label={t('common:actions.closeDialog')}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontWeight: '700' }}
          >
            {'×'}
          </button>
        </div>
      )}

      {/* 1. HOSPITAL OVERVIEW + 2. CONTACT INFORMATION + 3. LOCATION & ADDRESS */}
      <section
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '18px',
          border: '1px solid var(--border)',
          padding: '24px 28px',
          boxShadow: 'var(--shadow-card)'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '20px' }}>
          <div style={{ display: 'flex', gap: '18px', alignItems: 'flex-start', flex: '1 1 480px' }}>
            {hospital.logoSvg && (
              <img
                src={hospital.logoSvg}
                alt={hospital.name}
                width={96}
                height={84}
                style={{ width: '96px', height: '84px', borderRadius: '14px', border: '1px solid var(--border)', flexShrink: 0 }}
              />
            )}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
                <span style={{ padding: '3px 12px', borderRadius: '9999px', backgroundColor: '#F8DDE3', color: 'var(--color-heading)', fontSize: '0.72rem', fontWeight: '700', textTransform: 'uppercase' }}>
                  {hospital.type?.replace('_', ' ') || 'TERTIARY'}
                </span>
                <span style={{ padding: '3px 12px', borderRadius: '9999px', backgroundColor: '#FAF6F7', border: '1px solid var(--border)', color: 'var(--text-muted)', fontSize: '0.72rem', fontWeight: '600' }}>
                  {t('patient.hospitalDetails.license', { license: hospital.licenseNumber || t('patient.hospitalDetails.verifiedFacility') })}
                </span>
                {hospital.isDemo && (
                  <span style={{ padding: '3px 10px', borderRadius: '9999px', backgroundColor: '#FAF6F7', border: '1px solid var(--border)', color: 'var(--color-heading)', fontSize: '0.72rem', fontWeight: '700' }}>
                    {t('patient.search.demoFacilityBadge')}
                  </span>
                )}
              </div>

              <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.65rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 6px 0' }}>
                {localizeDisplayName(hospital.name)}
              </h1>

              {/* Location & Address */}
              <p style={{ margin: '0 0 10px 0', fontSize: '0.875rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <MapPin size={14} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
                <span>
                  {hospital.address?.street}{hospital.address?.area ? `, ${hospital.address.area}` : ''}, {translateTerm(hospital.address?.city)}, {translateTerm(hospital.address?.district)}{hospital.address?.state ? `, ${translateTerm(hospital.address.state)}` : ''}{hospital.address?.country ? `, ${hospital.address.country}` : ''} - {hospital.address?.pincode}
                </span>
              </p>

              {/* Contact Information */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px', fontSize: '0.8125rem', color: 'var(--text)', flexWrap: 'wrap' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <Phone size={13} style={{ color: 'var(--color-primary)' }} />
                  <span>{t('patient.hospitalDetails.generalPhone', { phone: hospital.phone })}</span>
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                  <Phone size={13} style={{ color: '#B83245' }} />
                  <span>{t('patient.hospitalDetails.emergencyPhone')} <strong>{hospital.emergencyPhone || '108'}</strong></span>
                </span>
                {hospital.email && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                    <Mail size={13} style={{ color: 'var(--text-muted)' }} />
                    <span>{hospital.email}</span>
                  </span>
                )}
              </div>

              <div style={{ marginTop: '8px', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                <strong>{t('patient.hospitalDetails.operatingHoursLabel')}</strong> {hospital.operatingHours || '24/7'}
              </div>
            </div>
          </div>

          {/* 9. BED CAPACITY (Explicitly labelled Reported Capacity + Last Updated) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'flex-end' }}>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <div style={{ backgroundColor: '#FAF6F7', border: '1px solid var(--border)', borderRadius: '14px', padding: '12px 16px', textAlign: 'center', minWidth: '126px' }}>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: '700' }}>
                  {t('patient.hospitalDetails.generalBeds')}
                </div>
                <div style={{ fontWeight: '800', fontSize: '1.25rem', color: 'var(--color-heading)', marginTop: '2px' }}>
                  {t('patient.hospitalDetails.openCount', { count: genCap.available ?? 0 })}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  {t('patient.hospitalDetails.totalCount', { count: genCap.total ?? 0 })} {'•'} {t('patient.hospitalDetails.occupiedCount', { count: genCap.occupied ?? Math.max(0, (genCap.total || 0) - (genCap.available || 0)) })}
                </div>
              </div>

              <div style={{ backgroundColor: '#FAF6F7', border: '1px solid var(--border)', borderRadius: '14px', padding: '12px 16px', textAlign: 'center', minWidth: '126px' }}>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: '700' }}>
                  {t('patient.hospitalDetails.icuBeds')}
                </div>
                <div style={{ fontWeight: '800', fontSize: '1.25rem', color: (icuCap.available ?? 0) > 0 ? '#15803D' : '#B83245', marginTop: '2px' }}>
                  {t('patient.hospitalDetails.openCount', { count: icuCap.available ?? 0 })}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  {t('patient.hospitalDetails.totalCount', { count: icuCap.total ?? 0 })} {'•'} {t('patient.hospitalDetails.occupiedCount', { count: icuCap.occupied ?? Math.max(0, (icuCap.total || 0) - (icuCap.available || 0)) })}
                </div>
              </div>
            </div>
            <div style={{ fontSize: '0.72rem', color: hospital.bedCapacity?.isStale ? '#B77A32' : 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Bed size={12} />
              <span>{t('patient.hospitalDetails.reportedCapacityNote')} {'•'} {t('patient.hospitalDetails.lastUpdatedText', { time: lastUpdatedText })}</span>
            </div>
          </div>
        </div>
      </section>

      {/* 4. DEPARTMENTS & SPECIALTIES + 7. CONSULTATION INFO + 8. EMERGENCY SERVICES */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
        <div style={{ backgroundColor: '#FFFFFF', borderRadius: '16px', border: '1px solid var(--border)', padding: '18px 20px' }}>
          <h3 style={{ margin: '0 0 10px 0', fontSize: '0.95rem', fontWeight: '800', color: 'var(--color-heading)' }}>
            {t('patient.hospitalDetails.departmentsTitle')}
          </h3>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '12px' }}>
            {departments.map((dept) => (
              <span key={dept} style={{ fontSize: '0.75rem', fontWeight: '600', padding: '3px 10px', borderRadius: '9999px', backgroundColor: '#FAF6F7', border: '1px solid var(--border)', color: 'var(--color-heading)' }}>
                {translateTerm(dept)}
              </span>
            ))}
          </div>
          {Array.isArray(hospital.facilities) && hospital.facilities.length > 0 && (
            <>
              <h4 style={{ margin: '0 0 6px 0', fontSize: '0.8rem', fontWeight: '700', color: 'var(--text-muted)' }}>
                {t('patient.hospitalDetails.facilitiesTitle')}
              </h4>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {hospital.facilities.map((fac) => (
                  <span key={fac} style={{ fontSize: '0.72rem', fontWeight: '600', padding: '2px 9px', borderRadius: '9999px', backgroundColor: '#FAF6F7', border: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                    {fac}
                  </span>
                ))}
              </div>
            </>
          )}
        </div>

        <div style={{ backgroundColor: '#FFFFFF', borderRadius: '16px', border: '1px solid var(--border)', padding: '18px 20px' }}>
          <h3 style={{ margin: '0 0 10px 0', fontSize: '0.95rem', fontWeight: '800', color: 'var(--color-heading)' }}>
            {t('patient.hospitalDetails.consultationInfoTitle')}
          </h3>
          <p style={{ margin: '0 0 8px 0', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
            {t('patient.hospitalDetails.modesLabel')}
          </p>
          <div style={{ fontSize: '0.78rem', color: 'var(--color-heading)', fontWeight: '600' }}>
            {t('patient.hospitalDetails.schemesAccepted')} {formatSchemeList(hospital.schemesSupported, t)}
          </div>
        </div>

        <div style={{ backgroundColor: '#FFFFFF', borderRadius: '16px', border: '1px solid var(--border)', padding: '18px 20px' }}>
          <h3 style={{ margin: '0 0 10px 0', fontSize: '0.95rem', fontWeight: '800', color: 'var(--color-heading)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <ShieldAlert size={16} style={{ color: '#B83245' }} />
            <span>{t('patient.hospitalDetails.emergencyServicesTitle')}</span>
          </h3>
          <p style={{ margin: '0 0 10px 0', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
            {hospital.emergencyAvailable ? t('patient.search.emergency247') : '-'}
          </p>
          <a
            href={`tel:${hospital.emergencyPhone || '108'}`}
            className="btn btn-sm btn-danger"
            style={{ borderRadius: '9999px', fontSize: '0.75rem', padding: '4px 12px', textDecoration: 'none' }}
          >
            {t('patient.hospitalDetails.dialEmergencyBtn')}
          </a>
        </div>
      </div>

      {/* 5. DOCTORS & QUALIFICATIONS + 6. APPOINTMENT AVAILABILITY + 10. BOOK APPOINTMENT */}
      <div id="book-appointment" style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 1fr) 1.8fr', gap: '24px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Specialists Card */}
          <div style={{ backgroundColor: '#FFFFFF', borderRadius: '18px', border: '1px solid var(--border)', padding: '22px', boxShadow: 'var(--shadow-card)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                {t('patient.hospitalDetails.specialistsTitle')}
              </h3>
              <span style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--text-muted)' }}>
                {t('patient.hospitalDetails.availableCount', { count: doctors.length })}
              </span>
            </div>

            {doctors.length === 0 ? (
              <div style={{ padding: '20px', textAlign: 'center', backgroundColor: '#FAF6F7', borderRadius: '12px', color: 'var(--text-muted)', fontSize: '0.8125rem' }}>
                {t('patient.hospitalDetails.noSpecialists')}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {doctors.map((doc) => {
                  const isSelected = selectedDoctor?._id === doc._id;
                  return (
                    <div
                      key={doc._id}
                      data-testid={`doctor-card-${doc._id}`}
                      onClick={() => {
                        setSelectedDoctor(doc);
                        setSelectedService(null);
                        const availSummary = data?.availabilitySummary || [];
                        const matchSummary = availSummary.find((a) => String(a._id?.doctorId || '') === String(doc._id));
                        if (matchSummary?.earliestDate) {
                          setSelectedDate(matchSummary.earliestDate);
                        }
                        const nextParams = Object.fromEntries(searchParams);
                        nextParams.doctorId = doc._id;
                        setSearchParams(nextParams, { replace: true });
                      }}
                      style={{
                        padding: '14px 16px',
                        borderRadius: '14px',
                        border: isSelected ? '2px solid var(--color-primary)' : '1px solid var(--border)',
                        backgroundColor: isSelected ? '#FAF6F7' : '#FFFFFF',
                        cursor: 'pointer'
                      }}
                    >
                      <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                        {doc.avatarSvg ? (
                          <img src={doc.avatarSvg} alt={doc.name} width={44} height={44} style={{ width: '44px', height: '44px', borderRadius: '50%', flexShrink: 0 }} />
                        ) : (
                          <div style={{ width: '44px', height: '44px', borderRadius: '50%', backgroundColor: '#F8DDE3', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                            <Stethoscope size={18} style={{ color: 'var(--color-primary)' }} />
                          </div>
                        )}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontWeight: '800', fontSize: '0.9375rem', color: 'var(--color-heading)' }}>
                            {localizeDisplayName(doc.name)}
                          </div>
                          <div style={{ fontSize: '0.8125rem', color: 'var(--color-primary)', fontWeight: '600' }}>
                            {translateTerm(doc.specialty)}
                          </div>
                        </div>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '6px' }}>
                        {doc.qualifications} {'•'} {t('patient.hospitalDetails.experienceYears', { years: doc.experienceYears || 5 })}
                      </div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                        {doc.regNumber
                          ? `${doc.regNumber} • ${t('common.status.DEMO_NOT_VERIFIED')}`
                          : t('common.status.DEMO_NOT_VERIFIED')}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px', paddingTop: '8px', borderTop: '1px solid #FAF6F7' }}>
                        <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)' }}>
                          {t('patient.hospitalDetails.feeLabel', { amount: formatNumber(doc.consultationFee || 500) })}
                        </span>
                        <span style={{ fontSize: '0.75rem', fontWeight: '600', color: isSelected ? 'var(--color-primary)' : 'var(--text-muted)' }}>
                          {isSelected ? t('patient.hospitalDetails.selected') : t('patient.hospitalDetails.select')}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Diagnostic Procedures Card */}
          <div style={{ backgroundColor: '#FFFFFF', borderRadius: '18px', border: '1px solid var(--border)', padding: '22px', boxShadow: 'var(--shadow-card)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                {t('patient.hospitalDetails.diagnosticsTitle')}
              </h3>
              <span style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--text-muted)' }}>
                {t('patient.hospitalDetails.listedCount', { count: services.length })}
              </span>
            </div>

            {services.length === 0 ? (
              <div style={{ padding: '20px', textAlign: 'center', backgroundColor: '#FAF6F7', borderRadius: '12px', color: 'var(--text-muted)', fontSize: '0.8125rem' }}>
                {t('patient.hospitalDetails.noDiagnostics')}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {services.map((srv) => {
                  const isSelected = selectedService?._id === srv._id;
                  return (
                    <div
                      key={srv._id}
                      onClick={() => {
                        setSelectedService(srv);
                        setSelectedDoctor(null);
                      }}
                      style={{
                        padding: '14px 16px',
                        borderRadius: '14px',
                        border: isSelected ? '2px solid var(--color-primary)' : '1px solid var(--border)',
                        backgroundColor: isSelected ? '#FAF6F7' : '#FFFFFF',
                        cursor: 'pointer'
                      }}
                    >
                      <div style={{ fontWeight: '800', fontSize: '0.9rem', color: 'var(--color-heading)' }}>{srv.name}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                        {translateTerm(srv.specialty)} {'•'} {translateTerm(srv.category)}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px', paddingTop: '8px', borderTop: '1px solid #FAF6F7' }}>
                        <span style={{ fontSize: '0.8125rem', fontWeight: '700', color: 'var(--color-heading)' }}>
                          {t('patient.hospitalDetails.costLabel', { amount: srv.price || 0 })}
                        </span>
                        <span style={{ fontSize: '0.75rem', fontWeight: '600', color: isSelected ? 'var(--color-primary)' : 'var(--text-muted)' }}>
                          {isSelected ? t('patient.hospitalDetails.selected') : t('patient.hospitalDetails.select')}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Real Slots Calendar (Zero Fake Slots) */}
        <div>
          <div style={{ backgroundColor: '#FFFFFF', borderRadius: '18px', border: '1px solid var(--border)', padding: '24px 26px', boxShadow: 'var(--shadow-card)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '12px', borderBottom: '1px solid var(--border)', paddingBottom: '16px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '800', color: 'var(--color-heading)' }}>
                  {t('patient.hospitalDetails.slotsFor', {
                    provider: localizeDisplayName(selectedDoctor?.name || '') || selectedService?.name || t('patient.hospitalDetails.selectedProviderFallback')
                  })}
                </h3>
                <p style={{ margin: '3px 0 0 0', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                  {t('patient.hospitalDetails.slotsSubtitle')}
                </p>
              </div>

              <input
                type="date"
                value={selectedDate}
                min={new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().split('T')[0]}
                onChange={(e) => setSelectedDate(e.target.value)}
                aria-label={t('patient.hospitalDetails.selectDateAria')}
                style={{
                  padding: '8px 14px',
                  borderRadius: '9999px',
                  border: '1px solid var(--border)',
                  backgroundColor: '#FFFFFF',
                  fontSize: '0.8125rem',
                  fontWeight: '600',
                  color: 'var(--text)',
                  cursor: 'pointer'
                }}
              />
            </div>

            {slotsLoading ? (
              <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>
                <div className="spinner" style={{ width: '32px', height: '32px', border: '3px solid var(--border)', borderTopColor: 'var(--color-primary)', borderRadius: '50%', animation: 'spin 0.8s linear infinite', margin: '0 auto 12px' }} />
                <span>{t('patient.hospitalDetails.checkingSlots')}</span>
              </div>
            ) : slots.length === 0 ? (
              <div data-testid="no-slots-empty" style={{ textAlign: 'center', padding: '36px 20px', backgroundColor: '#FAF6F7', borderRadius: '14px' }}>
                <Clock size={28} style={{ color: 'var(--text-muted)', margin: '0 auto 8px' }} />
                <p style={{ color: 'var(--color-heading)', fontWeight: '700', fontSize: '0.9375rem', margin: '0 0 4px 0' }}>
                  {t('patient.hospitalDetails.noSlotsTitle')}
                </p>
                <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                  {t('patient.hospitalDetails.noSlotsDesc')}
                </span>
              </div>
            ) : (
              <div>
                {[
                  {
                    label: t('patient.hospitalDetails.morningSlots'),
                    items: slots.filter((s) => parseInt(s.startTime.split(':')[0], 10) < 12)
                  },
                  {
                    label: t('patient.hospitalDetails.afternoonSlots'),
                    items: slots.filter((s) => {
                      const hr = parseInt(s.startTime.split(':')[0], 10);
                      return hr >= 12 && hr < 16;
                    })
                  },
                  {
                    label: t('patient.hospitalDetails.eveningSlots'),
                    items: slots.filter((s) => parseInt(s.startTime.split(':')[0], 10) >= 16)
                  }
                ].map(
                  (band) =>
                    band.items.length > 0 && (
                      <div key={band.label} style={{ marginBottom: '20px' }}>
                        <div style={{ fontSize: '0.75rem', fontWeight: '700', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '10px' }}>
                          {band.label}
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '10px' }}>
                          {band.items.map((slot) => {
                            const slotKey = slot._id || slot.id;
                            const isTimeBookable = isSlotBookableClient(slot);
                            const isAvail = slot.status === 'AVAILABLE' && isTimeBookable;
                            const isPastCutoff = slot.status === 'AVAILABLE' && !isTimeBookable;
                            const isSelected = Boolean(activeBookingSlot && (activeBookingSlot._id || activeBookingSlot.id) === slotKey);
                            const isBooked = slot.status === 'BOOKED' || slot.status === 'HOLD';
                            const statusLabel = isSelected
                              ? t('patient.hospitalDetails.selectedBadge')
                              : isAvail
                                ? t('patient.hospitalDetails.available')
                                : isPastCutoff
                                  ? t('patient.hospitalDetails.cutoffPassedBadge')
                                  : isBooked
                                    ? t('patient.hospitalDetails.bookedBadge')
                                    : t('patient.hospitalDetails.unavailableBadge');
                            const badgeBg = isSelected
                              ? '#FCE7F3'
                              : isAvail
                                ? '#DCFCE7'
                                : isBooked
                                  ? '#FEE2E2'
                                  : '#F3F4F6';
                            const badgeFg = isSelected
                              ? 'var(--color-primary)'
                              : isAvail
                                ? '#15803D'
                                : isBooked
                                  ? '#B83245'
                                  : 'var(--text-muted)';
                            return (
                              <button
                                key={slotKey}
                                type="button"
                                disabled={!isAvail}
                                onClick={() => setActiveBookingSlot(slot)}
                                style={{
                                  padding: '12px 14px',
                                  borderRadius: '12px',
                                  border: isSelected
                                    ? '2px solid var(--color-primary)'
                                    : isAvail
                                      ? '1.5px solid #F2B9CA'
                                      : '1px solid var(--border)',
                                  backgroundColor: isSelected ? '#FDF2F8' : isAvail ? '#FFFFFF' : '#FAF6F7',
                                  cursor: isAvail ? 'pointer' : 'not-allowed',
                                  opacity: isAvail || isSelected ? 1 : 0.72,
                                  display: 'flex',
                                  flexDirection: 'column',
                                  alignItems: 'center',
                                  gap: '4px'
                                }}
                              >
                                <span style={{ fontWeight: '800', fontSize: '0.875rem', color: isAvail ? 'var(--color-heading)' : 'var(--text-muted)' }}>
                                  {slot.startTime}
                                </span>
                                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                                  {t('patient.hospitalDetails.toTime', { endTime: slot.endTime })}
                                </span>
                                <span
                                  style={{
                                    padding: '2px 8px',
                                    borderRadius: '9999px',
                                    fontSize: '10px',
                                    fontWeight: '700',
                                    backgroundColor: badgeBg,
                                    color: badgeFg,
                                    marginTop: '2px'
                                  }}
                                >
                                  {statusLabel}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Booking Review Modal */}
      {activeBookingSlot && (
        <BookingReviewModal
          slot={activeBookingSlot}
          hospital={hospital}
          doctor={selectedDoctor}
          service={selectedService}
          onClose={() => setActiveBookingSlot(null)}
          onBookingSuccess={(booking) => {
            setActiveBookingSlot(null);
            setBookingSuccessMsg(
              t('patient.hospitalDetails.bookingSuccess', {
                ref: booking?.referenceNumber || t('patient.hospitalDetails.confirmedStatus')
              })
            );
            fetchSlots();
          }}
        />
      )}
    </div>
  );
}
