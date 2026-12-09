import { NextRequest, NextResponse } from 'next/server';
import { DistributionMarkStatus, MealSlot } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { todayColomboDate } from '@/lib/time';
import { sortWardsNaturally } from '@/lib/ward-sort';

const DISPATCH_SLOTS: MealSlot[] = [
  MealSlot.EVENING_TEA,
  MealSlot.DINNER,
  MealSlot.MORNING_TEA,
  MealSlot.LUNCH,
];

const SLOT_LABELS: Record<string, string> = {
  EVENING_TEA: 'Evening tea (2:30 PM)',
  DINNER: 'Dinner (5:30 PM)',
  MORNING_TEA: 'Morning tea (6:30 AM)',
  LUNCH: 'Lunch (11:30 AM)',
  DAY_SPLIT: 'Extra items (Health 32)',
};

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

function formatPortionSummary(
  c: { full: number; half: number; special: number },
  packetParts: string[],
  extraParts: string[],
): { summary: string; totalPortions: number } {
  const totalPortions = c.full + c.half + c.special;
  const mealParts: string[] = [];
  if (c.full > 0) mealParts.push(`${c.full} full`);
  if (c.half > 0) mealParts.push(`${c.half} half`);
  if (c.special > 0) mealParts.push(`${c.special} special`);

  const segments: string[] = [];
  if (mealParts.length > 0) segments.push(mealParts.join(' + '));
  if (packetParts.length > 0) segments.push(`Packets: ${packetParts.join(', ')}`);
  if (extraParts.length > 0) segments.push(`Extras: ${extraParts.join(', ')}`);

  return {
    summary: segments.length > 0 ? segments.join(' · ') : 'No meals scheduled',
    totalPortions,
  };
}

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'distribution:view');

    const { searchParams } = new URL(req.url);
    const today = todayColomboDate();
    const rawDate = searchParams.get('date');
    const dietDate = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : today;
    const isToday = dietDate === today;

    const [wards, savedMarks, pastDateRows, snapshot, readyMadeOrders] = await Promise.all([
      prisma.ward.findMany({
        where: { active: true },
        select: { id: true, code: true, name: true },
        orderBy: { code: 'asc' },
      }),
      prisma.kitchenDistributionMark.findMany({
        where: { dietDate },
        include: {
          markedBy: { select: { id: true, fullName: true } },
        },
      }),
      prisma.kitchenDistributionMark.groupBy({
        by: ['dietDate'],
        _count: { _all: true },
        orderBy: { dietDate: 'desc' },
        take: 60,
      }),
      prisma.snapshot.findFirst({
        where: { dietDate },
        include: {
          lines: {
            select: {
              wardId: true,
              dietTypeCode: true,
              portion: true,
              slots: true,
              extras: true,
            },
          },
        },
        orderBy: { frozenAt: 'desc' },
      }),
      prisma.order.findMany({
        where: { dietDate, type: 'URGENT_READY_MADE' },
        include: {
          readyMadeLines: {
            include: { packetType: { select: { name: true } } },
          },
        },
      }),
    ]);

    // Map ready-made packets by wardId + mealSlot
    const packetsByKey = new Map<string, string[]>();
    const packetQtyByKey = new Map<string, number>();
    for (const ord of readyMadeOrders) {
      for (const rl of ord.readyMadeLines) {
        const key = `${rl.wardId}:${rl.mealSlot}`;
        const list = packetsByKey.get(key) ?? [];
        list.push(`${rl.qty} × ${rl.packetType.name}`);
        packetsByKey.set(key, list);
        packetQtyByKey.set(key, (packetQtyByKey.get(key) ?? 0) + rl.qty);
      }
    }

    // Build expected portion & extra counts per ward × slot
    const countsByKey = new Map<string, { full: number; half: number; special: number }>();
    const extrasByWard = new Map<
      string,
      Map<string, { itemName: string; unit: string; totalQty: number; patientCount: number }>
    >();
    const addWardExtra = (wardId: string, itemName: string, qty: number, unit: string) => {
      const wMap = extrasByWard.get(wardId) ?? new Map();
      const key = `${itemName.toLowerCase()}::${(unit || 'unit').toLowerCase()}`;
      const prev = wMap.get(key) ?? { itemName, unit: unit || 'unit', totalQty: 0, patientCount: 0 };
      prev.totalQty += Number(qty || 1);
      prev.patientCount += 1;
      wMap.set(key, prev);
      extrasByWard.set(wardId, wMap);
    };
    const ensureCount = (wardId: string, slot: MealSlot) => {
      const key = `${wardId}:${slot}`;
      let cur = countsByKey.get(key);
      if (!cur) {
        cur = { full: 0, half: 0, special: 0 };
        countsByKey.set(key, cur);
      }
      return cur;
    };

    let dataSource: 'SNAPSHOT' | 'LIVE' | 'SAVED_ONLY' = 'SAVED_ONLY';

    if (snapshot && snapshot.lines.length > 0) {
      dataSource = 'SNAPSHOT';
      for (const sl of snapshot.lines) {
        if (!sl.dietTypeCode) continue;
        const slotList = Array.isArray(sl.slots) ? (sl.slots as string[]) : [];
        for (const slot of DISPATCH_SLOTS) {
          if (!slotList.includes(slot)) continue;
          const cur = ensureCount(sl.wardId, slot);
          if (sl.dietTypeCode !== 'NF' && sl.dietTypeCode !== 'NH') cur.special++;
          else if (sl.portion === 'HALF' || sl.dietTypeCode === 'NH') cur.half++;
          else cur.full++;
        }
        if (Array.isArray(sl.extras)) {
          for (const ex of sl.extras as Array<{ foodItemName?: string; qty?: number; unit?: string }>) {
            if (!ex?.foodItemName) continue;
            addWardExtra(sl.wardId, ex.foodItemName, Number(ex.qty ?? 1), ex.unit || 'unit');
          }
        }
      }
    } else if (isToday) {
      dataSource = 'LIVE';
      const activePatients = await prisma.patient.findMany({
        where: { dischargedAt: null },
        select: {
          wardId: true,
          dietEntries: {
            where: { validTo: null },
            select: {
              dietTypeCode: true,
              portion: true,
              allFromHome: true,
              lunchFromHome: true,
              dinnerFromHome: true,
            },
            take: 1,
          },
          dietExtras: {
            where: { validTo: null },
            select: {
              qty: true,
              unit: true,
              otherItemText: true,
              foodItem: { select: { name: true } },
            },
          },
        },
      });
      for (const p of activePatients) {
        const d = p.dietEntries[0];
        if (d && !d.allFromHome) {
          for (const slot of DISPATCH_SLOTS) {
            if (slot === MealSlot.LUNCH && d.lunchFromHome) continue;
            if (slot === MealSlot.DINNER && d.dinnerFromHome) continue;
            const cur = ensureCount(p.wardId, slot);
            if (d.dietTypeCode !== 'NF' && d.dietTypeCode !== 'NH') cur.special++;
            else if (d.portion === 'HALF' || d.dietTypeCode === 'NH') cur.half++;
            else cur.full++;
          }
        }
        if (p.dietExtras.length > 0) {
          for (const ex of p.dietExtras) {
            const name = ex.foodItem?.name ?? (ex.otherItemText ? `Other: ${ex.otherItemText}` : null);
            if (!name) continue;
            addWardExtra(p.wardId, name, Number(ex.qty), ex.unit);
          }
        }
      }
    }

    const markByKey = new Map(savedMarks.map((m) => [`${m.wardId}:${m.mealSlot}`, m]));
    const sortedWards = sortWardsNaturally(wards);

    const rows: Array<{
      wardId: string;
      wardCode: string;
      wardName: string;
      mealSlot: MealSlot;
      mealLabel: string;
      full: number;
      half: number;
      special: number;
      totalPortions: number;
      packetCount: number;
      expectedSummary: string;
      extras: Array<{ itemName: string; totalQty: number; unit: string; qtyDisplay: string; patientCount: number }>;
      status: DistributionMarkStatus;
      note: string | null;
      markedByName: string | null;
      markedAt: string | null;
    }> = [];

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

    for (const w of sortedWards) {
      const wExtrasMap = extrasByWard.get(w.id);
      const structuredExtras = wExtrasMap
        ? [...wExtrasMap.values()]
            .sort((a, b) => a.itemName.localeCompare(b.itemName))
            .map((e) => ({
              itemName: e.itemName,
              totalQty: Number(e.totalQty.toFixed(2)),
              unit: e.unit,
              qtyDisplay: formatExtraQty(e.totalQty, e.unit),
              patientCount: e.patientCount,
            }))
        : [];

      for (const e of structuredExtras) {
        wardExtras.push({
          wardId: w.id,
          wardCode: w.code,
          wardName: w.name,
          ...e,
        });
      }

      const extraParts = structuredExtras.map((e) => `${e.itemName}: ${e.qtyDisplay}`);

      for (const slot of DISPATCH_SLOTS) {
        const key = `${w.id}:${slot}`;
        const saved = markByKey.get(key);
        const c = countsByKey.get(key) ?? { full: 0, half: 0, special: 0 };
        const packetParts = packetsByKey.get(key) ?? [];
        const packetCount = packetQtyByKey.get(key) ?? 0;
        const computed = formatPortionSummary(c, packetParts, []);

        const totalPortions =
          dataSource === 'SAVED_ONLY' && saved
            ? saved.totalPortions
            : computed.totalPortions + packetCount;
        const expectedSummary =
          dataSource === 'SAVED_ONLY' && saved
            ? saved.expectedSummary
            : computed.summary;

        rows.push({
          wardId: w.id,
          wardCode: w.code,
          wardName: w.name,
          mealSlot: slot,
          mealLabel: SLOT_LABELS[slot] || slot,
          full: c.full,
          half: c.half,
          special: c.special,
          totalPortions,
          packetCount,
          expectedSummary,
          extras: structuredExtras,
          status: saved?.status ?? DistributionMarkStatus.PENDING,
          note: saved?.note ?? null,
          markedByName: saved?.markedBy?.fullName ?? null,
          markedAt: saved?.markedAt?.toISOString() ?? null,
        });
      }

      // Dedicated Extra items (Health 32) dispatch row per ward so Kitchen can see & mark extras separately too!
      const extraKey = `${w.id}:${MealSlot.DAY_SPLIT}`;
      const savedExtraMark = markByKey.get(extraKey);
      const totalExtraCount = structuredExtras.reduce((s, e) => s + e.patientCount, 0);
      if (structuredExtras.length > 0 || savedExtraMark) {
        rows.push({
          wardId: w.id,
          wardCode: w.code,
          wardName: w.name,
          mealSlot: MealSlot.DAY_SPLIT,
          mealLabel: SLOT_LABELS.DAY_SPLIT || 'Extra items (Health 32)',
          full: 0,
          half: 0,
          special: 0,
          totalPortions:
            dataSource === 'SAVED_ONLY' && savedExtraMark ? savedExtraMark.totalPortions : totalExtraCount,
          packetCount: 0,
          expectedSummary:
            dataSource === 'SAVED_ONLY' && savedExtraMark
              ? savedExtraMark.expectedSummary
              : extraParts.join(' · ') || 'No extras scheduled',
          extras: structuredExtras,
          status: savedExtraMark?.status ?? DistributionMarkStatus.PENDING,
          note: savedExtraMark?.note ?? null,
          markedByName: savedExtraMark?.markedBy?.fullName ?? null,
          markedAt: savedExtraMark?.markedAt?.toISOString() ?? null,
        });
      }
    }

    // Also include per-day past history counts
    const historyDates = await Promise.all(
      pastDateRows.map(async (r) => {
        const [dist, notDist] = await Promise.all([
          prisma.kitchenDistributionMark.count({
            where: { dietDate: r.dietDate, status: DistributionMarkStatus.DISTRIBUTED },
          }),
          prisma.kitchenDistributionMark.count({
            where: { dietDate: r.dietDate, status: DistributionMarkStatus.NOT_DISTRIBUTED },
          }),
        ]);
        return {
          dietDate: r.dietDate,
          totalMarks: r._count._all,
          distributedCount: dist,
          notDistributedCount: notDist,
        };
      }),
    );

    return NextResponse.json({
      dietDate,
      today,
      isToday,
      dataSource,
      canMark: user.roles.includes('RECEIVING'),
      rows,
      wardExtras,
      historyDates,
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/kitchen-dispatch');
  }
}

