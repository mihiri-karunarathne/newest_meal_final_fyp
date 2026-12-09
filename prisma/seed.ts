import fs from 'fs';
import path from 'path';
import { parse } from 'csv-parse/sync';
import { PrismaClient, Role, Audience, DietVariant, MealSlot, PortionType, Sex, OrderChannel, PacketPortion, VerifyStatus, DonationStatus, AgreementType, VendorReviewType, VendorComplaintStatus, ComplaintReason } from '@prisma/client';
import { hash } from '@node-rs/argon2';
import { encryptSecret } from '../src/server/crypto';

const prisma = new PrismaClient();
const SEED_DIR = path.resolve(process.cwd(), 'reference/seed_data');

function readCsv<T extends Record<string, string>>(filename: string): T[] {
  const filePath = path.join(SEED_DIR, filename);
  const raw = fs.readFileSync(filePath, 'utf-8');
  return parse(raw, { columns: true, skip_empty_lines: true, trim: true, relax_quotes: true }) as T[];
}

function inferUnits(serial: string, name: string): { baseUnit: string; orderUnit: string; orderStep: number; isMorning: boolean; qualityHint?: string } {
  const lower = name.toLowerCase();
  const isMorning =
    ['4029', '4026', '2004', '2005', '2006', '5001', '5002', '5003', '6041', '6018', '6019'].includes(serial);

  if (serial === '3001') return { baseUnit: 'each', orderUnit: 'each', orderStep: 1, isMorning, qualityHint: 'Egg >= 45 g (Circ. para 12.2)' };
  if (serial === '4045') return { baseUnit: 'each', orderUnit: 'each', orderStep: 1, isMorning, qualityHint: 'Coconut avg >= 850 g (Circ. para 12.2)' };
  if (serial === '1032') return { baseUnit: 'each', orderUnit: 'each', orderStep: 1, isMorning };
  if (serial === '1033') return { baseUnit: 'pods', orderUnit: 'pods', orderStep: 1, isMorning };
  if (serial === '2004' || serial === '2005' || serial === '2006') {
    return { baseUnit: 'each', orderUnit: 'each', orderStep: 1, isMorning: true, qualityHint: 'Length >= 3 in, diameter >= 1.5 in (Circ. para 12.3)' };
  }
  if (serial === '2011') return { baseUnit: 'each', orderUnit: 'each', orderStep: 1, isMorning };
  if (serial === '5001' || serial === '5003') return { baseUnit: 'g', orderUnit: 'kg', orderStep: 0.45, isMorning: true, qualityHint: 'Bread loaf >= 450 g (Circ. para 12.5)' };
  if (serial === '6041' || serial === '6042') return { baseUnit: 'g', orderUnit: 'kg', orderStep: 0.05, isMorning: true };
  if (serial === '4029' || serial === '4012') return { baseUnit: 'g', orderUnit: 'kg', orderStep: 0.01, isMorning };
  if (['4044', '4030', '4020', '4008', '4006', '4007', '4009', '4010', '4011', '4013', '4017', '4018', '1035', '1036', '1038'].includes(serial)) {
    return { baseUnit: 'g', orderUnit: 'kg', orderStep: 0.05, isMorning };
  }
  if (lower.includes('firewood')) return { baseUnit: 'kg', orderUnit: 'kg', orderStep: 1, isMorning: false };
  return { baseUnit: 'g', orderUnit: 'kg', orderStep: 0.1, isMorning };
}

