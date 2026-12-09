import React from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getSessionUser } from '@/server/auth/session';
import { prisma } from '@/server/db';
import { getActiveSpecialSituationBanner } from '@/server/services/day-order.service';
import { AppShell } from '@/components/AppShell';

export default async function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) {
    const hdrs = await headers();
    const nextPath = hdrs.get('x-dietdesk-next');
    if (nextPath && nextPath.startsWith('/') && !nextPath.startsWith('//') && !nextPath.startsWith('/login')) {
      redirect(`/login?next=${encodeURIComponent(nextPath)}`);
    }
    redirect('/login');
  }

  const [hospital, activeSituation] = await Promise.all([
    prisma.hospital.findFirst({ select: { name: true } }),
    getActiveSpecialSituationBanner(),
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
