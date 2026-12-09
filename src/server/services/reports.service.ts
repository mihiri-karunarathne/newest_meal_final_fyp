import { OrderStatus } from '@prisma/client';
import { prisma } from '../db';
import { TabularReport } from '../documents/builder';
import { formatColomboDateDisplay, formatColomboDateTime, todayColomboDate } from '@/lib/time';
import { formatRs } from '@/lib/money';
import { formatChoiceWithOther } from '@/domain/other-choice';

export interface ReportCatalogItem {
  key: string;
  name: string;
  formNo: string;
  description: string;
  containsPatientNames: boolean;
}

export const REPORT_CATALOG: ReportCatalogItem[] = [
  { key: 'diet-sheet-h31', name: 'Diet Sheet', formNo: 'Health 31', description: 'Per ward, per day', containsPatientNames: true },
  { key: 'diet-analysis-h31a', name: 'Analysis of Diets', formNo: 'Health 31 A', description: 'Monthly totals by diet code', containsPatientNames: false },
  { key: 'extras-h32', name: 'Extras Sheet', formNo: 'Health 32', description: 'Authorised extras per ward, per day', containsPatientNames: true },
  { key: 'extras-summary-h32a', name: 'Summary of Extras', formNo: 'Health 32 A', description: 'Monthly extras totals', containsPatientNames: false },
  { key: 'order-h730a', name: 'Order for Raw Provisions', formNo: 'Health 730 A', description: 'Per order, Diets & Extras columns', containsPatientNames: false },
  { key: 'shortage-h945', name: 'Shortage Register', formNo: 'Health 945', description: 'Short and rejected items with reasons', containsPatientNames: false },
  { key: 'milk-h202', name: 'Milk Order and Register', formNo: 'Health 202 / 893', description: 'Daily milk quantities (veg vs non-veg)', containsPatientNames: false },
  { key: 'monthly-limits', name: 'Monthly limits (CR book)', formNo: 'Schedule 16', description: 'Ordered vs approved monthly limit', containsPatientNames: false },
  { key: 'distribution', name: 'Kitchen distribution chart', formNo: 'Circ. para 13.1', description: 'Portions per ward and meal', containsPatientNames: false },
  { key: 'supplier-statement', name: 'Supplier monthly statement', formNo: 'Circ. para 18', description: 'Ordered, received, shortages for vouchers', containsPatientNames: false },
  { key: 'ward-meal-receipt-log', name: 'Ward meal receipt log', formNo: 'BR-12', description: 'Received vs expected, late and wrong-kind flags', containsPatientNames: false },
  { key: 'diet-reminders', name: 'Diet reminders', formNo: 'BR-11', description: 'Who was emailed, beds listed, outcome', containsPatientNames: false },
  { key: 'special-situations', name: 'Special situations & ready-made orders', formNo: 'BR-13', description: 'Declarations, packets, cost', containsPatientNames: false },
  { key: 'donation-register', name: 'Donation register', formNo: 'Circ. para 19', description: 'Recorded, kitchen-confirmed, and deducted donations', containsPatientNames: false },
  { key: 'ward-summary', name: 'Ward diet summary', formNo: 'Circ. para 8.1.4', description: 'Daily counts by ward and diet type', containsPatientNames: false },
];

