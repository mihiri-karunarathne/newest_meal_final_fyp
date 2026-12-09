import { NextRequest, NextResponse } from 'next/server';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan, getAllowedWardFilter } from '@/server/rbac';
import { prisma } from '@/server/db';
import { handleApiError } from '@/server/http';
import { getActiveSpecialSituation } from '@/server/services/day-order.service';
import { todayColomboDate } from '@/lib/time';
import { sortWardsNaturally } from '@/lib/ward-sort';

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'distribution:view');

    const { searchParams } = new URL(req.url);
    const dietDate = searchParams.get('date') || todayColomboDate();
    const allowedWards = getAllowedWardFilter(user);

    const [wards, activeSituation] = await Promise.all([
      prisma.ward.findMany({
        where: { active: true, ...(allowedWards ? { id: { in: allowedWards } } : {}) },
        include: {
          patients: {
            where: { dischargedAt: null },
            include: { dietEntries: { where: { validTo: null }, include: { dietType: true }, take: 1 } },
          },
        },
        orderBy: { code: 'asc' },
      }),
      getActiveSpecialSituation(),
    ]);

    const cookedRows = sortWardsNaturally(wards).map((w) => {
      const countFor = (slot: 'EVENING_TEA' | 'DINNER' | 'MORNING_TEA' | 'LUNCH') => {
        let full = 0;
        let half = 0;
        let special = 0;
        for (const p of w.patients) {
          const d = p.dietEntries[0];
          if (!d || d.allFromHome) continue;
          if (slot === 'LUNCH' && d.lunchFromHome) continue;
          if (slot === 'DINNER' && d.dinnerFromHome) continue;
          if (d.dietTypeCode !== 'NF' && d.dietTypeCode !== 'NH') special++;
          else if (d.portion === 'HALF' || d.dietTypeCode === 'NH') half++;
          else full++;
        }
        return { full, half, special };
      };
      return {
        wardId: w.id,
        wardName: w.name,
        eveningTea: countFor('EVENING_TEA'),
        dinner: countFor('DINNER'),
        morningTea: countFor('MORNING_TEA'),
        lunch: countFor('LUNCH'),
      };
    });

    const readyMadeOrder = activeSituation
      ? await prisma.order.findFirst({
          where: { specialSituationId: activeSituation.id },
          include: {
            readyMadeLines: { include: { ward: true, packetType: true } },
            readyMadeExtras: { include: { standbyExtraItem: true } },
          },
          orderBy: { createdAt: 'desc' },
        })
      : null;

    return NextResponse.json({
      dietDate,
      cookedRows,
      activeSituation,
      readyMadeOrder,
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/distribution');
  }
}
