export const LANGUAGES = [
  { code: 'en', name: 'English', nativeName: 'English', speechLocale: 'en-IN' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', speechLocale: 'hi-IN' },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', speechLocale: 'kn-IN' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు', speechLocale: 'te-IN' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', speechLocale: 'ta-IN' },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം', speechLocale: 'ml-IN' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी', speechLocale: 'mr-IN' },
  { code: 'tcu', name: 'Tulu', nativeName: 'ತುಳು', speechLocale: 'kn-IN' },
];

export const LANG_MAP = Object.fromEntries(LANGUAGES.map((l) => [l.code, l]));

export const UI_COPY = {
  en: {
    composerTitle: 'Incoming Household Request',
    composerSub: 'Type or speak in English, Hindi, Kannada, Telugu, Tamil, Malayalam, Marathi, or Tulu (native script or Romanized).',
    runBtn: 'Run Dispatch Agent →',
    placeholder: 'e.g. Guest bathroom tap is leaking, or type in Hindi / ಕನ್ನಡ / తెలుగు / தமிழ் / മലയാളം / मराठी / ತುಳು...',
    regionalPresetLabel: 'Regional Sample',
    autoCommit: 'Auto-commit to today’s schedule',
  },
  hi: {
    composerTitle: 'घरेलू सेवा अनुरोध',
    composerSub: 'हिंदी, इंग्लिश या हिंग्लिश में लिखें या बोलें — ऑटो-ट्रायाज, सुरक्षा जाँच और स्मार्ट शेड्यूलिंग।',
    runBtn: 'डिस्पैच एजेंट चलाएँ →',
    placeholder: 'उदाहरण: आज मेड नहीं आ रही है, घर की सफाई करवानी है और बाथरूम का नल लीक हो रहा है...',
    regionalPresetLabel: 'हिन्दी उदाहरण',
    autoCommit: 'सीधे आज के शेड्यूल में जोड़ें',
  },
  kn: {
    composerTitle: 'ಮನೆ ಸೇವೆ ವಿನಂತಿ',
    composerSub: 'ಕನ್ನಡ, English, हिन्दी ಅಥವಾ Kanglish ನಲ್ಲಿ ಟೈಪ್ ಮಾಡಿ ಅಥವಾ ಮಾತನಾಡಿ.',
    runBtn: 'ಡಿಸ್ಪ್ಯಾಚ್ ಏಜೆಂಟ್ ರನ್ ಮಾಡಿ →',
    placeholder: 'ಉದಾ: ಇವತ್ತು ಮನೆ ಕೆಲಸ ಮಾಡಿ ಮತ್ತು ಬಾತ್‌ರೂಮ್ ನಲ್ಲಿ ಲೀಕ್ ಆಗಿದೆ...',
    regionalPresetLabel: 'ಕನ್ನಡ ಮಾದರಿ',
    autoCommit: 'ಇಂದಿನ ಶೆಡ್ಯೂಲ್‌ಗೆ ಸೇರಿಸಿ',
  },
  te: {
    composerTitle: 'ఇంటి సేవా అభ్యర్థన',
    composerSub: 'తెలుగు, English, हिन्दी లేదా Teluglish లో టైప్ చేయండి లేదా మాట్లాడండి.',
    runBtn: 'డిస్పాచ్ ఏజెంట్ రన్ చేయండి →',
    placeholder: 'ఉదా: ఇవాళ సాయంత్రం వంట చేయండి మరియు కూరగాయలు తీసుకుని రండి...',
    regionalPresetLabel: 'తెలుగు ఉదాహరణ',
    autoCommit: 'నేటి షెడ్యూల్‌లో జత చేయండి',
  },
  ta: {
    composerTitle: 'வீட்டு சேவை கோரிக்கை',
    composerSub: 'தமிழ், English, हिन्दी அல்லது Tanglish இல் தட்டச்சு செய்யவும் அல்லது பேசவும்.',
    runBtn: 'டிஸ்பாட்ச் ஏஜென்ட்டை இயக்கு →',
    placeholder: 'எ.கா: இன்று வீடு சுத்தம் செய்ய ஆள் அனுப்பவும்...',
    regionalPresetLabel: 'தமிழ் மாதிரி',
    autoCommit: 'இன்றைய அட்டவணையில் சேர்க்கவும்',
  },
  ml: {
    composerTitle: 'വീട്ടു സേവന അഭ്യർത്ഥന',
    composerSub: 'മലയാളം, English, हिन्दी അല്ലെങ്കിൽ Manglish ൽ ടൈപ്പ് ചെയ്യുക അല്ലെങ്കിൽ സംസാരിക്കുക.',
    runBtn: 'ഡിസ്പാച്ച് ഏജന്റ് പ്രവർത്തിപ്പിക്കുക →',
    placeholder: 'ഉദാ: അടുക്കളയിൽ ഗ്യാസ് ചോർച്ച മണം വരുന്നുണ്ട്...',
    regionalPresetLabel: 'മലയാളം മാതൃക',
    autoCommit: 'ഇന്നത്തെ ഷെഡ്യൂളിൽ ചേർക്കുക',
  },
  mr: {
    composerTitle: 'घरगुती सेवा विनंती',
    composerSub: 'मराठी, English, हिन्दी किंवा code-mix मध्ये टाइप करा किंवा बोला.',
    runBtn: 'डिस्पॅच एजंट चालवा →',
    placeholder: 'उदा: बाथरूमचा नळ लीक आहे आणि स्विच बोर्डमधून धूर येत आहे...',
    regionalPresetLabel: 'मराठी उदाहरण',
    autoCommit: 'आजच्या वेळापत्रकात जोडा',
  },
  tcu: {
    composerTitle: 'ಇಲ್ಲದ ಸೇವೆ ವಿನಂತಿ',
    composerSub: 'ತುಳು, ಕನ್ನಡ, English ಅತ್ತಂಡ हिन्दी ಡ್ ಟೈಪ್ ಮಲ್ಪುಲೆ ಅತ್ತಂಡ ಪಾತೆರ್ಲೆ.',
    runBtn: 'ಡಿಸ್ಪ್ಯಾಚ್ ಏಜೆಂಟ್ ಚಾಲನೆ ಮಲ್ಪುಲೆ →',
    placeholder: 'ಉದಾ: ಇನಿ ಇಲ್ಲಡ್ ಬಾತ್‌ರೂಮ್ ನೀರ್ ಲೀಕ್ ಆಂಡ್, ಪ್ಲಂಬರ್ ಬೇಗ ಬಲೆ...',
    regionalPresetLabel: 'ತುಳು ಮಾದರಿ',
    autoCommit: 'ಇನಿತ್ತ ಶೆಡ್ಯೂಲ್‌ಗ್ ಸೇರಾಲೆ',
  },
};

