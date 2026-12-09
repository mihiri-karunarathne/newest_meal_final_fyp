import { NextRequest, NextResponse } from 'next/server';
import { OrderWindow } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';
import { todayColomboDate } from '@/lib/time';
import { freezeWindow } from '@/server/services/day-order.service';
import { runDietReminders } from '@/server/services/reminders.service';
import {
  currentColomboHHmm,
  DEMO_TIME_KEYS,
  getEffectiveOrderSchedule,
  parseHHmmToMinutes,
  upsertSettingValue,
} from '@/server/services/effective-schedule.service';

const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('select_source'),
    source: z.enum(['ADMIN', 'DEMO']),
  }),
  z.object({
    action: z.literal('update_demo_times'),
    cutoffA: z.string().regex(HHMM_RE, 'Enter a valid 24-hour order closing time (HH:mm)'),
    reminderA: z.string().regex(HHMM_RE, 'Enter a valid 24-hour reminder email time (HH:mm)'),
    enableDemo: z.boolean().optional().default(true),
  }),
  z.object({
    action: z.literal('trigger_reminders'),
  }),
  z.object({
    action: z.literal('trigger_freeze'),
  }),
  z.object({
    action: z.literal('tick'),
  }),
]);

export async function GET() {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'account:self');

    const now = new Date();
    const dietDate = todayColomboDate(now);
    const [schedule, snapshot, reminderCount] = await Promise.all([
      getEffectiveOrderSchedule(),
      prisma.snapshot.findUnique({
        where: { dietDate_window: { dietDate, window: OrderWindow.A } },
        select: { id: true, frozenAt: true },
      }),
      prisma.dietReminder.count({
        where: { dietDate, window: OrderWindow.A },
      }),
    ]);

    return NextResponse.json({
      dietDate,
      nowHHmm: currentColomboHHmm(now),
      windowFrozen: Boolean(snapshot),
      frozenAt: snapshot?.frozenAt?.toISOString() ?? null,
      reminderCountToday: reminderCount,
      ...schedule,
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/demo-time');
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'account:self');

    const body = parseBody(actionSchema, await req.json());
    const now = new Date();
    const dietDate = todayColomboDate(now);

    if (body.action === 'select_source') {
      const enabled = body.source === 'DEMO';
      await upsertSettingValue(DEMO_TIME_KEYS.enabled, enabled ? 'true' : 'false', user.id);
      await writeAudit({
        userId: user.id,
        action: 'DEMO_TIME_SOURCE_CHANGED',
        entity: 'Setting',
        entityId: 'demo-time',
        after: { source: body.source },
      });
      const schedule = await getEffectiveOrderSchedule();
      return NextResponse.json({ ok: true, dietDate, nowHHmm: currentColomboHHmm(now), ...schedule });
    }

    if (body.action === 'update_demo_times') {
      const remMins = parseHHmmToMinutes(body.reminderA, 705);
      const cutMins = parseHHmmToMinutes(body.cutoffA, 720);
      if (remMins > cutMins) {
        throw new AppError(
          'VALIDATION',
          'Reminder email sending time must be at or before the order closing time.',
          422,
          'reminderA',
        );
      }

      await upsertSettingValue(DEMO_TIME_KEYS.cutoffA, body.cutoffA, user.id);
      await upsertSettingValue(DEMO_TIME_KEYS.reminderA, body.reminderA, user.id);
      if (body.enableDemo) {
        await upsertSettingValue(DEMO_TIME_KEYS.enabled, 'true', user.id);
      }
      // Reset last reminder trigger key so the newly chosen demo reminder time can fire cleanly
      await upsertSettingValue(DEMO_TIME_KEYS.lastReminderKey, '', user.id);

      await writeAudit({
        userId: user.id,
        action: 'DEMO_TIME_UPDATED',
        entity: 'Setting',
        entityId: 'demo-time',
        after: {
          cutoffA: body.cutoffA,
          reminderA: body.reminderA,
          demoEnabled: body.enableDemo,
        },
      });
      const schedule = await getEffectiveOrderSchedule();
      return NextResponse.json({ ok: true, dietDate, nowHHmm: currentColomboHHmm(now), ...schedule });
    }

    if (body.action === 'trigger_reminders') {
      const sent = await runDietReminders(dietDate, OrderWindow.A, true, {
        actorUserId: user.id,
        trigger: 'MANUAL',
      });
      return NextResponse.json({ ok: true, sentCount: sent.length, dietDate });
    }

    if (body.action === 'trigger_freeze') {
      const frozen = (await freezeWindow({
        dietDate,
        window: OrderWindow.A,
        actorUserId: user.id,
      })) as {
        alreadyFrozen: boolean;
        order?: { docNo?: string } | null;
        snapshot?: { orders?: Array<{ docNo?: string }> };
      };
      const orderDocNo = frozen.order?.docNo ?? frozen.snapshot?.orders?.[0]?.docNo ?? null;
      return NextResponse.json({
        ok: true,
        alreadyFrozen: frozen.alreadyFrozen,
        orderDocNo,
        dietDate,
      });
    }

    // action === 'tick': auto-fire demo reminder and/or cut-off freeze when Colombo clock reaches demo times
    const schedule = await getEffectiveOrderSchedule();
    if (!schedule.demoEnabled) {
      return NextResponse.json({ ok: true, skipped: 'ADMIN_MODE', nowHHmm: currentColomboHHmm(now) });
    }

    const nowHHmm = currentColomboHHmm(now);
    const nowMins = parseHHmmToMinutes(nowHHmm, 0);
    const remMins = parseHHmmToMinutes(schedule.demo.reminderA, 705);
    const cutMins = parseHHmmToMinutes(schedule.demo.cutoffA, 720);
    const reminderKey = `${dietDate}@${schedule.demo.reminderA}`;

    let remindersFired = 0;
    let freezeFired = false;
    let frozenOrderDocNo: string | null = null;

    if (nowMins >= remMins && schedule.demo.lastReminderKey !== reminderKey) {
      const sent = await runDietReminders(dietDate, OrderWindow.A, true, {
        actorUserId: user.id,
        trigger: 'CRON',
      });
      remindersFired = sent.length;
      await upsertSettingValue(DEMO_TIME_KEYS.lastReminderKey, reminderKey, user.id);
    }

    if (nowMins >= cutMins) {
      const existingSnap = await prisma.snapshot.findUnique({
        where: { dietDate_window: { dietDate, window: OrderWindow.A } },
        select: { id: true },
      });
      if (!existingSnap) {
        const frozen = (await freezeWindow({
          dietDate,
          window: OrderWindow.A,
          actorUserId: user.id,
        })) as {
          alreadyFrozen: boolean;
          order?: { docNo?: string } | null;
          snapshot?: { orders?: Array<{ docNo?: string }> };
        };
        freezeFired = !frozen.alreadyFrozen;
        frozenOrderDocNo = frozen.order?.docNo ?? frozen.snapshot?.orders?.[0]?.docNo ?? null;
      }
    }

    return NextResponse.json({
      ok: true,
      nowHHmm,
      remindersFired,
      freezeFired,
      frozenOrderDocNo,
    });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/demo-time');
  }
}
