import { Product, getProductVariants } from '../types';

// Bidirectional Arabic <-> English (+ Iraqi dialect & spelling) synonym groups.
// Every term inside a group expands to match every other term in the same group.
const SYNONYM_GROUPS: string[][] = [
  // Devices & Brands
  ['ايباد', 'ipad', 'آيباد', 'اي باد', 'i pad'],
  ['ابل', 'apple', 'ابول'],
  ['ايفون', 'iphone', 'آيفون', 'اي فون'],
  ['هونر', 'honor', 'اونر', 'أونر', 'هونور'],
  ['هواوي', 'huawei', 'هاواوي', 'هاواي', 'هواوى'],
  ['ميتباد', 'ميت باد', 'matepad', 'mate pad'],
  ['ميدياباد', 'ميديا باد', 'mediapad', 'media pad'],
  ['شاومي', 'xiaomi', 'شومي', 'شاومى', 'mi'],
  ['ريدمي', 'redmi', 'ريد مي', 'ريدمى', 'ريديمي'],
  ['بوكو', 'poco'],
  ['سامسونج', 'samsung', 'سامسونك', 'جالكسي', 'كالكسي', 'جالاكسي', 'galaxy'],
  ['لينوفو', 'lenovo'],
  ['تكنو', 'tecno'],
  ['انفنكس', 'infinix'],
  ['بلاك فيو', 'blackview'],
  ['ون بلس', 'oneplus', 'ونبلس', 'one plus'],
  ['تاب', 'tab'],
  ['باد', 'pad'],
  ['تابلت', 'tablet'],
  ['ماك بوك', 'macbook', 'mac'],
  ['ايربودز', 'airpods', 'اير بودز'],
  ['ساعه', 'ساعة', 'watch', 'smartwatch'],

  // Accessories & Categories
  ['حافظه', 'حافظة', 'حافظات', 'كفر', 'كفرات', 'جفر', 'غطاء', 'غلاف', 'كيس', 'case', 'cases', 'cover', 'covers', 'jacket'],
  ['لاصق', 'لواصق', 'لصقه', 'لزقه', 'واقي', 'حمايه', 'حماية', 'جامه', 'جام', 'زجاج', 'شاشه', 'شاشة', 'protector', 'glass', 'tempered', 'screen', 'film'],
  ['قلم', 'بنسل', 'ستيلس', 'pencil', 'pen', 'stylus'],
  ['كيبورد', 'كيبوردات', 'لوحه مفاتيح', 'keyboard'],
  ['ماوس', 'فاره', 'mouse'],
  ['ستاند', 'حامل', 'قاعده', 'مسند', 'stand', 'holder', 'mount'],
  ['شنطه', 'حقيبه', 'جنطه', 'bag', 'pouch', 'sleeve'],
  ['شاحن', 'charger', 'adapter', 'ادابتر'],
  ['كيبل', 'سلك', 'وصله', 'cable', 'cord', 'wire'],
  ['باور بانك', 'باوربانك', 'بطاريه', 'powerbank', 'power bank', 'battery'],
  ['سماعه', 'سماعات', 'هيدفون', 'headphone', 'headphones', 'earphone', 'earphones', 'earbuds', 'headset'],
  ['ستيكر', 'ستيكرات', 'ملصق', 'ملصقات', 'استيكر', 'استيكرات', 'sticker', 'stickers', 'decal', 'skin'],
  ['عدسه', 'كاميرا', 'camera', 'lens'],
  ['ميداليه', 'تعليقه', 'سلسله', 'keychain', 'charm', 'strap', 'lanyard'],
  ['منظف', 'تنظيف', 'مساحه', 'ممسحه', 'cleaner', 'cleaning', 'cloth', 'wipe'],
  ['محول', 'دونكل', 'هاب', 'hub', 'dongle', 'converter'],

  // Features & Materials
  ['مغناطيسي', 'مغناطيس', 'ماكسيف', 'ماكسيك', 'magsafe', 'magnetic', 'magnet'],
  ['دوار', 'دواره', '360', 'rotating', 'rotate', 'swivel'],
  ['شفاف', 'شفافه', 'كلير', 'clear', 'transparent'],
  ['مات', 'مطفي', 'matte', 'antiglare'],
  ['برايفسي', 'خصوصيه', 'مخفي', 'privacy'],
  ['صدمات', 'مدرع', 'shockproof', 'armor', 'rugged'],
  ['جلد', 'جلدي', 'leather'],
  ['سيليكون', 'سليكون', 'مطاط', 'silicone', 'silicon', 'tpu', 'soft'],
  ['ميكا', 'mica', 'mika'],
  ['اكريليك', 'اكرلك', 'acrylic'],
  ['ذكي', 'فليب', 'بوك', 'smart', 'flip', 'book', 'folio', 'trifold'],
  ['مكان قلم', 'حامل قلم', 'مع قلم', 'pen slot', 'pencil holder'],

  // Model Tiers
  ['برو', 'pro'],
  ['اير', 'air'],
  ['ميني', 'mini'],
  ['ماكس', 'max'],
  ['بلس', 'plus'],
  ['الترا', 'ultra'],
  ['لايت', 'lite'],
  ['نوت', 'note'],
  ['جيل', 'gen', 'generation', 'اصدار'],

  // Ordinal numbers <-> Western digits (for iPad/Tab generations)
  ['1', '1st', 'اول', 'الاول', 'اولى'],
  ['2', '2nd', 'ثاني', 'الثاني'],
  ['3', '3rd', 'ثالث', 'الثالث'],
  ['4', '4th', 'رابع', 'الرابع'],
  ['5', '5th', 'خامس', 'الخامس'],
  ['6', '6th', 'سادس', 'السادس'],
  ['7', '7th', 'سابع', 'السابع'],
  ['8', '8th', 'ثامن', 'الثامن'],
  ['9', '9th', 'تاسع', 'التاسع'],
  ['10', '10th', 'عاشر', 'العاشر'],
  ['11', '11th', 'حادي عشر'],
  ['12', '12th', 'ثاني عشر'],
  ['13', '13th', 'ثالث عشر'],

  // Colors
  ['اسود', 'سوداء', 'سوده', 'black'],
  ['ابيض', 'بيضاء', 'بيضه', 'white'],
  ['احمر', 'حمراء', 'حمره', 'red'],
  ['ازرق', 'زرقاء', 'زرقه', 'blue'],
  ['سماوي', 'سمائي', 'sky', 'cyan'],
  ['كحلي', 'نيلي', 'navy'],
  ['اخضر', 'خضراء', 'خضره', 'green'],
  ['زيتوني', 'زيتي', 'olive'],
  ['اصفر', 'صفراء', 'صفره', 'yellow'],
  ['برتقالي', 'orange'],
  ['وردي', 'زهري', 'بمبي', 'بنك', 'pink', 'rose'],
  ['بنفسجي', 'موف', 'بيربل', 'لافندر', 'purple', 'lavender', 'lilac'],
  ['رمادي', 'رصاصي', 'سلفر', 'كراي', 'gray', 'grey'],
  ['فضي', 'silver'],
  ['ذهبي', 'كولد', 'gold'],
  ['بني', 'جوزي', 'قهوائي', 'brown', 'coffee'],
  ['بيج', 'بيجي', 'كريمي', 'beige', 'cream'],

  // Popular Designs & Themes
  ['قط', 'قطط', 'قطه', 'بزونه', 'بزون', 'كيتي', 'cat', 'cats', 'kitty', 'kitten'],
  ['فراشه', 'فراشات', 'butterfly', 'butterflies'],
  ['ورد', 'ورده', 'ورود', 'زهره', 'زهور', 'flower', 'flowers', 'floral'],
  ['قلب', 'قلوب', 'حب', 'heart', 'hearts', 'love'],
  ['دب', 'دبدوب', 'bear', 'teddy'],
  ['قمر', 'moon'],
  ['نجمه', 'نجوم', 'star', 'stars'],
  ['فضاء', 'كواكب', 'space'],
  ['انمي', 'anime'],
  ['كيوت', 'لطيف', 'cute'],
  ['فخم', 'فاخر', 'ملكي', 'luxury', 'premium', 'royal'],
  ['كرومي', 'kuromi'],
  ['ميلودي', 'melody'],
  ['ستيتش', 'stitch'],
  ['سينامورول', 'cinnamoroll'],
  ['باندا', 'panda'],
  ['ارنب', 'bunny', 'rabbit'],
  ['كلاسيك', 'كلاسيكي', 'ساده', 'بسيط', 'classic', 'simple', 'plain'],
  ['فراوله', 'strawberry'],
  ['كرز', 'cherry'],
  ['رسم', 'رسومات', 'art', 'pattern']
];

