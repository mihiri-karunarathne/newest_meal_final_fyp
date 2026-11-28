import { NextResponse } from 'next/server';
import { requireSessionUser } from '@/server/auth/session';
import { getAllowedWardFilter } from '@/server/rbac';
import { prisma } from '@/server/db';
import { handleApiError } from '@/server/http';

export async function GET() {
  try {
    const user = await requireSessionUser();
    const allowed = getAllowedWardFilter(user);

    const wards = await prisma.ward.findMany({
      where: {
        active: true,
        ...(allowed ? { id: { in: allowed } } : {}),
      },
      include: {
        beds: {
          where: { active: true },
          include: {
            patients: { where: { dischargedAt: null }, select: { id: true, bhtNo: true } },
          },
          orderBy: { label: 'asc' },
        },
      },
      orderBy: { code: 'asc' },
    });

    const formatted = wards.map((w) => ({
      id: w.id,
      code: w.code,
      name: w.name,
      category: w.category,
      beds: w.beds
        .sort((a, b) => (parseInt(a.label, 10) || 0) - (parseInt(b.label, 10) || 0))
        .map((b) => ({
          id: b.id,
          label: b.label,
          occupied: b.patients.length > 0,
        })),
    }));

    return NextResponse.json({ wards: formatted });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/wards');
  }
}
