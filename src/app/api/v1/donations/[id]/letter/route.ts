import { NextRequest, NextResponse } from 'next/server';
import { requireSessionUser } from '@/server/auth/session';
import { assertCan } from '@/server/rbac';
import { prisma } from '@/server/db';
import { handleApiError } from '@/server/http';
import { AppError } from '@/lib/errors';
import { buildReportPdf } from '@/server/documents/builder';
import { formatColomboDateDisplay } from '@/lib/time';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const user = await requireSessionUser();
    assertCan(user, 'donation:view');

    const donation = await prisma.donation.findUnique({
      where: { id },
      include: { ward: true, lines: { include: { foodItem: true } } },
    });
    if (!donation) throw new AppError('NOT_FOUND', 'Donation not found.', 404);

    const hospital = await prisma.hospital.findFirst();
    const pdf = await buildReportPdf(
      {
        reportKey: 'donation-letter',
        title: 'Letter of Appreciation — Food Donation',
        formNo: 'Circ. para 19',
        hospitalName: hospital?.name || 'Base Hospital',
        periodLabel: formatColomboDateDisplay(donation.date),
        subtitle: `With sincere gratitude to ${donation.donor}`,
        columns: [
          { key: 'item', header: 'Donated Item' },
          { key: 'qty', header: 'Quantity', align: 'right' },
          { key: 'ward', header: 'Designated Ward' },
        ],
        rows: donation.lines.map((l) => ({
          item: l.foodItem ? l.foodItem.name : l.otherItemText ?? 'Item',
          qty: `${Number(l.receivedQty ?? l.qty)} ${l.unit}`,
          ward: donation.ward?.name ?? 'All wards',
        })),
        footerNote: `Copy to: Diet Stewardess. Thank you for supporting the patients of ${hospital?.name || 'Base Hospital'}.`,
        signatureBlock: { approverLabel: 'Head of Institution / Diet Clerk' },
      },
      user.fullName,
    );

    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="Letter_of_Appreciation_${donation.date}.pdf"`,
      },
    });
  } catch (err) {
    return handleApiError(err, 'GET /api/v1/donations/[id]/letter');
  }
}
