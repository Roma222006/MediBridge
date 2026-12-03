import React, { useState, useEffect, useRef, memo, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, getApiErrorMessage } from '../services/api';
import { socket } from '../services/socket';
import {
  Search,
  MapPin,
  Clock,
  SlidersHorizontal,
  Building2,
  AlertTriangle,
  Stethoscope,
  CheckCircle2,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  RefreshCw
} from 'lucide-react';
import { localizeDisplayName, translateTerm } from '../i18n/terms';
import { formatRelativeTime } from '../utils/formatters';

function buildFallbackLogoSvg(name, type = 'private') {
  const clean = String(name || 'MB').replace(/[^A-Za-z0-9\s]/g, ' ').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  const initials = parts.length >= 2 ? `${parts[0][0]}${parts[1][0]}`.toUpperCase() : (parts[0] || 'MB').slice(0, 2).toUpperCase();
  const badge =
    type === 'tertiary'
      ? 'TERTIARY'
      : type === 'district_hq'
        ? 'GOVT CARE'
        : type === 'phc'
          ? 'HEALTH CTR'
          : 'SPECIALTY';
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="84" viewBox="0 0 96 84">` +
    `<rect x="1" y="1" width="94" height="82" rx="14" fill="#FAF6F7" stroke="#F2B9CA" stroke-width="2"/>` +
    `<text x="48" y="47" text-anchor="middle" font-family="Manrope,Inter,sans-serif" font-size="22" font-weight="800" fill="#702B59">${initials}</text>` +
    `<rect x="18" y="63" width="60" height="14" rx="7" fill="#B83D83"/>` +
    `<text x="48" y="73" text-anchor="middle" font-family="Inter,sans-serif" font-size="7.5" font-weight="700" fill="#FFFFFF">${badge}</text>` +
    `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const HospitalCard = memo(function HospitalCard({ h, t }) {
  const typeLabel =
    h.type === 'tertiary'
      ? t('patient.search.tertiaryType')
      : h.type === 'district_hq'
        ? t('patient.search.districtType')
        : h.type === 'phc'
          ? t('patient.search.phcType')
          : t('patient.search.privateType');

  const lastUpdatedTs = h.bedCapacity?.lastUpdated || h.bedCapacity?.general?.lastUpdated;
  const lastUpdatedStr = lastUpdatedTs ? formatRelativeTime(lastUpdatedTs) : '-';

  return (
    <div
      data-testid={`hospital-card-${h.id}`}
      style={{
        backgroundColor: '#FFFFFF',
        border: '1px solid var(--border)',
        borderRadius: '18px',
        padding: '22px 24px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '20px',
        boxShadow: 'var(--shadow-card)',
        flexWrap: 'wrap'
      }}
    >
      {/* Left & Middle Info */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '18px', flex: '1 1 320px', minWidth: 0 }}>
        {/* Code-generated lightweight SVG Monogram */}
        <img
          src={h.logoSvg || buildFallbackLogoSvg(h.name, h.type)}
          alt={h.name}
          width={96}
          height={84}
          loading="lazy"
          decoding="async"
          style={{
            width: '96px',
            height: '84px',
            borderRadius: '14px',
            flexShrink: 0,
            border: '1px solid var(--border)',
            backgroundColor: '#FAF6F7'
          }}
        />

        {/* Core Information Group */}
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
            <h3
              style={{
                margin: 0,
                fontSize: '1.1rem',
                fontWeight: '800',
                color: 'var(--color-heading)',
                overflowWrap: 'anywhere'
              }}
            >
              {localizeDisplayName(h.name)}
            </h3>
            {h.isDemo ? (
              <span
                data-testid="hospital-demo-badge"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  fontSize: '0.6875rem',
                  fontWeight: '700',
                  padding: '2px 8px',
                  borderRadius: '9999px',
                  backgroundColor: '#FAF6F7',
                  color: 'var(--color-heading)',
                  border: '1px solid var(--border)'
                }}
              >
                <span>{t('patient.search.demoFacilityBadge')}</span>
              </span>
            ) : (
              h.isVerified && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '0.6875rem',
                    fontWeight: '700',
                    padding: '2px 8px',
                    borderRadius: '9999px',
                    backgroundColor: '#ECFDF5',
                    color: '#15803D',
                    border: '1px solid #A7F3D0'
                  }}
                >
                  <CheckCircle2 size={11} />
                  <span>{t('patient.search.verifiedBadge')}</span>
                </span>
              )
            )}
          </div>

          <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginBottom: '6px' }}>
            {typeLabel} {'•'} {h.address?.area ? `${h.address.area}, ` : ''}{translateTerm(h.address?.city || '')}, {translateTerm(h.address?.district || '')}{h.address?.state ? ` • ${translateTerm(h.address.state)}` : ''}
          </div>

          {/* Location Distance, Doctors Count, Consultation Fee */}
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px 14px', fontSize: '0.8125rem', color: 'var(--text)', marginBottom: '8px' }}>
            {h.distanceKm !== null && h.distanceKm !== undefined && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: 'var(--text-muted)' }}>
                <MapPin size={13} style={{ color: 'var(--color-primary)' }} />
                <span>{h.distanceKm} {t('patient.search.km')}</span>
              </span>
            )}
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: 'var(--color-heading)', fontWeight: '600' }}>
              <Stethoscope size={13} style={{ color: 'var(--color-primary)' }} />
              <span>{t('patient.search.doctorsAvailable', { count: h.doctorsCount || 0 })}</span>
            </span>
            {h.minPrice > 0 && (
              <span style={{ fontWeight: '700', color: 'var(--color-heading)' }}>
                {t('patient.search.fromFee', { amount: h.minPrice })}
              </span>
            )}
          </div>

          {/* Main Specialties Chips */}
          {Array.isArray(h.specialties) && h.specialties.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
              {h.specialties.map((sp) => (
                <span
                  key={sp}
                  style={{
                    fontSize: '0.7rem',
                    fontWeight: '600',
                    padding: '2px 9px',
                    borderRadius: '9999px',
                    backgroundColor: '#FAF6F7',
                    border: '1px solid var(--border)',
                    color: 'var(--color-heading)'
                  }}
                >
                  {translateTerm(sp)}
                </span>
              ))}
            </div>
          )}

          {/* Availability, Emergency & Freshness Row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {h.emergencyAvailable && (
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: '700',
                  padding: '3px 10px',
                  borderRadius: '9999px',
                  backgroundColor: '#FEE2E2',
                  color: '#B83245'
                }}
              >
                {t('patient.search.emergency247')}
              </span>
            )}

            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: '700',
                padding: '3px 10px',
                borderRadius: '9999px',
                backgroundColor: '#F8DDE3',
                color: 'var(--color-heading)'
              }}
              title={t('patient.search.reportedCapacity')}
            >
              {t('patient.search.icuOpen', { count: h.bedCapacity?.icu?.available || 0 })}
            </span>

            {h.nextAvailableSlot ? (
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: '700',
                  padding: '3px 10px',
                  borderRadius: '9999px',
                  backgroundColor: '#DCFCE7',
                  color: '#15803D'
                }}
              >
                {t('patient.search.nextSlot', { date: h.nextAvailableSlot.date, time: h.nextAvailableSlot.startTime })}
              </span>
            ) : (
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: '600',
                  padding: '3px 10px',
                  borderRadius: '9999px',
                  backgroundColor: '#F3F4F6',
                  color: 'var(--text-muted)'
                }}
              >
                {t('patient.search.noOpenSlots')}
              </span>
            )}

            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '0.7rem',
                fontWeight: '600',
                color: h.bedCapacity?.isStale ? '#B77A32' : 'var(--text-muted)'
              }}
            >
              <Clock size={12} />
              <span>{t('patient.search.reportedCapacity')} {'•'} {t('patient.search.lastUpdated', { time: lastUpdatedStr })}</span>
              {h.bedCapacity?.isStale && (
                <span style={{ padding: '1px 6px', borderRadius: '9999px', backgroundColor: '#FEF3C7', color: '#92400E', fontWeight: '700' }}>
                  {t('patient.search.staleTelemetry')}
                </span>
              )}
            </span>
          </div>
        </div>
      </div>

      {/* Right Action CTAs */}
      <div style={{ flex: '0 1 210px', maxWidth: '100%', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'stretch' }}>
        <Link
          to={`/hospital/${h.id}#book-appointment`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            backgroundColor: 'var(--color-primary)',
            color: '#FFFFFF',
            padding: '10px 14px',
            borderRadius: '9999px',
            fontSize: '0.84rem',
            fontWeight: '700',
            textDecoration: 'none',
            boxShadow: '0 2px 8px rgba(184, 61, 131, 0.25)',
            maxWidth: '100%',
            boxSizing: 'border-box',
            whiteSpace: 'normal',
            overflowWrap: 'anywhere',
            textAlign: 'center',
            lineHeight: '1.25'
          }}
        >
          <CalendarPlus size={15} style={{ flexShrink: 0 }} />
          <span>{t('patient.search.bookAppointmentBtn')}</span>
        </Link>
        <Link
          to={`/hospital/${h.id}`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            backgroundColor: '#FAF6F7',
            color: 'var(--color-heading)',
            border: '1px solid var(--border)',
            padding: '8px 14px',
            borderRadius: '9999px',
            fontSize: '0.8125rem',
            fontWeight: '700',
            textDecoration: 'none',
            maxWidth: '100%',
            boxSizing: 'border-box',
            whiteSpace: 'normal',
            overflowWrap: 'anywhere',
            textAlign: 'center',
            lineHeight: '1.25'
          }}
        >
          {t('patient.search.viewDetails')}
        </Link>
      </div>
    </div>
  );
});

