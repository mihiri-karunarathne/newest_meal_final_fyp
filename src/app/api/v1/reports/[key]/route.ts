import { NextRequest, NextResponse } from 'next/server';
import { EmailKind } from '@prisma/client';
import { z } from 'zod';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan, getAllowedWardFilter } from '@/server/rbac';
import { prisma } from '@/server/db';
import { writeAudit } from '@/server/audit';
import { handleApiError, parseBody } from '@/server/http';
import { AppError } from '@/lib/errors';
import { generateReportData, REPORT_CATALOG } from '@/server/services/reports.service';
import { buildReportCsv, buildReportPdf, buildReportXlsx } from '@/server/documents/builder';
import { sendDietDeskEmail } from '@/server/email/mailer';
import { formatColomboDateTime } from '@/lib/time';

export async function GET(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  try {
    const { key } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'report:view');

    const { searchParams } = new URL(req.url);
    const format = (searchParams.get('format') || 'pdf').toLowerCase();
    const date = searchParams.get('date') || undefined;
    const month = searchParams.get('month') || undefined;
    const wardId = searchParams.get('wardId') || undefined;
    const orderId = searchParams.get('orderId') || undefined;

    const catalogEntry = REPORT_CATALOG.find((c) => c.key === key);
    if (catalogEntry?.containsPatientNames) {
      assertCan(
        user,
        'patient:view',
        wardId && wardId !== 'ALL' ? { wardId } : undefined,
      );
    }
    const allowedWardIds = getAllowedWardFilter(user) ?? undefined;

    const { report } = await generateReportData(key, { date, month, wardId, orderId, allowedWardIds });

    await writeAudit({
      userId: user.id,
      action: 'REPORT_EXPORTED',
      entity: 'Report',
      entityId: key,
      after: { format, date, month, wardId },
    });

    const periodSlug = date || month || 'report';

    if (format === 'xlsx') {
      const buf = await buildReportXlsx(report, user.fullName);
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${key}_${periodSlug}.xlsx"`,
        },
      });
    }

    if (format === 'csv') {
      const buf = buildReportCsv(report);
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${key}_${periodSlug}.csv"`,
        },
      });
    }

    if (format === 'json') {
      return NextResponse.json({ report });
    }

    const pdf = await buildReportPdf(report, user.fullName);
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${key}_${periodSlug}.pdf"`,
      },
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/reports/[key]');
  }
}

const emailSchema = z.object({
  date: z.string().optional(),
  month: z.string().optional(),
  wardId: z.string().optional(),
  format: z.enum(['pdf', 'xlsx', 'both']).default('pdf'),
  contactIds: z.array(z.string()).default([]),
  groupIds: z.array(z.string()).default([]),
  extraEmail: z.string().email('Enter a valid email address').optional().or(z.literal('')),
  note: z.string().trim().max(400).optional(),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  try {
    const { key } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'report:view');

    const body = parseBody(emailSchema, await req.json());
    const recipients = new Set<string>();

    if (body.contactIds.length > 0) {
      const cs = await prisma.contact.findMany({ where: { id: { in: body.contactIds } } });
      cs.forEach((c) => recipients.add(c.email));
    }
    if (body.groupIds.length > 0) {
      const gm = await prisma.contactGroupMember.findMany({
        where: { groupId: { in: body.groupIds } },
        include: { contact: true },
      });
      gm.forEach((m) => recipients.add(m.contact.email));
    }
    if (body.extraEmail) {
      recipients.add(body.extraEmail.trim());
    }

    if (recipients.size === 0) {
      throw new AppError('VALIDATION', 'Choose at least one recipient or enter an email address.', 400);
    }

    const catalogEntry = REPORT_CATALOG.find((c) => c.key === key);
    if (catalogEntry?.containsPatientNames) {
      assertCan(
        user,
        'patient:view',
        body.wardId && body.wardId !== 'ALL' ? { wardId: body.wardId } : undefined,
      );
    }
    const allowedWardIds = getAllowedWardFilter(user) ?? undefined;

    const { report, containsPatientNames } = await generateReportData(key, {
      date: body.date,
      month: body.month,
      wardId: body.wardId,
      allowedWardIds,
    });

    const attachments = [];
    const periodSlug = body.date || body.month || 'report';
    if (body.format === 'pdf' || body.format === 'both') {
      const pdf = await buildReportPdf(report, user.fullName);
      attachments.push({ filename: `${key}_${periodSlug}.pdf`, content: pdf, contentType: 'application/pdf' });
    }
    if (body.format === 'xlsx' || body.format === 'both') {
      const xlsx = await buildReportXlsx(report, user.fullName);
      attachments.push({
        filename: `${key}_${periodSlug}.xlsx`,
        content: xlsx,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    }

    const res = await sendDietDeskEmail({
      emailCode: 'E-13',
      kind: EmailKind.REPORT,
      to: [...recipients],
      replyTo: user.email || undefined,
      subject: `${report.title} (${report.formNo}) — ${report.periodLabel} — ${report.hospitalName}`,
      titleLine: `${report.title} (${report.formNo})`,
      introText: `${user.fullName} (${user.designation}) shared a report with you.`,
      quote: body.note || undefined,
      facts: [
        { label: 'Report', value: report.title },
        { label: 'Period', value: report.periodLabel },
        { label: 'Generated', value: formatColomboDateTime(new Date()) },
      ],
      attachments,
      containsPatientNames,
      relatedId: key,
    });

    await writeAudit({
      userId: user.id,
      action: 'REPORT_EMAILED',
      entity: 'Report',
      entityId: key,
      after: { recipients: [...recipients], format: body.format, emailStatus: res.status },
    });

    return NextResponse.json({ result: res, recipientCount: recipients.size });
  } catch (err) {
    return handleApiError(err, 'POST /api/v1/reports/[key]');
  }
}
