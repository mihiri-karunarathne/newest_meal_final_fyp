import { NextRequest, NextResponse } from 'next/server';
import { DispatchStatus, OrderStatus, OrderType, OrderWindow } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { formatColomboDateDisplay, todayColomboDate } from '@/lib/time';
import { formatDesignation } from '@/lib/role-labels';
import { COMMITTED_ORDER_STATUSES, getFoodItemAvailabilities } from '@/server/services/item-availability.service';
import { buildReportPdf, buildReportXlsx, TabularReport } from '@/server/documents/builder';

const ORDER_TYPE_LABELS: Record<OrderType, string> = {
  NORMAL: 'Normal provisions (Health 730 A)',
  URGENT_READY_MADE: 'Ready-made (urgent)',
  EMERGENCY: 'Emergency top-up',
  EMPLOYEE: 'Employee meals',
};

const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  APPROVED: 'Approved',
  SENT: 'Sent',
  PARTLY_SENT: 'Partly sent',
  RECEIVING: 'Receiving',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
  VENDOR_DECLINED: 'Vendor declined',
};

const RETURN_CATEGORY_LABELS: Record<string, string> = {
  QUANTITIES_WRONG: 'Quantities look wrong',
  OVER_LIMIT_NO_REASON: 'Over limit without good reason',
  WARD_NOT_REVIEWED: 'Ward not reviewed',
  WRONG_SUPPLIER: 'Wrong supplier',
  OTHER: 'Other',
};

function addDaysYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function formatHistoryRs(n: number): string {
  return `Rs. ${n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatColomboDdMmYyyyHhMm(d: Date | null): string {
  if (!d) return '—';
  const parts = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Colombo',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
}

async function handleApprovedHistoryGet(req: NextRequest, user: Awaited<ReturnType<typeof requireSessionUser>>) {
  const { searchParams } = new URL(req.url);
  const today = todayColomboDate();
  const defaultFrom = addDaysYmd(today, -29);
  const defaultTo = today;

  const showAll = searchParams.get('showAll') === 'true';
  const fromParam = searchParams.get('from');
  const toParam = searchParams.get('to');
  const fromDate = fromParam && /^\d{4}-\d{2}-\d{2}$/.test(fromParam) ? fromParam : defaultFrom;
  const toDate = toParam && /^\d{4}-\d{2}-\d{2}$/.test(toParam) ? toParam : defaultTo;

  const typeParam = searchParams.get('type');
  const typeFilter =
    typeParam && Object.values(OrderType).includes(typeParam as OrderType)
      ? (typeParam as OrderType)
      : undefined;

  const approvedByParam = searchParams.get('approvedBy')?.trim() || undefined;
  const exportFmt = searchParams.get('export')?.toLowerCase();
  const isExport = exportFmt === 'pdf' || exportFmt === 'xlsx';

  const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get('pageSize') || '20', 10) || 20));

  const baseWhere = {
    status: { in: COMMITTED_ORDER_STATUSES },
    ...(typeFilter ? { type: typeFilter } : {}),
    ...(approvedByParam ? { approvedByUserId: approvedByParam } : {}),
  };

  const where = {
    ...baseWhere,
    ...(showAll ? {} : { dietDate: { gte: fromDate, lte: toDate } }),
  };

  const [rows, total, totalAllTime, approverRows, hospital] = await Promise.all([
    prisma.order.findMany({
      where,
      select: {
        id: true,
        docNo: true,
        type: true,
        dietDate: true,
        window: true,
        status: true,
        submittedAt: true,
        approvedAt: true,
        returnCategory: true,
        returnOtherText: true,
        returnReason: true,
        submittedBy: {
          select: { id: true, fullName: true, designation: true, roles: { select: { role: true } } },
        },
        approvedBy: {
          select: { id: true, fullName: true, designation: true, roles: { select: { role: true } } },
        },
        lines: { select: { orderQty: true, unitPrice: true } },
        readyMadeLines: { select: { qty: true, unitPrice: true } },
        readyMadeExtras: { select: { qty: true, unitPrice: true } },
        dispatches: {
          select: {
            id: true,
            supplierId: true,
            channel: true,
            status: true,
            lastError: true,
            sentAt: true,
            supplier: { select: { name: true } },
          },
        },
      },
      orderBy: [{ approvedAt: 'desc' }, { createdAt: 'desc' }],
      skip: isExport ? 0 : (page - 1) * pageSize,
      take: isExport ? 500 : pageSize,
    }),
    prisma.order.count({ where }),
    prisma.order.count({ where: baseWhere }),
    prisma.order.findMany({
      where: { status: { in: COMMITTED_ORDER_STATUSES }, approvedByUserId: { not: null } },
      distinct: ['approvedByUserId'],
      select: {
        approvedBy: {
          select: { id: true, fullName: true, designation: true, roles: { select: { role: true } } },
        },
      },
    }),
    isExport ? prisma.hospital.findFirst({ select: { name: true } }) : Promise.resolve(null),
  ]);

  const orderIds = rows.map((r) => r.id);
  const returnAudits =
    orderIds.length > 0
      ? await prisma.auditLog.findMany({
          where: {
            entity: 'Order',
            entityId: { in: orderIds },
            action: 'ORDER_RETURNED',
          },
          orderBy: { at: 'desc' },
          select: { entityId: true, after: true, at: true },
        })
      : [];

  const returnsByOrder = new Map<string, string[]>();
  for (const a of returnAudits) {
    const after = (a.after && typeof a.after === 'object' ? a.after : {}) as Record<string, unknown>;
    const details = typeof after.details === 'string' && after.details.trim() ? after.details.trim() : '';
    const cat = typeof after.category === 'string' ? RETURN_CATEGORY_LABELS[after.category] || after.category : '';
    const other = typeof after.otherText === 'string' && after.otherText.trim() ? after.otherText.trim() : '';
    const reasonText = [cat && other ? `${cat}: ${other}` : cat, details].filter(Boolean).join(' — ') || 'Returned to clerk';
    const list = returnsByOrder.get(a.entityId) ?? [];
    list.push(reasonText);
    returnsByOrder.set(a.entityId, list);
  }

  const orders = rows.map((o) => {
    const isRM = o.type === OrderType.URGENT_READY_MADE;
    const totalRs = Number(
      (isRM
        ? o.readyMadeLines.reduce((s, l) => s + l.qty * Number(l.unitPrice), 0) +
          o.readyMadeExtras.reduce((s, e) => s + e.qty * Number(e.unitPrice), 0)
        : o.lines.reduce((s, l) => s + Number(l.orderQty) * Number(l.unitPrice), 0)
      ).toFixed(2),
    );

    const sentCount = o.dispatches.filter((d) => d.status === DispatchStatus.SENT || d.status === DispatchStatus.PHONED).length;
    const failedCount = o.dispatches.filter((d) => d.status === DispatchStatus.FAILED).length;
    const queuedCount = o.dispatches.filter((d) => d.status === DispatchStatus.QUEUED).length;

    const auditReasons = returnsByOrder.get(o.id) ?? [];
    const fallbackReason = o.returnReason?.trim()
      ? [
          o.returnCategory ? RETURN_CATEGORY_LABELS[o.returnCategory] || o.returnCategory : '',
          o.returnOtherText?.trim() || '',
          o.returnReason.trim(),
        ]
          .filter(Boolean)
          .join(' — ')
      : null;
    const returnReasons = auditReasons.length > 0 ? auditReasons : fallbackReason ? [fallbackReason] : [];

    return {
      id: o.id,
      docNo: o.docNo,
      type: o.type,
      typeLabel: ORDER_TYPE_LABELS[o.type] ?? o.type,
      dietDate: o.dietDate,
      window: o.window,
      status: o.status,
      statusLabel: ORDER_STATUS_LABELS[o.status] ?? o.status,
      submittedAt: o.submittedAt?.toISOString() ?? null,
      submittedBy: o.submittedBy
        ? {
            id: o.submittedBy.id,
            fullName: o.submittedBy.fullName,
            designation: formatDesignation(
              o.submittedBy.designation,
              o.submittedBy.roles.map((r) => r.role),
            ),
          }
        : null,
      approvedAt: o.approvedAt?.toISOString() ?? null,
      approvedBy: o.approvedBy
        ? {
            id: o.approvedBy.id,
            fullName: o.approvedBy.fullName,
            designation: formatDesignation(
              o.approvedBy.designation,
              o.approvedBy.roles.map((r) => r.role),
            ),
          }
        : null,
      totalRs,
      emailSummary: {
        totalDispatches: o.dispatches.length,
        sentCount,
        failedCount,
        queuedCount,
      },
      dispatches: o.dispatches,
      returnCount: returnReasons.length,
      returnReasons,
    };
  });

  if (isExport) {
    const report: TabularReport = {
      reportKey: 'approved-orders-history',
      title: 'Approved Orders History',
      formNo: 'MOH Circular 01-21/2015',
      hospitalName: hospital?.name || 'Base Hospital',
      periodLabel: `${showAll ? 'All dates' : `${formatColomboDateDisplay(fromDate)} to ${formatColomboDateDisplay(toDate)}`}${typeFilter ? ` · ${ORDER_TYPE_LABELS[typeFilter]}` : ''}`,
      columns: [
        { key: 'docNo', header: 'Order no.' },
        { key: 'typeLabel', header: 'Type' },
        { key: 'dietDate', header: 'Diet date' },
        { key: 'submitted', header: 'Submitted by, at' },
        { key: 'approved', header: 'Approved by, at' },
        { key: 'total', header: 'Total (Rs)', align: 'right' },
        { key: 'emailed', header: 'Suppliers / vendor emailed' },
        { key: 'returned', header: 'Returned before approval' },
        { key: 'status', header: 'Status now' },
      ],
      rows: orders.map((o) => ({
        docNo: o.docNo,
        typeLabel: o.typeLabel,
        dietDate: formatColomboDateDisplay(o.dietDate),
        submitted: o.submittedBy
          ? `${o.submittedBy.fullName} (${o.submittedBy.designation}), ${formatColomboDdMmYyyyHhMm(o.submittedAt ? new Date(o.submittedAt) : null)}`
          : '—',
        approved: o.approvedBy
          ? `${o.approvedBy.fullName} (${o.approvedBy.designation}), ${formatColomboDdMmYyyyHhMm(o.approvedAt ? new Date(o.approvedAt) : null)}`
          : '—',
        total: formatHistoryRs(o.totalRs),
        emailed:
          o.emailSummary.failedCount > 0
            ? `Email not sent (${o.emailSummary.failedCount} failed)`
            : o.emailSummary.sentCount > 0
              ? `Sent (${o.emailSummary.sentCount})`
              : '—',
        returned: o.returnCount > 0 ? `Yes (${o.returnCount}): ${o.returnReasons[0]}` : '—',
        status: o.statusLabel,
      })),
    };

    await writeAudit({
      userId: user.id,
      action: 'REPORT_EXPORTED',
      entity: 'Report',
      entityId: 'approved-orders-history',
      after: { format: exportFmt, from: fromDate, to: toDate, type: typeFilter ?? 'ALL', rowCount: orders.length },
    });

    const slug = `${fromDate}_to_${toDate}`;
    if (exportFmt === 'xlsx') {
      const buf = await buildReportXlsx(report, user.fullName);
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="approved_orders_${slug}.xlsx"`,
        },
      });
    }
    const pdf = await buildReportPdf(report, user.fullName);
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="approved_orders_${slug}.pdf"`,
      },
    });
  }

  const approvers = approverRows
    .map((r) => r.approvedBy)
    .filter((u): u is NonNullable<typeof u> => Boolean(u))
    .map((u) => ({
      id: u.id,
      fullName: u.fullName,
      designation: formatDesignation(
        u.designation,
        u.roles.map((r) => r.role),
      ),
    }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));

  return NextResponse.json({
    orders,
    total,
    totalAllTime,
    showAll,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    defaultFrom,
    defaultTo,
    filters: { from: showAll ? '' : fromDate, to: showAll ? '' : toDate, type: typeFilter ?? '', approvedBy: approvedByParam ?? '' },
    approvers,
  });
}

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'order:view');

    const { searchParams } = new URL(req.url);
    if (searchParams.get('view') === 'history') {
      return await handleApprovedHistoryGet(req, user);
    }
    const statusRaw = searchParams.get('status');
    const statusList = statusRaw
      ? (statusRaw.split(',').map((s) => s.trim()).filter(Boolean) as OrderStatus[])
      : [];
    const dateParam = searchParams.get('date') || undefined;
    const includeAvailability = searchParams.get('includeAvailability') !== 'false';

    const orders = await prisma.order.findMany({
      where: {
        ...(statusList.length === 1
          ? { status: statusList[0] }
          : statusList.length > 1
            ? { status: { in: statusList } }
            : {}),
        ...(dateParam ? { dietDate: dateParam } : {}),
      },
      include: {
        submittedBy: { select: { id: true, fullName: true, designation: true } },
        approvedBy: { select: { id: true, fullName: true, designation: true } },
        lines: { include: { foodItem: true, supplier: true, receiptLines: true } },
        dispatches: { include: { supplier: true } },
        readyMadeLines: { include: { packetType: true, ward: true } },
        readyMadeExtras: { include: { standbyExtraItem: true } },
        unmappedPatients: { include: { snapshotLine: { include: { ward: true } } } },
        specialSituation: { include: { arrangement: { include: { vendorSupplier: true } } } },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 30,
    });

    // Sort urgent / emergency orders first in approval queue (BR-6.7, BR-13.8)
    const sorted = orders.sort((a, b) => {
      const aUrg = a.type === OrderType.URGENT_READY_MADE || a.type === OrderType.EMERGENCY ? 0 : 1;
      const bUrg = b.type === OrderType.URGENT_READY_MADE || b.type === OrderType.EMERGENCY ? 0 : 1;
      if (aUrg !== bUrg) return aUrg - bUrg;
      return b.createdAt.getTime() - a.createdAt.getTime();
    });

    const lineFoodIds = includeAvailability
      ? [...new Set(sorted.flatMap((o) => o.lines.map((l) => l.foodItemId)))]
      : [];
    const availMap =
      includeAvailability && lineFoodIds.length > 0
        ? await getFoodItemAvailabilities({
            month: (dateParam || todayColomboDate()).slice(0, 7),
            foodItemIds: lineFoodIds,
          })
        : new Map();

    const itemAvailability: Record<string, unknown> = {};
    for (const [k, v] of availMap.entries()) {
      itemAvailability[k] = {
        status: v.availability.status,
        blocked: v.availability.blocked,
        blockReason: v.availability.blockReason,
        noAgreementBlocked: v.noAgreementBlocked,
        activeAgreement: v.activeAgreement,
        monthlyRemainingRs: v.availability.monthlyRemainingRs,
        yearlyRemainingRs: v.availability.yearlyRemainingRs,
        monthlyBudgetRs: v.monthlyBudgetRs,
        yearlyBudgetRs: v.yearlyBudgetRs,
        minRemainingRs: v.minRemainingRs,
        suggestedSubstitutes: v.suggestedSubstitutes,
      };
    }

    return NextResponse.json({ orders: sorted, itemAvailability });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/orders');
  }
}

const emergencySchema = z.object({
  dietDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  deliveryAt: z.string().datetime().optional(),
  note: z.string().trim().max(200).optional(),
  items: z
    .array(
      z.object({
        foodItemId: z.string().min(1),
        qty: z.coerce.number().positive(),
      }),
    )
    .min(1, 'Add at least one item for the emergency top-up order'),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    assertCan(user, 'order:manage');

    const body = parseBody(emergencySchema, await req.json());
    const dietDate = body.dietDate || todayColomboDate();
    const deliveryAt = body.deliveryAt ? new Date(body.deliveryAt) : new Date(Date.now() + 2 * 3600 * 1000);

    const foodItems = await prisma.foodItem.findMany({
      where: { id: { in: body.items.map((i) => i.foodItemId) } },
    });
    const suppliers = await prisma.supplier.findMany({ where: { active: true }, include: { foodGroups: true } });
    const priceItems = await prisma.priceListItem.findMany({
      where: { foodItemId: { in: foodItems.map((f) => f.id) } },
    });

    const priceMap = new Map(priceItems.map((p) => [p.foodItemId, Number(p.price)]));
    const supByGroup = new Map<string, (typeof suppliers)[number]>();
    for (const s of suppliers) for (const g of s.foodGroups) if (!supByGroup.has(g.groupNo)) supByGroup.set(g.groupNo, s);
    const fallbackSup = suppliers[0]!;

    const count = (await prisma.order.count()) + 1;
    const docNo = `EMG/${dietDate.slice(0, 4)}/${String(count).padStart(4, '0')}`;

    const order = await prisma.$transaction(async (tx) => {
      const created = await tx.order.create({
        data: {
          docNo,
          type: OrderType.EMERGENCY,
          dietDate,
          window: OrderWindow.A,
          deliveryAt,
          status: OrderStatus.DRAFT,
          lines: {
            create: body.items.map((item) => {
              const fi = foodItems.find((f) => f.id === item.foodItemId)!;
              const sup = supByGroup.get(fi.groupNo) ?? fallbackSup;
              return {
                foodItemId: fi.id,
                supplierId: sup.id,
                dietsQty: item.qty,
                extrasQty: 0,
                grossQty: item.qty,
                donationQty: 0,
                cutPct: 0,
                netQty: item.qty,
                orderQty: item.qty,
                orderUnit: fi.orderUnit,
                unitPrice: priceMap.get(fi.id) ?? 0,
                isMorningItem: fi.isMorning,
                channel: sup.orderChannel,
                calcTrace: { sourceRef: `Emergency top-up order (${body.note || 'late admissions'})`, groups: [] },
              };
            }),
          },
        },
        include: { lines: { include: { foodItem: true, supplier: true } } },
      });

      await writeAudit({
        userId: user.id,
        action: 'EMERGENCY_ORDER_CREATED',
        entity: 'Order',
        entityId: created.id,
        after: { docNo, lineCount: body.items.length },
        tx,
      });

      return created;
    });

    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/orders');
  }
}
