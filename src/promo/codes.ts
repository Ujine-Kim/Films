import { randomInt } from 'crypto';
import { films } from '../data/films';

// No 0/O, 1/I/L, 5/S, 2/Z: codes get read aloud and typed from paper.
const ALPHABET = 'ABCDEFGHJKMNPQRTUVWXY346789';

/** Random code like "K7QM-RX4P" (8 symbols from 27 ≈ 38 bits — far beyond guessing at our rate limit). */
export function generatePromoCode(prefix?: string): string {
  const pick = (n: number) => Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  const body = `${pick(4)}-${pick(4)}`;
  return prefix ? `${normalizePromoCode(prefix)}-${body}` : body;
}

/** What the visitor typed → stored form: upper case, no spaces, single dashes. */
export function normalizePromoCode(input: string): string {
  return input.toUpperCase().trim().replace(/[\s_]+/g, '-').replace(/[^A-Z0-9А-ЯЁ-]/g, '')
    .replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 32);
}

/** Rental length for a film that can be granted by a code; null if it can't (unknown or coming soon). */
export function grantableRentHours(filmSlug: string): number | null {
  const film = films.find(f => f.slug === filmSlug);
  if (!film || film.comingSoon) return null;
  return film.rentHours;
}
