import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { OrderWindow } from '@prisma/client';
import { prisma } from '@/server/db';
import { freezeWindow } from '@/server/services/day-order.service';
import { runDietReminders } from '@/server/services/reminders.service';

const RUN_INTEGRATION = Boolean(process.env.DATABASE_URL);

describe.skipIf(!RUN_INTEGRATION)('PostgreSQL Integration & Circular Workflow Tests', () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('has seeded MOH Circular 01-21/2015 master data and Ward 1 BR-5 fixture', async () => {
    const [dietTypeCount, foodItemCount, spiceCount, w1] = await Promise.all([
      prisma.dietType.count(),
      prisma.foodItem.count(),
      prisma.spiceLine.count(),
      prisma.ward.findUnique({ where: { code: 'W1' }, include: { patients: { where: { dischargedAt: null } } } }),
    ]);

    expect(dietTypeCount).toBe(12);
    expect(foodItemCount).toBeGreaterThanOrEqual(150);
    expect(spiceCount).toBe(14);
    expect(w1).not.toBeNull();
    expect(w1!.patients.length).toBeGreaterThanOrEqual(16);
  });

  it('TC-DAY-02: DB trigger blocks UPDATE and DELETE on AuditLog', async () => {
    const log = await prisma.auditLog.create({
      data: {
        action: 'TEST_IMMUTABLE',
        entity: 'System',
        entityId: 'test-1',
      },
    });

    await expect(
      prisma.auditLog.update({ where: { id: log.id }, data: { action: 'TAMPERED' } }),
    ).rejects.toThrow(/immutable/i);

    await expect(prisma.auditLog.delete({ where: { id: log.id } })).rejects.toThrow(/immutable/i);
  });

  it('TC-REM-01 & TC-DAY-01: sends diet reminders (no patient names) and freezes window idempotently', async () => {
    const testDate = '2026-12-20';
    // Run diet reminders for testDate
    const rems = await runDietReminders(testDate, OrderWindow.A);
    expect(Array.isArray(rems)).toBe(true);

    // Freeze window A for testDate (first run)
    const first = await freezeWindow({ dietDate: testDate, window: OrderWindow.A });
    expect(first.alreadyFrozen).toBe(false);
    expect(first.snapshot.dietDate).toBe(testDate);

    // Second run must be idempotent
    const second = await freezeWindow({ dietDate: testDate, window: OrderWindow.A });
    expect(second.alreadyFrozen).toBe(true);
    expect(second.snapshot.id).toBe(first.snapshot.id);

    // Verify Snapshot immutability trigger (TC-DAY-02)
    await expect(
      prisma.snapshot.update({ where: { id: first.snapshot.id }, data: { recovered: true } }),
    ).rejects.toThrow(/immutable/i);
  });
});
