import { NextResponse } from 'next/server';
import { prisma } from '@/server/db';

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const [heartbeat, lastSnapshot, lastEmail] = await Promise.all([
      prisma.workerHeartbeat.findUnique({ where: { id: 'main-worker' } }),
      prisma.snapshot.findFirst({ orderBy: { frozenAt: 'desc' }, select: { dietDate: true, window: true, frozenAt: true, recovered: true } }),
      prisma.emailLog.findFirst({ where: { status: 'SENT' }, orderBy: { sentAt: 'desc' }, select: { sentAt: true } }),
    ]);

    const heartbeatAgeSec = heartbeat
      ? Math.round((Date.now() - heartbeat.lastSeen.getTime()) / 1000)
      : null;

    return NextResponse.json({
      status: 'ok',
      db: 'connected',
      workerHeartbeatAgeSec: heartbeatAgeSec,
      lastFreeze: lastSnapshot,
      smtpLastSuccess: lastEmail?.sentAt ?? null,
    });
  } catch {
    return NextResponse.json({ status: 'degraded', db: 'unreachable' }, { status: 503 });
  }
}
