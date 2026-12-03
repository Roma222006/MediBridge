/**
 * Shared appointment booking navigation helper so all Patient Portal,
 * Discovery, Hospital Details, and Doctor selection CTAs route consistently
 * without falling back to the Dashboard root route.
 */
export function buildBookingUrl({ hospitalId = null, doctorId = null, action = 'book' } = {}) {
  const params = new URLSearchParams();
  if (action) params.set('action', action);
  if (doctorId) params.set('doctorId', String(doctorId));
  const query = params.toString();

  if (hospitalId) {
    return `/hospital/${encodeURIComponent(String(hospitalId))}${query ? `?${query}` : ''}#book-appointment`;
  }
  return `/discover${query ? `?${query}` : ''}`;
}

export function navigateToBooking(navigate, options = {}) {
  if (typeof navigate === 'function') {
    navigate(buildBookingUrl(options));
  }
}
