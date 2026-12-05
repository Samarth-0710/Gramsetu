const field = (id, en, kn, rule = 'text', options) => ({ id, en, kn, rule, options });
const yesNo = (id, en, kn) => field(id, en, kn, 'choice', ['Yes', 'No']);
const date = (id, en, kn) => field(id, en, kn, 'date');

export const familyFields = [
  field('name', 'Family member name', 'ಕುಟುಂಬದ ಸದಸ್ಯರ ಹೆಸರು'),
  date('dob', 'Family member date of birth', 'ಕುಟುಂಬದ ಸದಸ್ಯರ ಜನ್ಮ ದಿನಾಂಕ'),
  field('aadhaar', 'Family member Aadhaar', 'ಕುಟುಂಬದ ಸದಸ್ಯರ ಆಧಾರ್ ಸಂಖ್ಯೆ', 'aadhaar'),
  field('relation', 'Relationship to applicant', 'ಅರ್ಜಿದಾರರೊಂದಿಗಿನ ಸಂಬಂಧ'),
  yesNo('hasLand', 'Does this member hold land in their name?', 'ಈ ಸದಸ್ಯರ ಹೆಸರಿನಲ್ಲಿ ಜಮೀನು ಇದೆಯೇ?'),
];
export const landFields = [
  field('pattadar', 'Pattadar name', 'ಪಟ್ಟಾದಾರರ ಹೆಸರು'),
  field('village', 'Revenue village', 'ಕಂದಾಯ ಗ್ರಾಮದ ಹೆಸರು'),
  field('dag', 'CS DAG number (if applicable)', 'ಸಿ ಎಸ್ ಡಾಗ್ ಸಂಖ್ಯೆ (ಅನ್ವಯಿಸಿದರೆ)'),
  field('patta', 'Patta number (if applicable)', 'ಪಟ್ಟಾ ಸಂಖ್ಯೆ (ಅನ್ವಯಿಸಿದರೆ)'),
  field('area', 'Area of holding or share in hectares', 'ಹಿಡುವಳಿ ಅಥವಾ ಪಾಲಿನ ವಿಸ್ತೀರ್ಣ ಹೆಕ್ಟೇರ್‌ಗಳಲ್ಲಿ', 'area'),
  field('coOwners', 'Co-pattadars and their shares (if joint)', 'ಜಂಟಿ ಹಿಡುವಳಿಯಾದರೆ ಸಹ ಪಟ್ಟಾದಾರರು ಮತ್ತು ಅವರ ಪಾಲುಗಳು'),
];
const rows = (type, count, fields) => Array.from({ length: count }, (_, i) =>
  fields.map(f => ({ ...f, id: `${type}.${i}.${f.id}`,
    en: `${type === 'family' ? 'Family' : 'Land'} row ${i + 1}: ${f.en}`,
    kn: `${type === 'family' ? 'ಕುಟುಂಬ' : 'ಜಮೀನು'} ಸಾಲು ${i + 1}: ${f.kn}`,
    optional: ['dag', 'patta', 'coOwners'].includes(f.id) }))).flat();

