import { NextRequest, NextResponse } from 'next/server';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan, getAllowedWardFilter } from '@/server/rbac';
import { prisma } from '@/server/db';
import { handleApiError } from '@/server/http';
import { getActiveSpecialSituation } from '@/server/services/day-order.service';
import { todayColomboDate } from '@/lib/time';
import { sortWardsNaturally } from '@/lib/ward-sort';

function formatExtraQty(qty: number, unit: string): string {
  const u = (unit || 'unit').toLowerCase().trim();
  if (u === 'g') {
    const g = Math.round(qty);
    return g >= 1000 ? `${(g / 1000).toFixed(2)} kg (${g.toLocaleString('en-LK')} g)` : `${g.toLocaleString('en-LK')} g`;
  }
  if (u === 'kg') {
    const g = Math.round(qty * 1000);
    return g < 1000 ? `${g.toLocaleString('en-LK')} g (${qty.toFixed(2)} kg)` : `${qty.toFixed(2)} kg (${g.toLocaleString('en-LK')} g)`;
  }
  if (u === 'ml') {
    const ml = Math.round(qty);
    return ml >= 1000 ? `${(ml / 1000).toFixed(2)} L (${ml.toLocaleString('en-LK')} ml)` : `${ml.toLocaleString('en-LK')} ml`;
  }
  const clean = Number.isInteger(qty) ? qty.toLocaleString('en-LK') : Number(qty.toFixed(2)).toLocaleString('en-LK');
  return `${clean} ${unit || 'unit'}`;
}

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
            include: {
              dietEntries: { where: { validTo: null }, include: { dietType: true }, take: 1 },
              dietExtras: {
                where: { validTo: null },
                include: { foodItem: { select: { name: true } } },
              },
            },
          },
        },
        orderBy: { code: 'asc' },
      }),
      getActiveSpecialSituation(),
    ]);

    const wardExtras: Array<{
      wardId: string;
      wardCode: string;
      wardName: string;
      itemName: string;
      totalQty: number;
      unit: string;
      qtyDisplay: string;
      patientCount: number;
    }> = [];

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

      const exMap = new Map<string, { itemName: string; unit: string; totalQty: number; patientCount: number }>();
      for (const p of w.patients) {
        for (const ex of p.dietExtras) {
          const itemName = ex.foodItem?.name ?? (ex.otherItemText ? `Other: ${ex.otherItemText}` : null);
          if (!itemName) continue;
          const unit = ex.unit || 'unit';
          const key = `${itemName.toLowerCase()}::${unit.toLowerCase()}`;
          const prev = exMap.get(key) ?? { itemName, unit, totalQty: 0, patientCount: 0 };
          prev.totalQty += Number(ex.qty);
          prev.patientCount += 1;
          exMap.set(key, prev);
        }
      }
      const extras = [...exMap.values()]
        .sort((a, b) => a.itemName.localeCompare(b.itemName))
        .map((e) => ({
          itemName: e.itemName,
          totalQty: Number(e.totalQty.toFixed(2)),
          unit: e.unit,
          qtyDisplay: formatExtraQty(e.totalQty, e.unit),
          patientCount: e.patientCount,
        }));
      for (const e of extras) {
        wardExtras.push({ wardId: w.id, wardCode: w.code, wardName: w.name, ...e });
      }

      return {
        wardId: w.id,
        wardCode: w.code,
        wardName: w.name,
        eveningTea: countFor('EVENING_TEA'),
        dinner: countFor('DINNER'),
        morningTea: countFor('MORNING_TEA'),
        lunch: countFor('LUNCH'),
        extras,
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
      wardExtras,
      activeSituation,
      readyMadeOrder,
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/distribution');
  }
}