async function seedCircularData() {
  console.log('Seeding circular master data from reference/seed_data/*.csv...');

  // 1. Diet Types
  const dietRows = readCsv<Record<string, string>>('diet_types.csv');
  for (const r of dietRows) {
    await prisma.dietType.upsert({
      where: { code: r.code! },
      update: {
        name: r.name!,
        audience: r.for === 'Employees' ? Audience.EMPLOYEE : Audience.PATIENT,
        schedules: r.schedules!,
        circularPara: r.circular_para!,
        portionRule: r.portion_rule!,
      },
      create: {
        code: r.code!,
        name: r.name!,
        audience: r.for === 'Employees' ? Audience.EMPLOYEE : Audience.PATIENT,
        schedules: r.schedules!,
        circularPara: r.circular_para!,
        portionRule: r.portion_rule!,
        locked: true,
      },
    });
  }

  // 2. Food Groups & Schedule 1 Food Items + Nominated Substitutes
  const foodRows = readCsv<Record<string, string>>('food_items_schedule1.csv');
  const seenGroups = new Set<string>();
  for (const r of foodRows) {
    const groupNo = r.group_no!.padStart(2, '0');
    if (!seenGroups.has(groupNo)) {
      seenGroups.add(groupNo);
      await prisma.foodGroup.upsert({
        where: { no: groupNo },
        update: { name: r.group_name! },
        create: { no: groupNo, name: r.group_name! },
      });
    }
  }
  // Extra operational groups for Fish (CFC) & Fuel (Firewood)
  await prisma.foodGroup.upsert({
    where: { no: '07' },
    update: { name: 'Fish & Dried Fish (Ceylon Fisheries)' },
    create: { no: '07', name: 'Fish & Dried Fish (Ceylon Fisheries)' },
  });
  await prisma.foodGroup.upsert({
    where: { no: '08' },
    update: { name: 'Fuel (Firewood)' },
    create: { no: '08', name: 'Fuel (Firewood)' },
  });

  for (const r of foodRows) {
    const serial = r.serial!;
    const groupNo = r.group_no!.padStart(2, '0');
    const u = inferUnits(serial, r.name!);
    await prisma.foodItem.upsert({
      where: { serial },
      update: {
        name: r.name!,
        groupNo,
        baseUnit: u.baseUnit,
        orderUnit: u.orderUnit,
        orderStep: u.orderStep,
        isMorning: u.isMorning,
        qualityHint: u.qualityHint ?? null,
        note: r.note || null,
      },
      create: {
        serial,
        groupNo,
        name: r.name!,
        baseUnit: u.baseUnit,
        orderUnit: u.orderUnit,
        orderStep: u.orderStep,
        isMorning: u.isMorning,
        qualityHint: u.qualityHint ?? null,
        note: r.note || null,
      },
    });
  }

  // Add non-Schedule-1 operational items: Fresh fish, Dry fish, Firewood
  const extraItems = [
    { serial: 'CFC-FISH', groupNo: '07', name: 'Fresh Fish (Ceylon Fisheries)', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.1, isMorning: false },
    { serial: 'CFC-DFISH', groupNo: '07', name: 'Dry Fish (Ceylon Fisheries)', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.1, isMorning: false },
    { serial: 'FUEL-FW', groupNo: '08', name: 'Firewood', baseUnit: 'kg', orderUnit: 'kg', orderStep: 1, isMorning: false },
  ];
  for (const item of extraItems) {
    await prisma.foodItem.upsert({
      where: { serial: item.serial },
      update: item,
      create: item,
    });
  }

  // Seed Nominated Substitutes idempotently
  const allItems = await prisma.foodItem.findMany();
  const bySerial = new Map(allItems.map((i) => [i.serial, i]));
  const byLowerName = new Map(allItems.map((i) => [i.name.toLowerCase(), i]));

  for (const r of foodRows) {
    if (!r.nominated_substitutes) continue;
    const primary = bySerial.get(r.serial!);
    if (!primary) continue;
    const existingCount = await prisma.foodSubstitute.count({ where: { foodItemId: primary.id } });
    if (existingCount > 0) continue;

    const subs = r.nominated_substitutes
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    for (let idx = 0; idx < subs.length; idx++) {
      const subName = subs[idx]!;
      const matched = [...byLowerName.entries()].find(([k]) => k.includes(subName.toLowerCase()))?.[1];
      await prisma.foodSubstitute.create({
        data: {
          foodItemId: primary.id,
          substituteName: subName,
          substituteFoodItemId: matched?.id ?? null,
          rank: idx + 1,
        },
      });
    }
  }

  // 3. Scale Version 1 (Circular 01-21/2015)
  const scaleVersion = await prisma.scaleVersion.upsert({
    where: { label: 'Circular 01-21/2015' },
    update: {},
    create: {
      label: 'Circular 01-21/2015',
      importedBy: 'system-seed',
      active: true,
    },
  });

  // Seed Schedule 2 (Normal Full) scale lines if empty
  const existingScaleLines = await prisma.scaleLine.count({ where: { scaleVersionId: scaleVersion.id } });
  if (existingScaleLines === 0) {
    const sch2Lines: Array<{
      dietTypeCode: string;
      dayKey: string;
      slot: MealSlot;
      itemRef: string;
      itemName: string;
      qty: number;
      unit: string;
      sourceRef: string;
      verifyStatus: VerifyStatus;
      note?: string;
    }> = [
      // Rice: Morning 75g, Lunch 100g, Dinner 75g
      { dietTypeCode: 'NF', dayKey: 'ALL', slot: MealSlot.MORNING_MEAL, itemRef: '4031', itemName: 'Red Raw Rice', qty: 75, unit: 'g', sourceRef: 'Sch. 2 rice: morning 75 g', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'ALL', slot: MealSlot.LUNCH, itemRef: '4031', itemName: 'Red Raw Rice', qty: 100, unit: 'g', sourceRef: 'Sch. 2 rice: day 100 g', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'ALL', slot: MealSlot.DINNER, itemRef: '4031', itemName: 'Red Raw Rice', qty: 75, unit: 'g', sourceRef: 'Sch. 2 rice: night 75 g', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      // Proteins (Lunch only per Circ. para 14.3)
      { dietTypeCode: 'NF', dayKey: 'F', slot: MealSlot.LUNCH, itemRef: 'CFC-FISH', itemName: 'Fresh Fish (Ceylon Fisheries)', qty: 60, unit: 'g', sourceRef: 'Sch. 2 fresh fish 60 g, Day', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'MCF', slot: MealSlot.LUNCH, itemRef: '3004', itemName: 'Chicken', qty: 60, unit: 'g', sourceRef: 'Sch. 2 meat / canned fish 60 g, Day', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'DF', slot: MealSlot.LUNCH, itemRef: 'CFC-DFISH', itemName: 'Dry Fish (Ceylon Fisheries)', qty: 45, unit: 'g', sourceRef: 'Sch. 2 dry fish 45 g, Day', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'E', slot: MealSlot.LUNCH, itemRef: '3001', itemName: 'Eggs (not less than 45 g)', qty: 1, unit: 'each', sourceRef: 'Sch. 2 egg 1, Day (Circ. para 14.3)', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      // Green vegetable & Vegetable (Day/Night split 50/50)
      { dietTypeCode: 'NF', dayKey: 'ALL', slot: MealSlot.DAY_SPLIT, itemRef: 'GREEN_VEG', itemName: 'Green vegetable', qty: 120, unit: 'g', sourceRef: 'Sch. 2 green vegetable 120 g, Day/Night', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'ALL', slot: MealSlot.DAY_SPLIT, itemRef: 'VEG', itemName: 'Vegetable', qty: 180, unit: 'g', sourceRef: 'Sch. 2 vegetable 180 g, Day/Night', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      // Corn piece (NEEDS INPUT - excluded from active calc until verified)
      { dietTypeCode: 'NF', dayKey: 'ALL', slot: MealSlot.DINNER, itemRef: 'NEEDS_INPUT_CORN', itemName: '[NEEDS INPUT] Corn piece', qty: 30, unit: 'g', sourceRef: 'Sch. 2 Night (scan unclear)', verifyStatus: VerifyStatus.NEEDS_INPUT, note: 'Excluded from calculation until confirmed (Q-03)' },
      // Milk (Mor/Eve, overridden by Circ. para 17.1: 28g veg / 25g other)
      { dietTypeCode: 'NF', dayKey: 'V', slot: MealSlot.MORNING_TEA, itemRef: '6041', itemName: 'Full cream milk powder', qty: 14, unit: 'g', sourceRef: 'Circ. para 17.1: 28 g on vegetable days', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'V', slot: MealSlot.EVENING_TEA, itemRef: '6041', itemName: 'Full cream milk powder', qty: 14, unit: 'g', sourceRef: 'Circ. para 17.1: 28 g on vegetable days', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'NON_V', slot: MealSlot.MORNING_TEA, itemRef: '6041', itemName: 'Full cream milk powder', qty: 12.5, unit: 'g', sourceRef: 'Circ. para 17.1: 25 g on non-vegetable days', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'NON_V', slot: MealSlot.EVENING_TEA, itemRef: '6041', itemName: 'Full cream milk powder', qty: 12.5, unit: 'g', sourceRef: 'Circ. para 17.1: 25 g on non-vegetable days', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      // Tea & Sugar (Mor/Eve)
      { dietTypeCode: 'NF', dayKey: 'ALL', slot: MealSlot.MORNING_TEA, itemRef: '4029', itemName: 'Good Quality Tea', qty: 2.5, unit: 'g', sourceRef: 'Sch. 2 tea 5 g, Mor/Eve', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'ALL', slot: MealSlot.EVENING_TEA, itemRef: '4029', itemName: 'Good Quality Tea', qty: 2.5, unit: 'g', sourceRef: 'Sch. 2 tea 5 g, Mor/Eve', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'ALL', slot: MealSlot.MORNING_TEA, itemRef: '4026', itemName: 'Sugar', qty: 7.5, unit: 'g', sourceRef: 'Sch. 2 sugar 15 g, Mor/Eve', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'ALL', slot: MealSlot.EVENING_TEA, itemRef: '4026', itemName: 'Sugar', qty: 7.5, unit: 'g', sourceRef: 'Sch. 2 sugar 15 g, Mor/Eve', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      // Day/Night condiments & fuel
      { dietTypeCode: 'NF', dayKey: 'ALL', slot: MealSlot.DAY_SPLIT, itemRef: '1032', itemName: 'Limes (big)', qty: 0.25, unit: 'each', sourceRef: 'Sch. 2 lime 1/4, Day/Night', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'ALL', slot: MealSlot.DAY_SPLIT, itemRef: '4045', itemName: 'Coconuts (not less than 850 g)', qty: 0.2, unit: 'each', sourceRef: 'Sch. 2 coconut 1/5, Day/Night', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'ALL', slot: MealSlot.DAY_SPLIT, itemRef: '4044', itemName: 'Coconut Oil', qty: 7, unit: 'g', sourceRef: 'Sch. 2 coconut oil 7 g, Day/Night', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'ALL', slot: MealSlot.DAY_SPLIT, itemRef: '1033', itemName: 'Green Chilies', qty: 2, unit: 'pods', sourceRef: 'Sch. 2 raw chillies 2 pods, Day/Night', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'ALL', slot: MealSlot.DAY_SPLIT, itemRef: '4030', itemName: 'Kitchen Salt iodised (Diya Lunu)', qty: 5, unit: 'g', sourceRef: 'Sch. 2 salt 5 g, Day/Night', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'ALL', slot: MealSlot.DAY_SPLIT, itemRef: 'CURRY_PORTION', itemName: 'Curry stuff (Sch. 3)', qty: 1, unit: 'portion', sourceRef: 'Sch. 3 spice portion, Day/Night', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'ALL', slot: MealSlot.LUNCH, itemRef: '2004', itemName: 'Ambul Kesel / Banana', qty: 1, unit: 'each', sourceRef: 'Sch. 2 ripe banana 1 (lunch, A-03)', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
      { dietTypeCode: 'NF', dayKey: 'ALL', slot: MealSlot.DAY_SPLIT, itemRef: 'FUEL-FW', itemName: 'Firewood', qty: 1, unit: 'kg', sourceRef: 'Sch. 2 firewood 1 kg, Day/Night', verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY },
    ];

    for (const line of sch2Lines) {
      await prisma.scaleLine.create({
        data: { scaleVersionId: scaleVersion.id, ...line },
      });
    }

    // Seed Schedule 4 Paediatric lines
    const paedRows = readCsv<Record<string, string>>('scale_paediatric_schedule4.csv');
    const paedItemMap: Record<string, string> = {
      'Rice': '4031',
      'Bread rusks': '5004',
      'Milk (Formula 1 or 2)': '6040',
      'Eggs (45 g)': '3001',
      'Beef / fresh fish': 'CFC-FISH',
      'Dry fish': 'CFC-DFISH',
      'Limes': '1032',
      'Pulses': '4021',
      'Vegetable leaves': 'GREEN_VEG',
      'Vegetables starch': 'VEG',
      'Vegetables fruits': 'VEG',
      'Tea': '4029',
      'Sugar': '4026',
      'Ripe bananas or fruits': '2004',
      'Salt': '4030',
      'Coconut (850 g)': '4045',
      'Coconut oil': '4044',
      'Margarine': '6027',
      'Green chillies': '1033',
      'Curry stuff portions (Sch. 3)': 'CURRY_PORTION',
    };

    for (const r of paedRows) {
      const ref = paedItemMap[r.item!] ?? '4031';
      const measures: Array<[number, string | undefined]> = [
        [1, r.measure_1_6_to_12y],
        [2, r.measure_2_2_to_6y],
        [3, r.measure_3_1_to_2y],
        [4, r.measure_4_6m_to_1y],
      ];
      for (const [m, val] of measures) {
        if (!val || val === '*' || val === '-') continue;
        const num = parseFloat(val);
        if (isNaN(num)) continue;
        await prisma.scaleLine.create({
          data: {
            scaleVersionId: scaleVersion.id,
            dietTypeCode: 'PD',
            dayKey: 'ALL',
            measure: m,
            slot: MealSlot.DAY_SPLIT,
            itemRef: ref,
            itemName: r.item!,
            qty: num,
            unit: r.unit!,
            sourceRef: `Sch. 4 measure ${m}`,
            verifyStatus: VerifyStatus.TRANSCRIBED_VERIFY,
            note: r.note || null,
          },
        });
      }
    }

    // Seed Schedule 14 (Liquid), Schedule 11 (Diabetic), Schedule 15 (Employees) summary lines
    const empRows = readCsv<Record<string, string>>('scale_minor_employees_schedule15.csv');
    for (const r of empRows) {
      const num = parseFloat(r.qty_per_employee_day!);
      if (isNaN(num)) continue;
      await prisma.scaleLine.create({
        data: {
          scaleVersionId: scaleVersion.id,
          dietTypeCode: 'EM',
          dayKey: r.applies_to_variant || 'ALL',
          slot: MealSlot.DAY_SPLIT,
          itemRef: r.item!,
          itemName: r.item!,
          qty: num,
          unit: r.unit!,
          sourceRef: 'Sch. 15 minor employees',
          verifyStatus: r.note?.includes('NEEDS INPUT') ? VerifyStatus.NEEDS_INPUT : VerifyStatus.TRANSCRIBED_VERIFY,
          note: r.note || null,
        },
      });
    }
  }

  // 4. Schedule 3 Spices
  const spiceRows = readCsv<Record<string, string>>('spices_schedule3.csv');
  for (const r of spiceRows) {
    // Handle Q-06 garlic mapping 1018 -> 4018
    const serial = r.diet_no_as_printed === '1018' ? '4018' : r.diet_no_as_printed!;
    const item = bySerial.get(serial);
    if (!item) continue;
    await prisma.spiceLine.upsert({
      where: {
        scaleVersionId_foodItemId: {
          scaleVersionId: scaleVersion.id,
          foodItemId: item.id,
        },
      },
      update: {
        spiceName: r.spice!,
        gramsPerPortion: parseFloat(r.grams_per_portion!),
        note: r.note || null,
      },
      create: {
        scaleVersionId: scaleVersion.id,
        foodItemId: item.id,
        spiceName: r.spice!,
        gramsPerPortion: parseFloat(r.grams_per_portion!),
        note: r.note || null,
      },
    });
  }

  // 5. Settings Defaults
  const settingRows = readCsv<Record<string, string>>('settings_defaults.csv');
  for (const r of settingRows) {
    const existing = await prisma.setting.findFirst({ where: { key: r.key! } });
    if (!existing) {
      await prisma.setting.create({
        data: {
          key: r.key!,
          value: r.value!,
          version: 1,
          source: r.source || null,
        },
      });
    }
  }

  return { scaleVersion, bySerial };
}

async function seedDemoHospital(bySerial: Map<string, { id: string; serial: string }>) {
  console.log('Seeding demo hospital fixture (Base Hospital + Ward 1 BR-5 worked example)...');

  // Hospital
  const existingHospital = await prisma.hospital.findFirst();
  if (!existingHospital) {
    await prisma.hospital.create({
      data: {
        name: 'Base Hospital (Sample)',
        address: 'Hospital Road, Anuradhapura',
        phone: '0705239939',
        dietOfficeEmail: 'hospitalmeal2@gmail.com',
        setupCompleted: true,
      },
    });
  } else {
    await prisma.hospital.update({
      where: { id: existingHospital.id },
      data: { phone: '0705239939', dietOfficeEmail: 'hospitalmeal2@gmail.com' },
    });
  }

  // SMTP default config (reads env vars including Gmail SMTP if provided; falls back to Mailpit in dev)
  const smtpData = {
    host: process.env.SMTP_HOST || 'localhost',
    port: parseInt(process.env.SMTP_PORT || '1025', 10),
    secure: process.env.SMTP_SECURE === 'true',
    username: process.env.SMTP_USER || null,
    passwordEnc: process.env.SMTP_PASS ? encryptSecret(process.env.SMTP_PASS) : null,
    fromAddress: process.env.SMTP_FROM || 'hospitalmeal2@gmail.com',
    replyTo: process.env.DIET_OFFICE_EMAIL || 'hospitalmeal2@gmail.com',
    lastTestSuccess: true,
    lastTestAt: new Date(),
  };
  const existingSmtp = await prisma.smtpConfig.findFirst();
  if (!existingSmtp) {
    await prisma.smtpConfig.create({ data: smtpData });
  } else {
    await prisma.smtpConfig.update({ where: { id: existingSmtp.id }, data: smtpData });
  }

  // Wards & Beds (47 wards: W1–W4 kept as-is + Ward 5 to Ward 47, 20 beds each = 940 beds)
  const wardDefs: Array<{ code: string; name: string; category: string }> = [
    { code: 'W1', name: 'Medical Ward 1', category: 'MEDICAL' },
    { code: 'W2', name: 'Surgical Ward 2', category: 'SURGICAL' },
    { code: 'W3', name: 'Medical Ward 3', category: 'MEDICAL' },
    { code: 'W4', name: 'Surgical Ward 4', category: 'SURGICAL' },
    ...Array.from({ length: 43 }, (_, idx) => {
      const n = idx + 5;
      return { code: `W${n}`, name: `Ward ${n}`, category: 'GENERAL' };
    }),
  ];
  const wards = new Map<string, { id: string; code: string; name: string }>();
  for (const w of wardDefs) {
    const ward = await prisma.ward.upsert({
      where: { code: w.code },
      update: { name: w.name, category: w.category },
      create: w,
    });
    wards.set(w.code, ward);
    await prisma.bed.createMany({
      data: Array.from({ length: 20 }, (_, i) => ({
        wardId: ward.id,
        label: String(i + 1),
      })),
      skipDuplicates: true,
    });
  }

  // Users for every role (password: DietDesk2026! — hashed with argon2id)
  const passwordHash = await hash('DietDesk2026!', {
    memoryCost: 19456, // 19 MiB per 15_SECURITY
    timeCost: 2,
    parallelism: 1,
  });

  const userDefs: Array<{
    username: string;
    fullName: string;
    designation: string;
    email: string | null;
    roles: Role[];
    wardCodes: string[];
  }> = [
    { username: 'admin', fullName: 'Hospital Administrator', designation: 'Hospital Administrator', email: 'hospitalmeal2@gmail.com', roles: [Role.ADMIN], wardCodes: [] },
    { username: 'dr.fernando', fullName: 'Dr. A. Fernando', designation: 'Medical Officer', email: 'mihizjp@gmail.com', roles: [Role.MO], wardCodes: ['W1'] },
    { username: 'dr.perera', fullName: 'Dr. N. Perera', designation: 'Medical Officer', email: 'mihizjp+w2@gmail.com', roles: [Role.MO], wardCodes: ['W2'] },
    { username: 'dr.bandara', fullName: 'Dr. K. Bandara', designation: 'Medical Officer', email: 'mihizjp+w3@gmail.com', roles: [Role.MO], wardCodes: ['W3'] },
    { username: 'dr.silva', fullName: 'Dr. M. Silva', designation: 'Medical Officer', email: 'mihizjp+w4@gmail.com', roles: [Role.MO], wardCodes: ['W4'] },
    { username: 'dr.senanayake', fullName: 'Dr. P. Senanayake', designation: 'Nutrition Clinical Officer', email: 'mihizjp+nutrition@gmail.com', roles: [Role.NUTRITION_MO], wardCodes: ['W1'] },
    { username: 'no.kumari', fullName: 'N.O. S. Kumari', designation: 'Nursing Officer in Charge', email: 'liliw3492@gmail.com', roles: [Role.NO], wardCodes: ['W1'] },
    { username: 'clerk.silva', fullName: 'K. Silva', designation: 'Diet Clerk', email: 'hospitalmeal2@gmail.com', roles: [Role.CLERK], wardCodes: [] },
    { username: 'dr.wijesinghe', fullName: 'Dr. R. Wijesinghe', designation: 'Head of Institution', email: 'mihizjp@gmail.com', roles: [Role.APPROVER, Role.MGMT], wardCodes: [] },
    { username: 'director', fullName: 'Dr. H. Wickramasinghe', designation: 'Hospital Director', email: 'mihizjp+director@gmail.com', roles: [Role.MGMT], wardCodes: [] },
    { username: 'kitchen.herath', fullName: 'M. Herath', designation: 'Receiving Officer / Kitchen', email: 'liliw3492@gmail.com', roles: [Role.RECEIVING], wardCodes: [] },
    { username: 'overseer.perera', fullName: 'D. Perera', designation: 'Overseer', email: 'shannos123r@gmail.com', roles: [Role.OVERSEER], wardCodes: [] },
    { username: 'fmc.member', fullName: 'S. Jayawardena', designation: 'FMC Member / Hospital Secretary', email: 'shannos123r@gmail.com', roles: [Role.MGMT, Role.APPROVER], wardCodes: [] },
  ];

  const usersByUsername = new Map<string, { id: string }>();
  for (const u of userDefs) {
    const user = await prisma.user.upsert({
      where: { username: u.username },
      update: { fullName: u.fullName, designation: u.designation, email: u.email, active: true },
      create: {
        username: u.username,
        fullName: u.fullName,
        designation: u.designation,
        email: u.email,
        passwordHash,
        mustChangePassword: false,
      },
    });
    usersByUsername.set(u.username, user);
    for (const r of u.roles) {
      await prisma.userRole.upsert({
        where: { userId_role: { userId: user.id, role: r } },
        update: {},
        create: { userId: user.id, role: r },
      });
    }
    for (const wc of u.wardCodes) {
      const ward = wards.get(wc);
      if (ward) {
        await prisma.userWard.upsert({
          where: { userId_wardId: { userId: user.id, wardId: ward.id } },
          update: {},
          create: { userId: user.id, wardId: ward.id },
        });
      }
    }
  }

  const moUser = usersByUsername.get('dr.fernando')!;
  const clerkUser = usersByUsername.get('clerk.silva')!;
  const kitchenUser = usersByUsername.get('kitchen.herath')!;
  const approverUser = usersByUsername.get('dr.wijesinghe')!;
  const adminUser = usersByUsername.get('admin')!;

  // Suppliers
  const supDefs = [
    { code: 'SUNRISE', name: 'Sunrise Vegetable Suppliers', email: 'hospitalmeal2@gmail.com', phone: '025 222 1001', orderChannel: OrderChannel.EMAIL, groups: ['01', '02'] },
    { code: 'LANKADRY', name: 'Lanka Dry Provisions', email: 'shannos123r@gmail.com', phone: '025 222 1002', orderChannel: OrderChannel.EMAIL, groups: ['03', '04', '05'] },
    { code: 'CITYFOOD', name: 'City Food Distributors', email: 'liliw3492@gmail.com', phone: '025 222 1003', orderChannel: OrderChannel.EMAIL, groups: ['06'] },
    { code: 'CFC', name: 'Ceylon Fisheries Corporation', email: null, phone: '011 252 3227', orderChannel: OrderChannel.PHONE, groups: ['07'] },
    { code: 'WIJAYA', name: 'Wijaya Firewood', email: null, phone: '025 222 1005', orderChannel: OrderChannel.PHONE, groups: ['08'] },
    { code: 'LANKACAT', name: 'Lanka Catering Services', email: 'shannos123r@gmail.com', phone: '011 255 0000', orderChannel: OrderChannel.EMAIL, groups: [] },
  ];

  const suppliers = new Map<string, { id: string }>();
  for (const s of supDefs) {
    const sup = await prisma.supplier.upsert({
      where: { code: s.code },
      update: { name: s.name, email: s.email, phone: s.phone, orderChannel: s.orderChannel },
      create: { code: s.code, name: s.name, email: s.email, phone: s.phone, orderChannel: s.orderChannel },
    });
    suppliers.set(s.code, sup);
    for (const g of s.groups) {
      await prisma.supplierFoodGroup.upsert({
        where: { supplierId_groupNo: { supplierId: sup.id, groupNo: g } },
        update: {},
        create: { supplierId: sup.id, groupNo: g },
      });
    }
  }

  // Price List (2026 contract)
  let priceList = await prisma.priceList.findFirst({ where: { label: '2026 Annual Supply Contract' } });
  if (!priceList) {
    priceList = await prisma.priceList.create({
      data: {
        label: '2026 Annual Supply Contract',
        validFrom: new Date('2026-01-01T00:00:00Z'),
        validTo: new Date('2027-12-31T23:59:59Z'),
        active: true,
      },
    });
  }

  const samplePrices: Array<[string, string, number]> = [
    ['4031', 'LANKADRY', 185],
    ['1040', 'SUNRISE', 420],
    ['1010', 'SUNRISE', 160],
    ['1012', 'SUNRISE', 520],
    ['6041', 'CITYFOOD', 2450],
    ['4029', 'LANKADRY', 1900],
    ['4026', 'LANKADRY', 265],
    ['4045', 'LANKADRY', 95],
    ['4044', 'LANKADRY', 780],
    ['1032', 'SUNRISE', 35],
    ['1033', 'SUNRISE', 2],
    ['4030', 'LANKADRY', 160],
    ['2004', 'SUNRISE', 28],
    ['4020', 'LANKADRY', 520],
    ['4008', 'LANKADRY', 1350],
    ['4012', 'LANKADRY', 900],
    ['4006', 'LANKADRY', 2200],
    ['4007', 'LANKADRY', 1800],
    ['4009', 'LANKADRY', 650],
    ['4010', 'LANKADRY', 750],
    ['4011', 'LANKADRY', 3800],
    ['4013', 'LANKADRY', 1400],
    ['4017', 'LANKADRY', 950],
    ['4018', 'LANKADRY', 820],
    ['1035', 'SUNRISE', 300],
    ['1036', 'SUNRISE', 350],
    ['1038', 'SUNRISE', 1200],
    ['3001', 'LANKADRY', 42],
    ['3004', 'LANKADRY', 1250],
    ['CFC-FISH', 'CFC', 1400],
    ['CFC-DFISH', 'CFC', 1800],
    ['FUEL-FW', 'WIJAYA', 45],
    ['5001', 'LANKADRY', 290],
    ['2001', 'SUNRISE', 1800],
    ['2002', 'SUNRISE', 260],
    ['2006', 'SUNRISE', 32],
    ['2008', 'SUNRISE', 90],
    ['2009', 'SUNRISE', 220],
    ['2010', 'SUNRISE', 350],
    ['2011', 'SUNRISE', 150],
    ['6018', 'CITYFOOD', 420],
  ];

  for (const [serial, supCode, price] of samplePrices) {
    const item = bySerial.get(serial);
    const sup = suppliers.get(supCode);
    if (!item || !sup) continue;
    await prisma.priceListItem.upsert({
      where: {
        priceListId_supplierId_foodItemId: {
          priceListId: priceList.id,
          supplierId: sup.id,
          foodItemId: item.id,
        },
      },
      update: { price },
      create: { priceListId: priceList.id, supplierId: sup.id, foodItemId: item.id, price },
    });
  }

  // Monthly Limits (current month YYYY-MM)
  const nowMonth = new Date().toISOString().slice(0, 7);
  const limitDefs: Array<{ serial: string; qty: number; budgetRs?: number; yearlyBudgetRs?: number; minRemainingRs?: number }> = [
    { serial: '4031', qty: 900, budgetRs: 180000, yearlyBudgetRs: 2100000, minRemainingRs: 500 },
    { serial: '4045', qty: 150, budgetRs: 18000, yearlyBudgetRs: 200000, minRemainingRs: 500 },
    { serial: '4044', qty: 64, budgetRs: 55000, yearlyBudgetRs: 650000, minRemainingRs: 500 },
    { serial: '6041', qty: 120, budgetRs: 300000, yearlyBudgetRs: 3500000, minRemainingRs: 500 },
    { serial: '4026', qty: 180, budgetRs: 50000, yearlyBudgetRs: 600000, minRemainingRs: 500 },
    { serial: '1010', qty: 300, budgetRs: 50000, yearlyBudgetRs: 600000, minRemainingRs: 500 },
    { serial: '1012', qty: 300, budgetRs: 160000, yearlyBudgetRs: 1800000, minRemainingRs: 500 },
    { serial: '1040', qty: 350, budgetRs: 150000, yearlyBudgetRs: 1700000, minRemainingRs: 500 },
    // Demo items with realistic monthly & yearly money allocations
    { serial: '2001', qty: 25, budgetRs: 45000, yearlyBudgetRs: 540000, minRemainingRs: 500 },
    { serial: '3001', qty: 1500, budgetRs: 63000, yearlyBudgetRs: 750000, minRemainingRs: 500 },
    { serial: '2010', qty: 20, budgetRs: 450, yearlyBudgetRs: 12000, minRemainingRs: 500 },
    { serial: '2002', qty: 100, budgetRs: 26000, yearlyBudgetRs: 300000, minRemainingRs: 500 },
    { serial: '2009', qty: 80, budgetRs: 18000, yearlyBudgetRs: 200000, minRemainingRs: 500 },
  ];
  for (const def of limitDefs) {
    const item = bySerial.get(def.serial);
    if (!item) continue;
    await prisma.monthlyLimit.upsert({
      where: { month_foodItemId: { month: nowMonth, foodItemId: item.id } },
      update: {
        qty: def.qty,
        budgetRs: def.budgetRs ?? null,
        yearlyBudgetRs: def.yearlyBudgetRs ?? null,
        minRemainingRs: def.minRemainingRs ?? null,
      },
      create: {
        month: nowMonth,
        foodItemId: item.id,
        qty: def.qty,
        budgetRs: def.budgetRs ?? null,
        yearlyBudgetRs: def.yearlyBudgetRs ?? null,
        minRemainingRs: def.minRemainingRs ?? null,
      },
    });
  }

  // Weekly Diet Programme (Patients: Sun=V, Mon=E, Tue=F, Wed=DF, Thu=MCF, Fri=F, Sat=E)
  const existingProg = await prisma.weeklyProgramme.count();
  if (existingProg === 0) {
    const patProg: DietVariant[] = [
      DietVariant.V,
      DietVariant.E,
      DietVariant.F,
      DietVariant.DF,
      DietVariant.MCF,
      DietVariant.F,
      DietVariant.E,
    ];
    const empProg: DietVariant[] = [
      DietVariant.V,
      DietVariant.E,
      DietVariant.V,
      DietVariant.F,
      DietVariant.V,
      DietVariant.MCF,
      DietVariant.DF,
    ];
    for (let d = 0; d < 7; d++) {
      await prisma.weeklyProgramme.create({
        data: { audience: Audience.PATIENT, weekday: d, variant: patProg[d]!, setByUserId: adminUser.id },
      });
      await prisma.weeklyProgramme.create({
        data: { audience: Audience.EMPLOYEE, weekday: d, variant: empProg[d]!, setByUserId: adminUser.id },
      });
    }
  }

  // Monthly Vegetable Plan (Gotukola 100% green veg, Pumpkin 50% + Beans 50% veg)
  const existingVegPlan = await prisma.vegetablePlan.count({ where: { month: nowMonth } });
  if (existingVegPlan === 0) {
    const gotukola = bySerial.get('1040');
    const pumpkin = bySerial.get('1010');
    const beans = bySerial.get('1012');
    if (gotukola) {
      await prisma.vegetablePlan.create({ data: { month: nowMonth, genericKey: 'GREEN_VEG', foodItemId: gotukola.id, share: 1.0 } });
    }
    if (pumpkin && beans) {
      await prisma.vegetablePlan.create({ data: { month: nowMonth, genericKey: 'VEG', foodItemId: pumpkin.id, share: 0.5 } });
      await prisma.vegetablePlan.create({ data: { month: nowMonth, genericKey: 'VEG', foodItemId: beans.id, share: 0.5 } });
    }
  }

  // Standby Ready-Made Meal Arrangement (Lanka Catering Services)
  const existingStandby = await prisma.standbyArrangement.count();
  if (existingStandby === 0) {
    const vendor = suppliers.get('LANKACAT')!;
    const arr = await prisma.standbyArrangement.create({
      data: {
        vendorSupplierId: vendor.id,
        contractRef: 'PROC/CAT/2026/07',
        validFrom: new Date('2026-01-01T00:00:00Z'),
        validTo: new Date('2027-03-31T23:59:59Z'),
        leadTimeHours: 6,
        deliveryPlace: 'Main kitchen',
        active: true,
      },
    });

    const packetDefs = [
      { code: 'RC_F', name: 'Rice & curry — full', diets: ['NF', 'HP', 'HE', 'LT', 'PY', 'SP', 'PD'], portion: PacketPortion.FULL, mealSlots: ['LUNCH', 'DINNER'], price: 420 },
      { code: 'RC_H', name: 'Rice & curry — half / child', diets: ['NF', 'NH', 'HP', 'HE', 'LT', 'PY', 'SP', 'PD'], portion: PacketPortion.HALF_CHILD, mealSlots: ['LUNCH', 'DINNER'], price: 260 },
      { code: 'DB', name: 'Diabetic meal', diets: ['DB'], portion: PacketPortion.ANY, mealSlots: ['LUNCH', 'DINNER', 'MORNING_MEAL'], price: 450 },
      { code: 'KD', name: 'Kidney meal', diets: ['KD'], portion: PacketPortion.ANY, mealSlots: ['LUNCH', 'DINNER', 'MORNING_MEAL'], price: 450 },
      { code: 'BF_F', name: 'Breakfast — full', diets: ['NF', 'HP', 'HE', 'LT', 'PY', 'SP', 'PD'], portion: PacketPortion.FULL, mealSlots: ['MORNING_MEAL'], price: 220 },
      { code: 'BF_H', name: 'Breakfast — half / child', diets: ['NF', 'NH', 'HP', 'HE', 'LT', 'PY', 'SP', 'PD'], portion: PacketPortion.HALF_CHILD, mealSlots: ['MORNING_MEAL'], price: 150 },
    ];
    for (const pk of packetDefs) {
      const created = await prisma.packetType.create({
        data: {
          arrangementId: arr.id,
          code: pk.code,
          name: pk.name,
          mealSlots: pk.mealSlots,
          portion: pk.portion,
          price: pk.price,
        },
      });
      for (const dc of pk.diets) {
        await prisma.packetTypeDiet.create({
          data: { packetTypeId: created.id, dietTypeCode: dc },
        });
      }
    }

    await prisma.standbyExtraItem.createMany({
      data: [
        { arrangementId: arr.id, name: 'Milk packet 200 ml', foodItemId: bySerial.get('6018')?.id ?? null, unit: 'packet', price: 110, notInPackets: true },
        { arrangementId: arr.id, name: 'Ripe banana', foodItemId: bySerial.get('2004')?.id ?? null, unit: 'each', price: 28, notInPackets: true },
        { arrangementId: arr.id, name: 'Tea packet (morning and evening)', foodItemId: bySerial.get('4029')?.id ?? null, unit: 'packet', price: 40, notInPackets: true },
      ],
    });
  }

  // Contacts & Contact Groups
  const contacts = [
    { name: 'Director (Dr. R. Wijesinghe)', email: 'mihizjp@gmail.com', roleLabel: 'Head of Institution', internal: true },
    { name: 'Hospital Secretary', email: 'shannos123r@gmail.com', roleLabel: 'Hospital Secretary', internal: true },
    { name: 'DD (Finance) & Diet Stewardess', email: 'liliw3492@gmail.com', roleLabel: 'Finance / Kitchen', internal: true },
    { name: 'Diet Office', email: 'hospitalmeal2@gmail.com', roleLabel: 'Diet Clerk', internal: true },
  ];
  const createdContacts = [];
  for (const c of contacts) {
    createdContacts.push(
      await prisma.contact.upsert({
        where: { email: c.email },
        update: { name: c.name, roleLabel: c.roleLabel, internal: c.internal, active: true },
        create: c,
      }),
    );
  }
  // Deactivate any old sample .local contacts
  await prisma.contact.updateMany({
    where: { email: { endsWith: '@hospital.local' } },
    data: { active: false },
  });

  const fmc = await prisma.contactGroup.upsert({
    where: { name: 'FMC members' },
    update: {},
    create: { name: 'FMC members', description: 'Food Management Committee' },
  });
  const progGroup = await prisma.contactGroup.upsert({
    where: { name: 'Weekly programme' },
    update: {},
    create: { name: 'Weekly programme', description: 'Internal distribution list for weekly programme' },
  });
  for (const c of createdContacts) {
    await prisma.contactGroupMember.upsert({
      where: { groupId_contactId: { groupId: progGroup.id, contactId: c.id } },
      update: {},
      create: { groupId: progGroup.id, contactId: c.id },
    });
    await prisma.contactGroupMember.upsert({
      where: { groupId_contactId: { groupId: fmc.id, contactId: c.id } },
      update: {},
      create: { groupId: fmc.id, contactId: c.id },
    });
  }

  // Patients (seed only if none exist)
  const patientCount = await prisma.patient.count();
  if (patientCount === 0) {
    const sampleNames = [
      'S. Perera', 'N. Fernando', 'R. Jayasinghe', 'M. Rathnayake', 'A. Bandara',
      'K. Dissanayake', 'P. Wickramasinghe', 'T. Herath', 'L. Gunawardena', 'D. Senanayake',
      'H. Kumari', 'W. Rajapaksha', 'F. Nazeer', 'J. Selvaraj', 'U. Abeysekara',
      'C. Karunaratne', 'I. Ekanayake', 'B. Liyanage', 'G. Ranasinghe', 'V. Thilakaratne',
      'S. Kandiah', 'Y. Samarasinghe',
    ];
    let seq = 0;

    async function addPatient(
      wardCode: string,
      bedNo: number,
      dietCode: string | null,
      portion: PortionType = PortionType.FULL,
      lunchHome = false,
      dinnerHome = false,
      allHome = false,
      age?: number,
      lateAdmission = false,
    ) {
      seq++;
      const ward = wards.get(wardCode)!;
      const bed = await prisma.bed.findUniqueOrThrow({
        where: { wardId_label: { wardId: ward.id, label: String(bedNo) } },
      });
      const patient = await prisma.patient.create({
        data: {
          bhtNo: `BHT-${4100 + seq}`,
          fullName: sampleNames[seq % sampleNames.length]!,
          age: age ?? (28 + ((seq * 7) % 45)),
          sex: seq % 2 === 0 ? Sex.FEMALE : Sex.MALE,
          wardId: ward.id,
          bedId: bed.id,
          lateAdmission,
        },
      });
      if (dietCode) {
        await prisma.dietEntry.create({
          data: {
            patientId: patient.id,
            dietTypeCode: dietCode,
            portion,
            lunchFromHome: lunchHome,
            dinnerFromHome: dinnerHome,
            allFromHome: allHome,
            takesMilk: true,
            createdByUserId: moUser.id,
          },
        });
      }
    }

    // Ward 1: EXACT BR-5 worked example (10 full, 3 half, 2 lunch-from-home, 1 ND, plus 1 needing diet)
    for (let i = 1; i <= 10; i++) await addPatient('W1', i, 'NF', PortionType.FULL);
    for (let i = 11; i <= 13; i++) await addPatient('W1', i, 'NF', PortionType.HALF, false, false, false, 9);
    await addPatient('W1', 14, 'NF', PortionType.FULL, true);
    await addPatient('W1', 15, 'NF', PortionType.FULL, true);
    await addPatient('W1', 16, 'NF', PortionType.FULL, false, false, true);
    await addPatient('W1', 17, null, PortionType.FULL);

    // Ward 2: 18 patients (including 3 Diabetic)
    for (let i = 1; i <= 18; i++) {
      if (i === 3 || i === 10 || i === 15) {
        await addPatient('W2', i, 'DB', PortionType.FULL);
      } else {
        await addPatient('W2', i, 'NF', i % 6 === 0 ? PortionType.HALF : PortionType.FULL, i % 4 === 0, i % 9 === 0);
      }
    }

    // Ward 3: 14 patients (1 Liquid, 1 late admission without diet)
    for (let i = 1; i <= 13; i++) {
      if (i === 5) {
        await addPatient('W3', i, 'LQ', PortionType.FULL);
      } else {
        await addPatient('W3', i, 'NF', PortionType.FULL, i % 3 === 0);
      }
    }
    await addPatient('W3', 14, null, PortionType.FULL, false, false, false, 41, true);

    // Ward 4: 15 patients (1 Kidney)
    for (let i = 1; i <= 15; i++) {
      if (i === 4) {
        await addPatient('W4', i, 'KD', PortionType.FULL);
      } else {
        await addPatient('W4', i, 'NF', i % 5 === 0 ? PortionType.HALF : PortionType.FULL, i % 2 === 0, false, i === 7);
      }
    }
  }

  // Sample Donations (v1.2: 1 received by kitchen, 1 waiting for kitchen with Other item)
  const donationCount = await prisma.donation.count();
  if (donationCount === 0) {
    const rice = bySerial.get('4031');
    const todayStr = new Date().toISOString().slice(0, 10);
    if (rice) {
      await prisma.donation.create({
        data: {
          date: todayStr,
          donor: 'Sri Bodhiraja Society',
          recordedByUserId: clerkUser.id,
          headApproved: false,
          status: DonationStatus.RECEIVED,
          lines: {
            create: {
              foodItemId: rice.id,
              qty: 5,
              unit: 'kg',
              receivedQty: 5,
              receivedByUserId: kitchenUser.id,
              receivedAt: new Date(),
              note: 'Good quality red raw rice received at kitchen stores',
            },
          },
        },
      });
    }
    const w1 = wards.get('W1')!;
    await prisma.donation.create({
      data: {
        date: todayStr,
        donor: 'Mr. P. Gunasekara',
        recordedByUserId: clerkUser.id,
        headApproved: true,
        wardId: w1.id,
        status: DonationStatus.RECORDED,
        lines: {
          create: {
            otherItemText: 'Kurakkan flour',
            qty: 5,
            unit: 'kg',
          },
        },
      },
    });
  }

  // Sample Minor Employees (P2)
  const empCount = await prisma.employee.count();
  if (empCount === 0) {
    const emps = [
      { salaryNo: 'EMP-101', fullName: 'R. Bandara', designation: 'Health Care Assistant', unit: 'Medical Ward 1' },
      { salaryNo: 'EMP-102', fullName: 'M. Silva', designation: 'Sanitary Labourer', unit: 'Surgical Ward 2' },
      { salaryNo: 'EMP-103', fullName: 'K. Ratnayake', designation: 'Kitchen Helper', unit: 'Main Kitchen' },
    ];
    for (const e of emps) {
      const emp = await prisma.employee.create({ data: e });
      await prisma.employeeApplication.create({
        data: {
          employeeId: emp.id,
          approvedAt: new Date('2026-01-05T00:00:00Z'),
          activeFrom: new Date('2026-01-05T00:00:00Z'),
        },
      });
    }
  }

  // Sample Report Schedules
  const schedCount = await prisma.reportSchedule.count();
  if (schedCount === 0) {
    await prisma.reportSchedule.createMany({
      data: [
        {
          reportKey: 'ward-summary',
          label: 'Daily summary',
          frequency: 'DAILY',
          time: '13:00',
          format: 'pdf',
          recipients: { groups: ['FMC members'], extraEmails: [] },
          active: true,
        },
        {
          reportKey: 'diet-analysis-h31a',
          label: 'Analysis of Diets (Health 31 A)',
          frequency: 'MONTHLY',
          time: '08:00',
          dayOfMonth: 1,
          format: 'xlsx',
          recipients: { groups: ['FMC members'], extraEmails: ['shannos123r@gmail.com'] },
          active: true,
        },
      ],
    });
  }

  // Supplier Agreements, Bills & Vendor Reviews (v3 §8 — additive only)
  const agreementCount = await prisma.supplierAgreement.count();
  if (agreementCount === 0) {
    const standbyArr = await prisma.standbyArrangement.findFirst({ where: { active: true } });

    const agDefs: Array<{
      supCode: string;
      type: AgreementType;
      reference: string;
      startDate: string;
      endDate: string;
      agreedAmount: number | null;
      notes: string;
      groups: string[];
      standbyArrangementId?: string | null;
    }> = [
      {
        supCode: 'SUNRISE',
        type: AgreementType.TENDER,
        reference: 'TND/2026/01-02',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        agreedAmount: 6500000,
        notes: 'Annual procurement committee tender for Schedule 1 Groups 01 (Vegetables) and 02 (Fruits).',
        groups: ['01', '02'],
      },
      {
        supCode: 'LANKADRY',
        type: AgreementType.TENDER,
        reference: 'TND/2026/03-05',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        agreedAmount: 9200000,
        notes: 'Annual procurement committee tender for Schedule 1 Groups 03 (Meat/Eggs), 04 (Dry Foods), and 05 (Bread).',
        groups: ['03', '04', '05'],
      },
      {
        supCode: 'CITYFOOD',
        type: AgreementType.TENDER,
        reference: 'TND/2026/06',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        agreedAmount: 4800000,
        notes: 'Annual procurement committee tender for Schedule 1 Group 06 (Milk & Dairy).',
        groups: ['06'],
      },
      {
        supCode: 'CFC',
        type: AgreementType.GOVERNMENT,
        reference: 'CAB/2009/05/14-CFC-2026',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        agreedAmount: null,
        notes: 'Government supplier (no tender) under Cabinet decision 14.05.2009 — MOH Circular 01-21/2015 Para 3.',
        groups: ['07'],
      },
      {
        supCode: 'WIJAYA',
        type: AgreementType.TENDER,
        reference: 'TND/2026/08',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        agreedAmount: 950000,
        notes: 'Fuel (firewood) supply agreement for main kitchen.',
        groups: ['08'],
      },
      {
        supCode: 'LANKACAT',
        type: AgreementType.STANDBY,
        reference: standbyArr?.contractRef ?? 'PROC/CAT/2026/07',
        startDate: '2026-01-01',
        endDate: '2027-03-31',
        agreedAmount: 1800000,
        notes: 'Standby ready-made meal vendor for special situations — MOH Circular Para 3(iv).',
        groups: [],
        standbyArrangementId: standbyArr?.id ?? null,
      },
      // Historical 2025 past agreement for read-only history & "Fill from last agreement"
      {
        supCode: 'LANKADRY',
        type: AgreementType.TENDER,
        reference: 'TND/2025/03-05',
        startDate: '2025-01-01',
        endDate: '2025-12-31',
        agreedAmount: 8400000,
        notes: 'Previous 2025 tender agreement (archived read-only history).',
        groups: ['03', '04', '05'],
      },
    ];

    const createdAgreements = new Map<string, { id: string; supplierId: string }>();
    for (const def of agDefs) {
      const sup = suppliers.get(def.supCode);
      if (!sup) continue;
      const ag = await prisma.supplierAgreement.create({
        data: {
          supplierId: sup.id,
          type: def.type,
          standbyArrangementId: def.standbyArrangementId ?? null,
          reference: def.reference,
          startDate: def.startDate,
          endDate: def.endDate,
          agreedAmount: def.agreedAmount,
          notes: def.notes,
          addedById: adminUser.id,
          scopes: {
            create: def.groups.map((g) => ({ groupNo: g, excluded: false })),
          },
        },
      });
      createdAgreements.set(def.reference, { id: ag.id, supplierId: sup.id });
    }

    // 3 sample monthly bills (1 with shortage deduction, 1 unpaid > 7 days to illustrate Payment due)
    const lankaDryAg = createdAgreements.get('TND/2026/03-05');
    const sunriseAg = createdAgreements.get('TND/2026/01-02');
    if (lankaDryAg) {
      await prisma.supplierBill.create({
        data: {
          agreementId: lankaDryAg.id,
          billMonth: '2026-09',
          billAmount: 640000,
          shortageDeduction: 0,
          amountPaid: 640000,
          paidDate: '2026-10-08',
          voucherNo: 'PV/2026/0912',
          enteredById: adminUser.id,
          enteredAt: new Date('2026-10-03T04:30:00Z'),
        },
      });
      await prisma.supplierBill.create({
        data: {
          agreementId: lankaDryAg.id,
          billMonth: '2026-10',
          billAmount: 685000,
          shortageDeduction: 12000,
          deductionOverrideReason: 'Health 945 short delivery deduction (3 deliveries)',
          amountPaid: 673000,
          paidDate: '2026-11-09',
          voucherNo: 'PV/2026/1044',
          enteredById: adminUser.id,
          enteredAt: new Date('2026-11-04T05:00:00Z'),
        },
      });
    }
    if (sunriseAg) {
      await prisma.supplierBill.create({
        data: {
          agreementId: sunriseAg.id,
          billMonth: '2026-11',
          billAmount: 495000,
          shortageDeduction: 0,
          enteredById: adminUser.id,
          enteredAt: new Date('2026-11-28T05:00:00Z'), // > 7 days ago -> shows "Payment due"
        },
      });
    }

    // 3 sample reviews (2 positive reviews + 1 open complaint)
    if (sunriseAg) {
      await prisma.vendorReview.create({
        data: {
          supplierId: sunriseAg.supplierId,
          agreementId: sunriseAg.id,
          type: VendorReviewType.REVIEW,
          rating: 5,
          relatedDate: '2026-11-18',
          comment: 'Fresh vegetables delivered on time every morning before 06:30.',
          createdById: kitchenUser.id,
        },
      });
    }
    if (lankaDryAg) {
      await prisma.vendorReview.create({
        data: {
          supplierId: lankaDryAg.supplierId,
          agreementId: lankaDryAg.id,
          type: VendorReviewType.REVIEW,
          rating: 4,
          relatedDate: '2026-11-22',
          comment: 'Good dry rations quality; invoicing submitted cleanly before the 5th.',
          createdById: approverUser.id,
        },
      });
      await prisma.vendorReview.create({
        data: {
          supplierId: lankaDryAg.supplierId,
          agreementId: lankaDryAg.id,
          type: VendorReviewType.COMPLAINT,
          rating: 2,
          reason: ComplaintReason.SHORT_QUANTITY,
          relatedDate: '2026-12-02',
          comment: 'Red raw rice arrived 15 kg short of the ordered quantity on Window A delivery.',
          status: VendorComplaintStatus.OPEN,
          createdById: clerkUser.id,
        },
      });
    }
  }

  // Enable the no-agreement safety switch in dev & datarun demo seeds only.
  // Production / fresh databases without demo seed leave this key absent -> defaults to OFF.
  const existingSwitch = await prisma.setting.findFirst({
    where: { key: 'block_extras_without_agreement' },
  });
  if (!existingSwitch) {
    await prisma.setting.create({
      data: {
        key: 'block_extras_without_agreement',
        value: 'true',
        version: 1,
        source: 'Demo / dev seed default',
      },
    });
  }
}

async function main() {
  const { bySerial } = await seedCircularData();
  if (process.env.SEED_DEMO_DATA !== 'false') {
    await seedDemoHospital(bySerial);
  }
  console.log('DietDesk seed complete.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
