import Decimal from 'decimal.js';
import {
  CancelReasonCategory,
  DietVariant,
  DispatchStatus,
  DonationStatus,
  EmailKind,
  MealSlot,
  OrderChannel,
  OrderStatus,
  OrderType,
  OrderWindow,
  PortionType,
  Prisma,
  ReturnReasonCategory,
  Role,
  WardConfirmStatus,
} from '@prisma/client';
import { prisma } from '../db';
import { writeAudit } from '../audit';
import { SessionUser } from '../auth/session';
import { calculateOrder } from '@/domain/calculate-order';
import { calculateReadyMadeOrder } from '@/domain/ready-made';
import { generateDietCode } from '@/domain/diet-code';
import { getPatientWindowSlots, getWindowSlots } from '@/domain/slots';
import { getFoodItemAvailabilities } from './item-availability.service';
import { canApproveOrder } from '@/domain/separation';
import {
  DietVariantCode,
  ItemOrderMeta,
  OrderMode,
  PacketTypeRule,
  PatientDietInput,
  SlotCode,
  SpiceRule,
  StandbyExtraRule,
  VegetablePlanEntry,
  WindowCode,
} from '@/domain/types';
import { AppError } from '@/lib/errors';
import { colomboDateTimeToUtc, formatColomboDateDisplay, formatColomboDateTime, formatColomboTime, getColomboWeekday } from '@/lib/time';
import { formatRs } from '@/lib/money';
import { sendDietDeskEmail } from '../email/mailer';
import { buildReportPdf, buildReportXlsx, TabularReport } from '../documents/builder';

export async function getSettingString(key: string, fallback: string): Promise<string> {
  const row = await prisma.setting.findFirst({
    where: { key },
    orderBy: { version: 'desc' },
  });
  if (!row) return fallback;
  return typeof row.value === 'string' ? row.value : String(row.value);
}

export async function getSettingsMap<T extends Record<string, string>>(defaults: T): Promise<T> {
  const keys = Object.keys(defaults);
  const rows = await prisma.setting.findMany({
    where: { key: { in: keys } },
    orderBy: [{ key: 'asc' }, { version: 'desc' }],
    distinct: ['key'],
    select: { key: true, value: true },
  });
  const result = { ...defaults };
  for (const row of rows) {
    if (row.key in result) {
      (result as Record<string, string>)[row.key] =
        typeof row.value === 'string' ? row.value : String(row.value);
    }
  }
  return result;
}

export async function getDayVariant(dietDate: string): Promise<DietVariant> {
  const weekday = getColomboWeekday(dietDate);
  const prog = await prisma.weeklyProgramme.findFirst({
    where: { audience: 'PATIENT', weekday },
    orderBy: { effectiveFrom: 'desc' },
  });
  return prog?.variant ?? DietVariant.V;
}