export const REGIONAL_PRESETS = {
  en: 'Parents are visiting tonight! Need deep vacuuming of the living room, someone to fix the flickering hallway tube light, and pick up fresh flowers.',
  hi: 'Aaj maid nahi aa rahi hai, ghar ki safai karwani hai aur bathroom ka nal bhi leak ho raha hai. Please avoid my 11 to 12 standup.',
  kn: 'Ivattu mane kelasa maadi mattu bathroom nalli leak aagide, plumber kalisri.',
  te: 'Ivvala sayantram vanta cheyandi mariyu kooragayalu koncham theeskoni randi.',
  ta: 'இன்று வீடு சுத்தம் செய்ய ஆள் அனுப்பவும்.',
  ml: 'അടുക്കളയിൽ ഗ്യാസ് ചോർച്ച മണം വരുന്നുണ്ട്!',
  mr: 'बाथरूमचा नळ लीक आहे आणि स्विच बोर्डमधून धूर येत आहे.',
  tcu: 'ಇಲ್ಲಡ್ ಸ್ವಿಚ್ ಬೋರ್ಡ್‌ಡ್ ಪುಗೆ ಬರ್ಪುಂಡು!',
};

export function guessBrowserLanguage() {
  const saved = localStorage.getItem('homeops_lang');
  if (saved && LANG_MAP[saved]) return saved;
  const navLangs = navigator.languages || [navigator.language || 'en'];
  for (const tag of navLangs) {
    const low = String(tag).toLowerCase();
    if (low.startsWith('kn')) return 'kn';
    if (low.startsWith('te')) return 'te';
    if (low.startsWith('ta')) return 'ta';
    if (low.startsWith('ml')) return 'ml';
    if (low.startsWith('mr')) return 'mr';
    if (low.startsWith('hi')) return 'hi';
    if (low.startsWith('tcy') || low.startsWith('tcu')) return 'tcu';
  }
  return 'en';
}
