import nodemailer from 'nodemailer';
import { EmailKind, EmailStatus } from '@prisma/client';
import { prisma } from '../db';
import { decryptSecret, sha256 } from '../crypto';
import { logger } from '../logger';
import { AppError } from '@/lib/errors';

export interface EmailAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

export interface SendEmailInput {
  emailCode: string; // E-01 .. E-13
  kind: EmailKind;
  to: string[];
  cc?: string[];
  replyTo?: string;
  subject: string;
  titleLine: string;
  greeting?: string;
  introText: string;
  facts?: Array<{ label: string; value: string }>;
  table?: { headers: string[]; rows: string[][] };
  extraTable?: { headers: string[]; rows: string[][] };
  quote?: string;
  actionButton?: { label: string; href: string }; // internal only
  closingText?: string;
  attachments?: EmailAttachment[];
  containsPatientNames?: boolean;
  relatedId?: string;
  retryOfId?: string;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
}

function getAllowedInternalDomains(): string[] {
  const raw = process.env.INTERNAL_EMAIL_DOMAINS || 'gmail.com,hospital.local,hospital.example,health.gov.lk';
  return raw
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
}

export function assertInternalEmailsAllowed(addresses: string[], containsPatientNames: boolean): void {
  if (!containsPatientNames) return;
  const allowed = getAllowedInternalDomains();
  for (const addr of addresses) {
    const domain = addr.split('@')[1]?.toLowerCase() ?? '';
    if (!allowed.includes(domain)) {
      throw new AppError(
        'FORBIDDEN',
        `Patient-level reports can only be emailed to internal hospital domains (${allowed.join(', ')}). Blocked: ${addr}.`,
        403,
      );
    }
  }
}

export function renderEmailContent(
  input: SendEmailInput,
  meta: { hospitalName: string; dietOfficeEmail: string; dietOfficePhone: string; refNo: string },
): { html: string; text: string } {
  const factsHtml = input.facts?.length
    ? `<table role="presentation" width="100%" style="background:#FBF0D3;border-radius:10px;padding:12px 14px;margin:12px 0;border-collapse:collapse;">
        <tr>${input.facts
          .map(
            (f) =>
              `<td style="padding:4px 8px;vertical-align:top;"><div style="font-size:12px;color:#55706A;">${escapeHtml(f.label)}</div><div style="font-size:15px;font-weight:700;color:#14302A;">${escapeHtml(f.value)}</div></td>`,
          )
          .join('')}</tr></table>`
    : '';

  const renderTbl = (t?: { headers: string[]; rows: string[][] }) =>
    t && t.rows.length > 0
      ? `<table style="width:100%;border-collapse:collapse;margin:12px 0;font-size:14px;">
          <thead><tr>${t.headers
            .map(
              (h) =>
                `<th style="background:#E9EFEB;padding:6px 8px;text-align:left;color:#55706A;border-bottom:1px solid #D3DCD6;">${escapeHtml(h)}</th>`,
            )
            .join('')}</tr></thead>
          <tbody>${t.rows
            .map(
              (r) =>
                `<tr>${r
                  .map((c) => `<td style="padding:6px 8px;border-top:1px solid #D3DCD6;color:#14302A;">${escapeHtml(c)}</td>`)
                  .join('')}</tr>`,
            )
            .join('')}</tbody></table>`
      : '';

  const quoteHtml = input.quote
    ? `<blockquote style="margin:12px 0;padding:8px 12px;border-left:4px solid #C98F0A;background:#E9EFEB;color:#14302A;">${escapeHtml(input.quote)}</blockquote>`
    : '';

  const btnHtml = input.actionButton
    ? `<p style="margin:16px 0;"><a href="${escapeHtml(input.actionButton.href)}" style="display:inline-block;background:#1F6B57;color:#FFFFFF;padding:10px 18px;border-radius:10px;font-weight:700;text-decoration:none;">${escapeHtml(input.actionButton.label)}</a></p>`
    : '';

  const attachListHtml = input.attachments?.length
    ? `<div style="border-top:1px solid #D3DCD6;padding:10px 18px;font-size:13px;color:#55706A;"><strong>Attachments:</strong> ${input.attachments.map((a) => escapeHtml(a.filename)).join(' · ')}</div>`
    : '';

  const footerText = `This is an automated message from DietDesk, ${meta.hospitalName}. Reply to reach the diet office: ${meta.dietOfficeEmail}, ${meta.dietOfficePhone}. Ref ${meta.refNo}`;

  const html = `<!DOCTYPE html><html lang="en"><body style="margin:0;padding:16px;background:#F3F6F4;font-family:'Atkinson Hyperlegible','Segoe UI',system-ui,sans-serif;color:#14302A;font-size:16px;line-height:1.5;">
    <div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #D3DCD6;border-radius:12px;overflow:hidden;">
      <div style="background:#1F6B57;color:#FFFFFF;padding:12px 18px;font-weight:700;font-size:17px;">${escapeHtml(meta.hospitalName)} · DietDesk</div>
      <div style="padding:18px;">
        <h2 style="margin:0 0 12px;font-size:18px;color:#14302A;">${escapeHtml(input.titleLine)}</h2>
        ${input.greeting ? `<p>${escapeHtml(input.greeting)}</p>` : ''}
        <p>${escapeHtml(input.introText)}</p>
        ${quoteHtml}
        ${factsHtml}
        ${renderTbl(input.table)}
        ${renderTbl(input.extraTable)}
        ${btnHtml}
        ${input.closingText ? `<p style="color:#55706A;font-size:14px;">${escapeHtml(input.closingText)}</p>` : ''}
      </div>
      ${attachListHtml}
      <div style="border-top:1px solid #D3DCD6;padding:10px 18px;font-size:12px;color:#55706A;background:#F3F6F4;">${escapeHtml(footerText)}</div>
    </div></body></html>`;

  const textParts: string[] = [
    `${meta.hospitalName} — DietDesk`,
    input.titleLine,
    '',
    ...(input.greeting ? [input.greeting, ''] : []),
    input.introText,
    ...(input.quote ? ['', `> ${input.quote}`] : []),
    ...(input.facts?.length ? ['', ...input.facts.map((f) => `${f.label}: ${f.value}`)] : []),
    ...(input.table?.rows.length
      ? ['', input.table.headers.join(' | '), ...input.table.rows.map((r) => r.join(' | '))]
      : []),
    ...(input.extraTable?.rows.length
      ? ['', input.extraTable.headers.join(' | '), ...input.extraTable.rows.map((r) => r.join(' | '))]
      : []),
    ...(input.actionButton ? ['', `${input.actionButton.label}: ${input.actionButton.href}`] : []),
    ...(input.closingText ? ['', input.closingText] : []),
    '',
    footerText,
  ];

  return { html, text: textParts.join('\n') };
}

