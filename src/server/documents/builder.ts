import React from 'react';
import { formatColomboDateTime } from '@/lib/time';

export interface TabularReport {
  reportKey: string;
  title: string;
  formNo: string;
  hospitalName: string;
  periodLabel: string;
  subtitle?: string;
  watermark?: string;
  signatureBlock?: {
    approverLabel?: string;
    approvedBy?: string;
    approvedAt?: string;
  };
  columns: Array<{ key: string; header: string; align?: 'left' | 'right'; width?: string }>;
  rows: Array<Record<string, string | number>>;
  extraSheets?: Array<{
    name: string;
    columns: Array<{ key: string; header: string }>;
    rows: Array<Record<string, string | number>>;
  }>;
  footerNote?: string;
}

// Lazy-initialized PDF stylesheet so @react-pdf/renderer is only loaded when exporting a PDF (v5 C-12)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cachedPdfStyles: any = null;

function createPdfStyles(StyleSheet: typeof import('@react-pdf/renderer').StyleSheet) {
  if (cachedPdfStyles) return cachedPdfStyles;
  cachedPdfStyles = StyleSheet.create({
    page: { padding: 28, fontSize: 9, fontFamily: 'Helvetica', color: '#14302A' },
    header: { borderBottom: '2px solid #1F6B57', paddingBottom: 8, marginBottom: 12, flexDirection: 'row', justifyContent: 'space-between' },
    title: { fontSize: 14, fontWeight: 'bold', color: '#1F6B57' },
    meta: { fontSize: 8.5, color: '#55706A', marginTop: 2 },
    formBadge: { fontSize: 10, fontWeight: 'bold', color: '#14302A', textAlign: 'right' },
    watermark: { position: 'absolute', top: 280, left: 80, fontSize: 34, color: '#F9E1DE', opacity: 0.7 },
    table: { width: '100%', borderWidth: 1, borderColor: '#D3DCD6', marginTop: 6 },
    row: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: '#D3DCD6', minHeight: 18, alignItems: 'center' },
    headerRow: { flexDirection: 'row', backgroundColor: '#E9EFEB', minHeight: 22, alignItems: 'center' },
    cell: { padding: 4, flex: 1 },
    cellRight: { padding: 4, flex: 1, textAlign: 'right' },
    headerCell: { padding: 4, flex: 1, fontWeight: 'bold', fontSize: 8.5, color: '#14302A' },
    sigBox: { marginTop: 18, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#D3DCD6', flexDirection: 'row', justifyContent: 'space-between' },
    footer: { position: 'absolute', bottom: 18, left: 28, right: 28, flexDirection: 'row', justifyContent: 'space-between', fontSize: 7.5, color: '#55706A', borderTopWidth: 1, borderTopColor: '#E9EFEB', paddingTop: 4 },
  });
  return cachedPdfStyles;
}

