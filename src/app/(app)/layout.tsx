import React from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getSessionUser } from '@/server/auth/session';
import { prisma } from '@/server/db';
import { AppShell } from '@/components/AppShell';
import { safeNext } from '@/lib/safe-next';

export default async function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) {
    const hdrs = await headers();
    const nextPath = safeNext(hdrs.get('x-dietdesk-next'), '');
    if (nextPath) {
      redirect(`/login?next=${encodeURIComponent(nextPath)}`);
    }
    redirect('/login');
  }
  if (user.mustChangePassword) {
    redirect('/set-password');
  }

  const now = new Date();
  const [hospital, activeSituation] = await Promise.all([
    prisma.hospital.findFirst({ select: { name: true } }),
    prisma.specialSituation.findFirst({
      where: { endedAt: null, startsAt: { lte: now }, endsAt: { gte: now } },
      select: {
        id: true,
        reason: true,
        reasonText: true,
        startsAt: true,
        endsAt: true,
        mealSlots: true,
        arrangement: { select: { vendorSupplier: { select: { name: true } } } },
      },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  return (
    <AppShell
      initialUser={user}
      initialHospitalName={hospital?.name || 'Base Hospital'}
      initialSituation={
        activeSituation
          ? {
              id: activeSituation.id,
              reason: activeSituation.reason,
              reasonText: activeSituation.reasonText,
              startsAt: activeSituation.startsAt.toISOString(),
              endsAt: activeSituation.endsAt.toISOString(),
              mealSlots: activeSituation.mealSlots,
              vendorName: activeSituation.arrangement.vendorSupplier.name,
            }
          : null
      }
    >
      {children}
    </AppShell>
  );
}
