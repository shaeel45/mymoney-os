/** A tiny PDF writer for tests: each item is text at a position on one page. */
export function makePdf(items: [x: number, y: number, text: string][]): Buffer {
  const escape = (s: string) => s.replace(/[\\()]/g, '\\$&');
  const content = items.map(([x, y, t]) => `BT /F1 10 Tf ${x} ${y} Td (${escape(t)}) Tj ET`).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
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
  return Buffer.from(pdf, 'latin1');
}

/** Courier is 6 points per character at size 10, so this right-aligns a number at `edge`. */
export const right = (edge: number, y: number, text: string): [number, number, string] => [edge - text.length * 6, y, text];

export const samplePdf = () =>
  makePdf([
    [40, 800, 'Statement of account'],
    [40, 770, 'Date'], [120, 770, 'Particulars'], right(380, 770, 'Debit'), right(460, 770, 'Credit'), right(540, 770, 'Balance'),
    [40, 750, 'Opening Balance'], right(540, 750, '1,000.00'),
    [40, 730, '01/04/2025'], [120, 730, 'Salary April'], right(460, 730, '50,000.00'), right(540, 730, '51,000.00'),
    [40, 710, '03/04/2025'], [120, 710, 'ATM withdrawal'], right(380, 710, '2,000.00'), right(540, 710, '49,000.00'),
    [40, 690, '05/04/2025'], [120, 690, 'Service charges'], right(380, 690, '25.50'), right(540, 690, '48,974.50'),
  ]);
