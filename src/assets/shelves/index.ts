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

export function getBundledShelfFallback(slugOrId: string | null | undefined): string {
  if (!slugOrId) return '';
  const key = slugOrId.trim().toLowerCase();
  return BUNDLED_SHELF_IMAGES[key] || '';
}
