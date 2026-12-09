import { prisma } from '../db';
import { getSettingsMap } from './day-order.service';

export const DEMO_TIME_KEYS = {
  enabled: 'demo_time_override_enabled',
  cutoffA: 'demo_window_A_cutoff',
  reminderA: 'demo_window_A_reminder',
  lastReminderKey: 'demo_last_reminder_key',
} as const;

export function parseHHmmToMinutes(hhmm: string, fallbackMins: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!m) return fallbackMins;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return fallbackMins;
  return h * 60 + min;
}

export function minutesToHHmm(totalMinutes: number): string {
  const wrapped = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function addMinutesHHmm(hhmm: string, deltaMinutes: number, fallbackHHmm = '12:00'): string {
  const base = parseHHmmToMinutes(hhmm, parseHHmmToMinutes(fallbackHHmm, 720));
  return minutesToHHmm(base + deltaMinutes);
}

export function formatHHmm12h(hhmm: string): string {
  const mins = parseHHmmToMinutes(hhmm, 720);
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  if (h24 === 12 && m === 0) return '12:00 noon';
  if (h24 === 0 && m === 0) return '12:00 midnight';
  const suffix = h24 >= 12 ? 'p.m.' : 'a.m.';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function currentColomboHHmm(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Colombo',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const h = parts.find((p) => p.type === 'hour')?.value ?? '12';
  const m = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${h === '24' ? '00' : h}:${m}`;
}

export interface EffectiveScheduleState {
  source: 'DEMO' | 'ADMIN';
  demoEnabled: boolean;
  admin: {
    orderMode: string;
    cutoffA: string;
    deliveryA: string;
    cutoffB: string;
    deliveryB: string;
    reminderMinutes: number;
    reminderA: string;
  };
  demo: {
    cutoffA: string;
    reminderA: string;
    deliveryA: string;
    lastReminderKey: string;
  };
  effective: {
    source: 'DEMO' | 'ADMIN';
    orderMode: string;
    cutoffA: string;
    deliveryA: string;
    cutoffB: string;
    deliveryB: string;
    reminderA: string;
    reminderMinutes: number;
  };
}

/**
 * Resolves the active schedule for the whole system without ever overwriting Admin settings.
 * When the floating Demo Time panel is active, all order-closing and reminder-time rules
 * automatically adjust to the demo slot; switching back restores Admin's circular slot.
 */
export async function getEffectiveOrderSchedule(): Promise<EffectiveScheduleState> {
  const map = await getSettingsMap({
    order_mode: 'TWO_ORDERS',
    window_A_cutoff: '12:00',
    window_A_delivery: '14:00',
    window_B_cutoff: '07:00',
    window_B_delivery: '08:00',
    diet_reminder_minutes: '15',
    [DEMO_TIME_KEYS.enabled]: 'false',
    [DEMO_TIME_KEYS.cutoffA]: '12:00',
    [DEMO_TIME_KEYS.reminderA]: '11:45',
    [DEMO_TIME_KEYS.lastReminderKey]: '',
  });

  const adminRemMins = Math.max(1, parseInt(map.diet_reminder_minutes, 10) || 15);
  const adminCutoffA = map.window_A_cutoff || '12:00';
  const adminDeliveryA = map.window_A_delivery || '14:00';
  const adminReminderA = addMinutesHHmm(adminCutoffA, -adminRemMins, '11:45');

  const demoEnabled = map[DEMO_TIME_KEYS.enabled] === 'true';
  const demoCutoffA = map[DEMO_TIME_KEYS.cutoffA] || adminCutoffA;
  const demoReminderA = map[DEMO_TIME_KEYS.reminderA] || addMinutesHHmm(demoCutoffA, -15, '11:45');
  const demoDeliveryA = addMinutesHHmm(demoCutoffA, 120, '14:00');
  const demoRemMins = Math.max(
    0,
    parseHHmmToMinutes(demoCutoffA, 720) - parseHHmmToMinutes(demoReminderA, 705),
  );

  const source: 'DEMO' | 'ADMIN' = demoEnabled ? 'DEMO' : 'ADMIN';

  return {
    source,
    demoEnabled,
    admin: {
      orderMode: map.order_mode || 'TWO_ORDERS',
      cutoffA: adminCutoffA,
      deliveryA: adminDeliveryA,
      cutoffB: map.window_B_cutoff || '07:00',
      deliveryB: map.window_B_delivery || '08:00',
      reminderMinutes: adminRemMins,
      reminderA: adminReminderA,
    },
    demo: {
      cutoffA: demoCutoffA,
      reminderA: demoReminderA,
      deliveryA: demoDeliveryA,
      lastReminderKey: map[DEMO_TIME_KEYS.lastReminderKey] || '',
    },
    effective: demoEnabled
      ? {
          source: 'DEMO',
          orderMode: map.order_mode || 'TWO_ORDERS',
          cutoffA: demoCutoffA,
          deliveryA: demoDeliveryA,
          cutoffB: map.window_B_cutoff || '07:00',
          deliveryB: map.window_B_delivery || '08:00',
          reminderA: demoReminderA,
          reminderMinutes: demoRemMins,
        }
      : {
          source: 'ADMIN',
          orderMode: map.order_mode || 'TWO_ORDERS',
          cutoffA: adminCutoffA,
          deliveryA: adminDeliveryA,
          cutoffB: map.window_B_cutoff || '07:00',
          deliveryB: map.window_B_delivery || '08:00',
          reminderA: adminReminderA,
          reminderMinutes: adminRemMins,
        },
  };
}

export async function upsertSettingValue(
  key: string,
  value: string,
  userId: string,
  source = 'Demo Time Panel',
): Promise<void> {
  const latest = await prisma.setting.findFirst({
    where: { key },
    orderBy: { version: 'desc' },
    select: { version: true },
  });
  await prisma.setting.create({
    data: {
      key,
      value,
      version: (latest?.version ?? 0) + 1,
      source,
      changedByUserId: userId,
    },
  });
}
