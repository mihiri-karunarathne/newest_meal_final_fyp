import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import { calculateOrder } from '../calculate-order';
import {
  generateDietCode,
  isFishAllowedForTb,
  isLiquidDietReminderDue,
  suggestPaediatricMeasure,
  validateHeDiet,
} from '../diet-code';
import { checkMonthlyLimit, validateOverLimitLines } from '../limits';
import { OTHER_REQUIRED_MESSAGE, withOther } from '../other-choice';
import { calculateReadyMadeOrder } from '../ready-made';
import { roundUpToStep } from '../rounding';
import {
  canApproveOrder,
  canConfirmDonationReceipt,
  canConfirmScaleStep2,
  canReceiveOrder,
} from '../separation';
import { checkWardTally } from '../tally';
import { ItemOrderMeta, PacketTypeRule, PatientDietInput, SpiceRule, StandbyExtraRule } from '../types';

const SPICES: SpiceRule[] = [
  { foodItemSerial: '4020', foodItemName: 'Red Onions', gramsPerPortion: 8 },
  { foodItemSerial: '4008', foodItemName: 'Dried Chilies', gramsPerPortion: 4 },
  { foodItemSerial: '4012', foodItemName: 'Coriander', gramsPerPortion: 2 },
];

const ITEM_META: Record<string, ItemOrderMeta> = {
  '4031': { serial: '4031', name: 'Red Raw Rice', groupNo: '04', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.01, unitPrice: 185, isMorningItem: false, supplierId: 'sup-dry', supplierName: 'Lanka Dry', channel: 'EMAIL' },
  '1040': { serial: '1040', name: 'Gotukola (cleaned)', groupNo: '01', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.1, unitPrice: 420, isMorningItem: false, supplierId: 'sup-veg', supplierName: 'Sunrise Veg', channel: 'EMAIL' },
  '1010': { serial: '1010', name: 'Pumpkin', groupNo: '01', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.05, unitPrice: 160, isMorningItem: false, supplierId: 'sup-veg', supplierName: 'Sunrise Veg', channel: 'EMAIL' },
  '1012': { serial: '1012', name: 'Beans', groupNo: '01', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.05, unitPrice: 520, isMorningItem: false, supplierId: 'sup-veg', supplierName: 'Sunrise Veg', channel: 'EMAIL' },
  '6041': { serial: '6041', name: 'Full cream milk powder', groupNo: '06', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.01, unitPrice: 2450, isMorningItem: true, supplierId: 'sup-pack', supplierName: 'City Food', channel: 'EMAIL' },
  '4029': { serial: '4029', name: 'Good Quality Tea', groupNo: '04', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.01, unitPrice: 1900, isMorningItem: true, supplierId: 'sup-dry', supplierName: 'Lanka Dry', channel: 'EMAIL' },
  '4026': { serial: '4026', name: 'Sugar', groupNo: '04', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.1, unitPrice: 265, isMorningItem: true, supplierId: 'sup-dry', supplierName: 'Lanka Dry', channel: 'EMAIL' },
  '4045': { serial: '4045', name: 'Coconuts (not less than 850 g)', groupNo: '04', baseUnit: 'each', orderUnit: 'each', orderStep: 1, unitPrice: 95, isMorningItem: false, supplierId: 'sup-dry', supplierName: 'Lanka Dry', channel: 'EMAIL' },
  '4044': { serial: '4044', name: 'Coconut Oil', groupNo: '04', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.05, unitPrice: 780, isMorningItem: false, supplierId: 'sup-dry', supplierName: 'Lanka Dry', channel: 'EMAIL' },
  '1032': { serial: '1032', name: 'Limes (big)', groupNo: '01', baseUnit: 'each', orderUnit: 'each', orderStep: 1, unitPrice: 35, isMorningItem: false, supplierId: 'sup-veg', supplierName: 'Sunrise Veg', channel: 'EMAIL' },
  '1033': { serial: '1033', name: 'Green Chilies', groupNo: '01', baseUnit: 'pods', orderUnit: 'pods', orderStep: 1, unitPrice: 2, isMorningItem: false, supplierId: 'sup-veg', supplierName: 'Sunrise Veg', channel: 'EMAIL' },
  '4030': { serial: '4030', name: 'Kitchen Salt iodised', groupNo: '04', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.05, unitPrice: 160, isMorningItem: false, supplierId: 'sup-dry', supplierName: 'Lanka Dry', channel: 'EMAIL' },
  '2004': { serial: '2004', name: 'Ambul Kesel / Banana', groupNo: '02', baseUnit: 'each', orderUnit: 'each', orderStep: 1, unitPrice: 28, isMorningItem: true, supplierId: 'sup-veg', supplierName: 'Sunrise Veg', channel: 'EMAIL' },
  '4020': { serial: '4020', name: 'Red Onions', groupNo: '04', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.01, unitPrice: 520, isMorningItem: false, supplierId: 'sup-dry', supplierName: 'Lanka Dry', channel: 'EMAIL' },
  '4008': { serial: '4008', name: 'Dried Chilies', groupNo: '04', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.01, unitPrice: 1350, isMorningItem: false, supplierId: 'sup-dry', supplierName: 'Lanka Dry', channel: 'EMAIL' },
  '4012': { serial: '4012', name: 'Coriander', groupNo: '04', baseUnit: 'g', orderUnit: 'kg', orderStep: 0.01, unitPrice: 900, isMorningItem: false, supplierId: 'sup-dry', supplierName: 'Lanka Dry', channel: 'EMAIL' },
  '3001': { serial: '3001', name: 'Eggs (not less than 45 g)', groupNo: '03', baseUnit: 'each', orderUnit: 'each', orderStep: 1, unitPrice: 42, isMorningItem: false, supplierId: 'sup-dry', supplierName: 'Lanka Dry', channel: 'EMAIL' },
  'FUEL-FW': { serial: 'FUEL-FW', name: 'Firewood', groupNo: '08', baseUnit: 'kg', orderUnit: 'kg', orderStep: 1, unitPrice: 45, isMorningItem: false, supplierId: 'sup-fuel', supplierName: 'Wijaya Firewood', channel: 'PHONE' },
};

