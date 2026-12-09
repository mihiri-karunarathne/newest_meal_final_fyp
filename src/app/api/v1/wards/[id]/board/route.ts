import { NextRequest, NextResponse } from 'next/server';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan, isNutritionMoOnly } from '@/server/rbac';
import { writeAudit } from '@/server/audit';
import { handleApiError } from '@/server/http';
import { todayColomboDate } from '@/lib/time';
import { buildWardBoard } from '@/server/services/ward-board.service';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'diet:view', { wardId: id });
    const data = await buildWardBoard(id, { onlyNutritionReferred: isNutritionMoOnly(user) });
    return NextResponse.json(data);
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/wards/[id]/board');
  }
}

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    // MO "No change for remaining beds" audit confirmation
    const { id } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'diet:write', { wardId: id });

    await writeAudit({
      userId: user.id,
      action: 'WARD_DIETS_NO_CHANGE_CONFIRMED',
      entity: 'Ward',
      entityId: id,
      after: { dietDate: todayColomboDate() },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/wards/[id]/board');
  }
}
