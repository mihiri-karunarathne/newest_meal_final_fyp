import { NextResponse } from 'next/server';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan, getAllowedWardFilter } from '@/server/rbac';
import { prisma } from '@/server/db';
import { handleApiError } from '@/server/http';
import { REPORT_CATALOG } from '@/server/services/reports.service';

export async function GET() {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'report:view');
    const allowedWards = getAllowedWardFilter(user);

    const [wards, schedules, emailLog, contacts, contactGroups] = await Promise.all([
      prisma.ward.findMany({
        where: { active: true, ...(allowedWards ? { id: { in: allowedWards } } : {}) },
        orderBy: { code: 'asc' },
      }),
      prisma.reportSchedule.findMany({ orderBy: { label: 'asc' } }),
      prisma.emailLog.findMany({ orderBy: { createdAt: 'desc' }, take: 25 }),
      prisma.contact.findMany({ where: { active: true }, orderBy: { name: 'asc' } }),
      prisma.contactGroup.findMany({ include: { members: { include: { contact: true } } }, orderBy: { name: 'asc' } }),
    ]);

    return NextResponse.json({
      catalog: REPORT_CATALOG,
      wards,
      schedules,
      emailLog,
      contacts,
      contactGroups,
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/reports');
  }
}