const markSchema = z.object({
  dietDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  marks: z
    .array(
      z.object({
        wardId: z.string().min(1),
        mealSlot: z.nativeEnum(MealSlot),
        status: z.nativeEnum(DistributionMarkStatus),
        expectedSummary: z.string().trim().min(1).max(500),
        totalPortions: z.coerce.number().int().min(0).default(0),
        note: z.string().trim().max(300).optional().nullable(),
      }),
    )
    .min(1),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'receiving:write');

    const body = parseBody(markSchema, await req.json());
    const now = new Date();

    const saved = await prisma.$transaction(async (tx) => {
      const results = [];
      for (const m of body.marks) {
        const isPending = m.status === DistributionMarkStatus.PENDING;
        const row = await tx.kitchenDistributionMark.upsert({
          where: {
            dietDate_wardId_mealSlot: {
              dietDate: body.dietDate,
              wardId: m.wardId,
              mealSlot: m.mealSlot,
            },
          },
          update: {
            status: m.status,
            expectedSummary: m.expectedSummary,
            totalPortions: m.totalPortions,
            note: m.note?.trim() || null,
            markedByUserId: isPending ? null : user.id,
            markedAt: isPending ? null : now,
          },
          create: {
            dietDate: body.dietDate,
            wardId: m.wardId,
            mealSlot: m.mealSlot,
            status: m.status,
            expectedSummary: m.expectedSummary,
            totalPortions: m.totalPortions,
            note: m.note?.trim() || null,
            markedByUserId: isPending ? null : user.id,
            markedAt: isPending ? null : now,
          },
        });
        results.push(row);
      }

      await writeAudit({
        userId: user.id,
        action: 'KITCHEN_DISTRIBUTION_MARKED',
        entity: 'KitchenDistributionMark',
        entityId: body.dietDate,
        after: {
          dietDate: body.dietDate,
          count: results.length,
          statuses: results.map((r) => ({
            wardId: r.wardId,
            mealSlot: r.mealSlot,
            status: r.status,
          })),
        },
        tx,
      });

      return results;
    });

    return NextResponse.json({ savedCount: saved.length, marks: saved });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/kitchen-dispatch');
  }
}