function buildWard1Fixture(): PatientDietInput[] {
  const pts: PatientDietInput[] = [];
  for (let i = 1; i <= 10; i++) {
    pts.push({ patientId: `p-${i}`, wardId: 'W1', bedLabel: `${i}`, bhtNo: `BHT-${i}`, ageYears: 35, dietTypeCode: 'NF', portion: 'FULL', lunchFromHome: false, dinnerFromHome: false, allFromHome: false, takesMilk: true });
  }
  for (let i = 11; i <= 13; i++) {
    pts.push({ patientId: `p-${i}`, wardId: 'W1', bedLabel: `${i}`, bhtNo: `BHT-${i}`, ageYears: 9, dietTypeCode: 'NF', portion: 'HALF', lunchFromHome: false, dinnerFromHome: false, allFromHome: false, takesMilk: true });
  }
  for (let i = 14; i <= 15; i++) {
    pts.push({ patientId: `p-${i}`, wardId: 'W1', bedLabel: `${i}`, bhtNo: `BHT-${i}`, ageYears: 40, dietTypeCode: 'NF', portion: 'FULL', lunchFromHome: true, dinnerFromHome: false, allFromHome: false, takesMilk: true });
  }
  pts.push({ patientId: 'p-16', wardId: 'W1', bedLabel: '16', bhtNo: 'BHT-16', ageYears: 50, dietTypeCode: 'NF', portion: 'FULL', lunchFromHome: false, dinnerFromHome: false, allFromHome: true, takesMilk: true });
  return pts;
}

