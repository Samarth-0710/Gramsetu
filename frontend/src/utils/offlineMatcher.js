export const SAMPLE_FAMILY_PROMPTS = [
  {
    id: 'mysuru-farmer',
    title: 'Farmer Family in Mysuru',
    tag: 'Agriculture · Woman Head · Students · Senior',
    transcript:
      'We are a BPL farmer family in Mysuru with 2 acres of land. My wife is a homemaker, we have two school-going children including a daughter in college, and an elderly grandmother.',
  },
  {
    id: 'rural-homemaker',
    title: 'Rural Homemaker & Kids',
    tag: 'BPL Ration · Gruha Lakshmi · Jyothi · Ujjwala',
    transcript:
      'I am a rural homemaker with a BPL ration card. We live in a small house with domestic electricity, use LPG gas cylinder, and have a school-going child.',
  },
  {
    id: 'unemployed-graduate',
    title: 'Unemployed Graduate Student',
    tag: 'Yuvanidhi · Degree & Diploma Youth',
    transcript:
      'I completed my B.Sc degree last year in Karnataka and am currently unemployed looking for a job. My younger sister is in diploma college.',
  },
];

export const MEMBER_GROUP_ORDER = [
  'Woman Head',
  'Farmer / Head of Family',
  'Student / Youth',
  'Senior Citizen',
  'Household',
];

const SCHEME_CATALOG = [
  {
    id: 'gruha-lakshmi',
    scheme_name: 'Gruha Lakshmi',
    member_group: 'Woman Head',
    annual_benefit: 24000,
    benefit_display: '₹24,000/yr (₹2,000/mo)',
    sla_days: 21,
    required_documents: [
      'Aadhaar Card (Woman Head)',
      'BPL / Antyodaya Ration Card',
      'Aadhaar-Seeded Bank Passbook',
    ],
    supports_voice_form: false,
  },
  {
    id: 'pm-kisan',
    scheme_name: 'PM-KISAN',
    member_group: 'Farmer / Head of Family',
    annual_benefit: 6000,
    benefit_display: '₹6,000/yr (₹2,000 x 3 installments)',
    sla_days: 30,
    required_documents: [
      'Aadhaar Card',
      'RTC / Pahani / Land Record',
      'Aadhaar-Seeded Bank Account',
    ],
    supports_voice_form: true,
  },
  {
    id: 'raitha-vidya-nidhi',
    scheme_name: 'Raitha Vidya Nidhi',
    member_group: 'Student / Youth',
    annual_benefit: 11000,
    benefit_display: 'Up to ₹11,000/yr Scholarship',
    sla_days: 30,
    required_documents: [
      'Student Aadhaar Card',
      'Farmer Parent FRUITS / Land ID',
      'School / College Bonafide & Marks Card',
      'Bank Passbook',
    ],
    supports_voice_form: false,
  },
  {
    id: 'yuvanidhi',
    scheme_name: 'Yuvanidhi',
    member_group: 'Student / Youth',
    annual_benefit: 36000,
    benefit_display: '₹36,000/yr (₹3,000/mo Graduate · ₹1,500/mo Diploma)',
    sla_days: 30,
    required_documents: [
      'Aadhaar Card',
      'Degree / Diploma Certificate',
      'Karnataka Domicile Proof',
      'Bank Passbook',
    ],
    supports_voice_form: false,
  },
  {
    id: 'sandhya-suraksha',
    scheme_name: 'Sandhya Suraksha',
    member_group: 'Senior Citizen',
    annual_benefit: 14400,
    benefit_display: '₹14,400/yr (₹1,200/mo Pension)',
    sla_days: 25,
    required_documents: [
      'Senior Citizen Aadhaar Card',
      'Age Proof (65+ yrs)',
      'BPL / Income Certificate',
      'Bank Passbook',
    ],
    supports_voice_form: false,
  },
  {
    id: 'gruha-jyothi',
    scheme_name: 'Gruha Jyothi',
    member_group: 'Household',
    annual_benefit: 12000,
    benefit_display: 'Up to ₹12,000/yr value (Free up to 200 units)',
    sla_days: 15,
    required_documents: [
      'Electricity RR / Consumer Account ID',
      'Aadhaar Card',
    ],
    supports_voice_form: false,
  },
  {
    id: 'anna-bhagya',
    scheme_name: 'Anna Bhagya',
    member_group: 'Household',
    annual_benefit: 8400,
    benefit_display: '₹8,400/yr est. (Free Ration & DBT Support)',
    sla_days: 21,
    required_documents: [
      'BPL / Antyodaya Ration Card',
      'Family Aadhaar e-KYC',
      'Head of Family Bank Passbook',
    ],
    supports_voice_form: false,
  },
  {
    id: 'pm-ujjwala',
    scheme_name: 'PM Ujjwala',
    member_group: 'Woman Head',
    annual_benefit: 3600,
    benefit_display: '₹3,600/yr LPG Refill Subsidy + Connection',
    sla_days: 21,
    required_documents: [
      'Woman Aadhaar Card',
      'BPL Ration Card',
      'LPG Consumer Book / Bank Passbook',
    ],
    supports_voice_form: false,
  },
];

function hasAny(text, terms) {
  return terms.some(term => text.includes(term));
}

