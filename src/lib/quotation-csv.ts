export interface QuotationCsvItemRef {
  id: string;
  serial: string;
  name: string;
  orderUnit: string;
  unitPriceRs?: number;
  monthlyBudgetRs?: number | null;
  yearlyBudgetRs?: number | null;
  minRemainingRs?: number | null;
}

export interface ParsedQuotationRow {
  foodItemId: string;
  serial: string;
  name: string;
  unitPriceRs: number | null;
  monthlyBudgetRs: number | null;
  yearlyBudgetRs: number | null;
  minRemainingRs: number | null;
}

export interface QuotationCsvParseResult {
  matched: ParsedQuotationRow[];
  unmatched: Array<{ line: number; serial: string; itemName: string; reason: string }>;
  error: string | null;
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

function normalizeHeader(h: string): string {
  return h
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function parseNumericCell(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/rs\.?/gi, '').replace(/lkr/gi, '').replace(/,/g, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

const HEADER_ALIASES = {
  serial: new Set(['serial', 'item_serial', 'code', 'item_code', 'serial_no']),
  name: new Set(['item_name', 'name', 'item', 'food_item', 'description']),
  unitPrice: new Set([
    'unit_price_rs',
    'unit_price',
    'price',
    'price_rs',
    'agreed_price',
    'agreed_price_rs',
    'agreed_unit_price',
    'agreed_unit_price_rs',
    'quotation_price',
    'quotation_price_rs',
    'rate',
    'rate_rs',
  ]),
  monthlyBudget: new Set([
    'monthly_budget_rs',
    'monthly_budget',
    'monthly_rs',
    'monthly_quota',
    'monthly_quota_rs',
    'monthly_allowance',
    'monthly_allowance_rs',
  ]),
  yearlyBudget: new Set([
    'yearly_budget_rs',
    'yearly_budget',
    'yearly_rs',
    'annual_budget',
    'annual_budget_rs',
    'yearly_quota',
    'yearly_quota_rs',
  ]),
  blockUnder: new Set(['block_under_rs', 'block_under', 'min_remaining_rs', 'min_remaining', 'threshold_rs']),
};

export function parseQuotationCsv(csvText: string, catalog: QuotationCsvItemRef[]): QuotationCsvParseResult {
  const rawLines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);

  if (rawLines.length < 2) {
    return { matched: [], unmatched: [], error: 'CSV file must contain a header row and at least one item row.' };
  }

  const headers = parseCsvLine(rawLines[0]!).map(normalizeHeader);
  const idx = {
    serial: headers.findIndex((h) => HEADER_ALIASES.serial.has(h)),
    name: headers.findIndex((h) => HEADER_ALIASES.name.has(h)),
    unitPrice: headers.findIndex((h) => HEADER_ALIASES.unitPrice.has(h)),
    monthlyBudget: headers.findIndex((h) => HEADER_ALIASES.monthlyBudget.has(h)),
    yearlyBudget: headers.findIndex((h) => HEADER_ALIASES.yearlyBudget.has(h)),
    blockUnder: headers.findIndex((h) => HEADER_ALIASES.blockUnder.has(h)),
  };

  if (idx.serial === -1 && idx.name === -1) {
    return {
      matched: [],
      unmatched: [],
      error: 'CSV header must include a "serial" or "item_name" column.',
    };
  }
  if (idx.unitPrice === -1 && idx.monthlyBudget === -1 && idx.yearlyBudget === -1) {
    return {
      matched: [],
      unmatched: [],
      error: 'CSV header must include "unit_price_rs" (and optionally "monthly_budget_rs", "yearly_budget_rs").',
    };
  }

  const bySerial = new Map<string, QuotationCsvItemRef>();
  const byName = new Map<string, QuotationCsvItemRef>();
  for (const item of catalog) {
    bySerial.set(item.serial.trim().toLowerCase(), item);
    byName.set(item.name.trim().toLowerCase(), item);
  }

  const matchedMap = new Map<string, ParsedQuotationRow>();
  const unmatched: QuotationCsvParseResult['unmatched'] = [];

  for (let i = 1; i < rawLines.length; i++) {
    const cols = parseCsvLine(rawLines[i]!);
    const serialVal = idx.serial >= 0 ? (cols[idx.serial] || '').trim() : '';
    const nameVal = idx.name >= 0 ? (cols[idx.name] || '').trim() : '';
    if (!serialVal && !nameVal) continue;

    const item =
      (serialVal ? bySerial.get(serialVal.toLowerCase()) : undefined) ??
      (nameVal ? byName.get(nameVal.toLowerCase()) : undefined);

    if (!item) {
      unmatched.push({
        line: i + 1,
        serial: serialVal,
        itemName: nameVal,
        reason: 'Item not found in selected agreement scope',
      });
      continue;
    }

    const unitPriceRs = idx.unitPrice >= 0 ? parseNumericCell(cols[idx.unitPrice]) : null;
    const monthlyBudgetRs = idx.monthlyBudget >= 0 ? parseNumericCell(cols[idx.monthlyBudget]) : null;
    let yearlyBudgetRs = idx.yearlyBudget >= 0 ? parseNumericCell(cols[idx.yearlyBudget]) : null;
    if (yearlyBudgetRs === null && monthlyBudgetRs !== null && monthlyBudgetRs > 0) {
      yearlyBudgetRs = Math.round(monthlyBudgetRs * 12 * 100) / 100;
    }
    const minRemainingRs = idx.blockUnder >= 0 ? parseNumericCell(cols[idx.blockUnder]) : null;

    if (unitPriceRs === null && monthlyBudgetRs === null && yearlyBudgetRs === null && minRemainingRs === null) {
      continue;
    }

    matchedMap.set(item.id, {
      foodItemId: item.id,
      serial: item.serial,
      name: item.name,
      unitPriceRs: unitPriceRs !== null && unitPriceRs > 0 ? unitPriceRs : null,
      monthlyBudgetRs,
      yearlyBudgetRs,
      minRemainingRs,
    });
  }

  return {
    matched: [...matchedMap.values()],
    unmatched,
    error: null,
  };
}

function escapeCsvCell(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? '' : String(v);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildQuotationCsvTemplate(items: QuotationCsvItemRef[]): string {
  const header = 'serial,item_name,unit,unit_price_rs,monthly_budget_rs,yearly_budget_rs,block_under_rs';
  const rows = items.map((it) => {
    const monthly = it.monthlyBudgetRs ?? '';
    const yearly =
      it.yearlyBudgetRs ?? (typeof it.monthlyBudgetRs === 'number' && it.monthlyBudgetRs > 0 ? Math.round(it.monthlyBudgetRs * 12 * 100) / 100 : '');
    return [
      escapeCsvCell(it.serial),
      escapeCsvCell(it.name),
      escapeCsvCell(it.orderUnit),
      escapeCsvCell(it.unitPriceRs && it.unitPriceRs > 0 ? it.unitPriceRs.toFixed(2) : ''),
      escapeCsvCell(monthly),
      escapeCsvCell(yearly),
      escapeCsvCell(it.minRemainingRs ?? ''),
    ].join(',');
  });
  return [header, ...rows].join('\r\n') + '\r\n';
}

export function computeAutoYearlyFromMonthly(monthlyStr: string): string {
  const trimmed = monthlyStr.trim();
  if (!trimmed) return '';
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0) return '';
  const yearly = Math.round(n * 12 * 100) / 100;
  return String(yearly);
}
