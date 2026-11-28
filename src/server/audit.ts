import { Prisma } from '@prisma/client';
import { prisma } from './db';

export async function writeAudit(params: {
  userId?: string | null;
  action: string;
  entity: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
  requestId?: string | null;
  tx?: Prisma.TransactionClient;
}) {
  const client = params.tx ?? prisma;
  await client.auditLog.create({
    data: {
      userId: params.userId ?? null,
      action: params.action,
      entity: params.entity,
      entityId: params.entityId,
      before: params.before !== undefined ? (params.before as Prisma.InputJsonValue) : Prisma.JsonNull,
      after: params.after !== undefined ? (params.after as Prisma.InputJsonValue) : Prisma.JsonNull,
      ip: params.ip ?? null,
      requestId: params.requestId ?? null,
    },
  });
}
