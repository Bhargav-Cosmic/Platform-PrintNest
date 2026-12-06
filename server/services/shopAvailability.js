import { getPrintExecutionMode } from './printAgentMethod.js';

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function resolveActiveDeviceCapabilities(shop) {
  const mode = getPrintExecutionMode(shop);
  const statusObj = mode === 'interactive'
    ? (shop?.settings?.visual_agent?.status || {})
    : (shop?.agent_status || {});

  const hasDeviceTracking = Array.isArray(statusObj.selected_printers) || Array.isArray(statusObj.detected_printers);
  const detected = Array.isArray(statusObj.detected_printers) ? statusObj.detected_printers : [];
  const selected = Array.isArray(statusObj.selected_printers) ? statusObj.selected_printers : [];
  const configs = statusObj.device_configs || {};

  let printerCount = 0;
  let xeroxCount = 0;

  for (const name of selected) {
    const det = detected.find(d => d.name === name);
    if (det && (det.is_online === false || det.has_blocking_alert || ['offline', 'error'].includes(det.status?.state))) {
      continue;
    }
    const role = configs[name]?.device_type || det?.device_type || (/xerox/i.test(name) ? 'xerox' : 'printer');
    if (role === 'xerox') xeroxCount += 1;
    else printerCount += 1;
  }

  return {
    mode,
    statusObj,
    hasDeviceTracking,
    device_capabilities: {
      has_printer: hasDeviceTracking ? printerCount > 0 : true,
      has_xerox: hasDeviceTracking ? xeroxCount > 0 : true,
      printer_count: printerCount,
      xerox_count: xeroxCount
    }
  };
}

export function getShopAvailability(shop, now = new Date()) {
  const { statusObj, hasDeviceTracking, device_capabilities } = resolveActiveDeviceCapabilities(shop);

  if (!shop || shop.status !== 'active') return { available: false, open: false, accepting_orders: false, reason: 'Shop is not active.', device_capabilities };
  if (shop.settings?.accept_orders === false) return { available: false, open: false, accepting_orders: false, reason: 'This shop is not accepting orders right now.', status: 'not_accepting_orders', status_banner: 'Not Accepting Orders', device_capabilities };

  if (shop.settings?.temporary_closure?.active) {
    const reason = shop.settings.temporary_closure.reason || 'Shop is temporarily closed.';
    return {
      available: false,
      open: false,
      accepting_orders: false,
      reason,
      status: 'temporarily_closed',
      status_banner: 'Temporarily Closed',
      reopens_at: shop.settings.temporary_closure.reopens_at || null,
      device_capabilities
    };
  }

  const heartbeatAt = Date.parse(statusObj?.last_seen || '');
  const heartbeatTimeout = Number(shop.settings?.heartbeat_timeout_ms || 45_000);
  const agentOnline = Boolean(statusObj?.connected && Number.isFinite(heartbeatAt) && (now.getTime() - heartbeatAt <= heartbeatTimeout));
  if (!agentOnline) {
    return {
      available: false,
      open: false,
      accepting_orders: false,
      reason: 'Shop is offline. Please try to come back again.',
      status: 'offline',
      status_banner: 'Shop Offline · Please Try Again Later',
      device_capabilities: { ...device_capabilities, has_printer: false, has_xerox: false, printer_count: 0, xerox_count: 0 }
    };
  }

  if (hasDeviceTracking && (device_capabilities.printer_count + device_capabilities.xerox_count) === 0) {
    return {
      available: false,
      open: false,
      accepting_orders: false,
      reason: 'Shop is offline (no printer or Xerox device is selected and online). Please try to come back again.',
      status: 'no_devices',
      status_banner: 'Shop Offline · No Active Printer',
      device_capabilities
    };
  }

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

  return { available: true, open: true, accepting_orders: true, reason: null, status: 'open', status_banner: 'Open – Accepting Orders', device_capabilities };
}
