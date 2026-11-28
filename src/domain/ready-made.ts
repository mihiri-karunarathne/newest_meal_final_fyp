import Decimal from 'decimal.js';
import { PacketTypeRule, PatientDietInput, SlotCode, StandbyExtraRule } from './types';

export interface ReadyMadePacketCount {
  mealSlot: SlotCode;
  wardId: string;
  packetTypeId: string;
  packetTypeCode: string;
  packetTypeName: string;
  qty: number;
  unitPrice: Decimal;
  subtotal: Decimal;
}

export interface ReadyMadeExtraCount {
  extraId: string;
  name: string;
  unit: string;
  qty: number;
  unitPrice: Decimal;
  subtotal: Decimal;
}

export interface UnmappedPatientInfo {
  patientId: string;
  wardId: string;
  bedLabel: string;
  bhtNo: string;
  dietTypeCode: string;
  affectedSlots: SlotCode[];
}

export interface ReadyMadeCalculationResult {
  byWardAndMeal: ReadyMadePacketCount[];
  totalsByMealAndPacket: Array<{
    mealSlot: SlotCode;
    packetTypeId: string;
    packetTypeCode: string;
    packetTypeName: string;
    qty: number;
    unitPrice: Decimal;
    subtotal: Decimal;
  }>;
  extras: ReadyMadeExtraCount[];
  unmappedPatients: UnmappedPatientInfo[];
  totalPackets: number;
  totalEstimatedCost: Decimal;
}

const MEAL_SLOTS_FOR_PACKETS: SlotCode[] = ['MORNING_MEAL', 'LUNCH', 'DINNER'];

function matchPacket(
  patient: PatientDietInput,
  mealSlot: SlotCode,
  packetTypes: PacketTypeRule[],
): PacketTypeRule | null {
  if (!patient.dietTypeCode) return null;
  const isHalfOrChild =
    patient.portion === 'HALF' || patient.portion === 'PAED' || patient.dietTypeCode === 'NH' || patient.dietTypeCode === 'PD';

  const candidates = packetTypes.filter(
    (p) => p.mealSlots.includes(mealSlot) && p.dietTypeCodes.includes(patient.dietTypeCode!),
  );
  if (candidates.length === 0) return null;

  if (isHalfOrChild) {
    return (
      candidates.find((p) => p.portion === 'HALF_CHILD') ??
      candidates.find((p) => p.portion === 'ANY') ??
      candidates.find((p) => p.portion === 'FULL') ??
      null
    );
  }
  return (
    candidates.find((p) => p.portion === 'FULL') ??
    candidates.find((p) => p.portion === 'ANY') ??
    null
  );
}

/**
 * Pure ready-made meal packet calculation (BR-13.4 .. BR-13.6, TC-CON-02 .. TC-CON-05).
 * 1 packet per patient per affected meal; home meals and ND excluded.
 */