describe('BR-5 & TC-CAL calculation engine', () => {
  it('TC-CAL-01: reproduces BR-5 worked example exactly (one-order mode, vegetable day)', () => {
    const res = calculateOrder({
      mode: 'ONE_ORDER',
      window: 'SINGLE',
      variant: 'V',
      patients: buildWard1Fixture(),
      vegetablePlan: [],
      spices: SPICES,
      itemMeta: ITEM_META,
    });

    const bySerial = new Map(res.lines.map((l) => [l.foodItemSerial, l]));

    // Rice: 10*250 + 3*125 + 2*(75+75) = 3,175 g = 3.18 kg
    expect(bySerial.get('4031')?.dietsQty.toNumber()).toBe(3175);
    expect(bySerial.get('4031')?.orderQty.toNumber()).toBe(3.18);

    // Green vegetable: 10*120 + 3*60 + 2*60 = 1,500 g
    expect(bySerial.get('1040')?.dietsQty.toNumber()).toBe(1500);

    // Vegetable (50/50 split Pumpkin + Beans): total 2,250 g (TC-CAL-13)
    const pumpkin = bySerial.get('1010')!.dietsQty;
    const beans = bySerial.get('1012')!.dietsQty;
    expect(pumpkin.toNumber()).toBe(1125);
    expect(beans.toNumber()).toBe(1125);
    expect(pumpkin.plus(beans).toNumber()).toBe(2250);

    // Milk (veg day): (10 + 1.5 + 2) * 224 ml = 3,024 ml (378 g powder)
    expect(res.milkSummary.totalMl.toNumber()).toBe(3024);
    expect(res.milkSummary.totalPowderGrams.toNumber()).toBe(378);
    expect(bySerial.get('6041')?.dietsQty.toNumber()).toBe(378);

    // Curry portions: 10 + 1.5 + 2*0.5 = 12.5
    expect(res.totalCurryPortions.toNumber()).toBe(12.5);
    expect(bySerial.get('4020')?.dietsQty.toNumber()).toBe(100); // Red onions: 12.5 * 8g
    expect(bySerial.get('4008')?.dietsQty.toNumber()).toBe(50);  // Dry chillies: 12.5 * 4g

    // Coconut: (10 + 1.5 + 2*0.5) * 0.2 = 2.5 -> order 3 (TC-CAL-08)
    expect(bySerial.get('4045')?.dietsQty.toNumber()).toBe(2.5);
    expect(bySerial.get('4045')?.orderQty.toNumber()).toBe(3);
  });

  it('TC-CAL-02 & TC-CAL-03: two-order mode Window A vs Window B', () => {
    const patients = buildWard1Fixture();
    // Add one V/D (dinner from home) patient
    patients.push({
      patientId: 'p-17', wardId: 'W1', bedLabel: '17', bhtNo: 'BHT-17', ageYears: 30,
      dietTypeCode: 'NF', portion: 'FULL', lunchFromHome: false, dinnerFromHome: true, allFromHome: false, takesMilk: true,
    });

    const winA = calculateOrder({
      mode: 'TWO_ORDERS', window: 'A', variant: 'V', patients, vegetablePlan: [], spices: SPICES, itemMeta: ITEM_META,
    });
    const riceA = winA.lines.find((l) => l.foodItemSerial === '4031')!;
    // Window A rice: 10*150 + 3*75 + 2*150 + 0 (ND) + 1*75 (V/D gets morning meal only) = 2100g
    expect(riceA.dietsQty.toNumber()).toBe(2100);

    const winB = calculateOrder({
      mode: 'TWO_ORDERS', window: 'B', variant: 'V', patients, vegetablePlan: [], spices: SPICES, itemMeta: ITEM_META,
    });
    const riceB = winB.lines.find((l) => l.foodItemSerial === '4031')!;
    // Window B lunch rice: 10*100 + 3*50 + 0 (V/N excluded) + 0 (ND) + 1*100 (V/D included) = 1250g
    expect(riceB.dietsQty.toNumber()).toBe(1250);
  });

  it('TC-CAL-04: V/ND patient receives morning tea, morning meal, evening tea only', () => {
    const p: PatientDietInput = {
      patientId: 'p-vnd', wardId: 'W1', bedLabel: '1', bhtNo: 'BHT-1', ageYears: 40,
      dietTypeCode: 'NF', portion: 'FULL', lunchFromHome: true, dinnerFromHome: true, allFromHome: false, takesMilk: true,
    };
    expect(generateDietCode({ dietTypeCode: 'NF', variant: 'V', portion: 'FULL', lunchFromHome: true, dinnerFromHome: true, allFromHome: false })).toBe('V/ND');

    const res = calculateOrder({
      mode: 'ONE_ORDER', window: 'SINGLE', variant: 'V', patients: [p], vegetablePlan: [], spices: SPICES, itemMeta: ITEM_META,
    });
    const serials = new Set(res.lines.map((l) => l.foodItemSerial));
    expect(res.lines.find((l) => l.foodItemSerial === '4031')?.dietsQty.toNumber()).toBe(75); // morning meal only
    expect(serials.has('4029')).toBe(true); // tea
    expect(serials.has('4026')).toBe(true); // sugar
    expect(serials.has('6041')).toBe(true); // milk
    expect(serials.has('1040')).toBe(false); // no green veg
    expect(serials.has('2004')).toBe(false); // no lunch banana
  });

  it('TC-CAL-05: Milk on vegetable vs egg day and "no milk" exclusion', () => {
    const pts: PatientDietInput[] = [
      { patientId: 'p1', wardId: 'W1', bedLabel: '1', bhtNo: '1', ageYears: 30, dietTypeCode: 'NF', portion: 'FULL', lunchFromHome: false, dinnerFromHome: false, allFromHome: false, takesMilk: true },
      { patientId: 'p2', wardId: 'W1', bedLabel: '2', bhtNo: '2', ageYears: 30, dietTypeCode: 'NF', portion: 'FULL', lunchFromHome: false, dinnerFromHome: false, allFromHome: false, takesMilk: false },
    ];
    const veg = calculateOrder({ mode: 'ONE_ORDER', window: 'SINGLE', variant: 'V', patients: pts, vegetablePlan: [], spices: SPICES, itemMeta: ITEM_META });
    const egg = calculateOrder({ mode: 'ONE_ORDER', window: 'SINGLE', variant: 'E', patients: pts, vegetablePlan: [], spices: SPICES, itemMeta: ITEM_META });
    expect(veg.milkSummary.totalPowderGrams.toNumber()).toBe(28);
    expect(egg.milkSummary.totalPowderGrams.toNumber()).toBe(25);
  });

  it('TC-CAL-07: Kitchen-confirmed donation + 5% wastage cut then single round up', () => {
    const pts = buildWard1Fixture();
    // 10 full + 3 half + 2 V/N = 3,175 g rice; let's use 40 full patients = 10,000 g rice (10 kg)
    const forty: PatientDietInput[] = Array.from({ length: 40 }, (_, i) => ({
      patientId: `p-${i}`, wardId: 'W1', bedLabel: `${i + 1}`, bhtNo: `B-${i}`, ageYears: 35,
      dietTypeCode: 'NF', portion: 'FULL', lunchFromHome: false, dinnerFromHome: false, allFromHome: false, takesMilk: true,
    }));
    const res = calculateOrder({
      mode: 'ONE_ORDER', window: 'SINGLE', variant: 'V', patients: forty,
      vegetablePlan: [], spices: SPICES, itemMeta: ITEM_META,
      donations: [{ foodItemSerial: '4031', confirmedQtyInBaseUnit: 5000 }], // 5 kg confirmed
      wastageCutPctByGroup: { '04': 5 },
    });
    const rice = res.lines.find((l) => l.foodItemSerial === '4031')!;
    // (10000 - 5000) * 0.95 = 4750 g = 4.75 kg
    expect(rice.grossQty.toNumber()).toBe(10000);
    expect(rice.donationQty.toNumber()).toBe(5000);
    expect(rice.netQty.toNumber()).toBe(4750);
    expect(rice.orderQty.toNumber()).toBe(4.75);
    expect(pts.length).toBe(16);
  });

  it('TC-CAL-09..12: Paediatric age bands, HE validation, TB rules, Liquid 3-day check', () => {
    expect(suggestPaediatricMeasure(0.4).allowed).toBe(false);
    expect(suggestPaediatricMeasure(0.8).measure).toBe(4);
    expect(suggestPaediatricMeasure(1.5).measure).toBe(3);
    expect(suggestPaediatricMeasure(4).measure).toBe(2);
    expect(suggestPaediatricMeasure(9).measure).toBe(1);

    expect(validateHeDiet(['Egg']).valid).toBe(false);
    expect(validateHeDiet(['Egg']).code).toBe('HE_TWO_ITEMS');
    expect(validateHeDiet(['Egg', 'Chicken']).valid).toBe(true);
    expect(validateHeDiet(['Egg'], true).valid).toBe(true); // pregnant mother

    expect(isFishAllowedForTb('Tuna (Balaya)', true)).toBe(false);
    expect(isFishAllowedForTb('Paraw', true)).toBe(true);

    const start = new Date('2026-11-25T08:00:00Z');
    expect(isLiquidDietReminderDue('LQ', start, new Date('2026-11-29T09:00:00Z'))).toBe(true);
    expect(isLiquidDietReminderDue('LQ', start, new Date('2026-11-27T09:00:00Z'))).toBe(false);
  });

  it('TC-CAL-14: 1,500 patients precision and speed (< 1 s)', () => {
    const many: PatientDietInput[] = Array.from({ length: 1500 }, (_, i) => ({
      patientId: `big-${i}`, wardId: `W${(i % 10) + 1}`, bedLabel: `${(i % 150) + 1}`, bhtNo: `BHT-${i}`,
      ageYears: 30, dietTypeCode: 'NF', portion: i % 5 === 0 ? 'HALF' : 'FULL',
      lunchFromHome: false, dinnerFromHome: false, allFromHome: false, takesMilk: true,
    }));
    const t0 = performance.now();
    const res = calculateOrder({
      mode: 'ONE_ORDER', window: 'SINGLE', variant: 'V', patients: many,
      vegetablePlan: [], spices: SPICES, itemMeta: ITEM_META,
    });
    const elapsed = performance.now() - t0;
    // 1200 full * 250 + 300 half * 125 = 300000 + 37500 = 337500 g = 337.50 kg exact
    const rice = res.lines.find((l) => l.foodItemSerial === '4031')!;
    expect(rice.dietsQty.toNumber()).toBe(337500);
    expect(rice.orderQty.toNumber()).toBe(337.5);
    expect(elapsed).toBeLessThan(1000);
  });
});

