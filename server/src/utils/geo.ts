import { LngLat } from '../models/User';

const EARTH_RADIUS_KM = 6371;

/** Fold Turkish place names so "Çankaya" and "cankaya" compare equal. */
export function normalizePlaceName(value?: string | null): string {
  return (value ?? '')
    .trim()
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');
}

/** Great-circle distance. Coordinates are [lng, lat]. */
export function haversineKm(a: LngLat, b: LngLat): number {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const [lng1, lat1] = a;
  const [lng2, lat2] = b;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}
