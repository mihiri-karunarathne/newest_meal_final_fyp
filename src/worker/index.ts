import PgBoss from 'pg-boss';
import { EmailKind, OrderWindow, Role } from '@prisma/client';
import { prisma } from '../server/db';
import { logger } from '../server/logger';
import { freezeWindow } from '../server/services/day-order.service';
import { runDietReminders } from '../server/services/reminders.service';
import { sendDietDeskEmail } from '../server/email/mailer';
import { todayColomboDate } from '../lib/time';

async function updateHeartbeat() {
  await prisma.workerHeartbeat.upsert({
    where: { id: 'main-worker' },
    update: { lastSeen: new Date(), meta: { pid: process.pid } },
    create: { id: 'main-worker', lastSeen: new Date(), meta: { pid: process.pid } },
  });
}

async function checkStandbyExpiry() {
  const warnDays = 30;
  const now = new Date();
  const threshold = new Date(now.getTime() + warnDays * 24 * 60 * 60 * 1000);
  const expiring = await prisma.standbyArrangement.findMany({
    where: { active: true, validTo: { lte: threshold, gte: now } },
    include: { vendorSupplier: true },
  });
  if (expiring.length === 0) return;

  const admins = await prisma.user.findMany({
    where: { active: true, email: { not: null }, roles: { some: { role: Role.ADMIN } } },
  });
  const to = admins.map((a) => a.email!).filter(Boolean);
  if (to.length === 0) return;

  for (const arr of expiring) {
    const validToStr = arr.validTo.toISOString().slice(0, 10);
    await sendDietDeskEmail({
      emailCode: 'E-06',
      kind: EmailKind.ALERT,
      to,
      subject: `Standby meal contract ${arr.contractRef} ends on ${validToStr}`,
      titleLine: `Standby meal contract ${arr.contractRef} expiring`,
      introText: `The standby ready-made meal arrangement with ${arr.vendorSupplier.name} ends on ${validToStr}. Without an active arrangement the hospital cannot order ready-made meals in a special situation.`,
      actionButton: { label: 'Open standby meals', href: `${process.env.APP_URL || 'http://localhost:3000'}/standby` },
      relatedId: arr.id,
    });
  }
}

async function startWorker() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    logger.error('DATABASE_URL is required for worker');
    process.exit(1);
  }

  const boss = new PgBoss({ connectionString: databaseUrl });
  boss.on('error', (err) => logger.error({ err }, 'pg-boss error'));

  await boss.start();
  logger.info('DietDesk pg-boss worker started');

  await updateHeartbeat();
  const hbTimer = setInterval(() => {
    updateHeartbeat().catch((err) => logger.warn({ err }, 'Heartbeat update failed'));
  }, 30_000);

  // Create queues
  const queues = [
    'diet-reminder-a',
    'diet-reminder-b',
    'freeze-window-a',
    'freeze-window-b',
    'freeze-watchdog-a',
    'freeze-watchdog-b',
    'standby-expiry-check',
  ];
  for (const q of queues) {
    await boss.createQueue(q);
  }

  // Register cron schedules (Asia/Colombo = UTC+05:30 -> 11:45 LKT = 06:15 UTC, 12:00 LKT = 06:30 UTC, 06:45 LKT = 01:15 UTC, 07:00 LKT = 01:30 UTC)
  await boss.schedule('diet-reminder-a', '15 6 * * *', {}, { tz: 'UTC' });
  await boss.schedule('freeze-window-a', '30 6 * * *', {}, { tz: 'UTC' });
  await boss.schedule('freeze-watchdog-a', '32 6 * * *', {}, { tz: 'UTC' });
  await boss.schedule('diet-reminder-b', '15 1 * * *', {}, { tz: 'UTC' });
  await boss.schedule('freeze-window-b', '30 1 * * *', {}, { tz: 'UTC' });
  await boss.schedule('freeze-watchdog-b', '32 1 * * *', {}, { tz: 'UTC' });
  await boss.schedule('standby-expiry-check', '0 3 * * *', {}, { tz: 'UTC' });

  await boss.work('diet-reminder-a', async () => {
    const today = todayColomboDate();
    await runDietReminders(today, OrderWindow.A);
    logger.info({ today }, 'Completed diet-reminder-a');
  });

  await boss.work('diet-reminder-b', async () => {
    const today = todayColomboDate();
    await runDietReminders(today, OrderWindow.B);
    logger.info({ today }, 'Completed diet-reminder-b');
  });

  await boss.work('freeze-window-a', async () => {
    const today = todayColomboDate();
    await freezeWindow({ dietDate: today, window: OrderWindow.A, recovered: false });
    logger.info({ today }, 'Completed freeze-window-a');
  });

  await boss.work('freeze-window-b', async () => {
    const today = todayColomboDate();
    await freezeWindow({ dietDate: today, window: OrderWindow.B, recovered: false });
    logger.info({ today }, 'Completed freeze-window-b');
  });

  await boss.work('freeze-watchdog-a', async () => {
    const today = todayColomboDate();
    const res = await freezeWindow({ dietDate: today, window: OrderWindow.A, recovered: true });
    if (!res.alreadyFrozen) {
      logger.warn({ today }, 'Watchdog recovered missed Window A freeze');
    }
  });

  await boss.work('freeze-watchdog-b', async () => {
    const today = todayColomboDate();
    const res = await freezeWindow({ dietDate: today, window: OrderWindow.B, recovered: true });
    if (!res.alreadyFrozen) {
      logger.warn({ today }, 'Watchdog recovered missed Window B freeze');
    }
  });

  await boss.work('standby-expiry-check', async () => {
    await checkStandbyExpiry();
  });

  const shutdown = async () => {
    clearInterval(hbTimer);
    await boss.stop();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startWorker().catch((err) => {
  logger.error({ err }, 'Worker crashed on startup');
  process.exit(1);
});
