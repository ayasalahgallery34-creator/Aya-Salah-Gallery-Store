export interface ProductReview {
  id: string;
  author: string;
  city: string;
  rating: number;
  dateLabel: string;
  comment: string;
  verified: boolean;
}

const NAMES = [
  'منة الله خالد',
  'سارة محمود',
  'أميرة عبد الرحمن',
  'هبة حسن',
  'ياسمين طارق',
  'ندى إبراهيم',
  'شيماء مصطفى',
  'رانيا عادل',
  'فاطمة الزهراء علي',
  'دينا سعيد',
  'مريم ناصر',
  'أسماء فوزي',
];

const CITIES = ['القاهرة', 'الجيزة', 'الإسكندرية', 'المنيا', 'المنصورة', 'طنطا', 'أسيوط', 'الزقازيق', 'بني سويف'];

const COMMENTS = [
  'الجودة ممتازة جداً والتغليف وصل سليم تماماً، شكراً لآية صلاح جاليري على المصداقية وسرعة التوصيل.',
  'المنتج مطابق للصور والمواصفات بالظبط، والتعامل عبر الواتساب راقي وسريع جداً.',
  'وصلني في وقت قياسي والمندوب كان محترم جداً، بالتأكيد مش آخر تعامل معكم.',
  'خامة محترمة جداً وسعر ممتاز مقارنة بالسوق، أنصح بالتجربة بكل ثقة.',
  'طلبته لتجهيز البيت وطلع فوق التوقعات في الشكل والاستخدام، ربنا يباركلكم.',
  'الاهتمام بالتفاصيل وخدمة ما بعد البيع فوق الممتاز، تجربة شراء مريحة وسلسة.',
];

const DATES = ['منذ أسبوع', 'منذ أسبوعين', 'منذ ٣ أسابيع', 'منذ شهر', 'منذ شهرين'];

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

export function getDeterministicProductReviews(productId: string, productName: string): {
  ratingAverage: number;
  reviewCount: number;
  reviews: ProductReview[];
} {
  const seed = hashSeed(`${productId}:${productName}`);
  const count = 2 + (seed % 3); // 2 to 4 visible reviews
  const reviews: ProductReview[] = [];
  for (let i = 0; i < count; i++) {
    const step = hashSeed(`${seed}:${i}`);
    const rating = step % 7 === 0 ? 4 : 5;
    reviews.push({
      id: `rev-${productId}-${i}`,
      author: NAMES[step % NAMES.length],
      city: CITIES[(step >> 3) % CITIES.length],
      rating,
      dateLabel: DATES[(step >> 5) % DATES.length],
      comment: COMMENTS[(step >> 2) % COMMENTS.length],
      verified: true,
    });
  }
  const ratingAverage =
    Math.round((reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length) * 10) / 10;
  return {
    ratingAverage,
    reviewCount: 12 + (seed % 47),
    reviews,
  };
}
