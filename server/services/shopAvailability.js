const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export function getShopAvailability(shop, now = new Date()) {
  if (!shop || shop.status !== 'active') return { available: false, reason: 'Shop is not active.' };
  if (shop.settings?.accept_orders === false) return { available: false, reason: 'This shop is not accepting orders right now.', status: 'not_accepting_orders', status_banner: 'Not Accepting Orders' };

  if (shop.settings?.temporary_closure?.active) {
    const reason = shop.settings.temporary_closure.reason || 'Shop is temporarily closed.';
    return {
      available: false,
      reason,
      status: 'temporarily_closed',
      status_banner: 'Temporarily Closed',
      reopens_at: shop.settings.temporary_closure.reopens_at || null
    };
  }

  const heartbeatAt = Date.parse(shop.agent_status?.last_seen || '');
  const heartbeatTimeout = Number(shop.settings?.heartbeat_timeout_ms || 45_000);
  const agentOnline = Boolean(shop.agent_status?.connected && Number.isFinite(heartbeatAt) && (now.getTime() - heartbeatAt <= heartbeatTimeout));
  if (!agentOnline) return { available: false, reason: 'The print station is offline.', status: 'offline', status_banner: 'Printing Service Temporarily Unavailable' };

  const timeZone = shop.settings?.timezone || 'Asia/Kolkata';
  let localNow;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(now);
    localNow = Object.fromEntries(parts.map(part => [part.type, part.value]));
  } catch {
    return { available: false, reason: 'The shop timezone is not configured correctly.' };
  }

  const dayIndex = WEEKDAYS.findIndex(key => key.startsWith(localNow.weekday.toLowerCase()));
  const day = WEEKDAYS[dayIndex];
  const hours = shop.settings?.working_hours?.[day];

  // Helper to compute next opening string
  let nextOpening = null;
  for (let offset = 1; offset <= 7; offset++) {
    const nextDayKey = WEEKDAYS[(dayIndex + offset) % 7];
    const nextDayHours = shop.settings?.working_hours?.[nextDayKey];
    if (nextDayHours && !nextDayHours.closed) {
      const dayName = nextDayKey.charAt(0).toUpperCase() + nextDayKey.slice(1);
      nextOpening = `${dayName} at ${nextDayHours.open || '09:00'}`;
      break;
    }
  }

  if (!hours || hours.closed) {
    return {
      available: false,
      reason: 'The shop is currently closed.',
      status: 'closed',
      status_banner: nextOpening ? `Closed – Opens ${nextOpening}` : 'Closed',
      next_opening: nextOpening,
      next_opening_time: nextOpening
    };
  }

  const currentMinutes = Number(localNow.hour) * 60 + Number(localNow.minute);
  const [openHour, openMinute] = String(hours.open || '09:00').split(':').map(Number);
  const [closeHour, closeMinute] = String(hours.close || '21:00').split(':').map(Number);
  const opening = openHour * 60 + openMinute;
  const closing = closeHour * 60 + closeMinute;
  const withinHours = closing < opening
    ? currentMinutes >= opening || currentMinutes < closing
    : currentMinutes >= opening && currentMinutes < closing;

  if (!withinHours) {
    const banner = nextOpening ? `Closed – Opens ${nextOpening}` : `Closed – Opens at ${hours.open || '09:00'}`;
    return {
      available: false,
      reason: 'The shop is currently outside business hours.',
      status: 'closed',
      status_banner: banner,
      next_opening: nextOpening,
      next_opening_time: nextOpening
    };
  }

  return { available: true, reason: null, status: 'open', status_banner: 'Open – Accepting Orders' };
}
