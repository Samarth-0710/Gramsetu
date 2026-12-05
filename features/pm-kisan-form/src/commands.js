const commands = {
  confirm: [
    'confirm', 'confirmed', 'confirm answer',
    'ದೃಢೀಕರಿಸಿ', 'ಖಚಿತಪಡಿಸಿ', 'ಸರಿ',
    'कन्फर्म', 'पुष्टि', 'सही है', 'ठीक है',
    'నిర్ధారించు', 'సరే',
  ],
  correct: [
    'correct', 'correct answer', 'retry',
    'ತಿದ್ದು', 'ತಿದ್ದಿ', 'ಸರಿಪಡಿಸಿ',
    'दोबारा', 'बदलो', 'सुधारो',
    'మార్చు', 'సవరించు',
  ],
  repeat: [
    'repeat',
    'ಮತ್ತೊಮ್ಮೆ', 'ಮತ್ತೆ ಹೇಳಿ',
    'दोहराएं', 'फिर से बोलो',
    'మళ్ళీ చెప్పు',
  ],
  skip: [
    'skip',
    'ಬಿಟ್ಟುಬಿಡಿ',
    'छोड़ें', 'छोड़ो',
    'స్కిప్', 'వదిలేయ్',
  ],
  back: [
    'back', 'go back',
    'ಹಿಂದೆ',
    'पीछे', 'वापस',
    'వెనక్కి',
  ],
  pause: [
    'pause',
    'ವಿರಾಮ', 'ನಿಲ್ಲಿಸಿ',
    'रुको', 'विराम',
    'ఆపు', 'ఆగు',
  ],
  continue: [
    'continue', 'resume',
    'ಮುಂದುವರಿಸಿ',
    'जारी रखें', 'आगे बढ़ो',
    'కొనసాగించు',
  ],
};

const confirmYes = new Set([
  'yes', 'yeah', 'yep', 'yup', 'ok', 'okay', 'confirm', 'confirmed',
  'haudu', 'houdu', 'howdu', 'sare', 'sari', 'avunu', 'haan', 'han', 'ji', 'theek',
  'ಹೌದು', 'ಸರಿ',
  'हाँ', 'हां', 'जी', 'जी हाँ', 'ठीक है', 'सही है',
  'అవును', 'సరే', 'ఒకే',
]);

const confirmNo = new Set([
  'no', 'nope', 'nah', 'wrong', 'incorrect', 'retry', 'change',
  'illa', 'ledu', 'kadu', 'kaadu', 'nahi', 'nahin', 'na',
  'ಇಲ್ಲ', 'ತಪ್ಪು',
  'नहीं', 'गलत',
  'కాదు', 'లేదు', 'తప్పు',
]);

export function command(text, confirming) {
  const word = String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[.!?,।]+$/g, '')
    .trim();
  if (!word) return undefined;
  if (confirming) {
    if (confirmYes.has(word)) return 'confirm';
    if (confirmNo.has(word)) return 'correct';
  }
  const exact = Object.keys(commands).find(k => commands[k].includes(word));
  if (exact) return exact;
  if (confirming) {
    const tokens = word.split(/\s+/);
    if (tokens.some(t => confirmYes.has(t)) && !tokens.some(t => confirmNo.has(t))) return 'confirm';
    if (tokens.some(t => confirmNo.has(t))) return 'correct';
  }
  return undefined;
}

const digitWords = {
  en: 'zero one two three four five six seven eight nine',
  kn: 'ಸೊನ್ನೆ ಒಂದು ಎರಡು ಮೂರು ನಾಲ್ಕು ಐದು ಆರು ಏಳು ಎಂಟು ಒಂಬತ್ತು',
  hi: 'शून्य एक दो तीन चार पांच छह सात आठ नौ',
  te: 'సున్నా ఒకటి రెండు మూడు నాలుగు ఐదు ఆరు ఏడు ఎనిమిది తొమ్మిది',
};

export function readback(value, lang = 'en') {
  const short = String(lang).split('-')[0].toLowerCase();
  const names = (digitWords[short] || digitWords.en).split(' ');
  return String(value).replace(/\d/g, d => ' ' + names[Number(d)] + ' ').replace(/ +/g, ' ').trim();
}
