import Decimal from 'decimal.js';
import { generateDietCode } from './diet-code';
import { checkMonthlyLimit } from './limits';
import { convertToOrderUnit, roundUpToStep } from './rounding';
import { getCurryPortionFactor, getPatientWindowSlots, getPortionFactor, getWindowSlots } from './slots';
import {
  CalculatedOrderLine,
  DietVariantCode,
  DonationCredit,
  ItemOrderMeta,
  OrderMode,
  PatientDietInput,
  SlotCode,
  SpiceRule,
  VegetablePlanEntry,
  WindowCode,
} from './types';

export interface CalculateOrderInput {
  mode: OrderMode;
  window: WindowCode;
  variant: DietVariantCode;
  patients: PatientDietInput[];
  vegetablePlan: VegetablePlanEntry[];
  spices: SpiceRule[];
  itemMeta: Record<string, ItemOrderMeta>;
  donations?: DonationCredit[];
  wastageCutPctByGroup?: Record<string, number>;
  monthToDateBySerial?: Record<string, number>;
  monthlyLimitBySerial?: Record<string, number>;
  monthlyLimitWarnPct?: number;
  readyMadeExcludedSlots?: SlotCode[];
}

interface Accumulator {
  dietsQty: Decimal;
  extrasQty: Decimal;
  sourceRef: string;
  groups: Map<string, { count: number; totalQty: Decimal; perPatientSample: Decimal }>;
}

const DEFAULT_VEG_PLAN: VegetablePlanEntry[] = [
  { genericKey: 'GREEN_VEG', foodItemSerial: '1040', foodItemName: 'Gotukola (cleaned)', share: 1 },
  { genericKey: 'VEG', foodItemSerial: '1010', foodItemName: 'Pumpkin', share: 0.5 },
  { genericKey: 'VEG', foodItemSerial: '1012', foodItemName: 'Beans', share: 0.5 },
];

/**
 * Pure deterministic calculation engine (BR-5, 14_TECHNICAL_STANDARDS).
 * Uses Decimal.js for all quantities and money; rounds UP only once at order unit.
 */
