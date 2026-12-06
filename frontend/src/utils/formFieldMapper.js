const DOC_LABELS = {
  aadhaar: 'Aadhaar',
  pan: 'PAN',
  caste: 'Caste Certificate',
  income: 'Income Certificate',
  passbook: 'Bank Passbook',
};

export function coerceIncomeToPmjdySlab(rawIncome) {
  const num = Number(String(rawIncome || '').replace(/[^\d.]/g, ''));
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num <= 100000) return 'Up to ₹1,00,000';
  if (num <= 250000) return '₹1,00,001 – ₹2,50,000';
  if (num <= 500000) return '₹2,50,001 – ₹5,00,000';
  return 'Above ₹5,00,000';
}

export function coerceSocialCategoryForScheme(rawCat, scheme) {
  const val = String(rawCat || '').trim();
  if (!val) return '';
  const field = (scheme?.fields || []).find(f => f.id === 'social_category');
  const options = field?.options || [];
  if (!options.length) return val;
  if (options.includes(val)) return val;
  if (/category|obc/i.test(val)) {
    return options.find(opt => /obc/i.test(opt)) || options[0];
  }
  if (/sc/i.test(val)) return options.find(opt => /^sc$/i.test(opt)) || val;
  if (/st/i.test(val)) return options.find(opt => /^st$/i.test(opt)) || val;
  return options.find(opt => opt.toLowerCase().includes(val.toLowerCase())) || val;
}

export function mapDocumentsToSchemeFields(scheme, confirmedDocs, existingValues = {}, existingSources = {}) {
  const nextValues = { ...existingValues };
  const nextSources = { ...existingSources };

  for (const field of scheme?.fields || []) {
    const preferredOrder = field.autoFrom?.length
      ? field.autoFrom
      : ['aadhaar', 'caste', 'income', 'pan', 'passbook'];

    for (const docKey of preferredOrder) {
      const docEntry = confirmedDocs?.[docKey];
      if (!docEntry?.fields) continue;
      const extracted = docEntry.fields;

      let candidate = extracted[field.id];
      if (field.id === 'annual_income_slab' && !candidate && extracted.annual_income) {
        candidate = coerceIncomeToPmjdySlab(extracted.annual_income);
      }
      if (field.id === 'social_category') {
        const rawCat = candidate || extracted.caste_category;
        if (rawCat) candidate = coerceSocialCategoryForScheme(rawCat, scheme);
      }

      if (candidate !== undefined && String(candidate).trim()) {
        // Auto-fill if empty or previously auto-filled
        const prevSource = nextSources[field.id];
        if (!String(nextValues[field.id] || '').trim() || prevSource?.kind === 'auto') {
          nextValues[field.id] = String(candidate).trim();
          nextSources[field.id] = {
            kind: 'auto',
            docKey,
            label: `Auto-filled from ${DOC_LABELS[docKey] || docKey}`,
          };
        }
        break;
      }
    }
  }

  return { values: nextValues, provenance: nextSources };
}

export function carryFieldsAcrossSchemes(sourceValues, sourceProvenance, targetScheme) {
  const nextValues = {};
  const nextSources = {};

  for (const field of targetScheme?.fields || []) {
    let carried = sourceValues?.[field.id];
    if (field.id === 'annual_income_slab' && !carried && sourceValues?.annual_income) {
      carried = coerceIncomeToPmjdySlab(sourceValues.annual_income);
    }
    if (field.id === 'social_category' && carried) {
      carried = coerceSocialCategoryForScheme(carried, targetScheme);
    }
    if (carried !== undefined && String(carried).trim()) {
      nextValues[field.id] = String(carried).trim();
      nextSources[field.id] = sourceProvenance?.[field.id] || {
        kind: 'manual',
        label: 'Carried across schemes',
      };
    }
  }

  return { values: nextValues, provenance: nextSources };
}
