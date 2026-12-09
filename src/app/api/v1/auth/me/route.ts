import { NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { getActiveSpecialSituationBanner } from '@/server/services/day-order.service';

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ user: null }, { status: 401 });
  }
  assertCan(user, 'account:self');
  const [hospital, activeSituation] = await Promise.all([
    prisma.hospital.findFirst({ select: { name: true, address: true } }),
    getActiveSpecialSituationBanner(),
  ]);
  return NextResponse.json({
    user,
    hospital: hospital ?? { name: 'Base Hospital', address: '' },
    activeSituation: activeSituation
      ? {
          id: activeSituation.id,
          reason: activeSituation.reason,
          reasonText: activeSituation.reasonText,
          startsAt: activeSituation.startsAt,
          endsAt: activeSituation.endsAt,
          mealSlots: activeSituation.mealSlots,
          vendorName: activeSituation.arrangement.vendorSupplier.name,
        }
      : null,
  });
}