export function calculateOrder(input: CalculateOrderInput): {
  lines: CalculatedOrderLine[];
  totalEstimatedCost: Decimal;
  milkSummary: { totalMl: Decimal; totalPowderGrams: Decimal };
  totalCurryPortions: Decimal;
} {
  const windowSlots = getWindowSlots(input.mode, input.window);
  const vegPlan = input.vegetablePlan.length > 0 ? input.vegetablePlan : DEFAULT_VEG_PLAN;
  const accMap = new Map<string, Accumulator>();

  let totalMilkMl = new Decimal(0);
  let totalMilkPowderG = new Decimal(0);
  let totalCurryPortions = new Decimal(0);

  function addDietNeed(
    serial: string,
    qty: Decimal,
    dietCode: string,
    sourceRef: string,
    perPatientQty: Decimal,
  ) {
    if (qty.lte(0)) return;
    let acc = accMap.get(serial);
    if (!acc) {
      acc = {
        dietsQty: new Decimal(0),
        extrasQty: new Decimal(0),
        sourceRef,
        groups: new Map(),
      };
      accMap.set(serial, acc);
    }
    acc.dietsQty = acc.dietsQty.plus(qty);
    const grp = acc.groups.get(dietCode);
    if (grp) {
      grp.count += 1;
      grp.totalQty = grp.totalQty.plus(qty);
    } else {
      acc.groups.set(dietCode, { count: 1, totalQty: qty, perPatientSample: perPatientQty });
    }
  }

  function addExtraNeed(serial: string, qty: Decimal, sourceRef: string) {
    if (qty.lte(0)) return;
    let acc = accMap.get(serial);
    if (!acc) {
      acc = {
        dietsQty: new Decimal(0),
        extrasQty: new Decimal(0),
        sourceRef,
        groups: new Map(),
      };
      accMap.set(serial, acc);
    }
    acc.extrasQty = acc.extrasQty.plus(qty);
  }

  const milkPowderPerDay = input.variant === 'V' ? new Decimal(28) : new Decimal(25);
  const milkMlPerDay = input.variant === 'V' ? new Decimal(224) : new Decimal(200);

  for (const patient of input.patients) {
    const slots = getPatientWindowSlots({
      dietTypeCode: patient.dietTypeCode,
      allFromHome: patient.allFromHome,
      lunchFromHome: patient.lunchFromHome,
      dinnerFromHome: patient.dinnerFromHome,
      windowSlots,
      readyMadeExcludedSlots: input.readyMadeExcludedSlots,
    });

    if (slots.length === 0 || !patient.dietTypeCode) continue;

    const dietCode =
      generateDietCode({
        dietTypeCode: patient.dietTypeCode,
        variant: input.variant,
        portion: patient.portion,
        paedMeasure: patient.paedMeasure,
        lunchFromHome: patient.lunchFromHome,
        dinnerFromHome: patient.dinnerFromHome,
        allFromHome: patient.allFromHome,
      }) ?? patient.dietTypeCode;

    const hasLunch = slots.includes('LUNCH');
    const hasDinner = slots.includes('DINNER');
    const hasMorningMeal = slots.includes('MORNING_MEAL');
    const hasMorningTea = slots.includes('MORNING_TEA');
    const hasEveningTea = slots.includes('EVENING_TEA');

    const daySplitFraction = new Decimal(hasLunch ? 0.5 : 0).plus(hasDinner ? 0.5 : 0);
    const teaSplitFraction = new Decimal(hasMorningTea ? 0.5 : 0).plus(hasEveningTea ? 0.5 : 0);

    const isNormalLike = ['NF', 'NH', 'HP', 'HE', 'LT', 'PY', 'SP'].includes(patient.dietTypeCode);

    if (isNormalLike) {
      const f = new Decimal(getPortionFactor(patient.dietTypeCode, patient.portion));

      // 1. Rice (Morning 75g, Lunch 100g, Dinner 75g — Sch. 2 note)
      const replacesMorningRice = patient.extras?.some((e) => e.replacesRice) ?? false;
      const riceQty = new Decimal(0)
        .plus(hasMorningMeal && !replacesMorningRice ? 75 : 0)
        .plus(hasLunch ? 100 : 0)
        .plus(hasDinner ? 75 : 0)
        .mul(f);
      addDietNeed('4031', riceQty, dietCode, 'Sch. 2 rice: morning 75 g, day 100 g, night 75 g', riceQty);

      // 2. Day/Night Split Vegetables & Green Vegetables (resolved via Monthly Vegetable Plan, BR-3.5)
      if (daySplitFraction.gt(0)) {
        const greenTotal = new Decimal(120).mul(daySplitFraction).mul(f);
        const greenEntries = vegPlan.filter((v) => v.genericKey === 'GREEN_VEG');
        for (const gv of greenEntries) {
          const shareQty = greenTotal.mul(gv.share);
          addDietNeed(gv.foodItemSerial, shareQty, dietCode, `Sch. 2 green vegetable 120 g, Day/Night (${Math.round(gv.share * 100)}%)`, shareQty);
        }

        const vegTotal = new Decimal(180).mul(daySplitFraction).mul(f);
        const vegEntries = vegPlan.filter((v) => v.genericKey === 'VEG');
        for (const vg of vegEntries) {
          const shareQty = vegTotal.mul(vg.share);
          addDietNeed(vg.foodItemSerial, shareQty, dietCode, `Sch. 2 vegetable 180 g, Day/Night (${Math.round(vg.share * 100)}%)`, shareQty);
        }

        // Day/Night condiments & fuel (Sch. 2)
        addDietNeed('4045', new Decimal(0.2).mul(daySplitFraction).mul(f), dietCode, 'Sch. 2 coconut 1/5, Day/Night', new Decimal(0.2).mul(daySplitFraction).mul(f));
        addDietNeed('4044', new Decimal(7).mul(daySplitFraction).mul(f), dietCode, 'Sch. 2 coconut oil 7 g, Day/Night', new Decimal(7).mul(daySplitFraction).mul(f));
        addDietNeed('1032', new Decimal(0.25).mul(daySplitFraction).mul(f), dietCode, 'Sch. 2 lime 1/4, Day/Night', new Decimal(0.25).mul(daySplitFraction).mul(f));
        addDietNeed('1033', new Decimal(2).mul(daySplitFraction).mul(f), dietCode, 'Sch. 2 raw chillies 2 pods, Day/Night', new Decimal(2).mul(daySplitFraction).mul(f));
        addDietNeed('4030', new Decimal(5).mul(daySplitFraction).mul(f), dietCode, 'Sch. 2 salt 5 g, Day/Night', new Decimal(5).mul(daySplitFraction).mul(f));
        addDietNeed('FUEL-FW', new Decimal(1).mul(daySplitFraction).mul(f), dietCode, 'Sch. 2 firewood 1 kg, Day/Night', new Decimal(1).mul(daySplitFraction).mul(f));

        // Schedule 3 Spices (curry portions)
        const curryFactor = new Decimal(getCurryPortionFactor(patient.dietTypeCode, patient.portion, patient.paedMeasure));
        const patientCurryPortion = curryFactor.mul(daySplitFraction);
        totalCurryPortions = totalCurryPortions.plus(patientCurryPortion);
        for (const sp of input.spices) {
          const spQty = patientCurryPortion.mul(sp.gramsPerPortion);
          addDietNeed(sp.foodItemSerial, spQty, dietCode, `Sch. 3 spice: ${sp.gramsPerPortion} g per curry portion`, spQty);
        }
      }

      // 3. Lunch-only items (Protein per variant, Ripe Banana per A-03)
      if (hasLunch) {
        addDietNeed('2004', new Decimal(1).mul(f), dietCode, 'Sch. 2 ripe banana 1 (lunch, A-03)', new Decimal(1).mul(f));

        if (input.variant === 'E') {
          addDietNeed('3001', new Decimal(1).mul(f), dietCode, 'Sch. 2 egg 1, Day (Circ. para 14.3)', new Decimal(1).mul(f));
        } else if (input.variant === 'F') {
          addDietNeed('CFC-FISH', new Decimal(60).mul(f), dietCode, 'Sch. 2 fresh fish 60 g, Day', new Decimal(60).mul(f));
        } else if (input.variant === 'MCF') {
          addDietNeed('3004', new Decimal(60).mul(f), dietCode, 'Sch. 2 meat / canned fish 60 g, Day', new Decimal(60).mul(f));
        } else if (input.variant === 'DF') {
          addDietNeed('CFC-DFISH', new Decimal(45).mul(f), dietCode, 'Sch. 2 dry fish 45 g, Day', new Decimal(45).mul(f));
        }

        // TB Long-term extra egg daily (Circ. para 5.4.2, TC-CAL-11)
        if (patient.dietTypeCode === 'LT' && patient.isTbPatient && input.variant !== 'E') {
          addDietNeed('3001', new Decimal(1), dietCode, 'Circ. para 5.4.2: TB patient 1 egg daily', new Decimal(1));
        }
      }

      // 4. Morning & Evening Tea + Milk (Circ. para 17.1)
      if (teaSplitFraction.gt(0)) {
        addDietNeed('4029', new Decimal(5).mul(teaSplitFraction).mul(f), dietCode, 'Sch. 2 tea 5 g, Mor/Eve', new Decimal(5).mul(teaSplitFraction).mul(f));
        addDietNeed('4026', new Decimal(15).mul(teaSplitFraction).mul(f), dietCode, 'Sch. 2 sugar 15 g, Mor/Eve', new Decimal(15).mul(teaSplitFraction).mul(f));
        if (patient.takesMilk) {
          const mp = milkPowderPerDay.mul(teaSplitFraction).mul(f);
          const ml = milkMlPerDay.mul(teaSplitFraction).mul(f);
          totalMilkPowderG = totalMilkPowderG.plus(mp);
          totalMilkMl = totalMilkMl.plus(ml);
          addDietNeed(
            '6041',
            mp,
            dietCode,
            input.variant === 'V'
              ? 'Circ. para 17.1: 28 g (224 ml) on vegetable days'
              : 'Circ. para 17.1: 25 g (200 ml) on other days',
            mp,
          );
        }
      }

      // 5. High Energy / High Protein additional protein items (Sch. 13)
      if (patient.dietTypeCode === 'HE' && hasLunch && patient.heProteinItems) {
        for (const pItem of patient.heProteinItems) {
          const lower = pItem.toLowerCase();
          if (lower.includes('egg')) addDietNeed('3001', new Decimal(1), dietCode, 'Sch. 13 HE protein: 1 egg', new Decimal(1));
          else if (lower.includes('milk')) addDietNeed('6041', new Decimal(25), dietCode, 'Sch. 13 HE protein: 25 g milk powder', new Decimal(25));
          else if (lower.includes('chicken')) addDietNeed('3004', new Decimal(60), dietCode, 'Sch. 13 HE protein: 60 g chicken', new Decimal(60));
          else if (lower.includes('fish')) addDietNeed('CFC-FISH', new Decimal(60), dietCode, 'Sch. 13 HE protein: 60 g fish', new Decimal(60));
          else if (lower.includes('dhal')) addDietNeed('4021', new Decimal(60), dietCode, 'Sch. 13 HE vegan: 60 g dhal', new Decimal(60));
          else if (lower.includes('soya')) addDietNeed('4041', new Decimal(60), dietCode, 'Sch. 13 HE vegan: 60 g soya', new Decimal(60));
        }
      }
    } else if (patient.dietTypeCode === 'DB') {
      // Diabetic Diet (Sch. 11): 75g rice per meal, dhal 20g breakfast, veg 50g/meal, papaw 100g breakfast+dinner, banana lunch, NO milk, 0.1 coconut
      const riceDb = new Decimal(0)
        .plus(hasMorningMeal ? 75 : 0)
        .plus(hasLunch ? 75 : 0)
        .plus(hasDinner ? 75 : 0);
      addDietNeed('4031', riceDb, dietCode, 'Sch. 11 Diabetic rice: 75 g per meal', riceDb);
      if (hasMorningMeal) {
        addDietNeed('4021', new Decimal(20), dietCode, 'Sch. 11 Diabetic breakfast dhal 20 g', new Decimal(20));
        addDietNeed('2002', new Decimal(100), dietCode, 'Sch. 11 Diabetic breakfast papaw 100 g', new Decimal(100));
      }
      if (hasLunch) {
        addDietNeed('2004', new Decimal(1), dietCode, 'Sch. 11 Diabetic lunch banana 1 (replaces milk)', new Decimal(1));
      }
      if (hasDinner) {
        addDietNeed('2002', new Decimal(100), dietCode, 'Sch. 11 Diabetic dinner papaw 100 g', new Decimal(100));
      }
      if (daySplitFraction.gt(0)) {
        const vegEntries = vegPlan.filter((v) => v.genericKey === 'VEG');
        for (const vg of vegEntries) {
          addDietNeed(vg.foodItemSerial, new Decimal(100).mul(daySplitFraction).mul(vg.share), dietCode, 'Sch. 11 Diabetic vegetables', new Decimal(100).mul(daySplitFraction).mul(vg.share));
        }
        const greenEntries = vegPlan.filter((v) => v.genericKey === 'GREEN_VEG');
        for (const gv of greenEntries) {
          addDietNeed(gv.foodItemSerial, new Decimal(100).mul(daySplitFraction).mul(gv.share), dietCode, 'Sch. 11 Diabetic kola mallum', new Decimal(100).mul(daySplitFraction).mul(gv.share));
        }
        addDietNeed('4045', new Decimal(0.1).mul(daySplitFraction), dietCode, 'Sch. 11.4.8: 1 coconut per 10 diabetic patients', new Decimal(0.1).mul(daySplitFraction));
        addDietNeed('4030', new Decimal(4).mul(daySplitFraction), dietCode, 'Sch. 11 Diabetic salt', new Decimal(4).mul(daySplitFraction));
      }
      if (teaSplitFraction.gt(0)) {
        addDietNeed('4029', new Decimal(5).mul(teaSplitFraction), dietCode, 'Sch. 11 Diabetic tea (no sugar/milk)', new Decimal(5).mul(teaSplitFraction));
      }
    } else if (patient.dietTypeCode === 'KD') {
      // Kidney Diet (Sch. 12): reduced salt/protein rice & veg base
      const riceKd = new Decimal(0)
        .plus(hasMorningMeal ? 75 : 0)
        .plus(hasLunch ? 100 : 0)
        .plus(hasDinner ? 75 : 0);
      addDietNeed('4031', riceKd, dietCode, 'Sch. 12 Kidney diet rice', riceKd);
      if (daySplitFraction.gt(0)) {
        const vegEntries = vegPlan.filter((v) => v.genericKey === 'VEG');
        for (const vg of vegEntries) {
          addDietNeed(vg.foodItemSerial, new Decimal(120).mul(daySplitFraction).mul(vg.share), dietCode, 'Sch. 12 Kidney vegetables', new Decimal(120).mul(daySplitFraction).mul(vg.share));
        }
        addDietNeed('4044', new Decimal(7).mul(daySplitFraction), dietCode, 'Sch. 12 Kidney coconut oil', new Decimal(7).mul(daySplitFraction));
      }
      if (teaSplitFraction.gt(0)) {
        addDietNeed('4029', new Decimal(5).mul(teaSplitFraction), dietCode, 'Sch. 12 Kidney tea', new Decimal(5).mul(teaSplitFraction));
        addDietNeed('4026', new Decimal(15).mul(teaSplitFraction), dietCode, 'Sch. 12 Kidney sugar', new Decimal(15).mul(teaSplitFraction));
      }
    } else if (patient.dietTypeCode === 'LQ') {
      // Liquid Diet (Sch. 14)
      if (hasMorningMeal || hasMorningTea) {
        addDietNeed('2008', new Decimal(100), dietCode, 'Sch. 14 Liquid breakfast orange 100 g', new Decimal(100));
        addDietNeed('6001', new Decimal(15), dietCode, 'Sch. 14 Liquid 10 a.m. jelly 15 g', new Decimal(15));
        addDietNeed('4026', new Decimal(15), dietCode, 'Sch. 14 Liquid jelly sugar 15 g', new Decimal(15));
      }
      if (hasLunch) {
        addDietNeed('1013', new Decimal(30), dietCode, 'Sch. 14 Liquid soup carrot 30 g', new Decimal(30));
        addDietNeed('1026', new Decimal(30), dietCode, 'Sch. 14 Liquid soup potato 30 g', new Decimal(30));
        addDietNeed('3004', new Decimal(30), dietCode, 'Sch. 14 Liquid soup chicken 30 g', new Decimal(30));
      }
      if (hasEveningTea) {
        addDietNeed('4029', new Decimal(5), dietCode, 'Sch. 14 Liquid 4 p.m. tea 5 g', new Decimal(5));
        addDietNeed('4026', new Decimal(10), dietCode, 'Sch. 14 Liquid 4 p.m. sugar 10 g', new Decimal(10));
      }
      if (hasDinner) {
        addDietNeed('4031', new Decimal(15), dietCode, 'Sch. 14 Liquid dinner rice gruel 15 g', new Decimal(15));
        addDietNeed('3001', new Decimal(1), dietCode, 'Sch. 14 Liquid beaten egg 1', new Decimal(1));
        addDietNeed('4025', new Decimal(5), dietCode, 'Sch. 14 Liquid coffee 5 g', new Decimal(5));
      }
      if (teaSplitFraction.gt(0) && patient.takesMilk) {
        const mp = new Decimal(25).mul(teaSplitFraction);
        totalMilkPowderG = totalMilkPowderG.plus(mp);
        totalMilkMl = totalMilkMl.plus(new Decimal(200).mul(teaSplitFraction));
        addDietNeed('6041', mp, dietCode, 'Sch. 14 Liquid milk 200 ml (25 g powder)', mp);
      }
    } else if (patient.dietTypeCode === 'PD') {
      // Paediatric Diet (Sch. 4 Measures 1–4)
      const m = patient.paedMeasure ?? 2;
      const riceByM: Record<number, number> = { 1: 180, 2: 180, 3: 120, 4: 30 };
      const vegByM: Record<number, number> = { 1: 90, 2: 60, 3: 60, 4: 30 };
      const greenByM: Record<number, number> = { 1: 45, 2: 30, 3: 30, 4: 15 };
      const slotFrac = new Decimal(slots.length).div(5);
      addDietNeed('4031', new Decimal(riceByM[m] ?? 120).mul(slotFrac), dietCode, `Sch. 4 Paediatric measure ${m} rice`, new Decimal(riceByM[m] ?? 120).mul(slotFrac));
      if (daySplitFraction.gt(0)) {
        const greenEntries = vegPlan.filter((v) => v.genericKey === 'GREEN_VEG');
        for (const gv of greenEntries) {
          addDietNeed(gv.foodItemSerial, new Decimal(greenByM[m] ?? 30).mul(daySplitFraction).mul(gv.share), dietCode, `Sch. 4 measure ${m} leaves`, new Decimal(greenByM[m] ?? 30).mul(daySplitFraction).mul(gv.share));
        }
        const vegEntries = vegPlan.filter((v) => v.genericKey === 'VEG');
        for (const vg of vegEntries) {
          addDietNeed(vg.foodItemSerial, new Decimal(vegByM[m] ?? 60).mul(daySplitFraction).mul(vg.share), dietCode, `Sch. 4 measure ${m} veg`, new Decimal(vegByM[m] ?? 60).mul(daySplitFraction).mul(vg.share));
        }
        const curryF = new Decimal(getCurryPortionFactor('PD', 'PAED', m)).mul(daySplitFraction);
        totalCurryPortions = totalCurryPortions.plus(curryF);
        for (const sp of input.spices) {
          addDietNeed(sp.foodItemSerial, curryF.mul(sp.gramsPerPortion), dietCode, `Sch. 3/4 Paediatric spice (${curryF.toString()} portion)`, curryF.mul(sp.gramsPerPortion));
        }
      }
      if (hasLunch) {
        addDietNeed('2004', new Decimal(m === 4 ? 1 : 2), dietCode, `Sch. 4 measure ${m} bananas`, new Decimal(m === 4 ? 1 : 2));
      }
    }

    // Authorised MO Extras (Health 32, BR-2.5)
    if (patient.extras) {
      for (const ex of patient.extras) {
        const q = new Decimal(ex.qty);
        addExtraNeed(ex.foodItemSerial, q, `Health 32 Extra (${ex.foodItemName})`);
      }
    }
  }

  // Donation credits map (only kitchen-confirmed donations passed in!)
  const donationMap = new Map<string, Decimal>();
  for (const d of input.donations ?? []) {
    const prev = donationMap.get(d.foodItemSerial) ?? new Decimal(0);
    donationMap.set(d.foodItemSerial, prev.plus(d.confirmedQtyInBaseUnit));
  }

  const lines: CalculatedOrderLine[] = [];
  let totalEstimatedCost = new Decimal(0);

  for (const [serial, acc] of accMap.entries()) {
    const meta = input.itemMeta[serial];
    if (!meta) continue;

    const grossQty = acc.dietsQty.plus(acc.extrasQty);
    const donationQty = donationMap.get(serial) ?? new Decimal(0);
    const afterDonation = Decimal.max(0, grossQty.minus(donationQty));
    const cutPct = new Decimal(input.wastageCutPctByGroup?.[meta.groupNo] ?? 0);
    const netQty = afterDonation.mul(new Decimal(1).minus(cutPct.div(100)));

    const converted = convertToOrderUnit(netQty, meta.baseUnit, meta.orderUnit);
    const step = new Decimal(meta.orderStep);
    const orderQty = roundUpToStep(converted, step);

    if (orderQty.lte(0)) continue;

    const unitPrice = new Decimal(meta.unitPrice);
    const estimatedCost = orderQty.mul(unitPrice).toDecimalPlaces(2);
    totalEstimatedCost = totalEstimatedCost.plus(estimatedCost);

    const mtd = new Decimal(input.monthToDateBySerial?.[serial] ?? 0);
    const limitVal = input.monthlyLimitBySerial?.[serial];
    const limitCheck = checkMonthlyLimit({
      monthToDateOrdered: mtd,
      thisOrderQty: orderQty,
      monthlyLimit: limitVal !== undefined ? new Decimal(limitVal) : null,
      warnPct: input.monthlyLimitWarnPct ?? 90,
    });

    const groups = [...acc.groups.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .map(([dietCode, g]) => ({
        dietCode,
        patientCount: g.count,
        qtyPerPatient: g.perPatientSample.toDecimalPlaces(4).toString(),
        subtotal: g.totalQty.toDecimalPlaces(3).toString(),
      }));

    lines.push({
      foodItemSerial: serial,
      foodItemName: meta.name,
      groupNo: meta.groupNo,
      supplierId: meta.supplierId,
      supplierName: meta.supplierName,
      channel: meta.channel,
      isMorningItem: meta.isMorningItem,
      baseUnit: meta.baseUnit,
      orderUnit: meta.orderUnit,
      orderStep: step,
      dietsQty: acc.dietsQty.toDecimalPlaces(3),
      extrasQty: acc.extrasQty.toDecimalPlaces(3),
      grossQty: grossQty.toDecimalPlaces(3),
      donationQty: donationQty.toDecimalPlaces(3),
      cutPct,
      netQty: netQty.toDecimalPlaces(3),
      orderQty,
      unitPrice,
      estimatedCost,
      limitPct: limitCheck.limitPct,
      limitStatus: limitCheck.status,
      calcTrace: {
        sourceRef: acc.sourceRef,
        unit: meta.baseUnit,
        windowSlots,
        groups,
        dietsQty: acc.dietsQty.toDecimalPlaces(3).toString(),
        extrasQty: acc.extrasQty.toDecimalPlaces(3).toString(),
        grossQty: grossQty.toDecimalPlaces(3).toString(),
        donationQty: donationQty.toDecimalPlaces(3).toString(),
        cutPct: cutPct.toString(),
        netAfterCutBase: netQty.toDecimalPlaces(3).toString(),
        convertedQty: converted.toDecimalPlaces(4).toString(),
        orderQty: orderQty.toString(),
        orderUnit: meta.orderUnit,
        orderStep: step.toString(),
      },
    });
  }

  lines.sort((a, b) => a.groupNo.localeCompare(b.groupNo) || a.foodItemSerial.localeCompare(b.foodItemSerial));

  return {
    lines,
    totalEstimatedCost: totalEstimatedCost.toDecimalPlaces(2),
    milkSummary: {
      totalMl: totalMilkMl.toDecimalPlaces(2),
      totalPowderGrams: totalMilkPowderG.toDecimalPlaces(2),
    },
    totalCurryPortions: totalCurryPortions.toDecimalPlaces(3),
  };
}
