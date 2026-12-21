import { normalizeDigits } from './brand';

const CATEGORY_PREFIX_MATCHERS: { prefix: string; tokens: string[] }[] = [
  { prefix: 'VAC', tokens: ['vacuums', 'vacuum', 'مكانس', 'مكنس', 'شفط'] },
  { prefix: 'COF', tokens: ['coffee-makers', 'coffee', 'espresso', 'قهو', 'اسبريسو', 'كوفي'] },
  { prefix: 'STM', tokens: ['steamers', 'steamer', 'steam', 'iron', 'بخار', 'مكوا', 'كوي'] },
  { prefix: 'AFR', tokens: ['air-fryers', 'air-fryer', 'airfryer', 'fryer', 'قلاي', 'اير فراير'] },
  { prefix: 'PRC', tokens: ['pressure-cookers', 'pressure', 'cooker', 'ضغط', 'حلل', 'حله'] },
  {
    prefix: 'FDP',
    tokens: [
      'food-processors',
      'processor',
      'mixer',
      'blender',
      'chopper',
      'عجان',
      'خلاط',
      'كبه',
      'محضر',
      'طعام',
    ],
  },
];

function normalizeForLookup(input: string): string {
  return normalizeDigits(input || '')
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

/**
 * Normalizes a manual or imported item code into an uppercase, ASCII-safe key.
 * Returns empty string if input has no alphanumeric characters.
 */
export function normalizeProductCode(raw: string | null | undefined): string {
  if (!raw) return '';
  const cleaned = normalizeDigits(String(raw))
    .trim()
    .toUpperCase()
    .replace(/[\s_/]+/g, '-')
    .replace(/[^A-Z0-9-]+/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned;
}

/**
 * Maps a category slug or Arabic/English name to a short 3-character uppercase prefix.
 */
export function getCategoryCodePrefix(categoryHint?: string | null): string {
  const normalized = normalizeForLookup(categoryHint || '');
  if (!normalized) return 'GEN';

  for (const entry of CATEGORY_PREFIX_MATCHERS) {
    if (entry.tokens.some((tok) => normalized.includes(tok))) {
      return entry.prefix;
    }
  }

  const ascii = normalizeProductCode(categoryHint).replace(/[^A-Z0-9]/g, '');
  if (ascii.length >= 3) return ascii.slice(0, 3);
  if (ascii.length > 0) return ascii.padEnd(3, 'X');
  return 'GEN';
}

function deterministicShortHash(input: string): string {
  // FNV-1a 32-bit hash encoded to 4 uppercase base36 characters
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36).toUpperCase().slice(0, 4).padStart(4, '0');
}

/**
 * Generates the next sequential collision-free code for a category (e.g. `ASG-VAC-001`)
 * and registers it in `usedCodes`.
 */
export function generateAutoProductCode(
  usedCodes: Set<string>,
  categoryHint?: string | null
): string {
  const prefix = getCategoryCodePrefix(categoryHint);
  const pattern = new RegExp(`^ASG-${prefix}-(\\d+)$`);
  let maxSeq = 0;

  for (const code of usedCodes) {
    const match = code.match(pattern);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }

  let seq = maxSeq + 1;
  let candidate = `ASG-${prefix}-${String(seq).padStart(3, '0')}`;
  while (usedCodes.has(candidate)) {
    seq += 1;
    candidate = `ASG-${prefix}-${String(seq).padStart(3, '0')}`;
  }
  usedCodes.add(candidate);
  return candidate;
}

/**
 * Ensures a product code is normalized, uppercase, and collision-free against `usedCodes`.
 * - Blank/missing input -> auto-generates `ASG-<CAT>-<SEQ>`.
 * - Duplicate input -> appends `-2`, `-3`, ... until unique.
 * Always adds the resulting code to `usedCodes`.
 */
export function ensureUniqueProductCode(
  rawCandidate: string | null | undefined,
  usedCodes: Set<string>,
  categoryHint?: string | null
): string {
  const normalized = normalizeProductCode(rawCandidate);
  if (!normalized) {
    return generateAutoProductCode(usedCodes, categoryHint);
  }

  if (!usedCodes.has(normalized)) {
    usedCodes.add(normalized);
    return normalized;
  }

  let suffix = 2;
  let candidate = `${normalized}-${suffix}`;
  while (usedCodes.has(candidate)) {
    suffix += 1;
    candidate = `${normalized}-${suffix}`;
  }
  usedCodes.add(candidate);
  return candidate;
}

/**
 * Returns the stored normalized code when available, or a stable deterministic fallback code
 * for legacy rows that do not yet have `product_code` saved (without mutating DB schema).
 */
export function resolveDisplayProductCode(item: {
  product_code?: string | null;
  product_id?: string | null;
  id?: string | null;
  product_name?: string | null;
  name?: string | null;
  category_id?: string | null;
}): string {
  const stored = normalizeProductCode(item.product_code);
  if (stored) return stored;

  const seed = String(
    item.product_id || item.id || item.product_name || item.name || ''
  ).trim();
  if (!seed) return '';

  const prefix = getCategoryCodePrefix(item.category_id || item.product_name || item.name);
  return `ASG-${prefix}-${deterministicShortHash(seed)}`;
}