describe('Ready-made meal packet calculation (TC-CON-02 .. TC-CON-05)', () => {
  const PACKETS: PacketTypeRule[] = [
    { id: 'pk-rcf', code: 'RC_F', name: 'Rice & curry — full', dietTypeCodes: ['NF'], mealSlots: ['LUNCH', 'DINNER'], portion: 'FULL', price: 420 },
    { id: 'pk-rch', code: 'RC_H', name: 'Rice & curry — half / child', dietTypeCodes: ['NF', 'NH'], mealSlots: ['LUNCH', 'DINNER'], portion: 'HALF_CHILD', price: 260 },
  ];
  const EXTRAS: StandbyExtraRule[] = [
    { id: 'ex-milk', name: 'Milk packet 200 ml', unit: 'packet', price: 110, kind: 'MILK' },
    { id: 'ex-ban', name: 'Ripe banana', unit: 'each', price: 28, kind: 'BANANA' },
  ];

  it('TC-CON-02 & TC-CON-03: Ward 1 dinner vs lunch packet counts', () => {
    const patients = buildWard1Fixture();
    const dinner = calculateReadyMadeOrder({ patients, affectedMealSlots: ['DINNER'], packetTypes: PACKETS, extraRules: EXTRAS });
    expect(dinner.totalsByMealAndPacket.find((x) => x.packetTypeCode === 'RC_F')?.qty).toBe(12); // 10 V + 2 V/N
    expect(dinner.totalsByMealAndPacket.find((x) => x.packetTypeCode === 'RC_H')?.qty).toBe(3);  // 3 V/2

    const lunch = calculateReadyMadeOrder({ patients, affectedMealSlots: ['LUNCH'], packetTypes: PACKETS, extraRules: EXTRAS });
    expect(lunch.totalsByMealAndPacket.find((x) => x.packetTypeCode === 'RC_F')?.qty).toBe(10); // V/N excluded
    expect(lunch.totalsByMealAndPacket.find((x) => x.packetTypeCode === 'RC_H')?.qty).toBe(3);
  });

  it('TC-CON-04: Liquid diet listed as unmapped', () => {
    const patients: PatientDietInput[] = [
      { patientId: 'lq-1', wardId: 'W3', bedLabel: '5', bhtNo: 'BHT-50', ageYears: 45, dietTypeCode: 'LQ', portion: 'FULL', lunchFromHome: false, dinnerFromHome: false, allFromHome: false, takesMilk: true },
    ];
    const res = calculateReadyMadeOrder({ patients, affectedMealSlots: ['DINNER'], packetTypes: PACKETS, extraRules: EXTRAS });
    expect(res.unmappedPatients).toHaveLength(1);
    expect(res.unmappedPatients[0]?.dietTypeCode).toBe('LQ');
  });

  it('TC-CON-05: Mixed mode excludes dinner from raw order while keeping morning', () => {
    const patients = buildWard1Fixture();
    const raw = calculateOrder({
      mode: 'TWO_ORDERS', window: 'A', variant: 'V', patients, vegetablePlan: [], spices: SPICES, itemMeta: ITEM_META,
      readyMadeExcludedSlots: ['DINNER'],
    });
    // Rice in Window A without DINNER = morning meal only: 10*75 + 3*37.5 + 2*75 = 1012.5 g
    expect(raw.lines.find((l) => l.foodItemSerial === '4031')?.dietsQty.toNumber()).toBe(1012.5);
  });
});

