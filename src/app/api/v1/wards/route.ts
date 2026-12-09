import { NextRequest, NextResponse } from 'next/server';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan, getAllowedWardFilter, isNutritionMoOnly } from '@/server/rbac';
import { prisma } from '@/server/db';
import { handleApiError } from '@/server/http';
import { buildWardBoard } from '@/server/services/ward-board.service';
import { sortWardsNaturally } from '@/lib/ward-sort';

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'ward:view');
    const allowed = getAllowedWardFilter(user);

    const searchParams = new URL(req.url).searchParams;
    const withBoard = searchParams.get('withBoard') === 'true';
    const requestedWard = searchParams.get('ward') || null;

    const wards = await prisma.ward.findMany({
      where: {
        active: true,
        ...(allowed ? { id: { in: allowed } } : {}),
      },
      select: withBoard
        ? { id: true, code: true, name: true, category: true }
        : {
            id: true,
            code: true,
            name: true,
            category: true,
            beds: {
              where: { active: true },
              select: {
                id: true,
                label: true,
                patients: { where: { dischargedAt: null }, select: { id: true }, take: 1 },
              },
              orderBy: { label: 'asc' },
            },
          },
      orderBy: { code: 'asc' },
    });

    const formatted = sortWardsNaturally(wards).map((w) => ({
      id: w.id,
      code: w.code,
      name: w.name,
      category: w.category,
      ...('beds' in w && Array.isArray(w.beds)
        ? {
            beds: w.beds
              .sort((a, b) => (parseInt(a.label, 10) || 0) - (parseInt(b.label, 10) || 0))
              .map((b) => ({
                id: b.id,
                label: b.label,
                occupied: b.patients.length > 0,
              })),
          }
        : {}),
    }));

    if (!withBoard) {
      return NextResponse.json({ wards: formatted });
    }

    let selectedWardId: string | null = null;
    let wardAccessDenied = false;

    if (requestedWard) {
      const match = formatted.find((w) => w.id === requestedWard || w.code === requestedWard);
      if (match) {
        selectedWardId = match.id;
      } else {
        wardAccessDenied = true;
      }
    } else if (formatted[0]) {
      selectedWardId = formatted[0].id;
    }

    let board = null;
    if (selectedWardId) {
      assertCan(user, 'diet:view', { wardId: selectedWardId });
      board = await buildWardBoard(selectedWardId, {
        onlyNutritionReferred: isNutritionMoOnly(user),
      });
    }

    return NextResponse.json({
      wards: formatted,
      selectedWardId,
      wardAccessDenied,
      board,
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/wards');
  }
}
