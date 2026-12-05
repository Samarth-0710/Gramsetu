import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { familyFields, landFields, questions } from './schema.js';
import { reviewedData } from './mapping.js';
import { validate, printErrors } from './validation.js';

const templateHash = '14f3ba9c762dcf99f19a110bb110cb13d1a85f26e481bfa80ac848cb3dad0bc7';
export async function isFixedTemplate(bytes) {
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map(n => n.toString(16).padStart(2, '0')).join('');
  return digest === templateHash;
}
export async function checkTemplate(bytes) {
  if (!(await isFixedTemplate(bytes))) {
    throw new Error('Select the original registration form.pdf supplied with GramSetu. This template has a fixed layout.');
  }
}

export function filledPdfFilename(originalName) {
  const base = String(originalName || 'form').replace(/\.pdf$/i, '').trim() || 'form';
  return `${base}_Filled.pdf`;
}

function toWinAnsiSafe(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function stampDynamicPdf(originalBytes, fields, values = {}) {
  const doc = await PDFDocument.load(originalBytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  if (!pages.length) return doc.save();

  for (const field of fields || []) {
    const clean = toWinAnsiSafe(values[field.id]);
    if (!clean) continue;
    const box2d = Array.isArray(field.box_2d) ? field.box_2d.map(Number) : null;
    if (!box2d || box2d.length !== 4 || box2d.some(Number.isNaN)) continue;

    const pageIndex = Math.min(Math.max(0, Math.round(Number(field.page) || 1) - 1), pages.length - 1);
    const pdfPage = pages[pageIndex];
    const media = pdfPage.getCropBox() || pdfPage.getMediaBox();
    const [ymin, xmin, ymax, xmax] = box2d.map(v => Math.min(1000, Math.max(0, v)));

    const pdfX = media.x + (xmin / 1000) * media.width;
    const pdfTop = media.y + media.height - (ymin / 1000) * media.height;
    const pdfBottom = media.y + media.height - (ymax / 1000) * media.height;
    const boxW = Math.max(10, ((xmax - xmin) / 1000) * media.width);
    const boxH = Math.max(9, ((ymax - ymin) / 1000) * media.height);
    const padX = boxW < 28 ? 1.5 : 2.5;
    const maxW = Math.max(8, boxW - padX * 2);

    let chosenSize = 6.5;
    let chosenLines = [];
    for (const size of [10, 9, 8, 7, 6]) {
      const lines = wrap(clean, font, size, maxW);
      const lineHeight = size * 1.15;
      if (lines.length === 1 || (boxH >= 20 && lines.length * lineHeight <= boxH + 2)) {
        chosenSize = size;
        chosenLines = lines;
        break;
      }
      chosenSize = size;
      chosenLines = lines;
    }

    const lineHeight = chosenSize * 1.15;
    if (chosenLines.length === 1 || boxH < 20) {
      let textToDraw = chosenLines[0] || clean;
      while (textToDraw.length > 1 && font.widthOfTextAtSize(textToDraw, chosenSize) > maxW) {
        textToDraw = textToDraw.slice(0, -1);
      }
      const textWidth = font.widthOfTextAtSize(textToDraw, chosenSize);
      const drawX = field.datePart
        ? pdfX + Math.max(1, (boxW - textWidth) / 2)
        : pdfX + padX;
      const baselineY = Math.max(media.y + 2, pdfBottom + Math.max(1.5, (boxH - chosenSize * 0.72) / 2));
      pdfPage.drawText(textToDraw, { x: drawX, y: baselineY, size: chosenSize, font, color: navy });
    } else {
      const maxLines = Math.max(1, Math.floor((boxH + 2) / lineHeight));
      const startY = pdfTop - chosenSize - 1;
      chosenLines.slice(0, maxLines).forEach((line, idx) => {
        const baselineY = Math.max(media.y + 2, startY - idx * lineHeight);
        pdfPage.drawText(line, { x: pdfX + padX, y: baselineY, size: chosenSize, font, color: navy });
      });
    }
  }
  return doc.save();
}
export const pageOne = {
  district: [184, 232, 230], subdivision: [548, 232, 151],
  tehsil: [268, 256, 147], block: [495, 256, 204], village: [491, 280, 208],
  name: [369, 304, 330], gender: [380, 371, 94], marital: [600, 371, 233],
  guardian: [303, 394, 300], mobile: [234, 415, 244], aadhaar: [619, 409, 209],
  idProof: [257, 439, 218], cardNo: [619, 439, 209],
  pin: [630, 513, 180], category: [374, 541, 460], landType: [629, 789, 201],
};
const bank = { branch: [344, 114, 485], holder: [340, 136, 489], ifsc: [257, 158, 572], account: [290, 181, 539] };
const navy = rgb(0.06, 0.21, 0.42);
export { bank };
const s = 1.55;
function draw(page, font, value, x, y, size) {
  if (value) page.drawText(value, { x: x / s, y: page.getHeight() - y / s, size, font, color: navy });
}
function wrap(value, font, size, width) {
  const output = [];
  let current = '';
  for (const char of value) {
    if (font.widthOfTextAtSize(current + char, size) > width) {
      const lastSpace = current.lastIndexOf(' ');
      if (lastSpace > 0) {
        output.push(current.slice(0, lastSpace));
        current = current.slice(lastSpace + 1);
      } else {
        output.push(current);
        current = '';
      }
    }
    current += char;
  }
  if (current) output.push(current.trim());
  return output;
}

export async function exportFilledPdf(template, values) {
  await checkTemplate(template);
  if (questions(values).some(f => validate(f, values[f.id], values)) || printErrors(values).length) {
    throw new Error('Complete and validate the English-letter review before exporting.');
  }
  return drawApplication(template, values);
}

export async function stampCalibratedPdf(template, answers) {
  const safe = {};
  for (const [k, v] of Object.entries(answers || {})) {
    const clean = toWinAnsiSafe(v);
    if (clean) safe[k] = clean;
  }
  return drawApplication(template, safe);
}

export async function previewPdf(template, answers) {
  const values = { ...answers };
  for (const key of Object.keys(values)) {
    if (/aadhaar$|^account/i.test(key)) values[key] = '**** ' + values[key].slice(-4);
    else values[key] = values[key].replace(/[^\x20-\x7e]/g, '?');
  }
  return drawApplication(template, values);
}

async function drawApplication(template, values) {
  const doc = await PDFDocument.load(template);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const [one, two] = doc.getPages();
  const extras = [];
  const put = (page, label, value, [x, y, width], lines = 1) => {
    if (!value) return;
    for (const size of [9, 8, 7]) {
      const parts = wrap(value, font, size, width / s);
      if (parts.length > lines) continue;
      parts.forEach((part, i) => draw(page, font, part, x, y + i * 15, size));
      return;
    }
    extras.push([label, value]);
    draw(page, font, width < 90 ? '*' : 'See addendum', x, y, 7);
  };
  Object.entries(pageOne).forEach(([id, rect]) => {
    const labels = { name: 'Farmer full name', village: 'Municipality / gram panchayat / village', guardian: 'Father or husband name' };
    put(one, labels[id] || id, id === 'name' ? values[id]?.toUpperCase() : values[id], rect);
  });
  values.dob?.split('/').forEach((part, i) => draw(one, font, part, [229, 283, 332][i], 349, 9));
  put(one, 'Residential address', values.address?.toUpperCase(), [108, 476, 490], 2);

  const { family, land } = reviewedData(values);
  const placeRows = (rows, columns, title, xs, top, rowHeight, capacity) => {
    const printed = Math.min(rows.length, capacity);
    rows.slice(0, printed).forEach((row, i) => {
      const baseline = top + i * rowHeight;
      if (i) one.drawLine({ start: { x: xs[0] / s, y: one.getHeight() - (baseline - 10) / s },
        end: { x: xs.at(-1) / s, y: one.getHeight() - (baseline - 10) / s }, thickness: 0.25, color: navy });
      columns.forEach(({ id, en }, column) => put(one, `${title} ${i + 1} / ${en}`,
        id === '#' ? String(i + 1) : row[id], [xs[column] + 5, baseline, xs[column + 1] - xs[column] - 10]));
    });
    if (!rows.length && (title === 'Family' ? values.familyCount === '0' : values.landType === 'None')) draw(one, font, 'None listed', xs[0] + 5, top, 8);
    if (rows.length > capacity) {
      draw(one, bold, 'Additional rows: see addendum', xs[0] + 5, top + capacity * rowHeight, 8);
      rows.slice(capacity).forEach((row, i) => extras.push([`${title} row ${capacity + i + 1}`,
        columns.filter(f => f.id !== '#').map(f => `${f.en}: ${row[f.id] || '-'}`).join(' | ')]));
    }
  };
  placeRows(family, familyFields, 'Family', [100, 344, 440, 555, 686, 837], 641, 18, 4);
  placeRows(land, [{ id: '#', en: 'No.' }, ...landFields], 'Land', [100, 141, 312, 438, 512, 595, 726, 837], 978, 18, 4);
  if (extras.some(([label]) => label.startsWith('Land '))) draw(one, font, '* See addendum for full entries', 105, 1070, 7);
  const total = land.reduce((sum, row) => {
    const [whole, fraction = ''] = (row.area || '0').split('.');
    return sum + BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, '0'));
  }, 0n);
  const hectares = `${total / 1000000n}.${String(total % 1000000n).padStart(6, '0')}`.replace(/\.?0+$/, '');
  if (land.some(row => row.area) || values.landType === 'None') put(one, 'Total area in hectares', hectares || '0', [603, 1070, 116]);

  Object.entries(bank).forEach(([id, rect]) => put(two, id, values[id], rect));
  [227, 271, 295, 317, 362, 406].forEach((y, i) => {
    draw(two, bold, values[`ex${i + 1}`], 817, y, 8);
  });
  const dotted = (label, value, x, y, width) => {
    if (!value) return;
    two.drawRectangle({ x: x / s, y: two.getHeight() - (y + 2) / s, width: width / s, height: 10, color: rgb(1, 1, 1) });
    put(two, label, value, [x + 2, y, width - 3]);
  };
  const residence = [values.address, values.pin && 'PIN ' + values.pin].filter(Boolean).join(', ');
  dotted('Declaration name', [values.salutation, values.name].filter(Boolean).join(' '), 321, 471, 514);
  dotted('Declaration relationship', [values.relationship, values.guardian].filter(Boolean).join(' '), 195, 494, 570);
  dotted('Declaration residence', residence, 109, 519, 485);
  dotted('Declaration tehsil', values.tehsil, 718, 519, 117);
  dotted('Declaration sub-division', values.subdivision, 184, 543, 102);
  dotted('Declaration district', values.district, 345, 543, 123);
  put(two, 'Declaration date', values.declareDate, [132, 878, 280]);
  put(two, 'Declaration place', values.declarePlace, [135, 901, 278]);
  put(two, 'Declaration name', values.name, [472, 901, 362]);
  put(two, 'Declaration address', residence, [486, 923, 347]);
  if (values.consent === 'No') {
    for (const y of [760, 784, 808]) two.drawLine({
      start: { x: 60, y: two.getHeight() - y / s }, end: { x: 539, y: two.getHeight() - y / s }, thickness: 1, color: navy,
    });
  }

  let addendum;
  let y;
  const newPage = () => {
    addendum = doc.addPage([595.25, 842]);
    addendum.drawText('PM-KISAN application addendum', { x: 52, y: 790, size: 18, font: bold, color: navy });
    addendum.drawText(`Applicant: ${(values.name || '').slice(0, 55)}`, { x: 52, y: 765, size: 10, font, color: navy });
    y = 737;
  };
  for (const [label, value] of extras) {
    if (!addendum || y < 100) newPage();
    addendum.drawText(label, { x: 52, y, size: 11, font: bold, color: navy });
    y -= 18;
    for (const line of wrap(value, font, 10, 490)) {
      if (y < 70) newPage();
      addendum.drawText(line, { x: 52, y, size: 10, font, color: navy });
      y -= 15;
    }
    y -= 12;
  }
  return doc.save();
}
