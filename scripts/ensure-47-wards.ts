import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/**
 * Idempotently ensures Ward 5 through Ward 47 (20 beds each) exist while keeping
 * existing W1–W4 and all existing patients/beds completely untouched.
 */
async function main() {
  const existingCount = await prisma.ward.count();
  if (existingCount >= 47) {
    console.log(`Wards already at ${existingCount} (>= 47) — skipping ensure-47-wards.`);
    return;
  }

  let createdWards = 0;
  let createdBeds = 0;

  for (let n = 5; n <= 47; n++) {
    const code = `W${n}`;
    const name = `Ward ${n}`;
    const existing = await prisma.ward.findUnique({ where: { code }, select: { id: true } });
    const ward = existing
      ? existing
      : await prisma.ward.create({ data: { code, name, category: 'GENERAL', active: true } });
    if (!existing) createdWards++;

    const res = await prisma.bed.createMany({
      data: Array.from({ length: 20 }, (_, i) => ({
        wardId: ward.id,
        label: String(i + 1),
      })),
      skipDuplicates: true,
    });
    createdBeds += res.count;
  }

  const totalWards = await prisma.ward.count();
  const totalBeds = await prisma.bed.count();
  console.log(`ensure-47-wards: added ${createdWards} wards, ${createdBeds} beds (now ${totalWards} wards, ${totalBeds} beds).`);
}

main()
  .catch((err) => {
    console.error('ensure-47-wards failed:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
