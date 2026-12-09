import { NextRequest, NextResponse } from 'next/server';
import { OrderWindow } from '@prisma/client';
import { freezeWindow } from '@/server/services/day-order.service';
import { runDietReminders } from '@/server/services/reminders.service';
import { todayColomboDate } from '@/lib/time';
import { handleApiError } from '@/server/http';

/**
 * Vercel Cron endpoint for scheduled DietDesk jobs (Asia/Colombo).
 * Protected by CRON_SECRET Bearer token (automatically sent by Vercel Cron).
 */
export async function GET(req: NextRequest) {
  try {
    const expected = process.env.CRON_SECRET?.trim();
    if (!expected) {
      return NextResponse.json(
        { error: 'CRON_SECRET is not configured on the server.' },
        { status: 500 },
      );
    }
    const auth = req.headers.get('authorization');
    if (auth !== `Bearer ${expected}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const job = searchParams.get('job');
    const today = todayColomboDate();

    if (job === 'reminders') {
      const sent = await runDietReminders(today, OrderWindow.A, false);
      return NextResponse.json({ ok: true, job, dietDate: today, sentCount: sent.length });
    }

    if (job === 'freeze') {
      const frozen = await freezeWindow({ dietDate: today, window: OrderWindow.A, recovered: false });
      return NextResponse.json({
        ok: true,
        job,
        dietDate: today,
        alreadyFrozen: frozen.alreadyFrozen,
        snapshotId: frozen.snapshot.id,
      });
    }

    return NextResponse.json({ error: 'Specify ?job=reminders or ?job=freeze' }, { status: 400 });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/cron');
  }
}