export async function buildReportPdf(report: TabularReport, generatedBy: string): Promise<Buffer> {
  const { Document, Page, Text, View, StyleSheet, renderToBuffer } = await import('@react-pdf/renderer');
  const pdfStyles = createPdfStyles(StyleSheet);
  const generatedAt = formatColomboDateTime(new Date());

  const doc = React.createElement(
    Document,
    null,
    React.createElement(
      Page,
      { size: 'A4', style: pdfStyles.page },
      report.watermark
        ? React.createElement(Text, { style: pdfStyles.watermark }, report.watermark)
        : null,
      React.createElement(
        View,
        { style: pdfStyles.header },
        React.createElement(
          View,
          null,
          React.createElement(Text, { style: pdfStyles.title }, `${report.hospitalName} — ${report.title}`),
          React.createElement(Text, { style: pdfStyles.meta }, `Period: ${report.periodLabel}${report.subtitle ? ` · ${report.subtitle}` : ''}`),
        ),
        React.createElement(
          View,
          null,
          React.createElement(Text, { style: pdfStyles.formBadge }, report.formNo),
          React.createElement(Text, { style: pdfStyles.meta }, 'MOH Circular 01-21/2015'),
        ),
      ),
      React.createElement(
        View,
        { style: pdfStyles.table },
        React.createElement(
          View,
          { style: pdfStyles.headerRow },
          ...report.columns.map((c) =>
            React.createElement(
              Text,
              {
                key: c.key,
                style: c.align === 'right' ? [pdfStyles.headerCell, { textAlign: 'right' }] : pdfStyles.headerCell,
              },
              c.header,
            ),
          ),
        ),
        ...(report.rows.length === 0
          ? [
              React.createElement(
                View,
                { key: 'empty', style: pdfStyles.row },
                React.createElement(Text, { style: pdfStyles.cell }, 'No records for the selected period.'),
              ),
            ]
          : report.rows.map((row, idx) =>
              React.createElement(
                View,
                { key: String(idx), style: pdfStyles.row },
                ...report.columns.map((c) =>
                  React.createElement(
                    Text,
                    { key: c.key, style: c.align === 'right' ? pdfStyles.cellRight : pdfStyles.cell },
                    String(row[c.key] ?? ''),
                  ),
                ),
              ),
            )),
      ),
      report.footerNote
        ? React.createElement(Text, { style: [pdfStyles.meta, { marginTop: 10 }] }, report.footerNote)
        : null,
      report.signatureBlock
        ? React.createElement(
            View,
            { style: pdfStyles.sigBox },
            React.createElement(
              View,
              null,
              React.createElement(Text, { style: { fontWeight: 'bold' } }, report.signatureBlock.approverLabel || 'Approval / Authentication'),
              React.createElement(
                Text,
                { style: pdfStyles.meta },
                report.signatureBlock.approvedBy
                  ? `Approved electronically in DietDesk by ${report.signatureBlock.approvedBy} at ${report.signatureBlock.approvedAt || ''}`
                  : 'Wet signature: ____________________________   Date: ____________',
              ),
            ),
            React.createElement(
              View,
              null,
              React.createElement(Text, { style: pdfStyles.meta }, 'Official Stamp'),
            ),
          )
        : null,
      React.createElement(
        View,
        { style: pdfStyles.footer, fixed: true },
        React.createElement(Text, null, `Generated by ${generatedBy} via DietDesk on ${generatedAt}`),
        React.createElement(
          Text,
          {
            render: ({ pageNumber, totalPages }: { pageNumber: number; totalPages: number }) =>
              `Page ${pageNumber} of ${totalPages}`,
          },
          '',
        ),
      ),
    ),
  );

  const raw = await renderToBuffer(doc);
  return Buffer.from(raw);
}

/**
 * Shared ExcelJS worksheet name sanitizer (DEF-DR-06).
 * Removes invalid characters (* ? : \ / [ ]), trims apostrophes/whitespace,
 * and caps length at Excel's 31-character limit.
 */
export function sanitizeWorksheetName(raw: string, fallback = 'Sheet'): string {
  const cleaned = String(raw ?? '')
    .replace(/[\*\?:\\\/\[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^'+|'+$/g, '')
    .trim();
  const capped = cleaned.slice(0, 31).replace(/'+$/g, '').trim();
  return capped || fallback;
}

export async function buildReportXlsx(report: TabularReport, generatedBy: string): Promise<Buffer> {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.creator = 'DietDesk';
  wb.created = new Date();

  const sheet = wb.addWorksheet(sanitizeWorksheetName(report.title, 'Report'));
  sheet.columns = report.columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: Math.max(14, c.header.length + 4),
  }));

  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: report.columns.length },
  };
  sheet.getRow(1).font = { bold: true };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE9EFEB' } };

  for (const r of report.rows) {
    sheet.addRow(r);
  }

  for (const extra of report.extraSheets ?? []) {
    const es = wb.addWorksheet(sanitizeWorksheetName(extra.name, 'Details'));
    es.columns = extra.columns.map((c) => ({ header: c.header, key: c.key, width: 18 }));
    es.views = [{ state: 'frozen', ySplit: 1 }];
    es.getRow(1).font = { bold: true };
    for (const r of extra.rows) es.addRow(r);
  }

  // Last sheet "Info" per 13A Excel standard
  const info = wb.addWorksheet('Info');
  info.columns = [
    { header: 'Field', key: 'field', width: 22 },
    { header: 'Value', key: 'value', width: 48 },
  ];
  info.getRow(1).font = { bold: true };
  info.addRows([
    { field: 'Hospital', value: report.hospitalName },
    { field: 'Report', value: report.title },
    { field: 'Form number', value: report.formNo },
    { field: 'Period', value: report.periodLabel },
    { field: 'Generated by', value: generatedBy },
    { field: 'Generated at', value: formatColomboDateTime(new Date()) },
    ...(report.signatureBlock?.approvedBy
      ? [{ field: 'Approved by', value: `${report.signatureBlock.approvedBy} (${report.signatureBlock.approvedAt || ''})` }]
      : []),
  ]);

  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}

export function buildReportCsv(report: TabularReport): Buffer {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const headerLine = report.columns.map((c) => esc(c.header)).join(',');
  const bodyLines = report.rows.map((r) => report.columns.map((c) => esc(r[c.key])).join(','));
  const csv = '\uFEFF' + [headerLine, ...bodyLines].join('\r\n');
  return Buffer.from(csv, 'utf-8');
}
