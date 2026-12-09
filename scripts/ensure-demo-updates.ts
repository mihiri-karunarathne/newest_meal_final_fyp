import { OrderStatus, OrderType, OrderWindow, PrismaClient, Role } from '@prisma/client';
import { hash } from '@node-rs/argon2';
import { todayColomboDate } from '../src/lib/time';

const prisma = new PrismaClient();

/**
 * Idempotent production/demo sync run during Vercel build:
 * 1. Ensures Fresh Grapes (2001) & Eggs (3001) have realistic monthly/yearly Rs. budgets
 *    and committed MTD spend reaching their monthly allocation so MOs cannot select them.
 * 2. Ensures the demo Nutrition Clinical Officer account (dr.senanayake) exists with W1-W4.
 * 3. Ensures at least one active W1 patient is referred to the Nutrition Clinical Officer
 *    if none are referred yet, so the Nutrition Clinical Officer panel shows realistic live data.
 */
async function main() {
  const today = todayColomboDate();
  const month = today.slice(0, 7); // YYYY-MM
  const year = today.slice(0, 4);

  // 1. Fresh Grapes (2001) & Eggs (3001) price + realistic monthly/yearly Rs. budgets + committed spend
  const [grapes, eggs, sunrise, lankadry, activePriceList] = await Promise.all([
    prisma.foodItem.findUnique({ where: { serial: '2001' } }),
    prisma.foodItem.findUnique({ where: { serial: '3001' } }),
    prisma.supplier.findUnique({ where: { code: 'SUNRISE' } }),
    prisma.supplier.findUnique({ where: { code: 'LANKADRY' } }),
    prisma.priceList.findFirst({ where: { active: true }, orderBy: { createdAt: 'desc' } }),
  ]);

  if (grapes && sunrise && activePriceList) {
    await prisma.priceListItem.upsert({
      where: {
        priceListId_supplierId_foodItemId: {
          priceListId: activePriceList.id,
          supplierId: sunrise.id,
          foodItemId: grapes.id,
        },
      },
      update: { price: 1800 },
      create: {
        priceListId: activePriceList.id,
        supplierId: sunrise.id,
        foodItemId: grapes.id,
        price: 1800,
      },
    });
  }

  if (grapes) {
    await prisma.monthlyLimit.upsert({
      where: { month_foodItemId: { month, foodItemId: grapes.id } },
      update: {
        qty: 25,
        budgetRs: 45000,
        yearlyBudgetRs: 540000,
        minRemainingRs: 500,
      },
      create: {
        month,
        foodItemId: grapes.id,
        qty: 25,
        budgetRs: 45000,
        yearlyBudgetRs: 540000,
        minRemainingRs: 500,
      },
    });
  }

  if (eggs) {
    await prisma.monthlyLimit.upsert({
      where: { month_foodItemId: { month, foodItemId: eggs.id } },
      update: {
        qty: 1500,
        budgetRs: 63000,
        yearlyBudgetRs: 750000,
        minRemainingRs: 500,
      },
      create: {
        month,
        foodItemId: eggs.id,
        qty: 1500,
        budgetRs: 63000,
        yearlyBudgetRs: 750000,
        minRemainingRs: 500,
      },
    });
  }

  // Create one idempotent CLOSED committed order earlier this month so Grapes & Eggs monthly Rs. allocation is 100% met
  const budgetDocNo = `730A/${year}/0000-BUDGET-${month.slice(5, 7)}`;
  const existingBudgetOrder = await prisma.order.findUnique({ where: { docNo: budgetDocNo } });
  if (!existingBudgetOrder && grapes && eggs && sunrise && lankadry) {
    const clerk = await prisma.user.findFirst({ where: { username: 'clerk.silva' } });
    const approver = await prisma.user.findFirst({ where: { username: 'dr.wijesinghe' } });
    const orderDate = `${month}-02`;
    const ts = new Date(`${orderDate}T06:30:00Z`);

    await prisma.order.create({
      data: {
        docNo: budgetDocNo,
        dietDate: orderDate,
        window: OrderWindow.A,
        type: OrderType.NORMAL,
        status: OrderStatus.CLOSED,
        deliveryAt: new Date(`${orderDate}T08:30:00Z`),
        ...(clerk ? { submittedBy: { connect: { id: clerk.id } } } : {}),
        submittedAt: ts,
        ...(approver ? { approvedBy: { connect: { id: approver.id } } } : {}),
        approvedAt: new Date(`${orderDate}T07:00:00Z`),
        lines: {
          create: [
            {
              foodItemId: grapes.id,
              supplierId: sunrise.id,
              dietsQty: 0,
              extrasQty: 25000,
              grossQty: 25000,
              donationQty: 0,
              cutPct: 0,
              netQty: 25000,
              orderQty: 25,
              orderUnit: grapes.orderUnit,
              unitPrice: 1800,
              limitPct: 100,
              calcTrace: { source: 'Month-to-date committed provisions allocation' },
            },
            {
              foodItemId: eggs.id,
              supplierId: lankadry.id,
              dietsQty: 1500,
              extrasQty: 0,
              grossQty: 1500,
              donationQty: 0,
              cutPct: 0,
              netQty: 1500,
              orderQty: 1500,
              orderUnit: eggs.orderUnit,
              unitPrice: 42,
              limitPct: 100,
              calcTrace: { source: 'Month-to-date committed provisions allocation' },
            },
          ],
        },
      },
    });
    console.log(`ensure-demo-updates: created committed budget order ${budgetDocNo} (Grapes Rs. 45,000 + Eggs Rs. 63,000).`);
  }

  // 2. Ensure demo Nutrition Clinical Officer account (dr.senanayake) exists with W1-W4
  const existingNmo = await prisma.user.findUnique({ where: { username: 'dr.senanayake' } });
  const coreWards = await prisma.ward.findMany({
    where: { code: { in: ['W1', 'W2', 'W3', 'W4'] } },
    select: { id: true, code: true },
  });
  if (!existingNmo) {
    const pwHash = await hash('DietDesk2026!', {
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
    await prisma.user.create({
      data: {
        username: 'dr.senanayake',
        fullName: 'Dr. P. Senanayake',
        designation: 'Nutrition Clinical Officer',
        email: 'mihizjp+nutrition@gmail.com',
        passwordHash: pwHash,
        active: true,
        mustChangePassword: false,
        roles: { create: [{ role: Role.NUTRITION_MO }] },
        wards: { create: coreWards.map((w) => ({ wardId: w.id })) },
      },
    });
    console.log('ensure-demo-updates: created demo Nutrition Clinical Officer dr.senanayake.');
  }

  // 3. Ensure at least one active patient in W1 is referred to Nutrition Clinical Officer
  const referredCount = await prisma.patient.count({
    where: { dischargedAt: null, referredToNutritionMo: true },
  });
  if (referredCount === 0) {
    const w1 = coreWards.find((w) => w.code === 'W1');
    const mo = await prisma.user.findUnique({ where: { username: 'dr.fernando' } });
    if (w1) {
      const candidate =
        (await prisma.patient.findFirst({
          where: {
            wardId: w1.id,
            dischargedAt: null,
            dietEntries: { some: { validTo: null, dietTypeCode: { in: ['DB', 'KD', 'HP', 'HE'] } } },
          },
          orderBy: { admittedAt: 'asc' },
        })) ??
        (await prisma.patient.findFirst({
          where: { wardId: w1.id, dischargedAt: null },
          orderBy: { admittedAt: 'asc' },
        }));

      if (candidate) {
        await prisma.patient.update({
          where: { id: candidate.id },
          data: {
            referredToNutritionMo: true,
            referredToNutritionAt: new Date(),
            referredToNutritionById: mo?.id ?? null,
            nutritionReferralNote: 'Special therapeutic diet attention requested by Ward Medical Officer.',
          },
        });
        console.log(`ensure-demo-updates: referred ${candidate.fullName} (${candidate.bhtNo}) to Nutrition Clinical Officer.`);
      }
    }
  }

  // 4. Scope demo Nurse (no.kumari) strictly to Medical Ward 1 (W1) so Nurse sees ONLY her assigned ward
  const w1Ward = coreWards.find((w) => w.code === 'W1');
  const nurse = await prisma.user.findUnique({
    where: { username: 'no.kumari' },
    include: { wards: true },
  });
  if (nurse && w1Ward) {
    const hasOnlyW1 = nurse.wards.length === 1 && nurse.wards[0]!.wardId === w1Ward.id;
    if (!hasOnlyW1) {
      await prisma.userWard.deleteMany({ where: { userId: nurse.id } });
      await prisma.userWard.create({ data: { userId: nurse.id, wardId: w1Ward.id } });
      console.log('ensure-demo-updates: scoped demo Nurse no.kumari strictly to Medical Ward 1 (W1).');
    }
  }

  // 5. Ensure demo Hospital Director account (director) exists
  const existingDirector = await prisma.user.findUnique({ where: { username: 'director' } });
  const sharedPwHash = await hash('DietDesk2026!', {
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
  if (!existingDirector) {
    await prisma.user.create({
      data: {
        username: 'director',
        fullName: 'Dr. H. Wickramasinghe',
        designation: 'Hospital Director',
        email: 'mihizjp+director@gmail.com',
        passwordHash: sharedPwHash,
        active: true,
        mustChangePassword: false,
        roles: { create: [{ role: Role.MGMT }] },
      },
    });
    console.log('ensure-demo-updates: created demo Hospital Director account (director).');
  }

  // 6. Scope each Medical Officer & Nutrition Clinical Officer strictly to their own ward
  const wardByCode = new Map(coreWards.map((w) => [w.code, w]));
  const scopeUserToWard = async (username: string, wardCode: string) => {
    const w = wardByCode.get(wardCode);
    const u = await prisma.user.findUnique({ where: { username }, include: { wards: true } });
    if (!u || !w) return;
    const exactMatch = u.wards.length === 1 && u.wards[0]!.wardId === w.id;
    if (!exactMatch) {
      await prisma.userWard.deleteMany({ where: { userId: u.id } });
      await prisma.userWard.create({ data: { userId: u.id, wardId: w.id } });
      console.log(`ensure-demo-updates: scoped ${username} strictly to ${wardCode}.`);
    }
  };

  await scopeUserToWard('dr.fernando', 'W1');
  await scopeUserToWard('dr.senanayake', 'W1');

  const additionalWardMOs: Array<{ username: string; fullName: string; email: string; wardCode: string }> = [
    { username: 'dr.perera', fullName: 'Dr. N. Perera', email: 'mihizjp+w2@gmail.com', wardCode: 'W2' },
    { username: 'dr.bandara', fullName: 'Dr. K. Bandara', email: 'mihizjp+w3@gmail.com', wardCode: 'W3' },
    { username: 'dr.silva', fullName: 'Dr. M. Silva', email: 'mihizjp+w4@gmail.com', wardCode: 'W4' },
  ];
  for (const moDef of additionalWardMOs) {
    const w = wardByCode.get(moDef.wardCode);
    if (!w) continue;
    const existing = await prisma.user.findUnique({ where: { username: moDef.username } });
    if (!existing) {
      await prisma.user.create({
        data: {
          username: moDef.username,
          fullName: moDef.fullName,
          designation: 'Medical Officer',
          email: moDef.email,
          passwordHash: sharedPwHash,
          active: true,
          mustChangePassword: false,
          roles: { create: [{ role: Role.MO }] },
          wards: { create: [{ wardId: w.id }] },
        },
      });
      console.log(`ensure-demo-updates: created ward-scoped MO ${moDef.username} (${moDef.wardCode}).`);
    } else {
      await scopeUserToWard(moDef.username, moDef.wardCode);
    }
  }
}

main()
  .catch((err) => {
    console.error('ensure-demo-updates failed:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
