import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { api, getApiErrorMessage } from '../services/api';
import { translateTerm, localizeDisplayName } from '../i18n/terms';
import { formatNumber, formatRelativeTime } from '../utils/formatters';
import { Phone, AlertTriangle, MapPin, RefreshCw, Clock } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import Button from '../components/ui/Button';

const EMERGENCY_CACHE_KEY = 'medibridge_emergency_cache_v1';
const REQUEST_TIMEOUT_MS = 5000;

function readEmergencyCache() {
  try {
    const raw = localStorage.getItem(EMERGENCY_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeEmergencyCache(hospitals, cachedAt) {
  try {
    localStorage.setItem(
      EMERGENCY_CACHE_KEY,
      JSON.stringify({
        hospitals,
        cachedAt: cachedAt instanceof Date ? cachedAt.toISOString() : String(cachedAt || new Date().toISOString())
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function resolveCapacityTimestamp(hospital) {
  const bedCap = hospital?.bedCapacity;
  if (!bedCap) return null;
  if (bedCap.lastUpdated) return bedCap.lastUpdated;
  if (bedCap.general?.lastUpdated || bedCap.icu?.lastUpdated) {
    const g = bedCap.general?.lastUpdated ? new Date(bedCap.general.lastUpdated).getTime() : Infinity;
    const icu = bedCap.icu?.lastUpdated ? new Date(bedCap.icu.lastUpdated).getTime() : Infinity;
    const minTs = Math.min(g, icu);
    if (Number.isFinite(minTs)) return new Date(minTs).toISOString();
  }
  if (typeof bedCap.minutesAgo === 'number') {
    return new Date(Date.now() - bedCap.minutesAgo * 60000).toISOString();
  }
  return null;
}

export default function EmergencyPage() {
  const { t } = useTranslation();
  const [hospitals, setHospitals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [district, setDistrict] = useState('');
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [usingCachedData, setUsingCachedData] = useState(false);
  const [lastCachedTime, setLastCachedTime] = useState(null);
  const [fetchError, setFetchError] = useState('');

  const fetchEmergencyHospitals = useCallback(async () => {
    setLoading(true);
    setFetchError('');
    setUsingCachedData(false);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const params = district ? { district } : { lat: 11.0168, lng: 76.9558 };
      const res = await api.get('/emergency/nearest', {
        params,
        timeout: REQUEST_TIMEOUT_MS,
        signal: controller.signal
      });
      if (res.data?.success && Array.isArray(res.data.data)) {
        setHospitals(res.data.data);
        const headerDate = res.headers?.date ? new Date(res.headers.date) : null;
        const snapshotTime = headerDate && !Number.isNaN(headerDate.getTime()) ? headerDate : new Date();
        setLastCachedTime(snapshotTime);
        if (!district) {
          writeEmergencyCache(res.data.data, snapshotTime);
        }
        return;
      }
      throw new Error(t('patient.emergency.loadErrorDesc'));
    } catch (netErr) {
      // Fall back cleanly to offline-bundle (5s timeout) and then localStorage snapshot
      const bundleController = new AbortController();
      const bundleTimer = setTimeout(() => bundleController.abort(), REQUEST_TIMEOUT_MS);
      try {
        const bundle = await api.get('/emergency/offline-bundle', {
          timeout: REQUEST_TIMEOUT_MS,
          signal: bundleController.signal
        });
        if (bundle.data?.centers && Array.isArray(bundle.data.centers) && bundle.data.centers.length > 0) {
          const generatedAt = bundle.data.generatedAt ? new Date(bundle.data.generatedAt) : new Date();
          const mapped = bundle.data.centers.map((c) => ({
            id: c.id || c._id,
            name: c.name,
            phone: c.phone || null,
            emergencyPhone: c.emergencyPhone || c.phone || null,
            address: c.address,
            bedCapacity: {
              ...c.bedCapacity,
              general: c.bedCapacity?.general,
              icu: c.bedCapacity?.icu,
              isStale: true
            }
          }));
          const filtered = district
            ? mapped.filter((m) => String(m.address?.district || '').toLowerCase().includes(district.toLowerCase()))
            : mapped;
          const displayList = filtered.length > 0 ? filtered : mapped;
          setLastCachedTime(generatedAt);
          setHospitals(displayList);
          setUsingCachedData(true);
          writeEmergencyCache(mapped, generatedAt);
          return;
        }
      } catch {
        // Proceed to localStorage fallback
      } finally {
        clearTimeout(bundleTimer);
      }

      const cachedSnapshot = readEmergencyCache();
      if (cachedSnapshot && Array.isArray(cachedSnapshot.hospitals) && cachedSnapshot.hospitals.length > 0) {
        const list = district
          ? cachedSnapshot.hospitals.filter((m) =>
              String(m.address?.district || '').toLowerCase().includes(district.toLowerCase())
            )
          : cachedSnapshot.hospitals;
        setHospitals(list.length > 0 ? list : cachedSnapshot.hospitals);
        setLastCachedTime(cachedSnapshot.cachedAt ? new Date(cachedSnapshot.cachedAt) : new Date());
        setUsingCachedData(true);
        return;
      }

      setHospitals([]);
      setFetchError(getApiErrorMessage(netErr, 'patient.emergency.loadErrorDesc'));
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
  }, [district, t]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      fetchEmergencyHospitals();
    };
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    fetchEmergencyHospitals();

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [fetchEmergencyHospitals]);

  const anyStaleHospital = hospitals.some((h) => {
    if (h.bedCapacity?.isStale) return true;
    const ts = resolveCapacityTimestamp(h);
    return ts ? Date.now() - new Date(ts).getTime() > 120 * 60000 : false;
  });

  return (
    <div className="main-content emergency-mode-container" style={{ maxWidth: '960px', margin: '0 auto' }}>
      <PageHeader
        title={t('patient.emergency.title')}
        subtitle={t('patient.emergency.subtitle')}
        breadcrumbs={[
          { label: t('patient.emergency.breadcrumbPlatform'), path: '/' },
          { label: t('patient.emergency.breadcrumbMode') }
        ]}
      />

      {/* 112 / 108 Emergency High-Contrast Action Banner */}
      <div
        style={{
          backgroundColor: 'var(--status-critical-solid)',
          color: 'var(--surface)',
          padding: '28px 24px',
          borderRadius: 'var(--radius-md)',
          textAlign: 'center',
          marginBottom: '24px'
        }}
      >
        <div style={{ fontSize: '0.875rem', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: '700', opacity: 0.95 }}>
          {t('patient.emergency.bannerEyebrow')}
        </div>
        <h1 style={{ color: 'var(--surface)', fontSize: '2.5rem', fontWeight: '800', margin: '8px 0', lineHeight: 1.15 }}>
          {t('patient.emergency.bannerTitle')}
        </h1>
        <p style={{ color: 'var(--surface)', fontSize: '0.9375rem', marginBottom: '20px', opacity: 0.9 }}>
          {t('patient.emergency.bannerSubtitle')}
        </p>

        <div style={{ display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <a
            href="tel:112"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '10px',
              backgroundColor: 'var(--surface)',
              color: 'var(--status-critical-solid)',
              fontSize: '1.125rem',
              padding: '12px 28px',
              borderRadius: 'var(--radius-sm)',
              fontWeight: '800',
              textDecoration: 'none',
              letterSpacing: '0.02em',
              border: '2px solid var(--surface)'
            }}
          >
            <Phone size={22} /> {t('patient.emergency.dialNowBtn')}
          </a>

          <a
            href="tel:108"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              backgroundColor: 'transparent',
              color: 'var(--surface)',
              fontSize: '1rem',
              padding: '12px 22px',
              borderRadius: 'var(--radius-sm)',
              fontWeight: '700',
              textDecoration: 'none',
              border: '2px solid var(--surface)'
            }}
          >
            <Phone size={18} /> {t('patient.emergency.dialAmbulanceBtn')}
          </a>
        </div>
      </div>

      {/* Offline or Cached Snapshot Alert */}
      {(isOffline || usingCachedData) && (
        <div
          role="alert"
          data-testid="emergency-offline-banner"
          style={{
            backgroundColor: 'var(--status-warning-bg)',
            border: '1px solid var(--status-warning-accent)',
            color: 'var(--status-warning-text)',
            padding: '12px 16px',
            borderRadius: 'var(--radius-sm)',
            marginBottom: '16px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '0.875rem'
          }}
        >
          <AlertTriangle size={20} style={{ flexShrink: 0 }} />
          <span>
            <strong>{t('patient.emergency.offlineAlertTitle')}</strong> {t('patient.emergency.offlineAlertBody')}
            {lastCachedTime && (
              <>
                {' '}({t('emergency:cachedUpdated', { ago: formatRelativeTime(lastCachedTime) })})
              </>
            )}
          </span>
        </div>
      )}

      {/* Stale Capacity Warning Banner when any hospital telemetry is >2 hours old */}
      {!loading && anyStaleHospital && !isOffline && (
        <div
          role="status"
          data-testid="emergency-stale-banner"
          style={{
            backgroundColor: '#FEF3C7',
            border: '1px solid #F59E0B',
            color: '#92400E',
            padding: '12px 16px',
            borderRadius: 'var(--radius-sm)',
            marginBottom: '20px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '0.8125rem'
          }}
        >
          <Clock size={18} style={{ flexShrink: 0 }} />
          <span>{t('patient.emergency.staleCapacityBanner')}</span>
        </div>
      )}

      {/* Manual District Entry Fallback */}
      <div
        className="card"
        style={{
          backgroundColor: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-md)',
          marginBottom: '20px',
          padding: '16px 20px',
          boxShadow: 'none'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <div style={{ fontSize: '1rem', fontWeight: '700', color: 'var(--color-heading)' }}>
              {t('patient.emergency.centersHeading')}
            </div>
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginTop: '2px' }}>
              {t('patient.emergency.centersSubheading')}
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', fontWeight: '500' }}>{t('patient.emergency.selectDistrict')}</span>
            <select
              className="form-select"
              style={{
                width: 'auto',
                padding: '6px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-control)',
                backgroundColor: 'var(--surface)',
                color: 'var(--text)',
                fontSize: '0.875rem'
              }}
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              aria-label={t('patient.emergency.filterAria')}
            >
              <option value="">{t('patient.emergency.districtDefault')}</option>
              <option value="Pollachi">{t('patient.emergency.districtPollachi')}</option>
              <option value="Salem">{t('patient.search.districts.Salem')}</option>
              <option value="Tiruppur">{t('patient.search.districts.Tiruppur')}</option>
              <option value="Chennai">{t('patient.search.districts.Chennai')}</option>
            </select>
          </div>
        </div>
      </div>

      {/* Emergency Centers List / Loading / Error+Retry */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)', fontSize: '0.9375rem' }}>
          {t('patient.emergency.locating')}
        </div>
      ) : fetchError ? (
        <div
          role="alert"
          data-testid="emergency-error-card"
          className="card"
          style={{
            backgroundColor: '#FEF2F2',
            border: '1px solid #FCA5A5',
            borderRadius: 'var(--radius-md)',
            padding: '28px 24px',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '12px'
          }}
        >
          <AlertTriangle size={28} style={{ color: '#B91C1C' }} />
          <div style={{ fontSize: '1.0625rem', fontWeight: '700', color: '#7F1D1D' }}>
            {t('patient.emergency.loadErrorTitle')}
          </div>
          <div style={{ fontSize: '0.875rem', color: '#991B1B', maxWidth: '480px' }}>
            {fetchError}
          </div>
          <Button
            type="button"
            variant="primary"
            data-testid="emergency-retry-btn"
            onClick={fetchEmergencyHospitals}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}
          >
            <RefreshCw size={15} />
            <span>{t('patient.emergency.retryBtn')}</span>
          </Button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {hospitals.map((h) => {
            const capacityTs = resolveCapacityTimestamp(h);
            const ageText = capacityTs ? formatRelativeTime(capacityTs) : '';
            const isStale = Boolean(
              h.bedCapacity?.isStale || (capacityTs && Date.now() - new Date(capacityTs).getTime() > 120 * 60000)
            );
            const directPhone = h.emergencyPhone || h.phone || null;

            return (
              <div
                key={h.id}
                data-testid={`emergency-hospital-card-${h.id}`}
                className="card"
                style={{
                  backgroundColor: 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderLeft: '4px solid var(--status-critical-solid)',
                  borderRadius: 'var(--radius-md)',
                  padding: '20px',
                  boxShadow: 'none'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <h3 style={{ margin: 0, fontSize: '1.1875rem', fontWeight: '700', color: 'var(--color-heading)' }}>
                        {localizeDisplayName(h.name)}
                      </h3>
                      {isStale && (
                        <span
                          data-testid="stale-capacity-badge"
                          style={{
                            fontSize: '0.7rem',
                            fontWeight: '700',
                            padding: '2px 8px',
                            borderRadius: 'var(--radius-sm)',
                            backgroundColor: '#FEF3C7',
                            color: '#92400E',
                            border: '1px solid #F59E0B'
                          }}
                        >
                          {t('patient.emergency.staleCapacityBadge')}
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '6px', fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <MapPin size={14} /> {translateTerm(h.address?.city)}, {translateTerm(h.address?.district)}
                      </span>
                      {h.distanceKm !== null && h.distanceKm !== undefined && (
                        <span style={{ fontWeight: '700', color: 'var(--text)' }}>
                          {'•'} {t('patient.emergency.kmAway', { distance: formatNumber(h.distanceKm) })}
                        </span>
                      )}
                    </div>
                  </div>

                  {directPhone && (
                    <a
                      href={`tel:${directPhone}`}
                      data-testid="call-casualty-link"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        backgroundColor: 'var(--status-critical-solid)',
                        color: 'var(--surface)',
                        fontSize: '0.875rem',
                        fontWeight: '700',
                        padding: '8px 16px',
                        borderRadius: 'var(--radius-sm)',
                        textDecoration: 'none'
                      }}
                    >
                      <Phone size={15} /> {t('patient.emergency.callCasualty', { phone: directPhone })}
                    </a>
                  )}
                </div>

                {/* Reported bed capacity metrics with localized age */}
                <div
                  style={{
                    display: 'flex',
                    gap: '20px',
                    backgroundColor: 'var(--surface)',
                    border: '1px solid var(--border)',
                    padding: '12px 16px',
                    borderRadius: 'var(--radius-sm)',
                    marginTop: '16px',
                    alignItems: 'center',
                    flexWrap: 'wrap'
                  }}
                >
                  <div>
                    <span style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      {t('patient.emergency.icuReported')}
                    </span>
                    <div
                      style={{
                        fontWeight: '700',
                        fontSize: '1.125rem',
                        marginTop: '2px',
                        color:
                          (h.bedCapacity?.icu?.available || 0) > 0
                            ? 'var(--status-success-text)'
                            : 'var(--status-critical-text)'
                      }}
                    >
                      {t('patient.emergency.openCount', { count: h.bedCapacity?.icu?.available || 0 })}
                    </div>
                  </div>

                  <div>
                    <span style={{ fontSize: '0.75rem', fontWeight: '600', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      {t('patient.emergency.generalReported')}
                    </span>
                    <div style={{ fontWeight: '700', fontSize: '1.125rem', marginTop: '2px', color: 'var(--text)' }}>
                      {t('patient.emergency.openCount', { count: h.bedCapacity?.general?.available || 0 })}
                    </div>
                  </div>

                  <div
                    data-testid="hospital-capacity-age"
                    style={{
                      fontSize: '0.75rem',
                      color: isStale ? '#92400E' : 'var(--status-warning-text)',
                      marginLeft: 'auto',
                      maxWidth: '380px',
                      lineHeight: '1.4'
                    }}
                  >
                    <strong>{t('patient.emergency.reportedCapacityLabel')}</strong>{' '}
                    {ageText
                      ? t('patient.emergency.capacityUpdatedAge', { ago: ageText })
                      : t('patient.emergency.defaultDisclaimer')}
                    {isStale && ` (${t('patient.emergency.staleCapacityNote')})`}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
