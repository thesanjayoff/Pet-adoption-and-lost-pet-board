/**
 * Tamil Unicode normalization, phonetic transliteration, and bilingual search helper.
 * Supports searching Tamil text with Latin/Tanglish input (e.g. "naai", "poonai", "vellai", "karuppu")
 * and vice versa without external dependencies.
 */

const INDEPENDENT_VOWELS = {
  'அ': 'a', 'ஆ': 'aa', 'இ': 'i', 'ஈ': 'ee', 'உ': 'u', 'ஊ': 'oo',
  'எ': 'e', 'ஏ': 'ee', 'ஐ': 'ai', 'ஒ': 'o', 'ஓ': 'oo', 'ஔ': 'au',
  'ஃ': 'h',
};

const CONSONANTS = {
  'க': 'k', 'ங': 'ng', 'ச': 'ch', 'ஞ': 'nj', 'ட': 't', 'ண': 'n',
  'த': 'th', 'ந': 'n', 'ப': 'p', 'ம': 'm', 'ய': 'y', 'ர': 'r',
  'ல': 'l', 'வ': 'v', 'ழ': 'zh', 'ள': 'l', 'ற': 'r', 'ன': 'n',
  'ஜ': 'j', 'ஷ': 'sh', 'ஸ': 's', 'ஹ': 'h',
};

const VOWEL_SIGNS = {
  'ா': 'aa', 'ி': 'i', 'ீ': 'ee', 'ு': 'u', 'ூ': 'oo',
  'ெ': 'e', 'ே': 'ee', 'ை': 'ai', 'ொ': 'o', 'ோ': 'oo', 'ௌ': 'au',
};

const PULLI = '்';

/**
 * Bilingual domain glossary mapping Tamil, Tanglish, and English synonyms.
 */
const BILINGUAL_SYNONYMS = [
  ['dog', 'puppy', 'naai', 'nai', 'nay', 'நாய்', 'நாய்க்குட்டி', 'செல்ல நாய்'],
  ['cat', 'kitten', 'poonai', 'puna', 'pooni', 'பூனை', 'பூனைக்குட்டி'],
  ['bird', 'parrot', 'kili', 'paravai', 'பறவை', 'கிளி'],
  ['rabbit', 'bunny', 'muyal', 'முயல்'],
  ['white', 'vellai', 'velai', 'வெள்ளை'],
  ['black', 'karuppu', 'karupu', 'கருப்பு', 'கறுப்பு'],
  ['brown', 'pachai', 'pazhuppu', 'மரக்கலர்', 'பழுப்பு', 'tan', 'golden'],
  ['orange', 'ginger', 'aaranchu', 'ஆரஞ்சு'],
  ['grey', 'gray', 'saambal', 'சாம்பல்'],
  ['male', 'aan', 'ஆண்'],
  ['female', 'pen', 'பெண்'],
  ['lost', 'missing', 'kaanavillai', 'kaanamal', 'காணவில்லை', 'காணாமல்'],
  ['found', 'kidaithathu', 'kandupidithom', 'கிடைத்தது', 'கண்டெடுக்கப்பட்டது'],
  ['adopt', 'adoptable', 'thathu', 'thathedu', 'தத்தெடுப்பு', 'தத்தெடுக்க'],
  ['injured', 'hurt', 'kaayam', 'காயம்'],
  ['friendly', 'anbu', 'அன்பான', 'பழக்கம்'],
  ['scared', 'shy', 'bayam', 'பயம்', 'பயந்த'],
  ['collar', 'belt', 'kazhuthu pattai', 'கழுத்துப் பட்டை'],
  ['banyan circle', 'alamara vattam', 'ஆலமர வட்டம்'],
  ['lotus park', 'thamarai poonga', 'தாமரை பூங்கா'],
  ['river view', 'aatrangarai', 'ஆற்றங்கரை'],
  ['temple road', 'kovil theru', 'கோயில் தெரு'],
  ['market square', 'santhai', 'சந்தை சதுக்கம்'],
  ['palm grove', 'panai thoppu', 'பனைத் தோப்பு'],
  ['lake side', 'erikkarai', 'ஏரிக்கரை'],
  ['garden lane', 'thotta saalai', 'தோட்டச் சாலை'],
];

/**
 * Normalize Tamil Unicode (NFC) and fold common Latin spelling variations.
 */
export function normalizeText(str = '') {
  return String(str).normalize('NFC').toLowerCase().trim();
}

/**
 * Transliterate Tamil Unicode text to approximate Latin phonetics.
 */
export function transliterateTamilToLatin(input = '') {
  const text = normalizeText(input);
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (INDEPENDENT_VOWELS[ch]) {
      out += INDEPENDENT_VOWELS[ch];
    } else if (CONSONANTS[ch]) {
      const next = text[i + 1];
      out += CONSONANTS[ch];
      if (next === PULLI) {
        i += 1;
      } else if (VOWEL_SIGNS[next]) {
        out += VOWEL_SIGNS[next];
        i += 1;
      } else {
        out += 'a';
      }
    } else if (ch === PULLI || VOWEL_SIGNS[ch]) {
      // Standalone combining mark; skip
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Fold phonetic equivalences so Tanglish spellings match transliterated Tamil.
 * e.g. "naai" == "nai", "poonai" == "punai", "th" ~ "t", "aa" ~ "a", "oo" ~ "u"
 */
export function foldPhonetic(input = '') {
  return transliterateTamilToLatin(input)
    .replace(/aa/g, 'a')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/zh/g, 'l')
    .replace(/th/g, 't')
    .replace(/ch/g, 's')
    .replace(/sh/g, 's')
    .replace(/ng/g, 'n')
    .replace(/nj/g, 'n')
    .replace(/([a-z])\1+/g, '$1')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Expand a search query using bilingual synonyms (EN <-> TA <-> Tanglish).
 */
export function expandQueryTerms(query = '') {
  const norm = normalizeText(query);
  if (!norm) return [];
  const rawTokens = norm.split(/\s+/).filter(Boolean);
  const groups = [];
  for (const token of rawTokens) {
    const folded = foldPhonetic(token);
    const group = new Set([token, folded].filter(Boolean));
    for (const synGroup of BILINGUAL_SYNONYMS) {
      const hit = synGroup.some((entry) => {
        const eNorm = normalizeText(entry);
        const eFold = foldPhonetic(entry);
        return eNorm === token || (folded && eFold === folded) || (norm.includes(eNorm) && eNorm.length > 3);
      });
      if (hit) {
        for (const s of synGroup) {
          group.add(normalizeText(s));
          group.add(foldPhonetic(s));
        }
      }
    }
    groups.push([...group].filter(Boolean));
  }
  return groups;
}

/**
 * Build a searchable index string containing original text, transliteration, and phonetic folding.
 */
export function buildSearchIndex(fields = []) {
  const joined = fields.filter(Boolean).join(' ');
  const norm = normalizeText(joined);
  const latin = transliterateTamilToLatin(norm);
  const folded = foldPhonetic(norm);
  return `${norm} ${latin} ${folded}`;
}

/**
 * Returns true if every query token (or its Tamil/English/phonetic equivalent) matches the haystack.
 */
export function matchesBilingualQuery(haystackIndex, query = '') {
  const groups = expandQueryTerms(query);
  if (groups.length === 0) return true;
  const hay = normalizeText(haystackIndex);
  return groups.every((alts) => alts.some((term) => term && hay.includes(term)));
}
