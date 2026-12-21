import vacuumsImg from './vacuums.jpg';
import coffeeMakersImg from './coffee-makers.jpg';
import steamersImg from './steamers.jpg';
import airFryersImg from './air-fryers.jpg';
import pressureCookersImg from './pressure-cookers.jpg';
import foodProcessorsImg from './food-processors.jpg';

export const BUNDLED_SHELF_IMAGES: Record<string, string> = {
  vacuums: vacuumsImg,
  'coffee-makers': coffeeMakersImg,
  steamers: steamersImg,
  'air-fryers': airFryersImg,
  'pressure-cookers': pressureCookersImg,
  'food-processors': foodProcessorsImg,
};

function normalizeLookupText(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ');
}

const KEYWORD_MATCHERS: { key: keyof typeof BUNDLED_SHELF_IMAGES; tokens: string[] }[] = [
  { key: 'vacuums', tokens: ['vacuum', 'مكانس', 'مكنس', 'شفط'] },
  { key: 'coffee-makers', tokens: ['coffee', 'espresso', 'قهو', 'اسبريسو', 'كوفي'] },
  { key: 'steamers', tokens: ['steamer', 'steam', 'iron', 'بخار', 'مكوا', 'كوي'] },
  { key: 'air-fryers', tokens: ['air-fryer', 'airfryer', 'fryer', 'قلاي', 'اير فراير'] },
  { key: 'pressure-cookers', tokens: ['pressure', 'cooker', 'ضغط', 'حلل', 'حله'] },
  {
    key: 'food-processors',
    tokens: ['processor', 'mixer', 'blender', 'chopper', 'عجان', 'خلاط', 'كبه', 'محضر', 'طعام'],
  },
];

export function getBundledShelfFallback(
  slugOrId: string | null | undefined,
  categoryName?: string | null
): string {
  if (slugOrId) {
    const exact = slugOrId.trim().toLowerCase();
    if (BUNDLED_SHELF_IMAGES[exact]) return BUNDLED_SHELF_IMAGES[exact];
  }

  const combined = normalizeLookupText(`${slugOrId || ''} ${categoryName || ''}`);
  if (!combined) return '';

  for (const matcher of KEYWORD_MATCHERS) {
    if (matcher.tokens.some((tok) => combined.includes(tok))) {
      return BUNDLED_SHELF_IMAGES[matcher.key];
    }
  }
  return '';
}
