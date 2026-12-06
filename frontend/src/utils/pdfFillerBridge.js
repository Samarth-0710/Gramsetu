import {
  isFixedTemplate,
  previewPdf,
  stampCalibratedPdf,
  stampDynamicPdf,
} from '../../../features/pm-kisan-form/src/pdf.js';
import { renderAllPdfPages } from '../../../features/pm-kisan-form/src/documents.js';
import { scanPdfWithGemini } from '../../../features/pm-kisan-form/src/gemini.js';

export function base64ToUint8Array(base64) {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function toCalibratedPmKisanValues(values = {}) {
  const out = {
    name: values.full_name || '',
    guardian: values.father_spouse_name || '',
    dob: values.dob || '',
    gender: values.gender || '',
    aadhaar: values.aadhaar_number || '',
    mobile: values.mobile_number || '',
    address: [values.house_building, values.street_locality, values.taluk].filter(Boolean).join(', '),
    village: values.street_locality || values.taluk || '',
    tehsil: values.taluk || '',
    block: values.taluk || '',
    district: values.district || '',
    pin: values.pin_code || '',
    category: values.social_category || values.caste_category || '',
    account: values.bank_account_number || '',
    ifsc: values.ifsc_code || '',
    holder: values.full_name || '',
    salutation: String(values.gender || '').toLowerCase() === 'female' ? 'Smt' : 'Shri',
    relationship: String(values.gender || '').toLowerCase() === 'female' ? 'Daughter of' : 'Son of',
    declareDate: new Date().toLocaleDateString('en-GB'),
    declarePlace: values.district || values.taluk || '',
  };
  if (values.land_area_acres) {
    out.landType = 'Private';
    out.landCount = '1';
    out['land.0.pattadar'] = values.full_name || '';
    out['land.0.village'] = out.village;
    out['land.0.area'] = String(values.land_area_acres).replace(/[^\d.]/g, '');
  }
  return out;
}

export async function detectDynamicBoxesIfNeeded(bytes, widgets = []) {
  if (await isFixedTemplate(bytes)) {
    return { isCalibrated: true, dynamicFields: [] };
  }
  if (Array.isArray(widgets) && widgets.length > 0) {
    return { isCalibrated: false, dynamicFields: [] };
  }
  try {
    const pages = await renderAllPdfPages(bytes);
    const pageImages = pages.slice(0, 6).map((canvas, idx) => ({
      page: idx + 1,
      mimeType: 'image/jpeg',
      base64: canvas.toDataURL('image/jpeg', 0.85).split(',')[1],
    }));
    const scanned = await scanPdfWithGemini(pageImages);
    return { isCalibrated: false, dynamicFields: scanned?.fields || [] };
  } catch {
    return { isCalibrated: false, dynamicFields: [] };
  }
}

export async function renderOriginalCalibratedOrDynamicPdf({
  pdfBytes,
  values,
  isCalibrated = false,
  dynamicFields = [],
  renderPreviews = true,
}) {
  let outBytes = pdfBytes;
  if (isCalibrated || (await isFixedTemplate(pdfBytes))) {
    const calibrated = toCalibratedPmKisanValues(values);
    outBytes = renderPreviews
      ? await previewPdf(pdfBytes, calibrated)
      : await stampCalibratedPdf(pdfBytes, calibrated);
  } else if (Array.isArray(dynamicFields) && dynamicFields.length > 0) {
    outBytes = await stampDynamicPdf(pdfBytes, dynamicFields, values);
  } else {
    return null;
  }

  let previewPages = [];
  if (renderPreviews) {
    const canvases = await renderAllPdfPages(outBytes);
    previewPages = canvases.map(c => c.toDataURL('image/png'));
  }
  return { pdfBytes: outBytes, previewPages };
}