export function matchHouseholdOffline(transcript) {
  const lowered = String(transcript || '').toLowerCase();

  const bpl = hasAny(lowered, [
    'bpl', 'below poverty', 'low income', 'poor', 'ration card', 'antyodaya',
    'ಬಿಪಿಎಲ್', 'ಪಡಿತರ', 'ಬಡ', 'बीपीएल', 'राशन कार्ड', 'गरीब',
  ]);
  const farmer = hasAny(lowered, [
    'farmer', 'farm', 'agricultur', 'acre', 'hectare', 'land', 'crop', 'paddy', 'mysuru',
    'ರೈತ', 'ಕೃಷಿ', 'ಎಕರೆ', 'ಜಮೀನು', 'ಭೂಮಿ', 'किसान', 'खेती', 'एकड़', 'जमीन', 'ज़मीन',
  ]);
  const womanHead = hasAny(lowered, [
    'wife', 'homemaker', 'housewife', 'mother', 'woman', 'female', 'widow',
    'ಮಹಿಳೆ', 'ಗೃಹಿಣಿ', 'ಹೆಂಡತಿ', 'ತಾಯಿ', 'ಪತ್ನಿ', 'महिला', 'गृहिणी', 'पत्नी', 'माँ', 'माता',
  ]);
  const student = hasAny(lowered, [
    'student', 'school', 'college', 'daughter', 'son', 'children', 'child', 'kid', 'diploma',
    'degree', 'graduate', 'b.sc', 'bsc', 'b.com', 'b.e', 'btech', 'study',
    'ವಿದ್ಯಾರ್ಥಿ', 'ಶಾಲೆ', 'ಕಾಲೇಜು', 'ಮಗಳು', 'ಮಗ', 'ಮಕ್ಕಳು', 'ಪದವಿ', 'ಡಿಪ್ಲೊಮಾ',
    'छात्र', 'स्कूल', 'कॉलेज', 'बेटी', 'बेटा', 'बच्चे', 'स्नातक', 'डिप्लोमा',
  ]);
  const unemployedGrad = hasAny(lowered, [
    'unemployed', 'looking for a job', 'jobless', 'graduate', 'degree', 'b.sc', 'bsc', 'diploma',
    'ನಿರುದ್ಯೋಗಿ', 'ಕೆಲಸ', 'ಪದವಿ', 'बेरोजगार', 'नौकरी', 'स्नातक',
  ]);
  const senior = hasAny(lowered, [
    'elderly', 'grandmother', 'grandfather', 'senior', 'old age', 'aged', 'retired', 'pension',
    'ಅಜ್ಜಿ', 'ಅಜ್ಜ', 'ವೃದ್ಧ', 'ಹಿರಿಯ', 'ಪಿಂಚಣಿ', 'बुजुर्ग', 'दादी', 'दादा', 'नानी', 'नाना', 'पेंशन',
  ]);
  const electricity = hasAny(lowered, [
    'electricity', 'power', 'meter', 'house', 'home', 'domestic',
    'ವಿದ್ಯುತ್', 'ಮನೆ', 'ಕರೆಂಟ್', 'बिजली', 'घर',
  ]);
  const lpg = hasAny(lowered, [
    'lpg', 'gas', 'cylinder', 'cooking', 'stove',
    'ಗ್ಯಾಸ್', 'ಸಿಲಿಂಡರ್', 'ಅಡುಗೆ', 'गैस', 'सिलेंडर', 'रसोई',
  ]);

  const reasons = {};
  if (womanHead || bpl) {
    reasons['gruha-lakshmi'] = womanHead
      ? 'Woman head / homemaker identified in a BPL or eligible household.'
      : 'BPL ration-card household eligible under woman head of family.';
  }
  if (farmer) {
    reasons['pm-kisan'] = 'Cultivable landholding / farmer status detected in household details.';
    if (student) {
      reasons['raitha-vidya-nidhi'] = 'Farmer family with school or college-going children.';
    }
  }
  if (unemployedGrad) {
    reasons['yuvanidhi'] = 'Recent degree / diploma graduate seeking employment in Karnataka.';
  }
  if (senior) {
    reasons['sandhya-suraksha'] = 'Elderly / senior family member eligible for Karnataka social security pension.';
  }
  if (electricity || bpl || womanHead || farmer) {
    reasons['gruha-jyothi'] = 'Domestic household eligible for free power subsidy up to 200 units/month.';
  }
  if (bpl) {
    reasons['anna-bhagya'] = 'BPL / ration-card household eligible for monthly foodgrain & DBT support.';
  }
  if (lpg || (womanHead && bpl)) {
    reasons['pm-ujjwala'] = 'BPL / rural woman household using or needing subsidized LPG cooking gas.';
  }

  if (!Object.keys(reasons).length) {
    reasons['gruha-jyothi'] = 'Baseline domestic electricity subsidy available for Karnataka households.';
    reasons['gruha-lakshmi'] = 'Check eligibility for woman head of household monthly assistance.';
  }

  const matched_schemes = SCHEME_CATALOG
    .filter(item => reasons[item.id])
    .map(item => ({ ...item, eligibility_reason: reasons[item.id] }));

  const total_annual_benefit = matched_schemes.reduce((sum, s) => sum + s.annual_benefit, 0);
  return {
    matched_schemes,
    total_annual_benefit,
    detected_attributes: {
      bpl,
      farmer,
      woman_head: womanHead,
      student,
      unemployed_graduate: unemployedGrad,
      senior,
      electricity,
      lpg,
    },
  };
}