export default function SearchPage() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const isBookingAction = searchParams.get('action') === 'book';
  const [hospitals, setHospitals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState(null);

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedState, setSelectedState] = useState('all');
  const [selectedDistrict, setSelectedDistrict] = useState('all');
  const [selectedSpecialty, setSelectedSpecialty] = useState('all');
  const [selectedType, setSelectedType] = useState('all');
  const [emergencyOnly, setEmergencyOnly] = useState('all');
  const [availabilityFilter, setAvailabilityFilter] = useState('all');
  const [sortBy, setSortBy] = useState('distance');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);

  // Default reference coordinates: Coimbatore (11.0168, 76.9558)
  const [userLocation] = useState({ lat: 11.0168, lng: 76.9558 });
  const abortControllerRef = useRef(null);

  // 300ms debounce on free-text search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      setDebouncedQuery(query.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  const fetchHospitals = useCallback(async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setErrorMsg(null);
    try {
      const params = {
        sortBy,
        page,
        limit: 25
      };
      if (selectedState === 'all' && selectedDistrict === 'all' && !debouncedQuery) {
        params.lat = userLocation.lat;
        params.lng = userLocation.lng;
        params.radiusKm = 1500;
      }
      if (selectedState !== 'all') params.state = selectedState;
      if (selectedDistrict !== 'all') params.district = selectedDistrict;
      if (selectedSpecialty !== 'all') params.specialty = selectedSpecialty;
      if (selectedType !== 'all') params.type = selectedType;
      if (emergencyOnly === 'only') params.emergency = 'true';
      if (availabilityFilter !== 'all') params.availability = availabilityFilter;
      if (debouncedQuery) params.query = debouncedQuery;

      const res = await api.get('/search', { params, signal: controller.signal });
      if (res.data?.success) {
        setHospitals(res.data.data || []);
        setHasMore(Boolean(res.data.pagination?.hasMore));
      }
    } catch (err) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') {
        return;
      }
      setErrorMsg(getApiErrorMessage(err));
    } finally {
      if (abortControllerRef.current === controller) {
        setLoading(false);
      }
    }
  }, [userLocation.lat, userLocation.lng, selectedState, selectedDistrict, selectedSpecialty, selectedType, emergencyOnly, availabilityFilter, sortBy, page, debouncedQuery]);

  useEffect(() => {
    fetchHospitals();
    return () => {
      if (abortControllerRef.current) abortControllerRef.current.abort();
    };
  }, [fetchHospitals]);

  // Real-time bed updates with clean unmount cleanup
  useEffect(() => {
    if (!socket) return;
    const handleBedUpdate = ({ hospitalId, bedCapacity }) => {
      setHospitals((prev) =>
        prev.map((h) => {
          if (h.id === hospitalId) {
            return {
              ...h,
              bedCapacity: {
                ...h.bedCapacity,
                general: { ...h.bedCapacity.general, available: bedCapacity.general.available },
                icu: { ...h.bedCapacity.icu, available: bedCapacity.icu.available },
                lastUpdated: new Date().toISOString(),
                isStale: false
              }
            };
          }
          return h;
        })
      );
    };

    socket.on('hospital_bed_changed', handleBedUpdate);
    return () => {
      socket.off('hospital_bed_changed', handleBedUpdate);
    };
  }, []);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    setDebouncedQuery(query.trim());
  };

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto', padding: '24px 20px 48px 20px' }}>
      {/* Header */}
      <div style={{ marginBottom: '20px' }}>
        <h1
          style={{
            margin: '0 0 6px 0',
            fontSize: '1.75rem',
            fontWeight: '800',
            color: 'var(--color-heading)',
            fontFamily: 'var(--font-heading)'
          }}
        >
          {t('patient.search.title')}
        </h1>
        <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>
          {t('patient.search.subtitle')}
        </p>
      </div>

      {isBookingAction && (
        <div
          data-testid="booking-guide-banner"
          style={{
            marginBottom: '16px',
            padding: '12px 16px',
            borderRadius: '14px',
            backgroundColor: '#F8DDE3',
            border: '1px solid #F2B9CA',
            color: 'var(--color-heading)',
            fontSize: '0.875rem',
            fontWeight: '700',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}
        >
          <CalendarPlus size={16} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
          <span>{t('patient.search.bookingGuideBanner')}</span>
        </div>
      )}

      {/* Filter Bar Row */}
      <form
        onSubmit={handleSearchSubmit}
        style={{
          backgroundColor: '#FFFFFF',
          border: '1px solid var(--border)',
          borderRadius: '16px',
          padding: '14px 16px',
          marginBottom: '22px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          boxShadow: 'var(--shadow-card)'
        }}
      >
        {/* Quick Regional Location Pills: Coimbatore, Bangalore, Kerala */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {[
            { id: 'all', label: t('patient.search.allLocations'), state: 'all', district: 'all' },
            { id: 'coimbatore', label: t('patient.search.quickCoimbatore'), state: 'Tamil Nadu', district: 'Coimbatore' },
            { id: 'bangalore', label: t('patient.search.quickBangalore'), state: 'Karnataka', district: 'Bengaluru' },
            { id: 'kerala', label: t('patient.search.quickKerala'), state: 'Kerala', district: 'all' }
          ].map((loc) => {
            const isActive =
              (loc.id === 'all' && selectedState === 'all' && selectedDistrict === 'all') ||
              (loc.id !== 'all' && selectedState === loc.state && (loc.district === 'all' || selectedDistrict === loc.district));
            return (
              <button
                key={loc.id}
                type="button"
                data-testid={`quick-loc-${loc.id}`}
                onClick={() => {
                  setPage(1);
                  setSelectedState(loc.state);
                  setSelectedDistrict(loc.district);
                }}
                style={{
                  padding: '5px 14px',
                  borderRadius: '9999px',
                  border: isActive ? '1px solid var(--color-primary)' : '1px solid var(--border)',
                  backgroundColor: isActive ? 'var(--color-primary)' : '#FAF6F7',
                  color: isActive ? '#FFFFFF' : 'var(--color-heading)',
                  fontSize: '0.78rem',
                  fontWeight: '700',
                  cursor: 'pointer'
                }}
              >
                {loc.label}
              </button>
            );
          })}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {/* Debounced Text Search */}
          <div style={{ position: 'relative', flex: '1 1 260px' }}>
            <Search
              size={17}
              style={{
                position: 'absolute',
                left: '14px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)'
              }}
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('patient.search.placeholder')}
              aria-label={t('patient.search.placeholder')}
              style={{
                width: '100%',
                height: '42px',
                padding: '0 16px 0 40px',
                borderRadius: '9999px',
                border: '1px solid var(--border)',
                backgroundColor: '#FFFFFF',
                fontSize: '0.875rem',
                outline: 'none',
                color: 'var(--text)'
              }}
            />
          </div>

          {/* State */}
          <select
            value={selectedState}
            onChange={(e) => {
              setPage(1);
              setSelectedState(e.target.value);
              setSelectedDistrict('all');
            }}
            aria-label={t('patient.search.allStates')}
            className="form-select"
            style={{ width: 'auto', minWidth: '140px', height: '42px', borderRadius: '9999px', fontSize: '0.8125rem', fontWeight: '600' }}
          >
            <option value="all">{t('patient.search.allStates')}</option>
            <option value="Tamil Nadu">{t('patient.search.states.Tamil Nadu')}</option>
            <option value="Karnataka">{t('patient.search.states.Karnataka')}</option>
            <option value="Kerala">{t('patient.search.states.Kerala')}</option>
          </select>

          {/* District / City */}
          <select
            value={selectedDistrict}
            onChange={(e) => {
              setPage(1);
              setSelectedDistrict(e.target.value);
            }}
            aria-label={t('patient.search.allDistricts')}
            className="form-select"
            style={{ width: 'auto', minWidth: '150px', height: '42px', borderRadius: '9999px', fontSize: '0.8125rem', fontWeight: '600' }}
          >
            <option value="all">{t('patient.search.allDistricts')}</option>
            {(selectedState === 'all' || selectedState === 'Karnataka') && (
              <>
                <option value="Bengaluru">{t('patient.search.districts.Bengaluru')}</option>
                <option value="Mysuru">{t('patient.search.districts.Mysuru')}</option>
                <option value="Mangaluru">{t('patient.search.districts.Mangaluru')}</option>
              </>
            )}
            {(selectedState === 'all' || selectedState === 'Kerala') && (
              <>
                <option value="Kochi">{t('patient.search.districts.Kochi')}</option>
                <option value="Ernakulam">{t('patient.search.districts.Ernakulam')}</option>
                <option value="Thrissur">{t('patient.search.districts.Thrissur')}</option>
                <option value="Kozhikode">{t('patient.search.districts.Kozhikode')}</option>
                <option value="Thiruvananthapuram">{t('patient.search.districts.Thiruvananthapuram')}</option>
                <option value="Kollam">{t('patient.search.districts.Kollam')}</option>
                <option value="Kottayam">{t('patient.search.districts.Kottayam')}</option>
                <option value="Palakkad">{t('patient.search.districts.Palakkad')}</option>
                <option value="Kannur">{t('patient.search.districts.Kannur')}</option>
                <option value="Malappuram">{t('patient.search.districts.Malappuram')}</option>
              </>
            )}
            {(selectedState === 'all' || selectedState === 'Tamil Nadu') && (
              <>
                <option value="Coimbatore">{t('patient.search.districts.Coimbatore')}</option>
                <option value="Chennai">{t('patient.search.districts.Chennai')}</option>
                <option value="Madurai">{t('patient.search.districts.Madurai')}</option>
                <option value="Tiruppur">{t('patient.search.districts.Tiruppur')}</option>
                <option value="Erode">{t('patient.search.districts.Erode')}</option>
                <option value="Salem">{t('patient.search.districts.Salem')}</option>
                <option value="Pollachi">{t('patient.search.districts.Pollachi')}</option>
                <option value="Nilgiris">{t('patient.search.districts.Nilgiris')}</option>
                <option value="Thanjavur">{t('patient.search.districts.Thanjavur')}</option>
              </>
            )}
          </select>

          {/* Search Submit Button */}
          <button
            type="submit"
            style={{
              height: '42px',
              padding: '0 20px',
              borderRadius: '9999px',
              border: 'none',
              backgroundColor: 'var(--color-primary)',
              color: '#FFFFFF',
              fontSize: '0.875rem',
              fontWeight: '700',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer'
            }}
          >
            <SlidersHorizontal size={15} />
            <span>{t('patient.search.searchBtn')}</span>
          </button>
        </div>

        {/* Secondary Structured Filters: Specialty, Hospital Type, Availability, Sort */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <select
            value={selectedSpecialty}
            onChange={(e) => {
              setPage(1);
              setSelectedSpecialty(e.target.value);
            }}
            aria-label={t('patient.search.allSpecialties')}
            className="form-select"
            style={{ width: 'auto', minWidth: '150px', height: '36px', borderRadius: '9999px', fontSize: '0.8rem' }}
          >
            <option value="all">{t('patient.search.allSpecialties')}</option>
            <option value="Cardiology">{translateTerm('Cardiology')}</option>
            <option value="Radiology">{translateTerm('Radiology')}</option>
            <option value="Neurology">{translateTerm('Neurology')}</option>
            <option value="Orthopedics">{translateTerm('Orthopedics')}</option>
            <option value="General Medicine">{translateTerm('General Medicine')}</option>
            <option value="Pediatrics">{translateTerm('Pediatrics')}</option>
            <option value="Nephrology">{translateTerm('Nephrology')}</option>
            <option value="Oncology">{translateTerm('Oncology')}</option>
            <option value="Dermatology">{translateTerm('Dermatology')}</option>
          </select>

          <select
            value={selectedType}
            onChange={(e) => {
              setPage(1);
              setSelectedType(e.target.value);
            }}
            aria-label={t('patient.search.allTypes')}
            className="form-select"
            style={{ width: 'auto', minWidth: '140px', height: '36px', borderRadius: '9999px', fontSize: '0.8rem' }}
          >
            <option value="all">{t('patient.search.allTypes')}</option>
            <option value="tertiary">{t('patient.search.tertiaryType')}</option>
            <option value="district_hq">{t('patient.search.districtType')}</option>
            <option value="private">{t('patient.search.privateType')}</option>
            <option value="phc">{t('patient.search.phcType')}</option>
          </select>

          <select
            value={emergencyOnly}
            onChange={(e) => {
              setPage(1);
              setEmergencyOnly(e.target.value);
            }}
            aria-label={t('patient.search.allEmergency')}
            className="form-select"
            style={{ width: 'auto', minWidth: '150px', height: '36px', borderRadius: '9999px', fontSize: '0.8rem' }}
          >
            <option value="all">{t('patient.search.allEmergency')}</option>
            <option value="only">{t('patient.search.emergencyOnly')}</option>
          </select>

          <select
            value={availabilityFilter}
            onChange={(e) => {
              setPage(1);
              setAvailabilityFilter(e.target.value);
            }}
            aria-label={t('patient.search.allAvailability')}
            className="form-select"
            style={{ width: 'auto', minWidth: '145px', height: '36px', borderRadius: '9999px', fontSize: '0.8rem' }}
          >
            <option value="all">{t('patient.search.allAvailability')}</option>
            <option value="has_slots">{t('patient.search.slotsAvailableOnly')}</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => {
              setPage(1);
              setSortBy(e.target.value);
            }}
            aria-label={t('patient.search.sortDistance')}
            className="form-select"
            style={{ width: 'auto', minWidth: '160px', height: '36px', borderRadius: '9999px', fontSize: '0.8rem' }}
          >
            <option value="distance">{t('patient.search.sortDistance')}</option>
            <option value="next_slot">{t('patient.search.sortNextSlot')}</option>
            <option value="price">{t('patient.search.sortPrice')}</option>
          </select>
        </div>
      </form>

      {/* Real Pending Skeleton (Only while API is actually in flight) */}
      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid var(--border)',
                borderRadius: '18px',
                padding: '22px 24px',
                minHeight: '116px',
                display: 'flex',
                alignItems: 'center',
                gap: '16px'
              }}
            >
              <div style={{ width: '96px', height: '84px', borderRadius: '14px', backgroundColor: '#F5ECEF' }} />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ width: '48%', height: '18px', borderRadius: '6px', backgroundColor: '#F5ECEF' }} />
                <div style={{ width: '70%', height: '14px', borderRadius: '6px', backgroundColor: '#FAF6F7' }} />
              </div>
            </div>
          ))}
        </div>
      ) : errorMsg ? (
        <div style={{ padding: '36px', textAlign: 'center', backgroundColor: '#FFFFFF', borderRadius: '18px', border: '1px solid var(--border)' }}>
          <AlertTriangle size={32} style={{ color: '#B83245', margin: '0 auto 10px' }} />
          <p style={{ color: 'var(--color-heading)', fontWeight: '700', marginBottom: '12px' }}>{errorMsg}</p>
          <button type="button" className="btn btn-sm btn-primary" onClick={fetchHospitals}>
            <RefreshCw size={14} /> {t('common.actions.retryAction')}
          </button>
        </div>
      ) : hospitals.length === 0 ? (
        <div style={{ padding: '48px', textAlign: 'center', backgroundColor: '#FFFFFF', borderRadius: '18px', border: '1px solid var(--border)', boxShadow: 'var(--shadow-card)' }}>
          <Building2 size={36} style={{ color: 'var(--text-muted)', margin: '0 auto 12px auto' }} />
          <h3 style={{ margin: '0 0 4px 0', color: 'var(--color-heading)', fontSize: '1.125rem' }}>{t('patient.search.noHospitalsTitle')}</h3>
          <p style={{ color: 'var(--text-muted)', margin: '0 0 16px 0', fontSize: '0.875rem' }}>{t('patient.search.noHospitalsDesc')}</p>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => {
              setQuery('');
              setDebouncedQuery('');
              setSelectedState('all');
              setSelectedDistrict('all');
              setSelectedSpecialty('all');
              setSelectedType('all');
              setEmergencyOnly('all');
              setAvailabilityFilter('all');
              setPage(1);
            }}
          >
            {t('patient.search.clearFilters')}
          </button>
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {hospitals.map((h) => (
              <HospitalCard key={h.id} h={h} t={t} />
            ))}
          </div>

          {/* Pagination Bar */}
          {(page > 1 || hasMore) && (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '12px', marginTop: '24px' }}>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={15} /> {t('patient.search.prevPage')}
              </button>
              <span style={{ fontSize: '0.875rem', fontWeight: '700', color: 'var(--color-heading)' }}>
                {t('patient.search.pageInfo', { page })}
              </span>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                disabled={!hasMore}
                onClick={() => setPage((p) => p + 1)}
              >
                {t('patient.search.nextPage')} <ChevronRight size={15} />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
