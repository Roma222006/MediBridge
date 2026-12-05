import React, { useState, useEffect, useCallback } from 'react';
import { Bell, CheckCircle, AlertTriangle, Calendar, Send, Bed, Check, Clock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { api } from '../../services/api';
import { socket } from '../../services/socket';

function mapNotificationCategory(type) {
  if (type === 'REFERRAL_NEW' || type === 'REFERRAL_STATUS') return 'Referrals';
  if (type === 'LEAVE_STATUS' || type === 'REASSIGNMENT_OUTCOME') return 'Leave & Cover';
  if (type === 'HOSPITAL_APPROVAL') return 'Employment & Facility';
  return 'Appointments & Schedule';
}

export default function NotificationsView({ onToast }) {
  const { t } = useTranslation();
  const [filterCategory, setFilterCategory] = useState('All');
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const loadNotifications = useCallback(async () => {
    try {
      setLoading(true);
      const res = await api.get('/admin/notifications');
      if (res.data?.success) {
        const items = (res.data.data || []).map((n) => ({
          ...n,
          id: n._id,
          category: mapNotificationCategory(n.type),
          read: Boolean(n.isRead)
        }));
        setNotifications(items);
        setUnreadCount(res.data.unreadCount ?? items.filter((i) => !i.read).length);
      }
    } catch (err) {
      if (onToast) {
        onToast({
          type: 'error',
          text: err.response?.data?.error?.message || t('admin.notifications.loadFailed')
        });
      }
    } finally {
      setLoading(false);
    }
  }, [onToast, t]);

  useEffect(() => {
    loadNotifications();
    const refresh = () => loadNotifications();
    socket.on('new_referral_received', refresh);
    socket.on('doctor_leave_announced', refresh);
    socket.on('appointment_updated', refresh);
    return () => {
      socket.off('new_referral_received', refresh);
      socket.off('doctor_leave_announced', refresh);
      socket.off('appointment_updated', refresh);
    };
  }, [loadNotifications]);

  const handleMarkAllRead = async () => {
    try {
      await api.patch('/admin/notifications/read-all', {});
      await loadNotifications();
      window.dispatchEvent(new Event('medibridge:notifications-updated'));
      if (onToast) onToast({ type: 'success', text: t('admin.notifications.allHospitalOperationalNotificationsMarked') });
    } catch (err) {
      if (onToast) onToast({ type: 'error', text: err.response?.data?.error?.message || t('admin.notifications.updateFailed') });
    }
  };

  const handleToggleRead = async (item) => {
    try {
      await api.patch(`/admin/notifications/${item.id}/read`, { isRead: !item.read });
      await loadNotifications();
      window.dispatchEvent(new Event('medibridge:notifications-updated'));
    } catch (err) {
      if (onToast) onToast({ type: 'error', text: err.response?.data?.error?.message || t('admin.notifications.updateFailed') });
    }
  };

  const filtered = notifications.filter((n) => {
    if (filterCategory === 'All') return true;
    return n.category === filterCategory;
  });

  const getCategoryIcon = (cat) => {
    switch (cat) {
      case 'Referrals':
        return <Send size={18} style={{ color: '#0284C7' }} />;
      case 'Leave & Cover':
        return <Calendar size={18} style={{ color: '#B77A32' }} />;
      case 'Employment & Facility':
        return <Bed size={18} style={{ color: 'var(--color-primary)' }} />;
      default:
        return <Bell size={18} style={{ color: 'var(--color-heading)' }} />;
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.75rem', fontWeight: '800', color: 'var(--color-heading)', margin: '0 0 4px 0' }}>
            {t('admin.notifications.hospitalOperationalNotificationCenter')}
          </h1>
          <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-muted)' }}>
            {t('admin.notifications.realEventAlertsSubtitle')}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ padding: '6px 12px', borderRadius: '6px', backgroundColor: '#FEF3C7', color: '#92400E', fontSize: '0.8125rem', fontWeight: '700' }}>
            {`${unreadCount} ${t('admin.notifications.unreadCountLabel')}`}
          </span>
          <button
            type="button"
            onClick={handleMarkAllRead}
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
            <Check size={14} /> {t('admin.notifications.markAllAsRead')}
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {[
          { key: 'All', label: t('admin.notifications.filterAll') },
          { key: 'Referrals', label: t('admin.notifications.filterReferrals') },
          { key: 'Leave & Cover', label: t('admin.notifications.filterLeaveCover') },
          { key: 'Employment & Facility', label: t('admin.notifications.filterFacility') },
          { key: 'Appointments & Schedule', label: t('admin.notifications.filterAppointments') }
        ].map((cat) => (
          <button
            key={cat.key}
            type="button"
            onClick={() => setFilterCategory(cat.key)}
            style={{
              padding: '8px 16px',
              borderRadius: '6px',
              border: filterCategory === cat.key ? 'none' : '1px solid var(--border)',
              backgroundColor: filterCategory === cat.key ? 'var(--color-primary)' : '#FFFFFF',
              color: filterCategory === cat.key ? '#FFFFFF' : 'var(--color-heading)',
              fontSize: '0.8125rem',
              fontWeight: '700',
              cursor: 'pointer'
            }}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {!loading && filtered.length === 0 ? (
          <div style={{ padding: '24px', borderRadius: '6px', border: '1px solid var(--border)', backgroundColor: '#FFFFFF', textAlign: 'center', fontSize: '0.875rem', color: 'var(--text-muted)' }}>
            {t('admin.notifications.emptyNotifications')}
          </div>
        ) : (
          filtered.map((n) => (
            <div
              key={n.id}
              className="card"
              style={{
                backgroundColor: n.read ? '#FFFFFF' : '#FAF6F7',
                border: `1px solid ${n.read ? 'var(--border)' : 'var(--color-primary)'}`,
                borderRadius: 'var(--radius-card)',
                padding: '16px 20px',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '16px'
              }}
            >
              <div
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  backgroundColor: '#FAF6F7',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  marginTop: '2px'
                }}
              >
                {n.priority === 'CRITICAL' ? <AlertTriangle size={18} style={{ color: '#B83245' }} /> : getCategoryIcon(n.category)}
              </div>

              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '4px' }}>
                  <span style={{ fontWeight: '800', fontSize: '0.9375rem', color: 'var(--color-heading)' }}>
                    {n.title}
                  </span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <Clock size={12} /> {n.ageDisplay}
                  </span>
                </div>
                <p style={{ margin: '0 0 10px 0', fontSize: '0.875rem', color: 'var(--text)', lineHeight: '1.45' }}>
                  {n.message}
                </p>
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                  <span
                    style={{
                      fontSize: '0.7rem',
                      fontWeight: '700',
                      padding: '2px 8px',
                      borderRadius: '6px',
                      backgroundColor: '#F3F4F6',
                      color: 'var(--color-heading)'
                    }}
                  >
                    {n.category}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleToggleRead(n)}
                    style={{
                      padding: '3px 10px',
                      borderRadius: '6px',
                      border: '1px solid var(--border)',
                      backgroundColor: '#FFFFFF',
                      fontSize: '0.75rem',
                      fontWeight: '600',
                      cursor: 'pointer'
                    }}
                  >
                    {n.read ? t('admin.notifications.markUnread') : t('admin.notifications.markRead')}
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