const STOP_WORDS = new Set([
  'مال',
  'الى',
  'الي',
  'من',
  'في',
  'على',
  'عن',
  'مع',
  'بدون',
  'او',
  'و',
  'يا',
  'هذا',
  'هذه',
  'اللي',
  'يلي',
  'for',
  'of',
  'the',
  'and',
  'with',
  'to',
  'in',
  'on',
  'a',
  'an',
  'th',
  'st',
  'nd',
  'rd'
]);

const GENERIC_CATEGORY_NOISE = new Set([
  'جيل',
  'gen',
  'generation',
  'اصدار'
]);

const ARABIC_DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const ARABIC_LETTER_RE = /[\u0600-\u06FF]/;
const NUMERIC_TOKEN_RE = /^\d+(?:\.\d+)?$/;
const RANGE_RE = /(?:^|[\s,(])(\d{1,2})\s*[-–—]\s*(\d{1,2})(?:$|[\s,)])/g;
const ATTACHED_LETTER_DIGIT_RE = /([\u0600-\u06FFa-zA-Z]+)(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)([\u0600-\u06FFa-zA-Z]+)/g;

export function toEnglishDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776));
}

export function normalizeSearchText(raw: string): string {
  if (!raw) return '';
  return toEnglishDigits(raw)
    .toLowerCase()
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ة/g, 'ه')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .trim();
}

