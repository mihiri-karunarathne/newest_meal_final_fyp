import { redirect } from 'next/navigation';
import { getSessionUser } from '@/server/auth/session';

export default async function HomePage() {
  const user = await getSessionUser();
  if (!user) {
    redirect('/login');
  }
  if (user.mustChangePassword) {
    redirect('/set-password');
  }

  const r = new Set(user.roles);
  if (r.has('CLERK')) redirect('/today');
  if (r.has('MO') || r.has('NUTRITION_MO')) redirect('/ward');
  if (r.has('NO')) redirect('/ward');
  if (r.has('APPROVER')) redirect('/approvals');
  if (r.has('MGMT')) redirect('/director');
  if (r.has('RECEIVING')) redirect('/deliveries');
  if (r.has('ADMIN')) redirect('/setup');
  redirect('/reports');
}
