import { formatInTimeZone, toZonedTime } from 'date-fns-tz';

export const HOSPITAL_TZ = 'Asia/Colombo';

export function todayColomboDate(now?: Date): string {
  if (!now && process.env.NODE_ENV !== 'production') {
    const tt = process.env.DIETDESK_TIME_TRAVEL_DATE?.trim();
    if (tt && /^\d{4}-\d{2}-\d{2}$/.test(tt)) {
      return tt;
    }
  }
  return formatInTimeZone(now ?? new Date(), HOSPITAL_TZ, 'yyyy-MM-dd');
}

export function formatColomboDateDisplay(dateOrStr: Date | string): string {
  if (typeof dateOrStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateOrStr)) {
    const [y, m, d] = dateOrStr.split('-');
    return `${d}/${m}/${y}`;
  }
  return formatInTimeZone(new Date(dateOrStr), HOSPITAL_TZ, 'dd/MM/yyyy');
}

export function formatColomboTime(date: Date | string): string {
  return formatInTimeZone(new Date(date), HOSPITAL_TZ, 'h:mm a').replace('AM', 'a.m.').replace('PM', 'p.m.');
}

export function formatColomboDateTime(date: Date | string): string {
  return `${formatColomboDateDisplay(date)} ${formatColomboTime(date)}`;
}

export function getColomboWeekday(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1, 6, 0, 0));
  return toZonedTime(dt, HOSPITAL_TZ).getDay(); // 0=Sunday..6=Saturday
}

export function getColomboHourDecimal(now: Date = new Date()): number {
  const zoned = toZonedTime(now, HOSPITAL_TZ);
  return zoned.getHours() + zoned.getMinutes() / 60;
}

export function colomboDateTimeToUtc(dateStr: string, timeHHmm: string): Date {
  // Asia/Colombo is fixed UTC+05:30 (no DST)
  return new Date(`${dateStr}T${timeHHmm}:00+05:30`);
}
