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
  'الجودة ممتازة جداً والتغليف وصل سليم تماماً، والتوصيل كان أسرع من المتوقع. شكراً لآية صلاح جاليري على المصداقية.',
  'المنتج مطابق للصور والمواصفات بالظبط، وفريق العمل كان صبور جداً في الرد على كل استفساراتي قبل الطلب.',
  'التوصيل اتأخر يوم بسبب الزحمة لكن الموظفة تابعت معايا بكل ذوق ولطف لحد ما استلمت، والخامة فعلاً ممتازة.',
  'خامة محترمة جداً وسعر مناسب مقارنة بالسوق، والمندوب كان محترم جداً واستلمت بعد المعاينة.',
  'طلبته لتجهيز البيت وطلع فوق التوقعات في الشكل والاستخدام، بصراحة تعامل راقي وخدمة تفتح النفس.',
  'سألت كتير عن المقاسات والتفاصيل والموظف رد عليّ بكل هدوء واحترام، المنتج وصل بحالة ممتازة.',
  'جودة التصنيع حلوة جداً وتؤدي الغرض بزيادة، والتغليف كان محكم لدرجة مفيش أي خدش.',
  'تجربة شراء مريحة من أول رسالة لحد التسليم، الموظفين ذوق ومتعاونين جداً وسرعة الرد ممتازة.',
];

const DATES = ['منذ ٥ أيام', 'منذ أسبوع', 'منذ أسبوعين', 'منذ ٣ أسابيع', 'منذ شهر', 'منذ شهرين'];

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
  const count = 3 + (seed % 3); // 3 to 5 visible reviews
  const reviews: ProductReview[] = [];
  for (let i = 0; i < count; i++) {
    const step = hashSeed(`${seed}:${i}`);
    const bucket = step % 10;
    const rating = bucket === 0 ? 3 : bucket <= 3 ? 4 : 5;
    reviews.push({
      id: `rev-${productId}-${i}`,
      author: NAMES[(step + i) % NAMES.length],
      city: CITIES[(step >> 3) % CITIES.length],
      rating,
      dateLabel: DATES[(step >> 5) % DATES.length],
      comment: COMMENTS[(step + i * 3) % COMMENTS.length],
      verified: true,
    });
  }
  const ratingAverage =
    Math.round((reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length) * 10) / 10;
  return {
    ratingAverage,
    reviewCount: 14 + (seed % 52),
    reviews,
  };
}
