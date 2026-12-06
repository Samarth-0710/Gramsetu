import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';

export function maskAadhaar(num) {
  const digits = String(num || '').replace(/\D/g, '');
  if (digits.length < 4) return num || 'Not Provided';
  return `XXXX-XXXX-${digits.slice(-4)}`;
}

export function maskPan(pan) {
  const clean = String(pan || '').trim().toUpperCase();
  if (clean.length !== 10) return clean || 'Not Provided';
  return `XXXXX${clean.slice(5)}`;
}

export function formatValueForDraft(fieldId, value) {
  if (!value) return '—';
  if (fieldId === 'aadhaar_number') return maskAadhaar(value);
  if (fieldId === 'pan_number') return maskPan(value);
  return String(value);
}

export async function generateVerificationQrDataUrl(payload) {
  return QRCode.toDataURL(JSON.stringify(payload), {
    width: 180,
    margin: 1,
    color: { dark: '#0d4032', light: '#ffffff' },
  });
}

export async function downloadApplicationKitPDF({
  scheme,
  values,
  provenance,
  documents,
  photoDataUrl,
  missingFields = [],
}) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 42;

  doc.setFillColor(13, 64, 50);
  doc.rect(0, 0, pageWidth, 72, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.text('GramSetu — Application Preparation & Fast-Track Kit', 36, 34);
  doc.setFontSize(10);
  doc.text(`${scheme.name} | Masked KYC Draft (Zero-Data-Storage)`, 36, 54);

  y = 92;
  doc.setTextColor(18, 42, 34);

  // Embedded Passport Photo + QR Slip on top right
  if (photoDataUrl) {
    try {
      doc.addImage(photoDataUrl, 'PNG', pageWidth - 118, 86, 76, 90);
      doc.setDrawColor(160, 185, 175);
      doc.rect(pageWidth - 118, 86, 76, 90);
    } catch {
      // ignore invalid image
    }
  }

  const qrPayload = {
    scheme: scheme.id,
    applicant: values.full_name || 'Citizen',
    aadhaar: maskAadhaar(values.aadhaar_number),
    preparedAt: new Date().toISOString().slice(0, 10),
  };
  const qrUrl = await generateVerificationQrDataUrl(qrPayload);
  doc.addImage(qrUrl, 'PNG', pageWidth - 208, 86, 78, 78);

  const autoEntries = [];
  const manualEntries = [];
  for (const field of scheme.fields || []) {
    const val = values[field.id];
    if (!val || !String(val).trim()) continue;
    const prov = provenance[field.id];
    const row = {
      label: field.label,
      value: formatValueForDraft(field.id, val),
      source: prov?.label || 'Entered manually',
    };
    if (prov?.kind === 'auto') autoEntries.push(row);
    else manualEntries.push(row);
  }

  const writeSection = (title, rows) => {
    if (y > 740) {
      doc.addPage();
      y = 42;
    }
    doc.setFontSize(11.5);
    doc.setTextColor(13, 82, 62);
    doc.text(title, 36, y);
    y += 16;
    doc.setFontSize(9.5);
    doc.setTextColor(30, 48, 42);
    if (!rows.length) {
      doc.text('None recorded yet.', 44, y);
      y += 16;
      return;
    }
    for (const r of rows) {
      if (y > 765) {
        doc.addPage();
        y = 42;
      }
      const line = `${r.label}: ${r.value}  [${r.source}]`;
      const wrapped = doc.splitTextToSize(line, pageWidth - 90);
      doc.text(wrapped, 44, y);
      y += wrapped.length * 13 + 3;
    }
    y += 8;
  };

  y = Math.max(y, 194);
  writeSection('1. Automatically Filled From Verified Documents', autoEntries);
  writeSection('2. Manually / Voice Entered Fields', manualEntries);

  const docRows = Object.entries(documents || {}).map(([k, v]) => ({
    label: k.toUpperCase(),
    value: v.filename || 'Verified locally',
    source: v.engine || 'OCR',
  }));
  writeSection('3. Uploaded Supporting Documents', docRows);

  if (missingFields.length) {
    writeSection(
      '4. Pending / Portal Verification Items',
      missingFields.map(m => ({ label: m.label, value: 'Pending', source: m.portalVerification ? 'Live Portal OTP/CAPTCHA' : 'Required' })),
    );
  }

  doc.save(`${scheme.id}_Draft_Application_Kit.pdf`);
}
