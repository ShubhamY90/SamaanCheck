// File downloads: CSV, plain text and a small text-only PDF.

export function toCsv(rows) {
  const cell = (value) => {
    let text = String(value ?? '');
    // Stop spreadsheet apps from running a cell as a formula.
    if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
    return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return rows.map((row) => row.map(cell).join(',')).join('\r\n');
}

/** Pad rows into fixed-width columns for the PDF. */
export function columns(rows) {
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i] ?? '').length)));
  return rows.map((r) => r.map((c, i) => String(c ?? '').padEnd(widths[i])).join('  ').trimEnd());
}

/**
 * Monospaced A4 landscape PDF. The built-in font covers Latin text only,
 * so other characters become "?".
 */
export function makePdf(lines, perLine = 135, perPage = 46) {
  const wrapped = lines.flatMap((line) => {
    const text = String(line).replace(/₹/g, 'Rs ').replace(/[·—–]/g, '-').replace(/≠/g, '!=').replace(/[^\x20-\x7e]/g, '?');
    return text.match(new RegExp(`.{1,${perLine}}`, 'g')) ?? [''];
  });
  const pages = [];
  for (let i = 0; i < Math.max(1, wrapped.length); i += perPage) pages.push(wrapped.slice(i, i + perPage));

  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>'];
  const kids = [];
  for (const page of pages) {
    const text = page.map((l) => `(${l.replace(/[\\()]/g, '\\$&')}) Tj T*`).join('\n');
    const stream = `BT /F1 9 Tf 11 TL 40 555 Td\n${text}\nET`;
    const pageId = objects.length + 1;
    kids.push(`${pageId} 0 R`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageId + 1} 0 R >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;

  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return pdf;
}

function download(name, content, type) {
  const link = Object.assign(document.createElement('a'), {
    href: URL.createObjectURL(new Blob([content], { type })), download: name,
  });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export const downloadCsv = (name, rows) => download(`${name}.csv`, `﻿${toCsv(rows)}`, 'text/csv;charset=utf-8');
export const downloadPdf = (name, lines) => download(`${name}.pdf`, makePdf(lines), 'application/pdf');
export const downloadText = (name, text) => download(`${name}.txt`, text, 'text/plain;charset=utf-8');
