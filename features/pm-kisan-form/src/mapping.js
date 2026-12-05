import { questions } from './schema.js';
import { normalize, validate } from './validation.js';

export function extractCandidates(text, slot, confidence = null) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const labeled = regex => lines.map(line => line.match(regex)?.[1]?.trim()).find(Boolean);
  const joined = lines.join(' ');
  const addressIndex = lines.findIndex(line => /^(?:address|ವಿಳಾಸ)\s*:/i.test(line));
  const address = addressIndex < 0 ? undefined : [
    lines[addressIndex].replace(/^[^:]+:\s*/, ''),
    ...lines.slice(addressIndex + 1).slice(0, 5).filter(line => !/^(?:VID|www\.|help@|Unique Identification|Election Commission|\d{4}\s+\d{4}\s+\d{4})/i.test(line)),
  ].filter(Boolean).join(', ');
  const voter = slot.startsWith('voter');
  const found = {
    name: labeled(/^(?:name|elector(?:'s)? name|ಹೆಸರು)\s*:\s*(.+)/i),
    dob: joined.match(/(?:DOB|date of birth|ಜನ್ಮ ದಿನಾಂಕ)\s*[:.]?\s*(\d{1,2}[/.-]\d{1,2}[/.-]\d{4})/i)?.[1],
    age: labeled(/^age\s*(?:as on[^:]*)?:\s*(\d{1,3})\b/i) ||
      (joined.match(/(?:year of birth|yob)\s*:?\s*(\d{4})/i)?.[1]?.concat(' (year of birth)')),
    gender: labeled(/^(?:(?:gender|sex)\s*:\s*)?(transgender|female|male|ಪುರುಷ|ಮಹಿಳೆ|ತೃತೀಯ ಲಿಂಗ)\b/i) ||
      labeled(/^(ಪುರುಷ|ಮಹಿಳೆ|ತೃತೀಯ ಲಿಂಗ)$/),
    aadhaar: voter ? undefined : joined.match(/\b[2-9]\d{3}[- ]?\d{4}[- ]?\d{4}\b/)?.[0],
    cardNo: voter ? joined.match(/\b[A-Z]{3}\s?\d{7}\b/i)?.[0] : undefined,
    address,
    pin: address?.match(/\b[1-9]\d{5}\b/)?.[0],
  };
  if (!found.name && slot === 'aadhaarFront') {
    const dobIndex = lines.findIndex(line => /(?:DOB|birth|yob)\s*[:.]/i.test(line));
    const previous = lines[dobIndex - 1];
    if (previous && /^[\p{L} .'-]+$/u.test(previous) && !/government|india|aadhaar|authority/i.test(previous)) found.name = previous;
  }
  return Object.entries(found).filter(([, value]) => value).map(([id, value]) => {
    const field = questions({ idProof: 'Voter ID' }).find(f => f.id === id);
    return { id, value: field ? normalize(field, value) : value, source: slot, confidence };
  });
}

export function candidateGroups(candidates) {
  const groups = Map.groupBy(candidates, item => item.id);
  return [...groups].map(([id, items]) => ({
    id, items,
    conflict: new Set(items.map(item => item.value.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, ''))).size > 1,
  }));
}

export function applyCandidate(values, id, raw) {
  const voter = id === 'cardNo';
  const next = voter ? { ...values, idProof: 'Voter ID' } : { ...values };
  const field = questions(next).find(f => f.id === id);
  if (!field) throw new Error('Use this as a reference and enter the exact date of birth manually.');
  const value = normalize(field, raw);
  const error = validate(field, value, next);
  if (error) throw new Error(error);
  return { ...next, [id]: value };
}

export function reviewedData(values) {
  const active = questions(values).filter(f => f.id !== 'accountAgain' && values[f.id]);
  const result = { version: 1, answers: {}, family: [], land: [] };
  for (const { id } of active) {
    const [key, index, column] = id.split('.');
    if (column) (result[key][Number(index)] ??= {})[column] = values[id];
    else result.answers[id] = values[id];
  }
  return result;
}
