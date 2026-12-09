import { NextRequest, NextResponse } from 'next/server';
import Decimal from 'decimal.js';
import { OrderStatus, VendorComplaintStatus, VendorReviewType } from '@prisma/client';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { handleApiError } from '@/server/http';
import { todayColomboDate } from '@/lib/time';
import { sortWardsNaturally } from '@/lib/ward-sort';
import { COMMITTED_ORDER_STATUSES } from '@/server/services/item-availability.service';

function isValidDate(v: string | null): v is string {
  return Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));
}
function isValidMonth(v: string | null): v is string {
  return Boolean(v && /^\d{4}-\d{2}$/.test(v));
}
function isValidYear(v: string | null): v is string {
  return Boolean(v && /^\d{4}$/.test(v));
}

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'director:view');

    const { searchParams } = new URL(req.url);
    const today = todayColomboDate();
    const date = isValidDate(searchParams.get('date')) ? searchParams.get('date')! : today;
    const month = isValidMonth(searchParams.get('month'))
      ? searchParams.get('month')!
      : date.slice(0, 7);
    const year = isValidYear(searchParams.get('year'))
      ? searchParams.get('year')!
      : month.slice(0, 4);
    const supplierFilter = searchParams.get('supplierId')?.trim() || '';
    const wardFilter = searchParams.get('wardId')?.trim() || '';

    const yearStart = `${year}-01-01`;
    const yearEnd = `${year}-12-31`;

    const [
      allWardsRaw,
      dietTypes,
      snapshotForDay,
      livePatients,
      yearOrders,
      suppliers,
      agreements,
      yearBills,
      yearReviews,
      yearShortages,
    ] = await Promise.all([
      prisma.ward.findMany({
        where: { active: true },
        select: { id: true, code: true, name: true },
      }),
      prisma.dietType.findMany({
        where: { audience: 'PATIENT' },
        select: { code: true, name: true },
        orderBy: { code: 'asc' },
      }),
      prisma.snapshot.findFirst({
        where: { dietDate: date },
        include: {
          lines: {
            select: {
              wardId: true,
              dietTypeCode: true,
              dietCode: true,
              portion: true,
              ward: { select: { code: true, name: true } },
            },
          },
        },
        orderBy: { frozenAt: 'desc' },
      }),
      prisma.patient.findMany({
        where: { dischargedAt: null },
        select: {
          wardId: true,
          ward: { select: { code: true, name: true } },
          dietEntries: {
            where: { validTo: null },
            select: { dietTypeCode: true, portion: true, allFromHome: true },
            take: 1,
          },
        },
      }),
      prisma.order.findMany({
        where: {
          dietDate: { gte: yearStart, lte: yearEnd },
          status: { notIn: [OrderStatus.CANCELLED] },
        },
        select: {
          id: true,
          docNo: true,
          dietDate: true,
          type: true,
          status: true,
          approvedAt: true,
          approvedBy: { select: { fullName: true } },
          lines: {
            select: {
              supplierId: true,
              orderQty: true,
              unitPrice: true,
              supplier: { select: { id: true, name: true } },
            },
          },
          readyMadeLines: {
            select: {
              qty: true,
              unitPrice: true,
            },
          },
        },
        orderBy: [{ dietDate: 'desc' }, { createdAt: 'desc' }],
      }),
      prisma.supplier.findMany({
        where: { active: true },
        select: { id: true, code: true, name: true, orderChannel: true, phone: true, email: true },
        orderBy: { name: 'asc' },
      }),
      prisma.supplierAgreement.findMany({
        where: { startDate: { lte: yearEnd }, endDate: { gte: yearStart } },
        select: {
          id: true,
          supplierId: true,
          reference: true,
          type: true,
          startDate: true,
          endDate: true,
          agreedAmount: true,
        },
        orderBy: { startDate: 'desc' },
      }),
      prisma.supplierBill.findMany({
        where: { billMonth: { startsWith: `${year}-` } },
        select: {
          id: true,
          billMonth: true,
          billAmount: true,
          paidDate: true,
          agreement: { select: { supplierId: true } },
        },
      }),
      prisma.vendorReview.findMany({
        where: {
          createdAt: {
            gte: new Date(`${yearStart}T00:00:00Z`),
            lte: new Date(`${yearEnd}T23:59:59Z`),
          },
        },
        select: {
          id: true,
          supplierId: true,
          type: true,
          rating: true,
          status: true,
          createdAt: true,
        },
      }),
      prisma.shortageEntry.findMany({
        where: {
          receiptLine: {
            receipt: {
              order: {
                dietDate: { gte: yearStart, lte: yearEnd },
                status: { in: COMMITTED_ORDER_STATUSES },
              },
            },
          },
        },
        select: {
          shortQty: true,
          receiptLine: {
            select: {
              orderLine: { select: { supplierId: true, unitPrice: true } },
              receipt: { select: { order: { select: { dietDate: true } } } },
            },
          },
        },
      }),
    ]);

    const allWards = sortWardsNaturally(allWardsRaw);
    const dietNameMap = new Map(dietTypes.map((d) => [d.code, d.name]));

    // 1. Per-day diet breakdown (initialize all 47 active wards so complete hospital ward list is always visible)
    const dietCountsMap = new Map<string, { code: string; name: string; count: number }>();
    const wardDietCounts = new Map<
      string,
      { wardId: string; wardCode: string; wardName: string; total: number; hospitalDiets: number; homeFood: number; noDiet: number }
    >();
    for (const w of allWards) {
      if (wardFilter && w.id !== wardFilter) continue;
      wardDietCounts.set(w.code, {
        wardId: w.id,
        wardCode: w.code,
        wardName: w.name,
        total: 0,
        hospitalDiets: 0,
        homeFood: 0,
        noDiet: 0,
      });
    }
    let totalPatients = 0;
    let hospitalDiets = 0;
    let homeFood = 0;
    let noDiet = 0;
    const dietSource: 'SNAPSHOT' | 'LIVE' | 'NONE' = snapshotForDay
      ? 'SNAPSHOT'
      : date === today
        ? 'LIVE'
        : 'NONE';

    const tallyDiet = (
      wardId: string,
      wardCode: string,
      wardName: string,
      dietTypeCode: string | null,
      allFromHome: boolean,
    ) => {
      if (wardFilter && wardId !== wardFilter) return;
      totalPatients++;
      const wRow = wardDietCounts.get(wardCode) ?? {
        wardId,
        wardCode,
        wardName,
        total: 0,
        hospitalDiets: 0,
        homeFood: 0,
        noDiet: 0,
      };
      wRow.total++;
      if (!dietTypeCode) {
        noDiet++;
        wRow.noDiet++;
      } else if (allFromHome) {
        homeFood++;
        wRow.homeFood++;
      } else {
        hospitalDiets++;
        wRow.hospitalDiets++;
        const cur = dietCountsMap.get(dietTypeCode) ?? {
          code: dietTypeCode,
          name: dietNameMap.get(dietTypeCode) || dietTypeCode,
          count: 0,
        };
        cur.count++;
        dietCountsMap.set(dietTypeCode, cur);
      }
      wardDietCounts.set(wardCode, wRow);
    };

    if (snapshotForDay) {
      for (const l of snapshotForDay.lines) {
        tallyDiet(l.wardId, l.ward.code, l.ward.name, l.dietTypeCode, l.dietCode === 'ND');
      }
    } else if (date === today) {
      for (const p of livePatients) {
        const d = p.dietEntries[0] ?? null;
        tallyDiet(p.wardId, p.ward.code, p.ward.name, d?.dietTypeCode ?? null, d?.allFromHome ?? false);
      }
    }

    // Helper to compute order Rs. total (respecting optional supplierFilter)
    const orderStats = (o: (typeof yearOrders)[number]) => {
      let total = new Decimal(0);
      const supNames = new Set<string>();
      const matchingLines = supplierFilter
        ? o.lines.filter((l) => l.supplierId === supplierFilter)
        : o.lines;
      for (const l of matchingLines) {
        total = total.plus(new Decimal(l.orderQty.toString()).mul(new Decimal(l.unitPrice.toString())));
        supNames.add(l.supplier.name);
      }
      if (!supplierFilter && o.readyMadeLines.length > 0) {
        for (const rml of o.readyMadeLines) {
          total = total.plus(new Decimal(rml.qty).mul(new Decimal(rml.unitPrice.toString())));
        }
      }
      return {
        totalRs: total.toDecimalPlaces(2).toNumber(),
        lineCount: matchingLines.length + (!supplierFilter ? o.readyMadeLines.length : 0),
        supplierNames: [...supNames],
      };
    };

    const filteredOrders = supplierFilter
      ? yearOrders.filter((o) => o.lines.some((l) => l.supplierId === supplierFilter))
      : yearOrders;

    // Orders on selected date (showing who approved each order — name only)
    const dayOrders = filteredOrders
      .filter((o) => o.dietDate === date)
      .map((o) => {
        const st = orderStats(o);
        return {
          id: o.id,
          docNo: o.docNo,
          dietDate: o.dietDate,
          type: o.type,
          status: o.status,
          lineCount: st.lineCount,
          totalRs: st.totalRs,
          approvedByName: o.approvedBy?.fullName ?? null,
          suppliers: st.supplierNames,
        };
      });

    // Per-day roll-up across the selected month (with who approved orders each day)
    const dailyRollupMap = new Map<
      string,
      { dietDate: string; ordersCount: number; totalRs: Decimal; approvers: Set<string>; orderDocs: string[] }
    >();
    for (const o of filteredOrders) {
      if (!o.dietDate.startsWith(month)) continue;
      const st = orderStats(o);
      const cur = dailyRollupMap.get(o.dietDate) ?? {
        dietDate: o.dietDate,
        ordersCount: 0,
        totalRs: new Decimal(0),
        approvers: new Set<string>(),
        orderDocs: [],
      };
      cur.ordersCount++;
      cur.totalRs = cur.totalRs.plus(st.totalRs);
      if (o.approvedBy?.fullName) cur.approvers.add(o.approvedBy.fullName);
      cur.orderDocs.push(o.docNo);
      dailyRollupMap.set(o.dietDate, cur);
    }
    const monthDailySummary = [...dailyRollupMap.values()]
      .sort((a, b) => b.dietDate.localeCompare(a.dietDate))
      .map((r) => ({
        dietDate: r.dietDate,
        ordersCount: r.ordersCount,
        orderDocs: r.orderDocs,
        totalRs: r.totalRs.toDecimalPlaces(2).toNumber(),
        approvedByNames: [...r.approvers],
      }));

    // 2. Vendor & Monthly / Yearly aggregation
    const committedOrders = yearOrders.filter((o) => COMMITTED_ORDER_STATUSES.includes(o.status));

    const buildVendorSummary = (scope: 'MONTH' | 'YEAR') => {
      const mOrders =
        scope === 'MONTH'
          ? committedOrders.filter((o) => o.dietDate.startsWith(month))
          : committedOrders;
      const mBills =
        scope === 'MONTH' ? yearBills.filter((b) => b.billMonth === month) : yearBills;
      const mReviews =
        scope === 'MONTH'
          ? yearReviews.filter((r) => r.createdAt.toISOString().slice(0, 7) === month)
          : yearReviews;
      const mShortages =
        scope === 'MONTH'
          ? yearShortages.filter((s) => s.receiptLine.receipt.order.dietDate.startsWith(month))
          : yearShortages;

      const supSpend = new Map<string, { orders: Set<string>; spent: Decimal }>();
      for (const o of mOrders) {
        for (const l of o.lines) {
          const cur = supSpend.get(l.supplierId) ?? { orders: new Set<string>(), spent: new Decimal(0) };
          cur.orders.add(o.id);
          cur.spent = cur.spent.plus(new Decimal(l.orderQty.toString()).mul(new Decimal(l.unitPrice.toString())));
          supSpend.set(l.supplierId, cur);
        }
      }

      const supShortage = new Map<string, Decimal>();
      for (const s of mShortages) {
        const ol = s.receiptLine.orderLine;
        if (!ol) continue;
        const val = new Decimal(s.shortQty.toString()).mul(new Decimal(ol.unitPrice.toString()));
        supShortage.set(ol.supplierId, (supShortage.get(ol.supplierId) ?? new Decimal(0)).plus(val));
      }

      const supList = supplierFilter
        ? suppliers.filter((s) => s.id === supplierFilter)
        : suppliers;

      return supList.map((s) => {
        const sp = supSpend.get(s.id);
        const orderedRs = sp ? sp.spent.toDecimalPlaces(2).toNumber() : 0;
        const ordersCount = sp ? sp.orders.size : 0;
        const shortageRs = (supShortage.get(s.id) ?? new Decimal(0)).toDecimalPlaces(2).toNumber();
        const sBills = mBills.filter((b) => b.agreement.supplierId === s.id);
        const billedRs = sBills
          .reduce((acc, b) => acc.plus(new Decimal(b.billAmount.toString())), new Decimal(0))
          .toDecimalPlaces(2)
          .toNumber();
        const unpaidBillsCount = sBills.filter((b) => !b.paidDate).length;

        const sReviews = mReviews.filter((r) => r.supplierId === s.id);
        const ratings = sReviews
          .filter((r) => r.type === VendorReviewType.REVIEW && r.rating !== null)
          .map((r) => r.rating!);
        const avgRating =
          ratings.length > 0
            ? Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1))
            : null;
        const openComplaints = sReviews.filter(
          (r) => r.type === VendorReviewType.COMPLAINT && r.status === VendorComplaintStatus.OPEN,
        ).length;
        const resolvedComplaints = sReviews.filter(
          (r) =>
            r.type === VendorReviewType.COMPLAINT && r.status === VendorComplaintStatus.RESOLVED,
        ).length;

        const ag = agreements.find((a) => a.supplierId === s.id) ?? null;
        const agreedAmountRs = ag?.agreedAmount ? Number(ag.agreedAmount) : null;
        const utilizationPct =
          agreedAmountRs && agreedAmountRs > 0
            ? Number(((orderedRs / agreedAmountRs) * 100).toFixed(1))
            : null;

        return {
          supplierId: s.id,
          code: s.code,
          supplierName: s.name,
          orderChannel: s.orderChannel,
          phone: s.phone,
          email: s.email,
          agreementRef: ag?.reference ?? null,
          agreementStart: ag?.startDate ?? null,
          agreementEnd: ag?.endDate ?? null,
          agreedAmountRs,
          ordersCount,
          orderedRs,
          shortageRs,
          netPayableRs: Number(Math.max(0, orderedRs - shortageRs).toFixed(2)),
          billsCount: sBills.length,
          billedRs,
          unpaidBillsCount,
          avgRating,
          reviewsCount: ratings.length,
          openComplaints,
          resolvedComplaints,
          utilizationPct,
        };
      });
    };

    const vendorsMonthly = buildVendorSummary('MONTH');
    const vendorsYearly = buildVendorSummary('YEAR');

    // 3. 12-month breakdown for the selected year
    const monthsBreakdown = Array.from({ length: 12 }, (_, idx) => {
      const mKey = `${year}-${String(idx + 1).padStart(2, '0')}`;
      const mCommitted = (supplierFilter
        ? committedOrders.filter((o) => o.lines.some((l) => l.supplierId === supplierFilter))
        : committedOrders
      ).filter((o) => o.dietDate.startsWith(mKey));

      let ordered = new Decimal(0);
      const approvers = new Set<string>();
      for (const o of mCommitted) {
        ordered = ordered.plus(orderStats(o).totalRs);
        if (o.approvedBy?.fullName) approvers.add(o.approvedBy.fullName);
      }

      let shortage = new Decimal(0);
      for (const s of yearShortages) {
        if (!s.receiptLine.receipt.order.dietDate.startsWith(mKey)) continue;
        const ol = s.receiptLine.orderLine;
        if (!ol) continue;
        if (supplierFilter && ol.supplierId !== supplierFilter) continue;
        shortage = shortage.plus(new Decimal(s.shortQty.toString()).mul(new Decimal(ol.unitPrice.toString())));
      }

      return {
        month: mKey,
        ordersCount: mCommitted.length,
        orderedRs: ordered.toDecimalPlaces(2).toNumber(),
        shortageRs: shortage.toDecimalPlaces(2).toNumber(),
        approvedByNames: [...approvers],
      };
    });

    const monthlyTotals = {
      ordersCount: vendorsMonthly.reduce((acc, v) => acc + v.ordersCount, 0),
      uniqueOrdersCount: committedOrders.filter((o) => o.dietDate.startsWith(month)).length,
      orderedRs: Number(vendorsMonthly.reduce((acc, v) => acc + v.orderedRs, 0).toFixed(2)),
      shortageRs: Number(vendorsMonthly.reduce((acc, v) => acc + v.shortageRs, 0).toFixed(2)),
      billedRs: Number(vendorsMonthly.reduce((acc, v) => acc + v.billedRs, 0).toFixed(2)),
      unpaidBillsCount: vendorsMonthly.reduce((acc, v) => acc + v.unpaidBillsCount, 0),
      openComplaints: vendorsMonthly.reduce((acc, v) => acc + v.openComplaints, 0),
      resolvedComplaints: vendorsMonthly.reduce((acc, v) => acc + v.resolvedComplaints, 0),
    };

    const yearlyTotals = {
      uniqueOrdersCount: committedOrders.length,
      orderedRs: Number(vendorsYearly.reduce((acc, v) => acc + v.orderedRs, 0).toFixed(2)),
      shortageRs: Number(vendorsYearly.reduce((acc, v) => acc + v.shortageRs, 0).toFixed(2)),
      agreedTotalRs: Number(
        vendorsYearly.reduce((acc, v) => acc + (v.agreedAmountRs ?? 0), 0).toFixed(2),
      ),
      openComplaints: vendorsYearly.reduce((acc, v) => acc + v.openComplaints, 0),
      resolvedComplaints: vendorsYearly.reduce((acc, v) => acc + v.resolvedComplaints, 0),
    };

    return NextResponse.json({
      date,
      month,
      year,
      wards: allWards,
      suppliers: suppliers.map((s) => ({ id: s.id, name: s.name })),
      daily: {
        source: dietSource,
        totalPatients,
        hospitalDiets,
        homeFood,
        noDiet,
        dietsByType: [...dietCountsMap.values()].sort((a, b) => b.count - a.count),
        wardBreakdown: [...wardDietCounts.values()].sort(
          (a, b) => (parseInt(a.wardCode.replace(/\D+/g, ''), 10) || 0) - (parseInt(b.wardCode.replace(/\D+/g, ''), 10) || 0),
        ),
        orders: dayOrders,
        monthDailySummary,
      },
      monthly: {
        totals: monthlyTotals,
        vendors: vendorsMonthly,
      },
      yearly: {
        totals: yearlyTotals,
        monthsBreakdown,
        vendors: vendorsYearly,
      },
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/director');
  }
}