async function getSmtpTransport() {
  const cfg = await prisma.smtpConfig.findFirst();
  const host = cfg?.host || process.env.SMTP_HOST || 'localhost';
  const port = cfg?.port || parseInt(process.env.SMTP_PORT || '1025', 10);
  const secure = cfg?.secure ?? (process.env.SMTP_SECURE === 'true');
  const user = cfg?.username || process.env.SMTP_USER || undefined;
  let pass: string | undefined = process.env.SMTP_PASS || undefined;
  if (cfg?.passwordEnc) {
    try {
      pass = decryptSecret(cfg.passwordEnc);
    } catch {
      pass = undefined;
    }
  }
  const fromAddress = cfg?.fromAddress || process.env.SMTP_FROM || 'dietdesk@hospital.local';
  const replyTo = cfg?.replyTo || process.env.DIET_OFFICE_EMAIL || 'diet.office@hospital.local';

  const transport = nodemailer.createTransport({
    host,
    port,
    secure,
    ...(user && pass ? { auth: { user, pass } } : {}),
  });

  return { transport, host, fromAddress, replyTo };
}

export async function sendDietDeskEmail(input: SendEmailInput): Promise<{
  emailLogId: string;
  refNo: string;
  status: EmailStatus;
  error?: string;
}> {
  const allRecipients = [...input.to, ...(input.cc ?? [])];
  assertInternalEmailsAllowed(allRecipients, Boolean(input.containsPatientNames));

  const hospital = await prisma.hospital.findFirst();
  const hospitalName = hospital?.name || 'Base Hospital';
  const dietOfficeEmail = hospital?.dietOfficeEmail || process.env.DIET_OFFICE_EMAIL || 'diet.office@hospital.local';
  const dietOfficePhone = hospital?.phone || process.env.DIET_OFFICE_PHONE || '025 222 0000';

  const count = (await prisma.emailLog.count()) + 1;
  const refNo = `EM-${String(count).padStart(5, '0')}`;

  const attachmentsMeta = (input.attachments ?? []).map((a) => ({
    filename: a.filename,
    bytes: a.content.length,
    sha256: sha256(a.content),
  }));

  const logEntry = await prisma.emailLog.create({
    data: {
      refNo,
      emailCode: input.emailCode,
      kind: input.kind,
      to: input.to,
      cc: input.cc ?? [],
      subject: input.subject,
      attachments: attachmentsMeta,
      status: EmailStatus.QUEUED,
      attempts: 0,
      relatedId: input.relatedId ?? null,
      retryOfId: input.retryOfId ?? null,
    },
  });

  const { html, text } = renderEmailContent(input, {
    hospitalName,
    dietOfficeEmail,
    dietOfficePhone,
    refNo,
  });

  try {
    const { transport, fromAddress, replyTo } = await getSmtpTransport();
    await transport.sendMail({
      from: `DietDesk — ${hospitalName} <${fromAddress}>`,
      to: input.to.join(', '),
      cc: input.cc?.length ? input.cc.join(', ') : undefined,
      replyTo: input.replyTo || replyTo,
      subject: input.subject,
      html,
      text,
      attachments: (input.attachments ?? []).map((a) => ({
        filename: a.filename,
        content: a.content,
        contentType: a.contentType,
      })),
    });

    await prisma.emailLog.update({
      where: { id: logEntry.id },
      data: { status: EmailStatus.SENT, attempts: 1, sentAt: new Date(), error: null },
    });

    return { emailLogId: logEntry.id, refNo, status: EmailStatus.SENT };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'SMTP delivery failed';
    logger.warn({ emailLogId: logEntry.id, refNo, err: errMsg }, 'Email delivery failed');
    await prisma.emailLog.update({
      where: { id: logEntry.id },
      data: { status: EmailStatus.FAILED, attempts: 1, error: errMsg },
    });
    return { emailLogId: logEntry.id, refNo, status: EmailStatus.FAILED, error: errMsg };
  }
}
