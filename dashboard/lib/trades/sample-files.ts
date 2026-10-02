/** Tiny review files so the sample folder can be previewed on first open. */

export function sampleInvoicePdfBytes(title: string): Uint8Array {
  const safe = title.replace(/[()\\]/g, '').slice(0, 80) || 'Sample invoice';
  const stream = `BT /F1 18 Tf 48 120 Td (${safe}) Tj ET`;
  const objects = [
    '1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n',
    '2 0 obj<< /Type /Pages /Count 1 /Kids [3 0 R] >>endobj\n',
    '3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 240] /Contents 4 0 R /Resources<< /Font<< /F1 5 0 R >> >> >>endobj\n',
    `4 0 obj<< /Length ${stream.length} >>stream\n${stream}\nendstream\nendobj\n`,
    '5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj\n',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const object of objects) {
    offsets.push(body.length);
    body += object;
  }
  const xrefAt = body.length;
  let xref = `xref\n0 ${objects.length + 1}\n`;
  xref += '0000000000 65535 f \n';
  for (let index = 1; index <= objects.length; index += 1) {
    xref += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`;
  return new TextEncoder().encode(body + xref + trailer);
}

export function sampleBillOfLadingBlob(): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 680;
  canvas.height = 880;
  const context = canvas.getContext('2d');
  if (!context) {
    return Promise.reject(new Error('Could not prepare the sample document.'));
  }
  context.fillStyle = '#F4F5F8';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#1C1A42';
  context.fillRect(0, 0, canvas.width, 96);
  context.fillStyle = '#F4F5F8';
  context.font = '600 28px sans-serif';
  context.fillText('Bill of lading', 32, 58);
  context.fillStyle = '#100F26';
  context.font = '18px sans-serif';
  const lines = [
    'Reference   RH-24091',
    'Shipper   Harbour Export Co.',
    'Goods   Cocoa butter, 12.5 metric tons',
    'This is a sample file for review.',
  ];
  lines.forEach((line, index) => {
    context.fillText(line, 32, 160 + index * 40);
  });
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Could not prepare the sample document.'));
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}
