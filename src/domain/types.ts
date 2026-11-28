import Decimal from 'decimal.js';

export type DietVariantCode = 'V' | 'E' | 'F' | 'MCF' | 'DF';
export type OrderMode = 'ONE_ORDER' | 'TWO_ORDERS';
export type WindowCode = 'A' | 'B' | 'SINGLE';
export type SlotCode = 'MORNING_TEA' | 'MORNING_MEAL' | 'LUNCH' | 'EVENING_TEA' | 'DINNER';
export type PortionCode = 'FULL' | 'HALF' | 'PAED';

export interface PatientDietInput {
  patientId: string;
  wardId: string;
  bedLabel: string;
  bhtNo: string;
  ageYears: number;
  dietTypeCode: string | null; // null = no diet entered
  portion: PortionCode;
  paedMeasure?: number | null; // 1..4
  lunchFromHome: boolean;
  dinnerFromHome: boolean;
  allFromHome: boolean;
  takesMilk: boolean;
  isTbPatient?: boolean;
  isPregnant?: boolean;
  heProteinItems?: string[];
  extras?: Array<{
    foodItemSerial: string;
    foodItemName: string;
    qty: string | number;
    unit: string;
    replacesRice?: boolean;
  }>;
}

export interface VegetablePlanEntry {
  genericKey: 'VEG' | 'GREEN_VEG';
  foodItemSerial: string;
  foodItemName: string;
  share: number; // e.g. 0.5
}

export interface SpiceRule {
  foodItemSerial: string;
  foodItemName: string;
  gramsPerPortion: number;
}

export interface ItemOrderMeta {
  serial: string;
  name: string;
  groupNo: string;
  baseUnit: string;
  orderUnit: string;
  orderStep: number;
  unitPrice: number;
  isMorningItem: boolean;
  supplierId: string;
  supplierName: string;
  channel: 'EMAIL' | 'PHONE';
}

export interface DonationCredit {
  foodItemSerial: string;
  confirmedQtyInBaseUnit: number;
}

export interface CalcTraceGroup {
  dietCode: string;
  patientCount: number;
  qtyPerPatient: string;
  subtotal: string;
}

export interface CalcTrace {
  sourceRef: string;
  unit: string;
  windowSlots: SlotCode[];
  groups: CalcTraceGroup[];
  dietsQty: string;
  extrasQty: string;
  grossQty: string;
  donationQty: string;
  cutPct: string;
  netAfterCutBase: string;
  convertedQty: string;
  orderQty: string;
  orderUnit: string;
  orderStep: string;
}

export interface CalculatedOrderLine {
  foodItemSerial: string;
  foodItemName: string;
  groupNo: string;
  supplierId: string;
  supplierName: string;
  channel: 'EMAIL' | 'PHONE';
  isMorningItem: boolean;
  baseUnit: string;
  orderUnit: string;
  orderStep: Decimal;
  dietsQty: Decimal;
  extrasQty: Decimal;
  grossQty: Decimal;
  donationQty: Decimal;
  cutPct: Decimal;
  netQty: Decimal;
  orderQty: Decimal;
  unitPrice: Decimal;
  estimatedCost: Decimal;
  limitPct: Decimal | null;
  limitStatus: 'OK' | 'WARN' | 'OVER';
  calcTrace: CalcTrace;
}

export interface PacketTypeRule {
  id: string;
  code: string;
  name: string;
  dietTypeCodes: string[];
  mealSlots: SlotCode[];
  portion: 'FULL' | 'HALF_CHILD' | 'ANY';
  price: number;
}

export interface StandbyExtraRule {
  id: string;
  name: string;
  unit: string;
  price: number;
  kind: 'MILK' | 'BANANA' | 'TEA' | 'OTHER';
}