// Phonetic skeleton for forgiving Iraqi Arabic typos (e.g. حافضه <-> حافظة, لزقه <-> لصقه)
function arabicSoftKey(token: string): string {
  return token
    .replace(/ض/g, 'ظ')
    .replace(/ذ/g, 'ز')
    .replace(/ث/g, 'س')
    .replace(/ق/g, 'ك');
}

function stripArabicPrefix(token: string): string {
  if (!ARABIC_LETTER_RE.test(token)) return token;
  if (token.startsWith('للا') && token.length >= 6) return 'ا' + token.slice(3);
  if (token.startsWith('لل') && token.length >= 5) return token.slice(2);
  if (token.startsWith('وال') && token.length >= 6) return token.slice(3);
  if (token.startsWith('بال') && token.length >= 6) return token.slice(3);
  if (token.startsWith('كال') && token.length >= 6) return token.slice(3);
  if (token.startsWith('ال') && token.length >= 4) return token.slice(2);
  if ((token.startsWith('ل') || token.startsWith('ب')) && token.length >= 5) {
    const rest = token.slice(1);
    // Only strip preposition if it reveals a known token/brand (handled via helper below)
    if (KNOWN_PREFIXED_TARGETS.has(rest)) return rest;
  }
  return token;
}

// Precompute normalized single-token synonym map AND phrase synonym map
const SINGLE_SYNONYM_MAP = new Map<string, Set<string>>();
const PHRASE_SYNONYMS: Array<{ phrase: string; groupId: number }> = [];
const GROUP_TERMS: string[][] = [];
const KNOWN_PREFIXED_TARGETS = new Set<string>();

SYNONYM_GROUPS.forEach((group, groupId) => {
  const normalizedGroup: string[] = [];
  group.forEach((term) => {
    const norm = normalizeSearchText(term);
    if (!norm) return;
    if (!normalizedGroup.includes(norm)) {
      normalizedGroup.push(norm);
    }
    const baseParts = norm.split(/\s+/).filter(Boolean);
    if (baseParts.length > 1) {
      PHRASE_SYNONYMS.push({ phrase: baseParts.join(' '), groupId });
    } else {
      const tok = baseParts[0];
      KNOWN_PREFIXED_TARGETS.add(tok);
      const stripped = tok.startsWith('ال') && tok.length >= 4 ? tok.slice(2) : tok;
      KNOWN_PREFIXED_TARGETS.add(stripped);
      if (!SINGLE_SYNONYM_MAP.has(tok)) SINGLE_SYNONYM_MAP.set(tok, new Set());
      SINGLE_SYNONYM_MAP.get(tok)!.add(norm);
    }
  });
  GROUP_TERMS.push(normalizedGroup);
});