export function questions(values = {}) {
  return [
    ['Location', [
      field('district', 'District', 'ಜಿಲ್ಲೆಯ ಹೆಸರು'),
      field('subdivision', 'Sub-division', 'ಉಪವಿಭಾಗದ ಹೆಸರು'),
      field('tehsil', 'Circle or tehsil', 'ವೃತ್ತ ಅಥವಾ ತಾಲ್ಲೂಕು'),
      field('block', 'Block', 'ಬ್ಲಾಕ್ ಹೆಸರು'),
      field('village', 'Municipality, gram panchayat or village', 'ಪುರಸಭೆ, ಗ್ರಾಮ ಪಂಚಾಯಿತಿ ಅಥವಾ ಗ್ರಾಮದ ಹೆಸರು'),
    ]],
    ['Applicant', [
      field('name', 'Farmer’s full name', 'ರೈತರ ಪೂರ್ಣ ಹೆಸರು'),
      date('dob', 'Date of birth', 'ಜನ್ಮ ದಿನಾಂಕ'),
      field('gender', 'Gender', 'ಲಿಂಗ', 'choice', ['Male', 'Female', 'Transgender']),
      field('marital', 'Marital status', 'ವೈವಾಹಿಕ ಸ್ಥಿತಿ'),
      field('guardian', 'Father’s or husband’s name', 'ತಂದೆ ಅಥವಾ ಗಂಡನ ಹೆಸರು'),
      field('mobile', 'Mobile number', 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ', 'mobile'),
      { ...field('idProof', 'Other ID proof submitted', 'ಸಲ್ಲಿಸಿದ ಇತರ ಗುರುತಿನ ಚೀಟಿ', 'choice', ['Voter ID', 'Driving licence', 'NREGA job card', 'Other']), optional: true },
      ...(values.idProof ? [field('cardNo', 'ID card number', 'ಗುರುತಿನ ಚೀಟಿ ಸಂಖ್ಯೆ', values.idProof === 'Voter ID' ? 'epic' : 'text')] : []),
      { ...field('aadhaar', 'Aadhaar number (if available)', 'ಆಧಾರ್ ಸಂಖ್ಯೆ (ಲಭ್ಯವಿದ್ದರೆ)', 'aadhaar'), optional: Boolean(values.idProof) },
      field('address', 'Residential address', 'ವಾಸದ ವಿಳಾಸ'),
      field('pin', 'PIN code', 'ಪಿನ್ ಕೋಡ್', 'pin'),
      field('category', 'Category', 'ವರ್ಗ', 'choice', ['SC', 'ST', 'OBC', 'General']),
    ]],
    ['Family', [
      field('familyCount', 'Number of family members to list (0–50)', 'ಪಟ್ಟಿಗೆ ಸೇರಿಸಬೇಕಾದ ಕುಟುಂಬದ ಸದಸ್ಯರ ಸಂಖ್ಯೆ (ಸೊನ್ನೆಯಿಂದ ಐವತ್ತು)', 'count'),
      ...rows('family', Number(values.familyCount) || 0, familyFields),
    ]],
    ['Land', [
      field('landType', 'Type of collective land holding', 'ಸಾಮೂಹಿಕ ಜಮೀನಿನ ಹಿಡುವಳಿಯ ವಿಧ', 'choice', ['Community Based', 'Private', 'None']),
      ...(values.landType && values.landType !== 'None' ? [
        field('landCount', 'Number of land holdings or shares (1–50)', 'ಜಮೀನಿನ ಹಿಡುವಳಿ ಅಥವಾ ಪಾಲುಗಳ ಸಂಖ್ಯೆ (ಒಂದರಿಂದ ಐವತ್ತು)', 'positiveCount'),
        ...rows('land', Number(values.landCount) || 0, landFields),
      ] : []),
    ]],
    ['Bank', [
      field('branch', 'Bank name and branch', 'ಬ್ಯಾಂಕಿನ ಹೆಸರು ಮತ್ತು ಶಾಖೆ'),
      field('holder', 'Account holder name', 'ಖಾತೆದಾರರ ಹೆಸರು'),
      field('ifsc', 'IFSC code', 'ಐ ಎಫ್ ಎಸ್ ಸಿ ಕೋಡ್', 'ifsc'),
      field('account', 'Account number', 'ಬ್ಯಾಂಕ್ ಖಾತೆ ಸಂಖ್ಯೆ', 'account'),
      field('accountAgain', 'Re-enter the account number', 'ಖಾತೆ ಸಂಖ್ಯೆಯನ್ನು ಮತ್ತೆ ನಮೂದಿಸಿ', 'accountAgain'),
    ]],
    ['Exclusions', [
      yesNo('ex1', 'Is anyone in the family a former or current holder of a constitutional post?', 'ಕುಟುಂಬದಲ್ಲಿ ಯಾರಾದರೂ ಹಿಂದೆ ಅಥವಾ ಈಗ ಸಾಂವಿಧಾನಿಕ ಹುದ್ದೆ ಹೊಂದಿದ್ದಾರೆಯೇ?'),
      yesNo('ex2', 'Is anyone in the family a serving or retired Class I, II or III officer or employee of central or state government, a PSU, a local body or an autonomous government institution?', 'ಕುಟುಂಬದಲ್ಲಿ ಯಾರಾದರೂ ಕೇಂದ್ರ ಅಥವಾ ರಾಜ್ಯ ಸರ್ಕಾರ, ಸಾರ್ವಜನಿಕ ಉದ್ಯಮ, ಸ್ಥಳೀಯ ಸಂಸ್ಥೆ ಅಥವಾ ಸ್ವಾಯತ್ತ ಸರ್ಕಾರಿ ಸಂಸ್ಥೆಯ ವರ್ಗ ಒಂದು, ಎರಡು ಅಥವಾ ಮೂರರ ಹಾಲಿ ಅಥವಾ ನಿವೃತ್ತ ಅಧಿಕಾರಿ ಅಥವಾ ಉದ್ಯೋಗಿಯೇ?'),
      yesNo('ex3', 'Does anyone in the family receive a monthly pension of more than 10,000 rupees?', 'ಕುಟುಂಬದಲ್ಲಿ ಯಾರಾದರೂ ತಿಂಗಳಿಗೆ ಹತ್ತು ಸಾವಿರ ರೂಪಾಯಿಗಿಂತ ಹೆಚ್ಚು ಪಿಂಚಣಿ ಪಡೆಯುತ್ತಾರೆಯೇ?'),
      yesNo('ex4', 'Does anyone in the family pay income tax?', 'ಕುಟುಂಬದಲ್ಲಿ ಯಾರಾದರೂ ಆದಾಯ ತೆರಿಗೆ ಪಾವತಿಸುತ್ತಾರೆಯೇ?'),
      yesNo('ex5', 'Is anyone in the family a former or current minister, state minister, MP, MLA, mayor or Zila Parishad chairperson?', 'ಕುಟುಂಬದಲ್ಲಿ ಯಾರಾದರೂ ಹಿಂದೆ ಅಥವಾ ಈಗ ಸಚಿವರು, ರಾಜ್ಯ ಸಚಿವರು, ಸಂಸದರು, ಶಾಸಕರು, ಮೇಯರ್ ಅಥವಾ ಜಿಲ್ಲಾ ಪರಿಷತ್ ಅಧ್ಯಕ್ಷರಾಗಿದ್ದಾರೆಯೇ?'),
      yesNo('ex6', 'Is anyone in the family a doctor, engineer, lawyer, chartered accountant or architect registered with a professional body?', 'ಕುಟುಂಬದಲ್ಲಿ ಯಾರಾದರೂ ವೃತ್ತಿಪರ ಸಂಸ್ಥೆಯಲ್ಲಿ ನೋಂದಾಯಿತ ವೈದ್ಯರು, ಎಂಜಿನಿಯರ್, ವಕೀಲರು, ಚಾರ್ಟರ್ಡ್ ಅಕೌಂಟೆಂಟ್ ಅಥವಾ ವಾಸ್ತುಶಿಲ್ಪಿಯೇ?'),
    ]],
    ['Declaration', [
      field('salutation', 'Declaration title', 'ಘೋಷಣೆಯ ಸಂಬೋಧನೆ', 'choice', ['Shri', 'Smt', 'Km']),
      field('relationship', 'Declaration relationship', 'ಘೋಷಣೆಯಲ್ಲಿ ಸಂಬಂಧ', 'choice', ['Son of', 'Daughter of', 'Wife of', 'Husband of']),
      date('declareDate', 'Declaration date', 'ಘೋಷಣೆಯ ದಿನಾಂಕ'),
      field('declarePlace', 'Place of declaration', 'ಘೋಷಣೆಯ ಸ್ಥಳ'),
      yesNo('consent', 'Do you give the consent described in paragraph 4 of the declaration?', 'ಘೋಷಣೆಯ ನಾಲ್ಕನೇ ಪ್ಯಾರಾದಲ್ಲಿ ವಿವರಿಸಿದ ಸಮ್ಮತಿಯನ್ನು ನೀಡುತ್ತೀರಾ?'),
    ]],
  ].flatMap(([group, fields]) => fields.map(f => ({ ...f, group })));
}

export const isSensitive = f => ['aadhaar', 'account', 'accountAgain'].includes(f.rule);
export const mask = value => value ? '•••• ' + value.slice(-4) : '';