export function calculateReadyMadeOrder(params: {
  patients: PatientDietInput[];
  affectedMealSlots: SlotCode[];
  affectedWardIds?: string[]; // empty or undefined = all wards
  packetTypes: PacketTypeRule[];
  extraRules: StandbyExtraRule[];
}): ReadyMadeCalculationResult {
  const affectedMeals = params.affectedMealSlots.filter((s) => MEAL_SLOTS_FOR_PACKETS.includes(s));
  const wardSet =
    params.affectedWardIds && params.affectedWardIds.length > 0 ? new Set(params.affectedWardIds) : null;

  const wardMealMap = new Map<string, ReadyMadePacketCount>();
  const mealTotalMap = new Map<string, { mealSlot: SlotCode; packet: PacketTypeRule; qty: number }>();
  const unmappedMap = new Map<string, UnmappedPatientInfo>();

  let milkCount = 0;
  let bananaCount = 0;
  let teaCount = 0;

  for (const p of params.patients) {
    if (!p.dietTypeCode || p.allFromHome) continue;
    if (wardSet && !wardSet.has(p.wardId)) continue;

    const patientMeals: SlotCode[] = affectedMeals.filter((m) => {
      if (m === 'LUNCH' && p.lunchFromHome) return false;
      if (m === 'DINNER' && p.dinnerFromHome) return false;
      return true;
    });

    for (const m of patientMeals) {
      const pk = matchPacket(p, m, params.packetTypes);
      if (!pk) {
        const existing = unmappedMap.get(p.patientId);
        if (existing) {
          existing.affectedSlots.push(m);
        } else {
          unmappedMap.set(p.patientId, {
            patientId: p.patientId,
            wardId: p.wardId,
            bedLabel: p.bedLabel,
            bhtNo: p.bhtNo,
            dietTypeCode: p.dietTypeCode,
            affectedSlots: [m],
          });
        }
        continue;
      }

      const wmKey = `${p.wardId}|${m}|${pk.id}`;
      const existingWm = wardMealMap.get(wmKey);
      if (existingWm) {
        existingWm.qty += 1;
        existingWm.subtotal = existingWm.unitPrice.mul(existingWm.qty);
      } else {
        const price = new Decimal(pk.price);
        wardMealMap.set(wmKey, {
          mealSlot: m,
          wardId: p.wardId,
          packetTypeId: pk.id,
          packetTypeCode: pk.code,
          packetTypeName: pk.name,
          qty: 1,
          unitPrice: price,
          subtotal: price,
        });
      }

      const mtKey = `${m}|${pk.id}`;
      const existingMt = mealTotalMap.get(mtKey);
      if (existingMt) {
        existingMt.qty += 1;
      } else {
        mealTotalMap.set(mtKey, { mealSlot: m, packet: pk, qty: 1 });
      }

      // Extras attribution (BR-13.6, A-17)
      if (m === 'MORNING_MEAL') {
        if (p.takesMilk && p.dietTypeCode !== 'DB') milkCount += 1;
        teaCount += 1;
      }
      if (m === 'LUNCH') {
        bananaCount += 1;
      }
    }
  }

  const byWardAndMeal = [...wardMealMap.values()].sort(
    (a, b) => a.wardId.localeCompare(b.wardId) || a.mealSlot.localeCompare(b.mealSlot) || a.packetTypeCode.localeCompare(b.packetTypeCode),
  );

  const totalsByMealAndPacket = [...mealTotalMap.values()].map((x) => {
    const price = new Decimal(x.packet.price);
    return {
      mealSlot: x.mealSlot,
      packetTypeId: x.packet.id,
      packetTypeCode: x.packet.code,
      packetTypeName: x.packet.name,
      qty: x.qty,
      unitPrice: price,
      subtotal: price.mul(x.qty),
    };
  });

  const extras: ReadyMadeExtraCount[] = [];
  for (const er of params.extraRules) {
    let qty = 0;
    if (er.kind === 'MILK') qty = milkCount;
    else if (er.kind === 'BANANA') qty = bananaCount;
    else if (er.kind === 'TEA') qty = teaCount;
    if (qty > 0) {
      const price = new Decimal(er.price);
      extras.push({
        extraId: er.id,
        name: er.name,
        unit: er.unit,
        qty,
        unitPrice: price,
        subtotal: price.mul(qty),
      });
    }
  }

  const totalPackets = totalsByMealAndPacket.reduce((s, t) => s + t.qty, 0);
  const packetCost = totalsByMealAndPacket.reduce((s, t) => s.plus(t.subtotal), new Decimal(0));
  const extraCost = extras.reduce((s, e) => s.plus(e.subtotal), new Decimal(0));

  return {
    byWardAndMeal,
    totalsByMealAndPacket,
    extras,
    unmappedPatients: [...unmappedMap.values()],
    totalPackets,
    totalEstimatedCost: packetCost.plus(extraCost).toDecimalPlaces(2),
  };
}
