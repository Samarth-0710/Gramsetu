import { questions } from './schema.js';

const spokenDigits = { zero:0, one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9,
  'ಸೊನ್ನೆ':0, 'ಒಂದು':1, 'ಎರಡು':2, 'ಮೂರು':3, 'ನಾಲ್ಕು':4, 'ಐದು':5, 'ಆರು':6, 'ಏಳು':7, 'ಎಂಟು':8, 'ಒಂಬತ್ತು':9 };
const choices = { 'ಹೌದು':'Yes', 'ಇಲ್ಲ':'No', 'ಪುರುಷ':'Male', 'ಮಹಿಳೆ':'Female', 'ತೃತೀಯ ಲಿಂಗ':'Transgender',
  'ಖಾಸಗಿ':'Private', 'ಸಮುದಾಯ ಆಧಾರಿತ':'Community Based', 'ಯಾವುದೂ ಇಲ್ಲ':'None',
  'ಮತದಾರರ ಗುರುತಿನ ಚೀಟಿ':'Voter ID', 'ಸಾಮಾನ್ಯ':'General', 'ಶ್ರೀ':'Shri', 'ಶ್ರೀಮತಿ':'Smt',
  'ಕುಮಾರಿ':'Km', 'ಮಗ':'Son of', 'ಮಗಳು':'Daughter of', 'ಪತ್ನಿ':'Wife of', 'ಪತಿ':'Husband of' };
const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
function normalizeDateWords(value) {
  const words = value.toLowerCase().replace(/,/g, '').replace(/(\d)(?:st|nd|rd|th)\b/g, '$1')
    .replace(/\bof\b/g, '').trim().split(/\s+/);
  if (words.length === 3) {
    const parts = words.map(word => spokenDigits[word] ?? word);
    const firstMonth = months.indexOf(parts[0]);
    const secondMonth = months.indexOf(parts[1]);
    if (firstMonth >= 0) return `${parts[1]}/${firstMonth + 1}/${parts[2]}`;
    if (secondMonth >= 0) return `${parts[0]}/${secondMonth + 1}/${parts[2]}`;
    if (parts.every(part => /^\d+$/.test(part))) return parts.join('/');
  }
  return value.replace(/\s*(?:slash|oblique)\s*/gi, '/');
}
export const choiceLabel = (value, lang) => lang === 'kn' ? Object.keys(choices).find(k => choices[k] === value) || value : value;

export function normalize(field, raw) {
  let value = raw.trim().replace(/[೦-೯]/g, digit => String(digit.charCodeAt(0) - 0x0ce6));
  if (field.options) {
    value = value.replace(/[.!?।]+$/, '');
    return choices[value] || field.options.find(option => option.toLowerCase() === value.toLowerCase()) || value;
  }
  if (field.rule === 'date') value = normalizeDateWords(value);
  if (['mobile', 'aadhaar', 'account', 'accountAgain', 'pin', 'date', 'count', 'positiveCount', 'area', 'epic', 'ifsc'].includes(field.rule)) {
    value = value.split(/\s+/).map(word => spokenDigits[word.toLowerCase()] ?? word).join('');
  }
  if (['aadhaar', 'mobile', 'pin', 'account', 'accountAgain', 'date'].includes(field.rule)) value = value.replaceAll('-', field.rule === 'date' ? '/' : '');
  if (field.rule === 'date') {
    const match = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(value);
    if (match) value = `${match[1].padStart(2, '0')}/${match[2].padStart(2, '0')}/${match[3]}`;
  }
  return ['ifsc', 'epic'].includes(field.rule) ? value.toUpperCase() : value;
}

export function validate(field, value, values) {
  if (!value) return field.optional ? '' : 'Enter a value.';
  if (field.options) return field.options.includes(value) ? '' : 'Choose one of the listed answers.';
  switch (field.rule) {
    case 'date': {
      if (!/^\d{2}\/\d{2}\/\d{4}$/.test(value)) return 'Use DD/MM/YYYY.';
      const [day, month, year] = value.split('/').map(Number);
      const date = new Date(year, month - 1, day);
      return year >= 1900 && date.getFullYear() === year && date.getMonth() === month - 1 &&
        date.getDate() === day && date <= new Date() ? '' : 'Enter a valid date that is not in the future.';
    }
    case 'aadhaar': return /^[2-9]\d{11}$/.test(value) ? '' : 'Use 12 digits, starting with 2–9.';
    case 'epic': return /^[A-Z]{3}\d{7}$/.test(value) ? '' : 'Use the standard voter ID format (3 letters and 7 digits).';
    case 'mobile': return /^[6-9]\d{9}$/.test(value) ? '' : 'Use a 10-digit Indian mobile number.';
    case 'pin': return /^[1-9]\d{5}$/.test(value) ? '' : 'Use a six-digit PIN.';
    case 'ifsc': return /^[A-Z]{4}0[A-Z0-9]{6}$/.test(value) ? '' : 'Use an 11-character IFSC (the fifth character is zero).';
    case 'account':
    case 'accountAgain':
      if (!/^\d{6,18}$/.test(value)) return 'Use 6–18 digits.';
      return field.rule === 'accountAgain' && value !== values.account ? 'Account numbers must match.' : '';
    case 'area': return /^\d{1,8}(\.\d{1,6})?$/.test(value) && Number(value) > 0 ? '' : 'Enter a positive area in hectares (up to six decimal places).';
    case 'count':
    case 'positiveCount':
      return /^\d{1,2}$/.test(value) && Number(value) <= 50 && (field.rule === 'count' || Number(value) > 0) ? '' : 'Use a whole number within the stated range.';
    default: return value.length <= 500 ? '' : 'Use 500 characters or fewer.';
  }
}

export function missingFields(values, skipped = new Set(), conflicts = new Set()) {
  return questions(values).filter(f => conflicts.has(f.id) || validate(f, values[f.id], values) ||
    (f.optional && !values[f.id] && !skipped.has(f.id)));
}

export function printErrors(values) {
  return questions(values).filter(f => f.id !== 'accountAgain' && /[^\x20-\x7e]/.test(values[f.id] || ''));
}