// Register group expansion links
SYNONYM_GROUPS.forEach((group, groupId) => {
  group.forEach((term) => {
    const norm = normalizeSearchText(term);
    if (!norm || norm.includes(' ')) return;
    if (!SINGLE_SYNONYM_MAP.has(norm)) SINGLE_SYNONYM_MAP.set(norm, new Set());
    const set = SINGLE_SYNONYM_MAP.get(norm)!;
    GROUP_TERMS[groupId].forEach((eq) => set.add(eq));
  });
});

// One-way broad expansions (searching "tablet" finds iPad/Tab/Pad without polluting "iPad" searches)
const ONE_WAY_EXPANSIONS: Record<string, string[]> = {
  تابلت: ['ايباد', 'ipad', 'تاب', 'tab', 'باد', 'pad', 'ميتباد', 'ميت باد', 'matepad'],
  tablet: ['ايباد', 'ipad', 'تاب', 'tab', 'باد', 'pad', 'ميتباد', 'ميت باد', 'matepad'],
  جهاز: ['ايباد', 'ipad', 'تاب', 'tab', 'باد', 'pad'],
  كفر: ['حافظه', 'جراب', 'غطاء', 'case', 'cover'],
  cover: ['حافظه', 'كفر', 'غطاء', 'case'],
  blue: ['سماوي', 'سمائي', 'كحلي', 'نيلي', 'sky', 'cyan', 'navy'],
  ازرق: ['سماوي', 'سمائي', 'كحلي', 'نيلي', 'sky', 'cyan', 'navy']
};

Object.entries(ONE_WAY_EXPANSIONS).forEach(([key, extras]) => {
  const normKey = normalizeSearchText(key);
  if (!SINGLE_SYNONYM_MAP.has(normKey)) SINGLE_SYNONYM_MAP.set(normKey, new Set([normKey]));
  const set = SINGLE_SYNONYM_MAP.get(normKey)!;
  extras.forEach((ex) => set.add(normalizeSearchText(ex)));
});

// Sort longest phrases first so multi-word synonyms match cleanly before single words
PHRASE_SYNONYMS.sort((a, b) => b.phrase.length - a.phrase.length);