describe('Limits, Separation of duties, Tally, Rounding, and Other (BR-6..BR-14)', () => {
  it('Checks monthly limits and over-limit validation', () => {
    expect(checkMonthlyLimit({ monthToDateOrdered: new Decimal(85), thisOrderQty: new Decimal(10), monthlyLimit: new Decimal(100) }).status).toBe('WARN');
    expect(checkMonthlyLimit({ monthToDateOrdered: new Decimal(95), thisOrderQty: new Decimal(10), monthlyLimit: new Decimal(100) }).status).toBe('OVER');
    expect(validateOverLimitLines([{ foodItemName: 'Coconuts', limitPct: new Decimal(102) }]).valid).toBe(false);
    expect(validateOverLimitLines([{ foodItemName: 'Coconuts', limitPct: new Decimal(102), overLimitReason: 'Ward 4 surge', procurementBoardRef: 'PB/2026/118' }]).valid).toBe(true);
  });

  it('Enforces separation of duties (BR-6.4, BR-7.1, BR-8.3, BR-10.2)', () => {
    expect(canApproveOrder('u1', 'u1').allowed).toBe(false);
    expect(canApproveOrder('u2', 'u1').allowed).toBe(true);
    expect(canReceiveOrder('u1', 'u1', 'u2').allowed).toBe(false);
    expect(canReceiveOrder('u2', 'u1', 'u2').allowed).toBe(false);
    expect(canReceiveOrder('u3', 'u1', 'u2').allowed).toBe(true);
    expect(canConfirmScaleStep2('u1', 'u1').allowed).toBe(false);
    expect(canConfirmDonationReceipt('u1', 'u1').allowed).toBe(false);
  });

  it('Checks ward tally and roundUpToStep', () => {
    const tally = checkWardTally([
      { patientId: '1', bedLabel: '1', bhtNo: 'B1', hasDietOrNd: true, lateAdmission: false },
      { patientId: '2', bedLabel: '2', bhtNo: 'B2', hasDietOrNd: false, lateAdmission: false },
    ]);
    expect(tally.matches).toBe(false);
    expect(tally.missingDietBeds).toHaveLength(1);
    expect(roundUpToStep(new Decimal('2.5'), new Decimal('1')).toNumber()).toBe(3);
    expect(roundUpToStep(new Decimal('3.0'), new Decimal('0.1')).toNumber()).toBe(3);
  });

  it('TC-OTH-01: withOther rejects empty Other text and accepts >= 3 chars', () => {
    const schema = withOther(['SHUTDOWN', 'OTHER'], 'reason', 'reasonText');
    const bad = schema.safeParse({ reason: 'OTHER', reasonText: '  ' });
    expect(bad.success).toBe(false);
    if (!bad.success) {
      expect(bad.error.issues[0]?.message).toBe(OTHER_REQUIRED_MESSAGE);
    }
    expect(schema.safeParse({ reason: 'OTHER', reasonText: 'Flooding' }).success).toBe(true);
    expect(schema.safeParse({ reason: 'SHUTDOWN' }).success).toBe(true);
  });
});