export async function generateReportData(
  reportKey: string,
  params: { date?: string; month?: string; wardId?: string; orderId?: string; allowedWardIds?: string[] },
): Promise<{ report: TabularReport; containsPatientNames: boolean }> {
  const hospital = await prisma.hospital.findFirst();
  const hospitalName = hospital?.name || 'Base Hospital';
  const dateStr = params.date || todayColomboDate();
  const monthStr = params.month || dateStr.slice(0, 7);
  const wardFilter =
    params.wardId && params.wardId !== 'ALL'
      ? { wardId: params.wardId }
      : params.allowedWardIds
        ? { wardId: { in: params.allowedWardIds } }
        : {};

  switch (reportKey) {
    case 'diet-sheet-h31': {
      const patients = await prisma.patient.findMany({
        where: { dischargedAt: null, ...wardFilter },
        include: {
          ward: true,
          bed: true,
          dietEntries: { where: { validTo: null }, include: { dietType: true }, take: 1 },
        },
        orderBy: [{ ward: { code: 'asc' } }, { bed: { label: 'asc' } }],
      });
      return {
        containsPatientNames: true,
        report: {
          reportKey,
          title: 'Diet Sheet',
          formNo: 'Health 31',
          hospitalName,
          periodLabel: formatColomboDateDisplay(dateStr),
          columns: [
            { key: 'ward', header: 'Ward' },
            { key: 'bed', header: 'Bed' },
            { key: 'bht', header: 'BHT No.' },
            { key: 'name', header: 'Patient Name' },
            { key: 'diet', header: 'Diet Type' },
            { key: 'portion', header: 'Portion' },
            { key: 'home', header: 'Home Meals' },
            { key: 'milk', header: 'Milk' },
          ],
          rows: patients.map((p) => {
            const d = p.dietEntries[0];
            const home = d?.allFromHome
              ? 'All from home (ND)'
              : [d?.lunchFromHome ? 'Lunch' : null, d?.dinnerFromHome ? 'Dinner' : null].filter(Boolean).join(', ') || 'None';
            return {
              ward: p.ward.name,
              bed: p.bed.label,
              bht: p.bhtNo,
              name: p.fullName,
              diet: d ? `${d.dietTypeCode} — ${d.dietType.name}` : 'No diet entered',
              portion: d?.portion ?? '—',
              home,
              milk: d ? (d.takesMilk ? 'Yes' : 'No') : '—',
            };
          }),
          signatureBlock: { approverLabel: 'Ward Medical Officer / Diet Clerk Verification' },
        },
      };
    }

    case 'diet-analysis-h31a': {
      const snaps = await prisma.snapshot.findMany({
        where: { dietDate: { startsWith: monthStr } },
        include: { lines: true },
        orderBy: { dietDate: 'asc' },
      });
      const rows = snaps.map((s) => {
        const counts = { full: 0, half: 0, special: 0, nd: 0, missing: 0 };
        for (const l of s.lines) {
          if (!l.dietTypeCode) counts.missing++;
          else if (l.dietCode === 'ND') counts.nd++;
          else if (l.dietTypeCode === 'NF' && l.portion === 'HALF') counts.half++;
          else if (l.dietTypeCode === 'NF') counts.full++;
          else counts.special++;
        }
        return {
          date: formatColomboDateDisplay(s.dietDate),
          window: s.window,
          variant: s.variant,
          full: counts.full,
          half: counts.half,
          special: counts.special,
          nd: counts.nd,
          missing: counts.missing,
          total: s.lines.length,
        };
      });
      return {
        containsPatientNames: false,
        report: {
          reportKey,
          title: 'Analysis of Diets',
          formNo: 'Health 31 A',
          hospitalName,
          periodLabel: monthStr,
          columns: [
            { key: 'date', header: 'Diet Date' },
            { key: 'window', header: 'Window' },
            { key: 'variant', header: 'Day' },
            { key: 'full', header: 'Normal Full', align: 'right' },
            { key: 'half', header: 'Normal Half', align: 'right' },
            { key: 'special', header: 'Special Diets', align: 'right' },
            { key: 'nd', header: 'ND', align: 'right' },
            { key: 'missing', header: 'No Diet', align: 'right' },
            { key: 'total', header: 'Total', align: 'right' },
          ],
          rows,
          signatureBlock: { approverLabel: 'Daily Initials — Head of Institution / Hospital Secretary (Circ. para 9.1.3)' },
        },
      };
    }

    case 'extras-h32': {
      const extras = await prisma.dietExtra.findMany({
        where: { validTo: null, patient: { dischargedAt: null, ...wardFilter } },
        include: { patient: { include: { ward: true, bed: true } }, foodItem: true, authorisedBy: true },
      });
      return {
        containsPatientNames: true,
        report: {
          reportKey,
          title: 'Extras Sheet',
          formNo: 'Health 32',
          hospitalName,
          periodLabel: formatColomboDateDisplay(dateStr),
          columns: [
            { key: 'ward', header: 'Ward' },
            { key: 'bed', header: 'Bed' },
            { key: 'bht', header: 'BHT' },
            { key: 'name', header: 'Patient' },
            { key: 'item', header: 'Extra Item' },
            { key: 'qty', header: 'Quantity', align: 'right' },
            { key: 'mo', header: 'Authorised By (MO)' },
          ],
          rows: extras.map((e) => ({
            ward: e.patient.ward.name,
            bed: e.patient.bed.label,
            bht: e.patient.bhtNo,
            name: e.patient.fullName,
            item: e.foodItem ? e.foodItem.name : `Other: ${e.otherItemText ?? ''}`,
            qty: `${Number(e.qty)} ${e.unit}`,
            mo: e.authorisedBy.fullName,
          })),
          signatureBlock: { approverLabel: 'Authorised by Medical Officer (Circ. para 7.7)' },
        },
      };
    }

    case 'extras-summary-h32a': {
      const extras = await prisma.dietExtra.findMany({
        where: { validFrom: { gte: new Date(`${monthStr}-01T00:00:00Z`) } },
        include: { foodItem: true },
      });
      const byItem = new Map<string, { item: string; unit: string; count: number; totalQty: number }>();
      for (const e of extras) {
        const name = e.foodItem ? e.foodItem.name : `Other: ${e.otherItemText ?? ''}`;
        const cur = byItem.get(name);
        if (cur) {
          cur.count++;
          cur.totalQty += Number(e.qty);
        } else {
          byItem.set(name, { item: name, unit: e.unit, count: 1, totalQty: Number(e.qty) });
        }
      }
      return {
        containsPatientNames: false,
        report: {
          reportKey,
          title: 'Summary of Extras',
          formNo: 'Health 32 A',
          hospitalName,
          periodLabel: monthStr,
          columns: [
            { key: 'item', header: 'Extra Item' },
            { key: 'count', header: 'Entries', align: 'right' },
            { key: 'totalQty', header: 'Total Quantity', align: 'right' },
            { key: 'unit', header: 'Unit' },
          ],
          rows: [...byItem.values()],
          signatureBlock: { approverLabel: 'Head of Institution / Hospital Secretary (Circ. para 9.1.3)' },
        },
      };
    }

    case 'order-h730a': {
      const order = params.orderId
        ? await prisma.order.findUnique({
            where: { id: params.orderId },
            include: {
              lines: { include: { foodItem: true, supplier: true } },
              readyMadeLines: { include: { packetType: true, ward: true } },
              readyMadeExtras: { include: { standbyExtraItem: true } },
              specialSituation: { include: { arrangement: { include: { vendorSupplier: true } } } },
              approvedBy: true,
            },
          })
        : await prisma.order.findFirst({
            where: { dietDate: dateStr, type: { in: ['NORMAL', 'EMERGENCY'] } },
            include: {
              lines: { include: { foodItem: true, supplier: true } },
              readyMadeLines: { include: { packetType: true, ward: true } },
              readyMadeExtras: { include: { standbyExtraItem: true } },
              specialSituation: { include: { arrangement: { include: { vendorSupplier: true } } } },
              approvedBy: true,
            },
            orderBy: { createdAt: 'desc' },
          });

      if (order?.type === 'URGENT_READY_MADE') {
        const vendorName = order.specialSituation?.arrangement.vendorSupplier.name ?? 'Standby Vendor';
        const rows = [
          ...order.readyMadeLines.map((l) => ({
            ward: l.ward.name,
            mealSlot: l.mealSlot,
            item: l.packetType.name,
            qty: l.qty,
            unit: 'packets',
            cost: formatRs(l.qty * Number(l.unitPrice)),
          })),
          ...order.readyMadeExtras.map((e) => ({
            ward: 'Hospital total',
            mealSlot: 'EXTRA',
            item: e.standbyExtraItem.name,
            qty: e.qty,
            unit: e.standbyExtraItem.unit,
            cost: formatRs(e.qty * Number(e.unitPrice)),
          })),
        ];
        return {
          containsPatientNames: false,
          report: {
            reportKey,
            title: `Ready-Made Meal Order — ${order.docNo}`,
            formNo: 'Standby Ready-Made',
            hospitalName,
            periodLabel: `${formatColomboDateDisplay(order.dietDate)} · Vendor: ${vendorName}`,
            columns: [
              { key: 'ward', header: 'Ward' },
              { key: 'mealSlot', header: 'Meal Slot' },
              { key: 'item', header: 'Packet / Extra' },
              { key: 'qty', header: 'Qty', align: 'right' },
              { key: 'unit', header: 'Unit' },
              { key: 'cost', header: 'Est. Cost', align: 'right' },
            ],
            rows,
            signatureBlock: {
              approverLabel: 'Approving Officer (Circ. para 9.4)',
              approvedBy: order.approvedBy ? `${order.approvedBy.fullName}, ${order.approvedBy.designation}` : undefined,
              approvedAt: order.approvedAt ? formatColomboDateTime(order.approvedAt) : undefined,
            },
          },
        };
      }

      return {
        containsPatientNames: false,
        report: {
          reportKey,
          title: `Order for Raw Provisions${order ? ` — ${order.docNo}` : ''}`,
          formNo: 'Health 730 A',
          hospitalName,
          periodLabel: order ? `${formatColomboDateDisplay(order.dietDate)} (Window ${order.window})` : formatColomboDateDisplay(dateStr),
          columns: [
            { key: 'supplier', header: 'Supplier' },
            { key: 'serial', header: 'Serial' },
            { key: 'item', header: 'Item' },
            { key: 'diets', header: 'Diets', align: 'right' },
            { key: 'extras', header: 'Extras', align: 'right' },
            { key: 'orderQty', header: 'Order Qty', align: 'right' },
            { key: 'unit', header: 'Unit' },
            { key: 'cost', header: 'Est. Cost', align: 'right' },
          ],
          rows: (order?.lines ?? []).map((l) => ({
            supplier: l.supplier.name,
            serial: l.foodItem.serial,
            item: l.isMorningItem ? `${l.foodItem.name} (Morning)` : l.foodItem.name,
            diets: Number(l.dietsQty),
            extras: Number(l.extrasQty),
            orderQty: Number(l.orderQty),
            unit: l.orderUnit,
            cost: formatRs(Number(l.orderQty) * Number(l.unitPrice)),
          })),
          signatureBlock: {
            approverLabel: 'Approving Officer (Circ. para 9.4)',
            approvedBy: order?.approvedBy ? `${order.approvedBy.fullName}, ${order.approvedBy.designation}` : undefined,
            approvedAt: order?.approvedAt ? formatColomboDateTime(order.approvedAt) : undefined,
          },
        },
      };
    }

    case 'shortage-h945': {
      const shortages = await prisma.shortageEntry.findMany({
        include: {
          receiptLine: {
            include: {
              orderLine: { include: { foodItem: true, supplier: true, order: true } },
              packetType: true,
              receipt: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      });
      return {
        containsPatientNames: false,
        report: {
          reportKey,
          title: 'Shortage Register',
          formNo: 'Health 945',
          hospitalName,
          periodLabel: monthStr,
          columns: [
            { key: 'date', header: 'Date' },
            { key: 'orderNo', header: 'Order No.' },
            { key: 'supplier', header: 'Supplier' },
            { key: 'item', header: 'Item' },
            { key: 'shortQty', header: 'Short Qty', align: 'right' },
            { key: 'reason', header: 'Reason' },
            { key: 'later', header: 'Later Supplied', align: 'right' },
          ],
          rows: shortages.map((s) => ({
            date: formatColomboDateDisplay(s.createdAt),
            orderNo: s.receiptLine.orderLine?.order.docNo ?? 'Ready-Made',
            supplier: s.receiptLine.orderLine?.supplier.name ?? 'Standby Vendor',
            item: s.receiptLine.orderLine?.foodItem.name ?? s.receiptLine.packetType?.name ?? 'Item',
            shortQty: Number(s.shortQty),
            reason: formatChoiceWithOther(s.reason, s.reasonOtherText),
            later: s.laterSuppliedQty ? Number(s.laterSuppliedQty) : 0,
          })),
        },
      };
    }

    case 'milk-h202': {
      const milkLines = await prisma.orderLine.findMany({
        where: { foodItem: { serial: '6041' }, order: { dietDate: { startsWith: monthStr } } },
        include: { order: true, supplier: true },
        orderBy: { order: { dietDate: 'asc' } },
      });
      return {
        containsPatientNames: false,
        report: {
          reportKey,
          title: 'Milk Order and Register',
          formNo: 'Health 202 / 893',
          hospitalName,
          periodLabel: monthStr,
          columns: [
            { key: 'date', header: 'Diet Date' },
            { key: 'orderNo', header: 'Order No.' },
            { key: 'supplier', header: 'Supplier' },
            { key: 'grams', header: 'Powder Need (g)', align: 'right' },
            { key: 'orderKg', header: 'Ordered (kg)', align: 'right' },
            { key: 'status', header: 'Order Status' },
          ],
          rows: milkLines.map((l) => ({
            date: formatColomboDateDisplay(l.order.dietDate),
            orderNo: l.order.docNo,
            supplier: l.supplier.name,
            grams: Number(l.grossQty),
            orderKg: Number(l.orderQty).toFixed(2),
            status: l.order.status,
          })),
        },
      };
    }

    case 'monthly-limits': {
      const limits = await prisma.monthlyLimit.findMany({
        where: { month: monthStr },
        include: { foodItem: true },
        orderBy: { foodItem: { serial: 'asc' } },
      });
      const orderedAgg = await prisma.orderLine.groupBy({
        by: ['foodItemId'],
        where: {
          order: {
            dietDate: { startsWith: monthStr },
            status: { in: [OrderStatus.APPROVED, OrderStatus.SENT, OrderStatus.PARTLY_SENT, OrderStatus.RECEIVING, OrderStatus.CLOSED] },
          },
        },
        _sum: { orderQty: true },
      });
      const ordMap = new Map(orderedAgg.map((r) => [r.foodItemId, Number(r._sum.orderQty ?? 0)]));
      return {
        containsPatientNames: false,
        report: {
          reportKey,
          title: 'Monthly Supply Limits (CR Book)',
          formNo: 'Schedule 16',
          hospitalName,
          periodLabel: monthStr,
          columns: [
            { key: 'serial', header: 'Serial' },
            { key: 'item', header: 'Item' },
            { key: 'limit', header: 'Approved Limit', align: 'right' },
            { key: 'ordered', header: 'Ordered MTD', align: 'right' },
            { key: 'unit', header: 'Unit' },
            { key: 'pct', header: '% Used', align: 'right' },
          ],
          rows: limits.map((l) => {
            const ord = ordMap.get(l.foodItemId) ?? 0;
            const lim = Number(l.qty);
            const pct = lim > 0 ? ((ord / lim) * 100).toFixed(1) + '%' : '0%';
            return {
              serial: l.foodItem.serial,
              item: l.foodItem.name,
              limit: lim,
              ordered: Number(ord.toFixed(2)),
              unit: l.foodItem.orderUnit,
              pct,
            };
          }),
        },
      };
    }

    case 'distribution': {
      const wards = await prisma.ward.findMany({
        where: { active: true },
        include: {
          patients: {
            where: { dischargedAt: null },
            include: { dietEntries: { where: { validTo: null }, take: 1 } },
          },
        },
        orderBy: { code: 'asc' },
      });
      return {
        containsPatientNames: false,
        report: {
          reportKey,
          title: 'Kitchen Distribution Chart',
          formNo: 'Circ. para 13.1',
          hospitalName,
          periodLabel: formatColomboDateDisplay(dateStr),
          columns: [
            { key: 'ward', header: 'Ward' },
            { key: 'et', header: 'Evening Tea 2:30', align: 'right' },
            { key: 'dinner', header: 'Dinner 5:30', align: 'right' },
            { key: 'mt', header: 'Morning Tea 6:30', align: 'right' },
            { key: 'lunch', header: 'Lunch 11:30', align: 'right' },
          ],
          rows: wards.map((w) => {
            const countSlot = (slot: 'et' | 'di' | 'mt' | 'lu') => {
              let full = 0;
              let half = 0;
              for (const p of w.patients) {
                const d = p.dietEntries[0];
                if (!d || d.allFromHome) continue;
                if (slot === 'lu' && d.lunchFromHome) continue;
                if (slot === 'di' && d.dinnerFromHome) continue;
                if (d.portion === 'HALF' || d.dietTypeCode === 'NH') half++;
                else full++;
              }
              return half > 0 ? `${full} full + ${half} half` : `${full} full`;
            };
            return {
              ward: w.name,
              et: countSlot('et'),
              dinner: countSlot('di'),
              mt: countSlot('mt'),
              lunch: countSlot('lu'),
            };
          }),
        },
      };
    }

    case 'ward-meal-receipt-log': {
      const checks = await prisma.wardMealCheck.findMany({
        include: { ward: true, checkedBy: true, lines: true },
        orderBy: { receivedAt: 'desc' },
        take: 100,
      });
      return {
        containsPatientNames: false,
        report: {
          reportKey,
          title: 'Ward Meal Receipt Log',
          formNo: 'BR-12',
          hospitalName,
          periodLabel: formatColomboDateDisplay(dateStr),
          columns: [
            { key: 'date', header: 'Date' },
            { key: 'ward', header: 'Ward' },
            { key: 'meal', header: 'Meal' },
            { key: 'mode', header: 'Mode' },
            { key: 'checkedBy', header: 'Checked By' },
            { key: 'at', header: 'Received At' },
            { key: 'status', header: 'Status' },
            { key: 'reason', header: 'Difference Reason' },
          ],
          rows: checks.map((c) => ({
            date: formatColomboDateDisplay(c.dietDate),
            ward: c.ward.name,
            meal: c.mealSlot,
            mode: c.mode,
            checkedBy: c.checkedBy.fullName,
            at: formatColomboDateTime(c.receivedAt),
            status: c.allAsOrdered ? (c.late ? 'As ordered (LATE)' : 'As ordered') : 'Difference reported',
            reason: c.reason ? formatChoiceWithOther(c.reason, c.reasonOtherText) : '—',
          })),
        },
      };
    }

    case 'diet-reminders': {
      const rems = await prisma.dietReminder.findMany({
        include: { ward: true },
        orderBy: { sentAt: 'desc' },
        take: 100,
      });
      return {
        containsPatientNames: false,
        report: {
          reportKey,
          title: 'Diet Reminders Log',
          formNo: 'BR-11',
          hospitalName,
          periodLabel: formatColomboDateDisplay(dateStr),
          columns: [
            { key: 'date', header: 'Diet Date' },
            { key: 'window', header: 'Window' },
            { key: 'ward', header: 'Ward' },
            { key: 'sentAt', header: 'Sent At' },
            { key: 'beds', header: 'Beds Listed' },
            { key: 'status', header: 'Email Status' },
          ],
          rows: rems.map((r) => {
            const beds = Array.isArray(r.beds) ? (r.beds as Array<{ bedLabel: string; bhtNo: string; outcome: string }>) : [];
            return {
              date: formatColomboDateDisplay(r.dietDate),
              window: r.window,
              ward: r.ward.name,
              sentAt: formatColomboDateTime(r.sentAt),
              beds: beds.map((b) => `Bed ${b.bedLabel} (${b.bhtNo}: ${b.outcome})`).join('; '),
              status: r.emailStatus,
            };
          }),
        },
      };
    }

    case 'special-situations': {
      const sits = await prisma.specialSituation.findMany({
        include: {
          declaredBy: true,
          arrangement: { include: { vendorSupplier: true } },
          orders: { include: { readyMadeLines: true, readyMadeExtras: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
      return {
        containsPatientNames: false,
        report: {
          reportKey,
          title: 'Special Situations and Ready-Made Orders',
          formNo: 'BR-13',
          hospitalName,
          periodLabel: monthStr,
          columns: [
            { key: 'reason', header: 'Reason' },
            { key: 'period', header: 'Period' },
            { key: 'vendor', header: 'Standby Vendor' },
            { key: 'declaredBy', header: 'Declared By' },
            { key: 'packets', header: 'Total Packets', align: 'right' },
            { key: 'cost', header: 'Est. Cost', align: 'right' },
            { key: 'status', header: 'Status' },
          ],
          rows: sits.map((s) => {
            const packets = s.orders.reduce((sum, o) => sum + o.readyMadeLines.reduce((a, l) => a + l.qty, 0), 0);
            const cost = s.orders.reduce(
              (sum, o) =>
                sum +
                o.readyMadeLines.reduce((a, l) => a + l.qty * Number(l.unitPrice), 0) +
                o.readyMadeExtras.reduce((a, e) => a + e.qty * Number(e.unitPrice), 0),
              0,
            );
            return {
              reason: formatChoiceWithOther(s.reason, s.reasonText),
              period: `${formatColomboDateDisplay(s.startsAt)} – ${formatColomboDateDisplay(s.endsAt)}`,
              vendor: s.arrangement.vendorSupplier.name,
              declaredBy: s.declaredBy.fullName,
              packets,
              cost: formatRs(cost),
              status: s.endedAt ? 'Ended' : 'Active',
            };
          }),
        },
      };
    }

    case 'donation-register': {
      const donations = await prisma.donation.findMany({
        include: { ward: true, recordedBy: true, lines: { include: { foodItem: true, receivedBy: true } } },
        orderBy: { createdAt: 'desc' },
      });
      return {
        containsPatientNames: false,
        report: {
          reportKey,
          title: 'Donation Register',
          formNo: 'Circ. para 19',
          hospitalName,
          periodLabel: monthStr,
          columns: [
            { key: 'date', header: 'Date' },
            { key: 'donor', header: 'Donor' },
            { key: 'item', header: 'Item' },
            { key: 'recorded', header: 'Recorded Qty', align: 'right' },
            { key: 'received', header: 'Kitchen Confirmed', align: 'right' },
            { key: 'ward', header: 'Ward' },
            { key: 'status', header: 'Status' },
          ],
          rows: donations.flatMap((d) =>
            d.lines.map((l) => ({
              date: formatColomboDateDisplay(d.date),
              donor: d.donor,
              item: l.foodItem ? l.foodItem.name : `Other: ${l.otherItemText ?? ''}`,
              recorded: `${Number(l.qty)} ${l.unit}`,
              received: l.receivedQty !== null ? `${Number(l.receivedQty)} ${l.unit}` : 'Waiting for kitchen',
              ward: d.ward?.name ?? 'All wards',
              status: l.appliedOrderId ? 'Applied to order' : d.status,
            })),
          ),
        },
      };
    }

    case 'supplier-statement': {
      const lines = await prisma.orderLine.findMany({
        where: { order: { dietDate: { startsWith: monthStr }, status: { not: OrderStatus.CANCELLED } } },
        include: { supplier: true, foodItem: true, receiptLines: true },
      });
      const bySup = new Map<string, { supplier: string; orderedVal: number; receivedVal: number; shortCount: number }>();
      for (const l of lines) {
        const cur = bySup.get(l.supplierId) ?? { supplier: l.supplier.name, orderedVal: 0, receivedVal: 0, shortCount: 0 };
        cur.orderedVal += Number(l.orderQty) * Number(l.unitPrice);
        for (const rl of l.receiptLines) {
          cur.receivedVal += Number(rl.receivedQty) * Number(l.unitPrice);
          if (rl.status !== 'FULL') cur.shortCount++;
        }
        bySup.set(l.supplierId, cur);
      }
      return {
        containsPatientNames: false,
        report: {
          reportKey,
          title: 'Supplier Monthly Statement (Voucher Settlement)',
          formNo: 'Circ. para 18',
          hospitalName,
          periodLabel: monthStr,
          columns: [
            { key: 'supplier', header: 'Supplier' },
            { key: 'ordered', header: 'Total Ordered', align: 'right' },
            { key: 'received', header: 'Total Received', align: 'right' },
            { key: 'shortages', header: 'Short/Rejected Lines', align: 'right' },
          ],
          rows: [...bySup.values()].map((s) => ({
            supplier: s.supplier,
            ordered: formatRs(s.orderedVal),
            received: formatRs(s.receivedVal),
            shortages: s.shortCount,
          })),
        },
      };
    }

    default: {
      // ward-summary
      const wards = await prisma.ward.findMany({
        where: { active: true },
        include: {
          patients: {
            where: { dischargedAt: null },
            include: { dietEntries: { where: { validTo: null }, take: 1 } },
          },
        },
        orderBy: { code: 'asc' },
      });
      return {
        containsPatientNames: false,
        report: {
          reportKey: 'ward-summary',
          title: 'Ward Diet Summary',
          formNo: 'Circ. para 8.1.4',
          hospitalName,
          periodLabel: formatColomboDateDisplay(dateStr),
          columns: [
            { key: 'ward', header: 'Ward' },
            { key: 'total', header: 'Present Patients', align: 'right' },
            { key: 'withDiet', header: 'With Diet', align: 'right' },
            { key: 'nd', header: 'ND (Home)', align: 'right' },
            { key: 'missing', header: 'No Diet', align: 'right' },
          ],
          rows: wards.map((w) => {
            const total = w.patients.length;
            const nd = w.patients.filter((p) => p.dietEntries[0]?.allFromHome).length;
            const missing = w.patients.filter((p) => p.dietEntries.length === 0).length;
            return { ward: w.name, total, withDiet: total - nd - missing, nd, missing };
          }),
        },
      };
    }
  }
}