export async function getActiveSpecialSituationBanner(at: Date = new Date()) {
  return prisma.specialSituation.findFirst({
    where: {
      endedAt: null,
      startsAt: { lte: at },
      endsAt: { gte: at },
    },
    select: {
      id: true,
      reason: true,
      reasonText: true,
      startsAt: true,
      endsAt: true,
      mealSlots: true,
      arrangement: {
        select: {
          vendorSupplier: { select: { name: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

export async function getActiveSpecialSituation(at: Date = new Date()) {
  return prisma.specialSituation.findFirst({
    where: {
      endedAt: null,
      startsAt: { lte: at },
      endsAt: { gte: at },
    },
    include: {
      arrangement: {
        include: {
          vendorSupplier: true,
          packetTypes: { include: { diets: true } },
          extraItems: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

async function buildNextDocNo(prefix: string, dietDate: string): Promise<string> {
  const year = dietDate.slice(0, 4);
  const count = (await prisma.order.count({ where: { docNo: { startsWith: `${prefix}/${year}/` } } })) + 1;
  return `${prefix}/${year}/${String(count).padStart(4, '0')}`;
}

async function loadCalculationContext(dietDate: string) {
  const month = dietDate.slice(0, 7);
  const scaleVersion = await prisma.scaleVersion.findFirst({ where: { active: true }, orderBy: { createdAt: 'desc' } });
  if (!scaleVersion) throw new AppError('NOT_FOUND', 'No active circular scale version found.', 404);

  const [foodItems, suppliers, priceLists, limits, vegPlanRows, spiceRows, confirmedDonations] = await Promise.all([
    prisma.foodItem.findMany({ where: { active: true } }),
    prisma.supplier.findMany({ where: { active: true }, include: { foodGroups: true } }),
    prisma.priceList.findMany({
      where: { active: true, validFrom: { lte: new Date(`${dietDate}T23:59:59Z`) }, validTo: { gte: new Date(`${dietDate}T00:00:00Z`) } },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.monthlyLimit.findMany({ where: { month } }),
    prisma.vegetablePlan.findMany({ where: { month }, include: { foodItem: true } }),
    prisma.spiceLine.findMany({ where: { scaleVersionId: scaleVersion.id }, include: { foodItem: true } }),
    prisma.donationLine.findMany({
      where: {
        foodItemId: { not: null },
        receivedQty: { gt: 0 },
        appliedOrderId: null,
        donation: { status: { in: [DonationStatus.RECEIVED, DonationStatus.PART_RECEIVED] } },
      },
      include: { foodItem: true },
    }),
  ]);

  // Month-to-date ordered quantities (approved/sent/receiving/closed orders this month)
  const mtdOrders = await prisma.orderLine.groupBy({
    by: ['foodItemId'],
    where: {
      order: {
        dietDate: { startsWith: month },
        status: { in: [OrderStatus.APPROVED, OrderStatus.SENT, OrderStatus.PARTLY_SENT, OrderStatus.RECEIVING, OrderStatus.CLOSED] },
      },
    },
    _sum: { orderQty: true },
  });
  const mtdByFoodId = new Map(mtdOrders.map((r) => [r.foodItemId, Number(r._sum.orderQty ?? 0)]));

  const supplierByGroup = new Map<string, (typeof suppliers)[number]>();
  for (const s of suppliers) {
    for (const fg of s.foodGroups) {
      if (!supplierByGroup.has(fg.groupNo)) supplierByGroup.set(fg.groupNo, s);
    }
  }
  const fallbackSupplier = suppliers[0];

  const activePrices = new Map<string, number>();
  for (const pl of priceLists) {
    for (const pi of pl.items) {
      if (!activePrices.has(pi.foodItemId)) {
        activePrices.set(pi.foodItemId, Number(pi.price));
      }
    }
  }

  const itemMeta: Record<string, ItemOrderMeta> = {};
  const foodItemBySerial = new Map<string, (typeof foodItems)[number]>();
  const monthToDateBySerial: Record<string, number> = {};
  const monthlyLimitBySerial: Record<string, number> = {};

  const limitByFoodId = new Map(limits.map((l) => [l.foodItemId, Number(l.qty)]));

  for (const fi of foodItems) {
    foodItemBySerial.set(fi.serial, fi);
    const sup = supplierByGroup.get(fi.groupNo) ?? fallbackSupplier;
    if (!sup) continue;
    itemMeta[fi.serial] = {
      serial: fi.serial,
      name: fi.name,
      groupNo: fi.groupNo,
      baseUnit: fi.baseUnit,
      orderUnit: fi.orderUnit,
      orderStep: Number(fi.orderStep),
      unitPrice: activePrices.get(fi.id) ?? 0,
      isMorningItem: fi.isMorning,
      supplierId: sup.id,
      supplierName: sup.name,
      channel: sup.orderChannel,
    };
    const mtd = mtdByFoodId.get(fi.id);
    if (mtd) monthToDateBySerial[fi.serial] = mtd;
    const lim = limitByFoodId.get(fi.id);
    if (lim !== undefined) monthlyLimitBySerial[fi.serial] = lim;
  }

  const vegetablePlan: VegetablePlanEntry[] = vegPlanRows.map((v) => ({
    genericKey: v.genericKey as 'VEG' | 'GREEN_VEG',
    foodItemSerial: v.foodItem.serial,
    foodItemName: v.foodItem.name,
    share: Number(v.share),
  }));

  const spices: SpiceRule[] = spiceRows.map((s) => ({
    foodItemSerial: s.foodItem.serial,
    foodItemName: s.spiceName,
    gramsPerPortion: Number(s.gramsPerPortion),
  }));

  const donations = confirmedDonations
    .filter((d) => d.foodItem && d.receivedQty)
    .map((d) => ({
      donationLineId: d.id,
      foodItemSerial: d.foodItem!.serial,
      confirmedQtyInBaseUnit:
        d.unit === 'kg' && d.foodItem!.baseUnit === 'g'
          ? Number(d.receivedQty) * 1000
          : d.unit === 'litres' && d.foodItem!.baseUnit === 'ml'
            ? Number(d.receivedQty) * 1000
            : Number(d.receivedQty),
    }));

  return {
    scaleVersion,
    itemMeta,
    foodItemBySerial,
    vegetablePlan,
    spices,
    donations,
    monthToDateBySerial,
    monthlyLimitBySerial,
  };
}

/**
 * Freezes active diets as at cut-off into an immutable Snapshot + SnapshotLines,
 * then calculates Draft Order (raw provisions, and/or ready-made meal order if a special situation is active).
 * Idempotent on (dietDate, window).
 */
export async function freezeWindow(params: {
  dietDate: string;
  window: OrderWindow;
  recovered?: boolean;
  actorUserId?: string | null;
}) {
  const existing = await prisma.snapshot.findUnique({
    where: { dietDate_window: { dietDate: params.dietDate, window: params.window } },
    include: { orders: true, lines: true },
  });
  if (existing) {
    return { snapshot: existing, alreadyFrozen: true };
  }

  const { getEffectiveOrderSchedule } = await import('./effective-schedule.service');
  const schedule = await getEffectiveOrderSchedule();
  const modeSetting = schedule.effective.orderMode as OrderMode;
  const cutoffHHmm =
    params.window === OrderWindow.B
      ? schedule.effective.cutoffB
      : schedule.effective.cutoffA;
  const deliveryHHmm =
    params.window === OrderWindow.B
      ? schedule.effective.deliveryB
      : schedule.effective.deliveryA;

  const cutoffAt = colomboDateTimeToUtc(params.dietDate, cutoffHHmm);
  const deliveryAt = colomboDateTimeToUtc(params.dietDate, deliveryHHmm);
  const variant = await getDayVariant(params.dietDate);
  const windowSlots = getWindowSlots(modeSetting, params.window as WindowCode);
  const ctx = await loadCalculationContext(params.dietDate);
  const activeSituation = (await getActiveSpecialSituation(cutoffAt)) ?? (await getActiveSpecialSituation(new Date()));
  const existingSituationRmOrder = activeSituation
    ? await prisma.order.findFirst({
        where: {
          specialSituationId: activeSituation.id,
          type: OrderType.URGENT_READY_MADE,
          status: { not: OrderStatus.CANCELLED },
        },
        select: { id: true },
      })
    : null;

  // Load present patients (not discharged before cutoff, not late admission)
  const patients = await prisma.patient.findMany({
    where: {
      dischargedAt: null,
      lateAdmission: false,
    },
    include: {
      bed: true,
      ward: true,
      dietEntries: { where: { validTo: null }, take: 1 },
      dietExtras: { where: { validTo: null }, include: { foodItem: true } },
    },
  });

  const wards = await prisma.ward.findMany({ where: { active: true } });

  const patientInputs: PatientDietInput[] = [];
  const snapshotLinesData: Prisma.SnapshotLineCreateWithoutSnapshotInput[] = [];

  for (const p of patients) {
    const entry = p.dietEntries[0];
    const dietCode = entry
      ? generateDietCode({
          dietTypeCode: entry.dietTypeCode,
          variant: variant as DietVariantCode,
          portion: entry.portion,
          paedMeasure: entry.paedMeasure,
          lunchFromHome: entry.lunchFromHome,
          dinnerFromHome: entry.dinnerFromHome,
          allFromHome: entry.allFromHome,
        })
      : null;

    const slots = entry
      ? getPatientWindowSlots({
          dietTypeCode: entry.dietTypeCode,
          allFromHome: entry.allFromHome,
          lunchFromHome: entry.lunchFromHome,
          dinnerFromHome: entry.dinnerFromHome,
          windowSlots,
        })
      : [];

    const extrasJson = p.dietExtras.map((e) => ({
      foodItemSerial: e.foodItem?.serial ?? 'OTHER',
      foodItemName: e.foodItem?.name ?? `Other: ${e.otherItemText ?? ''}`,
      qty: Number(e.qty),
      unit: e.unit,
      replacesRice: e.replacesRice,
    }));

    snapshotLinesData.push({
      patient: { connect: { id: p.id } },
      ward: { connect: { id: p.wardId } },
      bedLabel: p.bed.label,
      bhtNo: p.bhtNo,
      patientName: p.fullName,
      dietTypeCode: entry?.dietTypeCode ?? null,
      dietCode,
      portion: entry?.portion ?? null,
      paedMeasure: entry?.paedMeasure ?? null,
      slots,
      takesMilk: entry?.takesMilk ?? true,
      isTbPatient: entry?.isTbPatient ?? false,
      extras: extrasJson,
    });

    patientInputs.push({
      patientId: p.id,
      wardId: p.wardId,
      bedLabel: p.bed.label,
      bhtNo: p.bhtNo,
      ageYears: Number(p.age),
      dietTypeCode: entry?.dietTypeCode ?? null,
      portion: (entry?.portion ?? PortionType.FULL) as 'FULL' | 'HALF' | 'PAED',
      paedMeasure: entry?.paedMeasure ?? null,
      lunchFromHome: entry?.lunchFromHome ?? false,
      dinnerFromHome: entry?.dinnerFromHome ?? false,
      allFromHome: entry?.allFromHome ?? false,
      takesMilk: entry?.takesMilk ?? true,
      isTbPatient: entry?.isTbPatient ?? false,
      isPregnant: entry?.isPregnant ?? false,
      heProteinItems: Array.isArray(entry?.heProteinItems) ? (entry?.heProteinItems as string[]) : undefined,
      extras: p.dietExtras
        .filter((e) => e.foodItem)
        .map((e) => ({
          foodItemSerial: e.foodItem!.serial,
          foodItemName: e.foodItem!.name,
          qty: Number(e.qty),
          unit: e.unit,
          replacesRice: e.replacesRice,
        })),
    });
  }

  const readyMadeSlots = activeSituation
    ? (activeSituation.mealSlots.filter((s) => windowSlots.includes(s as SlotCode)) as SlotCode[])
    : [];

  // Calculate raw provisions (excluding ready-made slots so nothing is ordered twice, BR-13.7)
  const rawCalc = calculateOrder({
    mode: modeSetting,
    window: params.window as WindowCode,
    variant: variant as DietVariantCode,
    patients: patientInputs,
    vegetablePlan: ctx.vegetablePlan,
    spices: ctx.spices,
    itemMeta: ctx.itemMeta,
    donations: ctx.donations,
    monthToDateBySerial: ctx.monthToDateBySerial,
    monthlyLimitBySerial: ctx.monthlyLimitBySerial,
    readyMadeExcludedSlots: readyMadeSlots,
  });

  // Exclude any item that has already reached its budget limit or whose order cost would exceed remaining budget.
  // Once an item hits its allocated budget limit it cannot be ordered above that limit.
  const rawAvailMap =
    rawCalc.lines.length > 0
      ? await getFoodItemAvailabilities({
          month: params.dietDate.slice(0, 7),
          evalDate: params.dietDate,
          foodItemSerials: rawCalc.lines.map((l) => l.foodItemSerial),
        })
      : new Map();

  const excludedAtLimit: Array<{ serial: string; name: string; reason: string }> = [];
  const orderableRawLines = rawCalc.lines.filter((l) => {
    const fi = ctx.foodItemBySerial.get(l.foodItemSerial);
    if (!fi) return true;
    const av = rawAvailMap.get(fi.id);
    if (!av) return true;
    if (av.availability.blocked) {
      excludedAtLimit.push({
        serial: l.foodItemSerial,
        name: fi.name,
        reason: av.availability.blockReason || 'Allocated budget limit reached',
      });
      return false;
    }
    const lineCost = l.orderQty.mul(l.unitPrice).toDecimalPlaces(2).toNumber();
    if (av.availability.monthlyRemainingRs !== null && lineCost > av.availability.monthlyRemainingRs) {
      excludedAtLimit.push({
        serial: l.foodItemSerial,
        name: fi.name,
        reason: `Order cost (Rs. ${lineCost.toFixed(2)}) exceeds remaining monthly budget (Rs. ${av.availability.monthlyRemainingRs.toFixed(2)})`,
      });
      return false;
    }
    if (av.availability.yearlyRemainingRs !== null && lineCost > av.availability.yearlyRemainingRs) {
      excludedAtLimit.push({
        serial: l.foodItemSerial,
        name: fi.name,
        reason: `Order cost (Rs. ${lineCost.toFixed(2)}) exceeds remaining yearly budget (Rs. ${av.availability.yearlyRemainingRs.toFixed(2)})`,
      });
      return false;
    }
    return true;
  });

  const rawDocNo = orderableRawLines.length > 0 ? await buildNextDocNo('730A', params.dietDate) : null;
  const rmDocNo =
    activeSituation && !existingSituationRmOrder && readyMadeSlots.length > 0
      ? await buildNextDocNo('RM', params.dietDate)
      : null;

  const result = await prisma.$transaction(async (tx) => {
    const snapshot = await tx.snapshot.create({
      data: {
        dietDate: params.dietDate,
        window: params.window,
        variant,
        cutoffAt,
        recovered: Boolean(params.recovered),
        scaleVersionId: ctx.scaleVersion.id,
        lines: { create: snapshotLinesData },
      },
      include: { lines: true },
    });

    // Update ward confirmations at freeze (BR-4.2)
    for (const w of wards) {
      const existingConf = await tx.wardConfirmation.findUnique({
        where: { dietDate_window_wardId: { dietDate: params.dietDate, window: params.window, wardId: w.id } },
      });
      if (!existingConf || existingConf.status === WardConfirmStatus.OPEN) {
        await tx.wardConfirmation.upsert({
          where: { dietDate_window_wardId: { dietDate: params.dietDate, window: params.window, wardId: w.id } },
          update: { status: WardConfirmStatus.FROZEN_UNCONFIRMED },
          create: {
            dietDate: params.dietDate,
            window: params.window,
            wardId: w.id,
            status: WardConfirmStatus.FROZEN_UNCONFIRMED,
          },
        });
      } else if (existingConf.status === WardConfirmStatus.CONFIRMED) {
        await tx.wardConfirmation.update({
          where: { id: existingConf.id },
          data: { status: WardConfirmStatus.FROZEN },
        });
      }
    }

    // Create Raw Provisions Draft Order if there are orderable raw lines
    let rawOrder = null;
    if (rawDocNo && orderableRawLines.length > 0) {
      rawOrder = await tx.order.create({
        data: {
          docNo: rawDocNo,
          type: OrderType.NORMAL,
          snapshotId: snapshot.id,
          dietDate: params.dietDate,
          window: params.window,
          deliveryAt,
          status: OrderStatus.DRAFT,
          lines: {
            create: orderableRawLines.map((l) => ({
              foodItemId: ctx.foodItemBySerial.get(l.foodItemSerial)!.id,
              supplierId: l.supplierId,
              dietsQty: l.dietsQty.toNumber(),
              extrasQty: l.extrasQty.toNumber(),
              grossQty: l.grossQty.toNumber(),
              donationQty: l.donationQty.toNumber(),
              cutPct: l.cutPct.toNumber(),
              netQty: l.netQty.toNumber(),
              orderQty: l.orderQty.toNumber(),
              orderUnit: l.orderUnit,
              unitPrice: l.unitPrice.toNumber(),
              isMorningItem: l.isMorningItem,
              limitPct: l.limitPct ? l.limitPct.toNumber() : null,
              channel: l.channel as OrderChannel,
              calcTrace: l.calcTrace as unknown as Prisma.InputJsonValue,
            })),
          },
        },
        include: { lines: true },
      });

      // Mark applied donations so they are deducted only once (BR-8.4, TC-KIT-01)
      const appliedDonationLineIds = ctx.donations
        .filter((d) => orderableRawLines.some((l) => l.foodItemSerial === d.foodItemSerial && l.donationQty.gt(0)))
        .map((d) => d.donationLineId);
      if (appliedDonationLineIds.length > 0) {
        await tx.donationLine.updateMany({
          where: { id: { in: appliedDonationLineIds } },
          data: { appliedOrderId: rawOrder.id },
        });
      }
    }

    if (excludedAtLimit.length > 0) {
      await writeAudit({
        userId: params.actorUserId ?? null,
        action: 'ORDER_ITEMS_EXCLUDED_AT_LIMIT',
        entity: 'Snapshot',
        entityId: snapshot.id,
        after: { dietDate: params.dietDate, window: params.window, excluded: excludedAtLimit },
        tx,
      });
    }

    // Create Ready-Made Order if Special Situation affects slots in this window
    let readyMadeOrder = null;
    if (activeSituation && rmDocNo && readyMadeSlots.length > 0) {
      const packetRules: PacketTypeRule[] = activeSituation.arrangement.packetTypes.map((pt) => ({
        id: pt.id,
        code: pt.code,
        name: pt.name,
        dietTypeCodes: pt.diets.map((d) => d.dietTypeCode),
        mealSlots: pt.mealSlots as SlotCode[],
        portion: pt.portion,
        price: Number(pt.price),
      }));

      const extraRules: StandbyExtraRule[] = activeSituation.arrangement.extraItems.map((ex) => {
        const lower = ex.name.toLowerCase();
        const kind = lower.includes('milk') ? 'MILK' : lower.includes('banana') ? 'BANANA' : lower.includes('tea') ? 'TEA' : 'OTHER';
        return { id: ex.id, name: ex.name, unit: ex.unit, price: Number(ex.price), kind };
      });

      const rmCalc = calculateReadyMadeOrder({
        patients: patientInputs,
        affectedMealSlots: readyMadeSlots,
        affectedWardIds: activeSituation.wardIds,
        packetTypes: packetRules,
        extraRules,
      });

      const snapLineByPatient = new Map(snapshot.lines.map((sl) => [sl.patientId, sl]));

      readyMadeOrder = await tx.order.create({
        data: {
          docNo: rmDocNo,
          type: OrderType.URGENT_READY_MADE,
          snapshotId: snapshot.id,
          specialSituationId: activeSituation.id,
          dietDate: params.dietDate,
          window: params.window,
          deliveryAt,
          deliveryPlace: activeSituation.arrangement.deliveryPlace,
          status: OrderStatus.DRAFT,
          readyMadeLines: {
            create: rmCalc.byWardAndMeal.map((l) => ({
              mealSlot: l.mealSlot as MealSlot,
              wardId: l.wardId,
              packetTypeId: l.packetTypeId,
              qty: l.qty,
              unitPrice: l.unitPrice.toNumber(),
            })),
          },
          readyMadeExtras: {
            create: rmCalc.extras.map((e) => ({
              standbyExtraItemId: e.extraId,
              qty: e.qty,
              unitPrice: e.unitPrice.toNumber(),
            })),
          },
          unmappedPatients: {
            create: rmCalc.unmappedPatients
              .map((u) => snapLineByPatient.get(u.patientId))
              .filter(Boolean)
              .map((sl) => ({ snapshotLineId: sl!.id })),
          },
        },
      });
    }

    // Update DietReminder outcomes for this window (TC-REM-02 / TC-REM-03)
    const reminders = await tx.dietReminder.findMany({
      where: { dietDate: params.dietDate, window: params.window },
    });
    const snapDietByPatient = new Map(snapshot.lines.map((sl) => [sl.patientId, sl.dietTypeCode]));
    for (const rem of reminders) {
      const beds = Array.isArray(rem.beds) ? (rem.beds as Array<{ patientId: string; bedLabel: string; bhtNo: string; outcome?: string }>) : [];
      const updatedBeds = beds.map((b) => ({
        ...b,
        outcome: snapDietByPatient.get(b.patientId) ? 'DIET_ENTERED' : 'NOT_ORDERED',
      }));
      await tx.dietReminder.update({
        where: { id: rem.id },
        data: { beds: updatedBeds },
      });
    }

    await writeAudit({
      userId: params.actorUserId ?? null,
      action: params.recovered ? 'WINDOW_FREEZE_RECOVERED' : 'WINDOW_FROZEN',
      entity: 'Snapshot',
      entityId: snapshot.id,
      after: {
        dietDate: params.dietDate,
        window: params.window,
        patientCount: snapshot.lines.length,
        rawOrderId: rawOrder?.id ?? null,
        readyMadeOrderId: readyMadeOrder?.id ?? null,
      },
      tx,
    });

    return { snapshot, rawOrder, readyMadeOrder };
  });

  return { ...result, alreadyFrozen: false };
}

export async function submitOrder(orderId: string, user: SessionUser) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      lines: { include: { foodItem: true } },
      unmappedPatients: true,
      readyMadeLines: { include: { packetType: true } },
      readyMadeExtras: { include: { standbyExtraItem: true } },
      specialSituation: { include: { arrangement: { include: { vendorSupplier: true } } } },
    },
  });
  if (!order) throw new AppError('NOT_FOUND', 'Order not found.', 404);
  if (order.status !== OrderStatus.DRAFT) {
    throw new AppError('CONFLICT', 'Only Draft orders can be submitted for approval.', 409);
  }

  // Check unconfirmed wards (BR-4.2, TC-DAY-08)
  if (order.type === OrderType.NORMAL) {
    const unconf = await prisma.wardConfirmation.findMany({
      where: {
        dietDate: order.dietDate,
        window: order.window,
        status: { in: [WardConfirmStatus.OPEN, WardConfirmStatus.FROZEN_UNCONFIRMED] },
      },
      include: { ward: true },
    });
    if (unconf.length > 0) {
      throw new AppError(
        'RULE',
        `Confirm or review these wards before submitting: ${unconf.map((u) => u.ward.name).join(', ')}.`,
        422,
      );
    }

    // Strict hard budget cap: items at or over their allocated budget cannot be ordered above the limit.
    const foodIds = order.lines.map((l) => l.foodItemId);
    const availMap =
      foodIds.length > 0
        ? await getFoodItemAvailabilities({
            month: order.dietDate.slice(0, 7),
            evalDate: order.dietDate,
            foodItemIds: foodIds,
          })
        : new Map();
    const blockedNames: string[] = [];
    for (const l of order.lines) {
      const av = availMap.get(l.foodItemId);
      const lineCost = Number(l.orderQty) * Number(l.unitPrice);
      const exceedsMonthly =
        av?.availability.monthlyRemainingRs !== null &&
        av?.availability.monthlyRemainingRs !== undefined &&
        lineCost > av.availability.monthlyRemainingRs;
      const exceedsYearly =
        av?.availability.yearlyRemainingRs !== null &&
        av?.availability.yearlyRemainingRs !== undefined &&
        lineCost > av.availability.yearlyRemainingRs;
      if (av?.availability.blocked || exceedsMonthly || exceedsYearly) {
        blockedNames.push(l.foodItem.name);
      }
    }
    if (blockedNames.length > 0) {
      throw new AppError(
        'RULE',
        `Cannot order items that have reached or would exceed their allocated budget limit: ${blockedNames.join(', ')}. Remove them from the draft order before submitting.`,
        422,
      );
    }
  }

  // Check unmapped patients for ready-made orders (BR-13.5, TC-CON-04)
  if (order.type === OrderType.URGENT_READY_MADE) {
    const undecided = order.unmappedPatients.filter((u) => !u.decision);
    if (undecided.length > 0) {
      throw new AppError(
        'RULE',
        `Choose how each of the ${undecided.length} unmapped patient(s) will be fed before submitting.`,
        422,
      );
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    const o = await tx.order.update({
      where: { id: order.id },
      data: {
        status: OrderStatus.SUBMITTED,
        submittedByUserId: user.id,
        submittedAt: new Date(),
        returnCategory: null,
        returnOtherText: null,
        returnReason: null,
      },
    });
    await writeAudit({
      userId: user.id,
      action: 'ORDER_SUBMITTED',
      entity: 'Order',
      entityId: order.id,
      before: { status: order.status },
      after: { status: OrderStatus.SUBMITTED },
      tx,
    });
    return o;
  });

  // E-02: Urgent email to Approving Officers immediately when URGENT_READY_MADE is submitted (BR-13.8)
  if (order.type === OrderType.URGENT_READY_MADE && order.specialSituation) {
    const approvers = await prisma.user.findMany({
      where: { active: true, email: { not: null }, roles: { some: { role: Role.APPROVER } } },
    });
    const packetTotal = order.readyMadeLines.reduce((s, l) => s + l.qty, 0);
    const estCost =
      order.readyMadeLines.reduce((s, l) => s + l.qty * Number(l.unitPrice), 0) +
      order.readyMadeExtras.reduce((s, e) => s + e.qty * Number(e.unitPrice), 0);

    const hospital = await prisma.hospital.findFirst();
    const draftPdf = await buildReportPdf(
      {
        reportKey: 'ready-made-order',
        title: `Ready-made Meal Order ${order.docNo}`,
        formNo: 'Ready-Made Order (Standby)',
        hospitalName: hospital?.name || 'Base Hospital',
        periodLabel: formatColomboDateDisplay(order.dietDate),
        watermark: 'DRAFT — NOT APPROVED',
        columns: [
          { key: 'meal', header: 'Meal' },
          { key: 'packet', header: 'Packet type' },
          { key: 'qty', header: 'Packets', align: 'right' },
        ],
        rows: order.readyMadeLines.map((l) => ({
          meal: l.mealSlot,
          packet: l.packetType.name,
          qty: l.qty,
        })),
      },
      user.fullName,
    );

    const appUrl =
      process.env.APP_URL ||
      (process.env.VERCEL ? 'https://newest-meal-final-fyp.vercel.app' : 'http://localhost:3000');
    for (const appr of approvers) {
      if (!appr.email) continue;
      await sendDietDeskEmail({
        emailCode: 'E-02',
        kind: EmailKind.ALERT,
        to: [appr.email],
        subject: `URGENT approval needed: ready-made meal order ${order.docNo} — delivery ${formatColomboDateDisplay(order.deliveryAt)}`,
        titleLine: `Urgent approval needed: ${order.docNo}`,
        greeting: `Dear ${appr.fullName},`,
        introText: `A ready-made meal order is waiting for your approval because of a special situation: ${order.specialSituation.reasonText || order.specialSituation.reason}.`,
        facts: [
          { label: 'Vendor', value: order.specialSituation.arrangement.vendorSupplier.name },
          { label: 'Packets', value: String(packetTotal) },
          { label: 'Estimated cost', value: formatRs(estCost) },
          { label: 'Submitted by', value: user.fullName },
        ],
        table: {
          headers: ['Meal', 'Packet type', 'Packets'],
          rows: order.readyMadeLines.slice(0, 10).map((l) => [l.mealSlot, l.packetType.name, String(l.qty)]),
        },
        actionButton: { label: 'Review and approve', href: `${appUrl}/approvals` },
        closingText: `The vendor needs ${order.specialSituation.arrangement.leadTimeHours} hours notice. The vendor is emailed only after approval in DietDesk.`,
        attachments: [
          {
            filename: `DRAFT_ReadyMadeOrder_${order.docNo.replace(/\//g, '-')}_${order.dietDate}.pdf`,
            content: draftPdf,
            contentType: 'application/pdf',
          },
        ],
        relatedId: order.id,
      });
    }
  }

  return updated;
}

async function dispatchOrderEmails(
  order: {
    id: string;
    docNo: string;
    type: OrderType;
    dietDate: string;
    deliveryAt: Date;
    deliveryPlace: string;
    approvedAt: Date | null;
    lines: Array<{
      supplierId: string;
      dietsQty: Prisma.Decimal;
      extrasQty: Prisma.Decimal;
      orderQty: Prisma.Decimal;
      orderUnit: string;
      isMorningItem: boolean;
      foodItem: { serial: string; name: string };
      supplier: { id: string; code: string; name: string; email: string | null; orderChannel: OrderChannel };
    }>;
    readyMadeLines: Array<{
      mealSlot: MealSlot;
      qty: number;
      packetType: { name: string };
      ward: { name: string };
    }>;
    readyMadeExtras: Array<{
      qty: number;
      standbyExtraItem: { name: string };
    }>;
    specialSituation: {
      reason: string;
      reasonText: string | null;
      arrangement: {
        contractRef: string;
        vendorSupplier: { id: string; name: string; email: string | null; orderChannel: OrderChannel };
      };
    } | null;
  },
  actor: SessionUser,
  options?: { onlySupplierIds?: Set<string>; isResend?: boolean },
) {
  const hospital = await prisma.hospital.findFirst();
  const hospitalName = hospital?.name || 'Base Hospital';
  const dietOfficeEmail = hospital?.dietOfficeEmail || process.env.DIET_OFFICE_EMAIL || 'diet.office@hospital.local';
  const dietOfficePhone = hospital?.phone || process.env.DIET_OFFICE_PHONE || '0705239939';
  const approvedAt = order.approvedAt ?? new Date();

  let sentCount = 0;
  let failedCount = 0;

  if (order.type === OrderType.URGENT_READY_MADE && order.specialSituation) {
    const vendor = order.specialSituation.arrangement.vendorSupplier;
    if (!options?.onlySupplierIds || options.onlySupplierIds.has(vendor.id)) {
      let dispatchStatus: DispatchStatus = DispatchStatus.QUEUED;
      let lastError: string | null = null;

      try {
        const byMealMap = new Map<string, { meal: string; packet: string; qty: number }>();
        for (const l of order.readyMadeLines) {
          const k = `${l.mealSlot}|${l.packetType.name}`;
          const cur = byMealMap.get(k);
          if (cur) cur.qty += l.qty;
          else byMealMap.set(k, { meal: l.mealSlot, packet: l.packetType.name, qty: l.qty });
        }
        const mealTotals = [...byMealMap.values()];

        const report: TabularReport = {
          reportKey: 'ready-made-order',
          title: `Ready-Made Meal Order ${order.docNo}`,
          formNo: `Standby Contract ${order.specialSituation.arrangement.contractRef}`,
          hospitalName,
          periodLabel: formatColomboDateDisplay(order.dietDate),
          signatureBlock: {
            approvedBy: `${actor.fullName}, ${actor.designation}`,
            approvedAt: formatColomboDateTime(approvedAt),
          },
          columns: [
            { key: 'meal', header: 'Meal' },
            { key: 'packet', header: 'Packet type' },
            { key: 'qty', header: 'Packets', align: 'right' },
          ],
          rows: mealTotals,
          extraSheets: [
            {
              name: 'ByWard',
              columns: [
                { key: 'ward', header: 'Ward' },
                { key: 'meal', header: 'Meal' },
                { key: 'packet', header: 'Packet type' },
                { key: 'qty', header: 'Packets' },
              ],
              rows: order.readyMadeLines.map((l) => ({
                ward: l.ward.name,
                meal: l.mealSlot,
                packet: l.packetType.name,
                qty: l.qty,
              })),
            },
            {
              name: 'Extras',
              columns: [
                { key: 'item', header: 'Extra item' },
                { key: 'qty', header: 'Quantity' },
              ],
              rows: order.readyMadeExtras.map((e) => ({ item: e.standbyExtraItem.name, qty: e.qty })),
            },
          ],
        };

        const [pdfBuf, xlsxBuf] = await Promise.all([
          buildReportPdf(report, actor.fullName),
          buildReportXlsx(report, actor.fullName),
        ]);

        const safeDocNo = order.docNo.replace(/\//g, '-');

        if (vendor.email) {
          const res = await sendDietDeskEmail({
            emailCode: 'E-12',
            kind: EmailKind.ORDER,
            to: [vendor.email],
            cc: [dietOfficeEmail],
            subject: `Ready-made meal order ${order.docNo} — ${hospitalName} — from ${formatColomboDateDisplay(order.dietDate)}`,
            titleLine: `Ready-made meal order ${order.docNo}`,
            greeting: `Dear ${vendor.name},`,
            introText: `Under standby arrangement ${order.specialSituation.arrangement.contractRef}, please supply the meals below to ${order.deliveryPlace}. Reason: ${order.specialSituation.reasonText || order.specialSituation.reason}.`,
            table: {
              headers: ['Meal', 'Packet type', 'Packets'],
              rows: mealTotals.map((m) => [m.meal, m.packet, String(m.qty)]),
            },
            extraTable:
              order.readyMadeExtras.length > 0
                ? {
                    headers: ['Extra item', 'Quantity'],
                    rows: order.readyMadeExtras.map((e) => [e.standbyExtraItem.name, String(e.qty)]),
                  }
                : undefined,
            closingText: `Ward-by-ward counts are in the attachments; the hospital kitchen distributes to wards. Questions: ${dietOfficePhone}.`,
            attachments: [
              { filename: `ReadyMadeOrder_${safeDocNo}_${order.dietDate}.pdf`, content: pdfBuf, contentType: 'application/pdf' },
              {
                filename: `ReadyMadeOrder_${safeDocNo}_${order.dietDate}.xlsx`,
                content: xlsxBuf,
                contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              },
            ],
            relatedId: order.id,
          });
          if (res.status === 'SENT') {
            dispatchStatus = DispatchStatus.SENT;
            sentCount++;
          } else {
            dispatchStatus = DispatchStatus.FAILED;
            lastError = res.error ?? 'Email send failed';
            failedCount++;
          }
        }
      } catch (err) {
        dispatchStatus = DispatchStatus.FAILED;
        lastError = err instanceof Error ? err.message : String(err);
        failedCount++;
      }

      const existingDisp = await prisma.orderDispatch.findUnique({
        where: { orderId_supplierId: { orderId: order.id, supplierId: vendor.id } },
      });
      await prisma.orderDispatch.upsert({
        where: { orderId_supplierId: { orderId: order.id, supplierId: vendor.id } },
        update: {
          status: dispatchStatus,
          attempts: (existingDisp?.attempts ?? 0) + 1,
          sentAt: dispatchStatus === DispatchStatus.SENT ? new Date() : null,
          lastError,
        },
        create: {
          orderId: order.id,
          supplierId: vendor.id,
          channel: vendor.orderChannel,
          status: dispatchStatus,
          attempts: 1,
          sentAt: dispatchStatus === DispatchStatus.SENT ? new Date() : null,
          lastError,
        },
      });

      if (dispatchStatus === DispatchStatus.FAILED) {
        await writeAudit({
          userId: actor.id,
          action: 'ORDER_DISPATCH_FAILED',
          entity: 'Order',
          entityId: order.id,
          after: { supplierId: vendor.id, supplierName: vendor.name, emailCode: 'E-12', error: lastError },
        });
      } else if (options?.isResend && dispatchStatus === DispatchStatus.SENT) {
        await writeAudit({
          userId: actor.id,
          action: 'ORDER_DISPATCH_RESENT',
          entity: 'Order',
          entityId: order.id,
          after: { supplierId: vendor.id, supplierName: vendor.name, emailCode: 'E-12' },
        });
      }
    }
  } else {
    // Raw provisions: one email per supplier, ONLY its own lines (BR-6.1, E-11, TC-ORD-03)
    const linesBySupplier = new Map<string, typeof order.lines>();
    for (const l of order.lines) {
      const arr = linesBySupplier.get(l.supplierId) ?? [];
      arr.push(l);
      linesBySupplier.set(l.supplierId, arr);
    }

    const emergencyPrefix = order.type === OrderType.EMERGENCY ? 'EMERGENCY ' : '';
    const safeDocNo = order.docNo.replace(/\//g, '-');

    for (const [supplierId, supLines] of linesBySupplier.entries()) {
      if (options?.onlySupplierIds && !options.onlySupplierIds.has(supplierId)) continue;
      const supplier = supLines[0]!.supplier;
      let dispatchStatus: DispatchStatus = DispatchStatus.QUEUED;
      let lastError: string | null = null;

      if (supplier.orderChannel === OrderChannel.EMAIL && supplier.email) {
        try {
          const report: TabularReport = {
            reportKey: 'order-h730a',
            title: `Order for Raw Provisions — ${supplier.name}`,
            formNo: `Health 730 A (${order.docNo})`,
            hospitalName,
            periodLabel: `${formatColomboDateDisplay(order.dietDate)} · Deliver ${formatColomboTime(order.deliveryAt)}`,
            signatureBlock: {
              approverLabel: 'Approved Officer (Circ. para 9.4)',
              approvedBy: `${actor.fullName}, ${actor.designation}`,
              approvedAt: formatColomboDateTime(approvedAt),
            },
            columns: [
              { key: 'serial', header: 'Serial' },
              { key: 'item', header: 'Item' },
              { key: 'diets', header: 'Diets', align: 'right' },
              { key: 'extras', header: 'Extras', align: 'right' },
              { key: 'total', header: 'Total Order', align: 'right' },
              { key: 'unit', header: 'Unit' },
            ],
            rows: supLines.map((l) => ({
              serial: l.foodItem.serial,
              item: l.isMorningItem ? `${l.foodItem.name} (Morning)` : l.foodItem.name,
              diets: Number(l.dietsQty),
              extras: Number(l.extrasQty),
              total: Number(l.orderQty),
              unit: l.orderUnit,
            })),
            footerNote: 'Quality and substitutes follow Schedule 1 and paragraph 12 of MOH General Circular 01-21/2015.',
          };

          const [pdfBuf, xlsxBuf] = await Promise.all([
            buildReportPdf(report, actor.fullName),
            buildReportXlsx(report, actor.fullName),
          ]);

          const res = await sendDietDeskEmail({
            emailCode: 'E-11',
            kind: EmailKind.ORDER,
            to: [supplier.email],
            cc: [dietOfficeEmail],
            subject: `${emergencyPrefix}Order ${order.docNo} — ${hospitalName} — deliver ${formatColomboDateDisplay(order.deliveryAt)} ${formatColomboTime(order.deliveryAt)}`,
            titleLine: `${emergencyPrefix}Order ${order.docNo}`,
            greeting: `Dear ${supplier.name},`,
            introText: `Please supply the items below to ${order.deliveryPlace} by ${formatColomboDateDisplay(order.deliveryAt)} ${formatColomboTime(order.deliveryAt)}.`,
            table: {
              headers: ['Serial', 'Item', 'Quantity', 'Unit'],
              rows: supLines.map((l) => [
                l.foodItem.serial,
                l.isMorningItem ? `${l.foodItem.name} ☀` : l.foodItem.name,
                l.orderUnit === 'kg' ? Number(l.orderQty).toFixed(2) : String(Number(l.orderQty)),
                l.orderUnit,
              ]),
            },
            facts: [
              { label: 'Order', value: order.docNo },
              { label: 'Approved by', value: `${actor.fullName}, ${actor.designation}, ${formatColomboTime(approvedAt)}` },
            ],
            closingText: `Quality and substitutes follow Schedule 1 and paragraph 12 of MOH General Circular 01-21/2015. Questions: ${dietOfficePhone}.`,
            attachments: [
              { filename: `Order_H730A_${safeDocNo}_${supplier.code}_${order.dietDate}.pdf`, content: pdfBuf, contentType: 'application/pdf' },
              {
                filename: `Order_${safeDocNo}_${supplier.code}_${order.dietDate}.xlsx`,
                content: xlsxBuf,
                contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              },
            ],
            relatedId: order.id,
          });

          if (res.status === 'SENT') {
            dispatchStatus = DispatchStatus.SENT;
            sentCount++;
          } else {
            dispatchStatus = DispatchStatus.FAILED;
            lastError = res.error ?? 'Email send failed';
            failedCount++;
          }
        } catch (err) {
          dispatchStatus = DispatchStatus.FAILED;
          lastError = err instanceof Error ? err.message : String(err);
          failedCount++;
        }
      } else {
        dispatchStatus = DispatchStatus.PHONED;
      }

      const existingDisp = await prisma.orderDispatch.findUnique({
        where: { orderId_supplierId: { orderId: order.id, supplierId } },
      });
      await prisma.orderDispatch.upsert({
        where: { orderId_supplierId: { orderId: order.id, supplierId } },
        update: {
          status: dispatchStatus,
          attempts: supplier.orderChannel === OrderChannel.EMAIL ? (existingDisp?.attempts ?? 0) + 1 : 0,
          sentAt: dispatchStatus === DispatchStatus.SENT ? new Date() : null,
          lastError,
        },
        create: {
          orderId: order.id,
          supplierId,
          channel: supplier.orderChannel,
          status: dispatchStatus,
          attempts: supplier.orderChannel === OrderChannel.EMAIL ? 1 : 0,
          sentAt: dispatchStatus === DispatchStatus.SENT ? new Date() : null,
          lastError,
        },
      });

      if (dispatchStatus === DispatchStatus.FAILED) {
        await writeAudit({
          userId: actor.id,
          action: 'ORDER_DISPATCH_FAILED',
          entity: 'Order',
          entityId: order.id,
          after: { supplierId, supplierName: supplier.name, emailCode: 'E-11', error: lastError },
        });
      } else if (options?.isResend && dispatchStatus === DispatchStatus.SENT) {
        await writeAudit({
          userId: actor.id,
          action: 'ORDER_DISPATCH_RESENT',
          entity: 'Order',
          entityId: order.id,
          after: { supplierId, supplierName: supplier.name, emailCode: 'E-11' },
        });
      }
    }
  }

  // Recompute order status from ALL dispatches on this order
  const allDispatches = await prisma.orderDispatch.findMany({ where: { orderId: order.id } });
  const totalFailed = allDispatches.filter((d) => d.status === DispatchStatus.FAILED).length;
  const totalSent = allDispatches.filter((d) => d.status === DispatchStatus.SENT || d.status === DispatchStatus.PHONED).length;

  const finalStatus =
    totalFailed > 0 && totalSent > 0
      ? OrderStatus.PARTLY_SENT
      : totalFailed === 0
        ? OrderStatus.SENT
        : OrderStatus.APPROVED;

  const updatedOrder = await prisma.order.update({
    where: { id: order.id },
    data: { status: finalStatus },
    include: { dispatches: { include: { supplier: true } } },
  });

  return { order: updatedOrder, sentCount, failedCount };
}

export async function approveOrder(orderId: string, user: SessionUser) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      lines: { include: { foodItem: true, supplier: true } },
      readyMadeLines: { include: { packetType: true, ward: true } },
      readyMadeExtras: { include: { standbyExtraItem: true } },
      specialSituation: { include: { arrangement: { include: { vendorSupplier: true } } } },
    },
  });
  if (!order) throw new AppError('NOT_FOUND', 'Order not found.', 404);
  if (order.status !== OrderStatus.SUBMITTED) {
    throw new AppError('CONFLICT', 'Only submitted orders can be approved.', 409);
  }

  // Separation of duties (BR-6.4, TC-ORD-02)
  const sep = canApproveOrder(user.id, order.submittedByUserId);
  if (!sep.allowed) {
    throw new AppError('SEPARATION_OF_DUTIES', sep.message!, 403);
  }

  const approvedAt = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.order.update({
      where: { id: order.id },
      data: {
        status: OrderStatus.APPROVED,
        approvedByUserId: user.id,
        approvedAt,
      },
    });
    await writeAudit({
      userId: user.id,
      action: 'ORDER_APPROVED',
      entity: 'Order',
      entityId: order.id,
      before: { status: order.status },
      after: { status: OrderStatus.APPROVED, approvedBy: user.fullName, approvedAt },
      tx,
    });
  });

  // Dispatch emails AFTER approval ONLY (decoupled: send failures never fail approval with HTTP 500 — DEF-DR-06)
  const dispatched = await dispatchOrderEmails({ ...order, approvedAt }, user);
  return dispatched.order;
}

export async function resendOrderDispatch(orderId: string, user: SessionUser, supplierId?: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      lines: { include: { foodItem: true, supplier: true } },
      readyMadeLines: { include: { packetType: true, ward: true } },
      readyMadeExtras: { include: { standbyExtraItem: true } },
      specialSituation: { include: { arrangement: { include: { vendorSupplier: true } } } },
      dispatches: true,
    },
  });
  if (!order) throw new AppError('NOT_FOUND', 'Order not found.', 404);
  if (!([OrderStatus.APPROVED, OrderStatus.PARTLY_SENT] as OrderStatus[]).includes(order.status)) {
    throw new AppError('CONFLICT', 'Only approved orders with unsent emails can be resent.', 409);
  }

  const failedSupplierIds = new Set(
    order.dispatches
      .filter((d) => d.status === DispatchStatus.FAILED || d.status === DispatchStatus.QUEUED)
      .filter((d) => !supplierId || d.supplierId === supplierId)
      .map((d) => d.supplierId),
  );
  if (failedSupplierIds.size === 0 && order.type === OrderType.URGENT_READY_MADE && order.specialSituation) {
    failedSupplierIds.add(order.specialSituation.arrangement.vendorSupplier.id);
  }

  const dispatched = await dispatchOrderEmails(order, user, {
    onlySupplierIds: failedSupplierIds,
    isResend: true,
  });
  return dispatched.order;
}

export async function returnOrder(
  orderId: string,
  user: SessionUser,
  category: ReturnReasonCategory,
  otherText: string | null | undefined,
  details: string,
) {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) throw new AppError('NOT_FOUND', 'Order not found.', 404);
  if (order.status !== OrderStatus.SUBMITTED) {
    throw new AppError('CONFLICT', 'Only submitted orders can be returned.', 409);
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.order.update({
      where: { id: order.id },
      data: {
        status: OrderStatus.DRAFT,
        returnCategory: category,
        returnOtherText: category === ReturnReasonCategory.OTHER ? otherText?.trim() ?? null : null,
        returnReason: details.trim(),
      },
    });
    await writeAudit({
      userId: user.id,
      action: 'ORDER_RETURNED',
      entity: 'Order',
      entityId: order.id,
      before: { status: order.status },
      after: { status: OrderStatus.DRAFT, category, otherText, details },
      tx,
    });
    return updated;
  });
}

export async function cancelOrder(
  orderId: string,
  user: SessionUser,
  category: CancelReasonCategory,
  otherText: string | null | undefined,
  reason: string,
) {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) throw new AppError('NOT_FOUND', 'Order not found.', 404);
  if (order.status !== OrderStatus.DRAFT) {
    throw new AppError('CONFLICT', 'Only Draft orders can be cancelled.', 409);
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.order.update({
      where: { id: order.id },
      data: {
        status: OrderStatus.CANCELLED,
        cancelCategory: category,
        cancelOtherText: category === CancelReasonCategory.OTHER ? otherText?.trim() ?? null : null,
        cancelledReason: reason.trim(),
      },
    });
    await writeAudit({
      userId: user.id,
      action: 'ORDER_CANCELLED',
      entity: 'Order',
      entityId: order.id,
      after: { status: OrderStatus.CANCELLED, category, otherText, reason },
      tx,
    });
    return updated;
  });
}