function extractTokens(raw: string): string[] {
  const norm = normalizeSearchText(raw);
  if (!norm) return [];

  const tokens = new Set<string>();

  // Expand small numeric ranges like "5-7" or "7-9" into individual model numbers
  let rangeMatch: RegExpExecArray | null;
  RANGE_RE.lastIndex = 0;
  while ((rangeMatch = RANGE_RE.exec(norm)) !== null) {
    const start = Number(rangeMatch[1]);
    const end = Number(rangeMatch[2]);
    if (Number.isInteger(start) && Number.isInteger(end) && start >= 1 && end <= 18 && end > start && end - start <= 4) {
      for (let n = start; n <= end; n++) {
        tokens.add(String(n));
      }
    }
  }

  // Split on spaces and common model separators (/, \, -, +, &, ,, parentheses, etc.)
  const splitParts = norm
    .replace(/[\/\\\-–—,+&()\[\]{}:;|"'!?؟،؛_~*]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  for (const part of splitParts) {
    // Clean trailing/leading dots without breaking decimals like 11.5 or 12.9
    const clean = part.replace(/^\.+|\.+$/g, '');
    if (!clean) continue;

    tokens.add(clean);

    const stripped = stripArabicPrefix(clean);
    if (stripped && stripped !== clean) {
      tokens.add(stripped);
    }

    // Split mixed letter+digit tokens like "ipad6" -> "ipad", "6" or "ايباد5" -> "ايباد", "5"
    ATTACHED_LETTER_DIGIT_RE.lastIndex = 0;
    let mixedMatch: RegExpExecArray | null;
    while ((mixedMatch = ATTACHED_LETTER_DIGIT_RE.exec(clean)) !== null) {
      const a = mixedMatch[1] || mixedMatch[3];
      const b = mixedMatch[2] || mixedMatch[4];
      if (a) {
        tokens.add(a);
        const sa = stripArabicPrefix(a);
        if (sa && sa !== a) tokens.add(sa);
      }
      if (b) tokens.add(b);
    }
  }

  return Array.from(tokens);
}

// Reusable typed-array buffers for zero-allocation Levenshtein distance checks
let levPrev = new Int32Array(64);
let levCurr = new Int32Array(64);

// Fast Levenshtein distance with early cutoff
function editDistanceWithin(a: string, b: string, maxDist: number): boolean {
  if (a === b) return true;
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return false;

  if (lenB + 1 > levPrev.length) {
    const newSize = Math.max(lenB + 1, levPrev.length * 2);
    levPrev = new Int32Array(newSize);
    levCurr = new Int32Array(newSize);
  }

  let prev = levPrev;
  let curr = levCurr;
  for (let j = 0; j <= lenB; j++) prev[j] = j;

  for (let i = 1; i <= lenA; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lenB; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return false;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[lenB] <= maxDist;
}

interface QueryGroup {
  raw: string;
  isNumeric: boolean;
  isOptional: boolean;
  variants: Set<string>;
  phraseVariants: string[];
  softVariants: Set<string>;
}

let lastRawQuery = '';
let lastQueryGroups: QueryGroup[] = [];

function buildQueryGroups(rawQuery: string): QueryGroup[] {
  if (rawQuery === lastRawQuery) return lastQueryGroups;
  let working = normalizeSearchText(rawQuery);
  if (!working) {
    lastRawQuery = rawQuery;
    lastQueryGroups = [];
    return [];
  }

  const groups: QueryGroup[] = [];
  const consumedPhrases = new Set<string>();

  // Detect multi-word phrase synonyms first (e.g. "screen protector", "mate pad", "power bank", "حادي عشر")
  for (const { phrase, groupId } of PHRASE_SYNONYMS) {
    if (working.includes(phrase)) {
      // Ensure word-boundary-ish match for short ASCII phrases
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(?:^|[\\s/\\-+&,()])${escaped}(?:$|[\\s/\\-+&,()])`);
      if (!re.test(working)) continue;

      const variants = new Set<string>();
      const phraseVariants: string[] = [];
      const softVariants = new Set<string>();

      GROUP_TERMS[groupId].forEach((eq) => {
        if (eq.includes(' ')) {
          phraseVariants.push(eq);
        } else {
          variants.add(eq);
          softVariants.add(arabicSoftKey(eq));
        }
      });

      const key = Array.from(variants).concat(phraseVariants).sort().join('|');
      if (!consumedPhrases.has(key)) {
        consumedPhrases.add(key);
        const isNumeric = GROUP_TERMS[groupId].some((t) => NUMERIC_TOKEN_RE.test(t));
        groups.push({
          raw: phrase,
          isNumeric,
          isOptional: false,
          variants,
          phraseVariants,
          softVariants
        });
      }
      working = working.replace(phrase, ' ');
    }
  }

  // Now process remaining tokens
  const rawParts = working
    .replace(/[\/\\\-–—,+&()\[\]{}:;|"'!?؟،؛_~*]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  for (const rawPart of rawParts) {
    const clean = rawPart.replace(/^\.+|\.+$/g, '');
    if (!clean) continue;

    // Split mixed letter+digit query like "ipad6" or "ايباد5", while keeping ordinals like "6th" / "1st" / "2nd" / "3rd" intact
    const subParts: string[] = [];
    const isOrdinal = /^\d{1,2}(?:st|nd|rd|th)$/.test(clean);
    const mixed = isOrdinal
      ? null
      : clean.match(/^([\u0600-\u06FFa-zA-Z]+)(\d+(?:\.\d+)?)$|^(\d+(?:\.\d+)?)([\u0600-\u06FFa-zA-Z]+)$/);
    if (mixed) {
      subParts.push(mixed[1] || mixed[3], mixed[2] || mixed[4]);
    } else {
      subParts.push(clean);
    }

    for (const sp of subParts) {
      const stripped = stripArabicPrefix(sp);
      const base = stripped || sp;

      if (STOP_WORDS.has(sp) || STOP_WORDS.has(base)) continue;

      const isNumeric = NUMERIC_TOKEN_RE.test(base);
      const isOptional = GENERIC_CATEGORY_NOISE.has(base);

      const variants = new Set<string>([sp, base]);
      const phraseVariants: string[] = [];
      const softVariants = new Set<string>([arabicSoftKey(base)]);

      const syn1 = SINGLE_SYNONYM_MAP.get(sp);
      const syn2 = SINGLE_SYNONYM_MAP.get(base);
      for (const synSet of [syn1, syn2]) {
        if (!synSet) continue;
        synSet.forEach((eq) => {
          if (eq.includes(' ')) {
            phraseVariants.push(eq);
          } else {
            variants.add(eq);
            softVariants.add(arabicSoftKey(eq));
          }
        });
      }

      groups.push({
        raw: base,
        isNumeric,
        isOptional,
        variants,
        phraseVariants,
        softVariants
      });
    }
  }

  lastRawQuery = rawQuery;
  lastQueryGroups = groups;
  return groups;
}

interface IndexedField {
  norm: string;
  tokens: Set<string>;
  tokenList: string[];
  softTokens: Set<string>;
  weight: number;
}

interface IndexedProduct {
  fingerprint: string;
  fields: IndexedField[];
  allTextNorm: string;
}

const productIndexCache = new WeakMap<Product, IndexedProduct>();

function buildIndexedField(text: string, weight: number): IndexedField {
  const norm = normalizeSearchText(text);
  const tokenList = extractTokens(text);
  const tokens = new Set(tokenList);
  const softTokens = new Set(tokenList.map(arabicSoftKey));
  return { norm, tokens, tokenList, softTokens, weight };
}

function getIndexedProduct(product: Product): IndexedProduct {
  const variantsText = getProductVariants(product)
    .map((v) => v.name)
    .join(' ');
  const nameText = [product.name || '', product.nameEn || ''].filter(Boolean).join(' ');
  const catText = [product.categoryLabel || '', product.category || ''].filter(Boolean).join(' ');
  const shortDescText = product.shortDesc || '';
  const descText = product.description || '';
  const fingerprint = `${nameText}|${catText}|${variantsText}|${shortDescText}|${descText}`;

  const cached = productIndexCache.get(product);
  if (cached && cached.fingerprint === fingerprint) {
    return cached;
  }

  const fields: IndexedField[] = [
    buildIndexedField(nameText, 12),
    buildIndexedField(catText, 6),
    buildIndexedField(variantsText, 5),
    buildIndexedField(shortDescText, 4),
    buildIndexedField(descText, 2)
  ];

  const indexed: IndexedProduct = {
    fingerprint,
    fields,
    allTextNorm: fields.map((f) => f.norm).join(' ')
  };
  productIndexCache.set(product, indexed);
  return indexed;
}

function matchGroupInField(group: QueryGroup, field: IndexedField): number {
  if (!field.norm) return 0;

  // 1) Exact normalized token match (highest confidence)
  for (const v of group.variants) {
    if (field.tokens.has(v)) {
      return 1.0;
    }
  }

  // 2) Exact multi-word phrase synonym match
  for (const pv of group.phraseVariants) {
    if (field.norm.includes(pv)) {
      return 0.95;
    }
  }

  // Numeric model tokens MUST be strictly matched — never fuzzy-match "6" to "5"!
  if (group.isNumeric) {
    // Allow exact integer base match for decimals only as a lower partial hit (e.g. searching "11" finds "11.5")
    if (!group.raw.includes('.')) {
      for (const tok of field.tokenList) {
        if (tok.startsWith(group.raw + '.')) {
          return 0.72;
        }
      }
    }
    return 0;
  }

  // 3) Phonetic Arabic letter equivalence (e.g. حافضه <-> حافظة)
  for (const sv of group.softVariants) {
    if (sv.length >= 3 && field.softTokens.has(sv)) {
      return 0.92;
    }
  }

  // 4) Prefix / substring match for non-numeric words >= 3 chars (e.g. "كفر" inside "كفرات")
  for (const v of group.variants) {
    if (v.length >= 3) {
      if (field.norm.includes(v)) {
        return 0.82;
      }
      for (const tok of field.tokenList) {
        if (tok.length >= 3 && (tok.startsWith(v) || v.startsWith(tok))) {
          return 0.8;
        }
      }
    }
  }

  // 5) Typo-tolerant fuzzy match (Levenshtein distance) for text tokens >= 4 chars
  for (const v of group.variants) {
    if (v.length < 4 || NUMERIC_TOKEN_RE.test(v)) continue;
    const maxDist = v.length >= 7 ? 2 : 1;
    for (const tok of field.tokenList) {
      if (tok.length < 3 || NUMERIC_TOKEN_RE.test(tok)) continue;
      if (editDistanceWithin(v, tok, maxDist)) {
        return 0.68;
      }
    }
  }

  return 0;
}

export interface SmartSearchMatch {
  product: Product;
  score: number;
  allRequiredMatched: boolean;
  matchedRequiredCount: number;
  matchedNumericCount: number;
  requiredCount: number;
  numericCount: number;
}

export function searchProductsSmart(products: Product[], rawQuery: string): SmartSearchMatch[] {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return products.map((product) => ({
      product,
      score: 0,
      allRequiredMatched: true,
      matchedRequiredCount: 0,
      matchedNumericCount: 0,
      requiredCount: 0,
      numericCount: 0
    }));
  }

  const normQuery = normalizeSearchText(trimmed);
  const queryGroups = buildQueryGroups(trimmed);
  if (queryGroups.length === 0) {
    return products.map((product) => ({
      product,
      score: 0,
      allRequiredMatched: true,
      matchedRequiredCount: 0,
      matchedNumericCount: 0,
      requiredCount: 0,
      numericCount: 0
    }));
  }

  const requiredGroups = queryGroups.filter((g) => !g.isOptional);
  const activeRequired = requiredGroups.length > 0 ? requiredGroups : queryGroups;
  const numericCount = activeRequired.filter((g) => g.isNumeric).length;

  const scored: SmartSearchMatch[] = [];

  for (const product of products) {
    if (!product) continue;
    const indexed = getIndexedProduct(product);

    let totalScore = 0;
    let matchedRequiredCount = 0;
    let matchedNumericCount = 0;

    // Bonus for exact full-query substring in name or full text
    const nameField = indexed.fields[0];
    if (normQuery.length >= 2 && nameField.norm.includes(normQuery)) {
      totalScore += 35;
    } else if (normQuery.length >= 2 && indexed.allTextNorm.includes(normQuery)) {
      totalScore += 10;
    }

    for (const group of queryGroups) {
      let bestGroupScore = 0;
      let matched = false;

      for (const field of indexed.fields) {
        const quality = matchGroupInField(group, field);
        if (quality > 0) {
          matched = true;
          const fieldScore = quality * field.weight;
          if (fieldScore > bestGroupScore) {
            bestGroupScore = fieldScore;
          }
        }
      }

      if (matched) {
        totalScore += bestGroupScore;
        if (!group.isOptional || requiredGroups.length === 0) {
          matchedRequiredCount++;
          if (group.isNumeric) {
            matchedNumericCount++;
          }
        }
      }
    }

    if (matchedRequiredCount === 0 && totalScore === 0) continue;

    const allRequiredMatched = matchedRequiredCount === activeRequired.length;
    if (allRequiredMatched) {
      totalScore += 50;
    } else if (numericCount > 0 && matchedNumericCount === numericCount) {
      // Strong bonus when the exact model number matched even if another word didn't
      totalScore += 20;
    }

    scored.push({
      product,
      score: totalScore,
      allRequiredMatched,
      matchedRequiredCount,
      matchedNumericCount,
      requiredCount: activeRequired.length,
      numericCount
    });
  }

  if (scored.length === 0) return [];

  // Tier 1: Products matching ALL required tokens (e.g. "ايباد 6" -> "حافظة ايباد 5/6")
  const exactTier = scored.filter((m) => m.allRequiredMatched);
  if (exactTier.length > 0) {
    exactTier.sort((a, b) => b.score - a.score);
    return exactTier;
  }

  // Tier 2: Similar products fallback when no product matches every single word.
  // If the customer typed a model number (e.g. "6"), strongly prioritize matching that model number!
  const similarTier = scored.filter((m) => {
    if (m.requiredCount === 1) return m.matchedRequiredCount === 1;
    if (m.numericCount > 0 && m.matchedNumericCount > 0) return true;
    const ratio = m.matchedRequiredCount / m.requiredCount;
    return ratio >= 0.5 && m.matchedRequiredCount >= 1;
  });

  if (similarTier.length > 0) {
    similarTier.sort((a, b) => {
      if (b.matchedNumericCount !== a.matchedNumericCount) {
        return b.matchedNumericCount - a.matchedNumericCount;
      }
      if (b.matchedRequiredCount !== a.matchedRequiredCount) {
        return b.matchedRequiredCount - a.matchedRequiredCount;
      }
      return b.score - a.score;
    });
    return similarTier;
  }

  return [];
}
