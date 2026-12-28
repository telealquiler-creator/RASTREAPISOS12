import {
  ListingVerificationRecord,
  PropertyListing,
  VerifiedPack,
} from '../types';

const VERIFIED_PACKS_KEY = 'rastreapisos_verified_packs_v1';

function toLocalDateKey(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isVerifiedToday(
  verification: ListingVerificationRecord | undefined | null,
  now: Date = new Date()
): boolean {
  if (!verification || !verification.verifiedAt) return false;
  return toLocalDateKey(verification.verifiedAt) === toLocalDateKey(now);
}

export interface VerifiedListingEntry {
  listing: PropertyListing;
  verification: ListingVerificationRecord;
  isToday: boolean;
}

export function getVerifiedListingsList(
  listings: PropertyListing[],
  verifications: Record<string, ListingVerificationRecord>,
  opts?: {
    onlyToday?: boolean;
    onlyPublished?: boolean;
    provinceFilter?: string;
  }
): VerifiedListingEntry[] {
  const now = new Date();
  const listingById = new Map(listings.map((l) => [l.id, l]));
  const provinceNorm = (opts?.provinceFilter || '').trim().toLowerCase();

  const entries: VerifiedListingEntry[] = [];
  for (const v of Object.values(verifications)) {
    const listing = listingById.get(v.listingId);
    if (!listing) continue;
    const isToday = isVerifiedToday(v, now);
    if (opts?.onlyToday && !isToday) continue;
    if (opts?.onlyPublished && v.status !== 'publicado') continue;
    if (
      provinceNorm &&
      listing.province.trim().toLowerCase() !== provinceNorm &&
      listing.city.trim().toLowerCase() !== provinceNorm
    ) {
      continue;
    }
    entries.push({ listing, verification: v, isToday });
  }

  return entries.sort((a, b) => {
    if (a.isToday !== b.isToday) return a.isToday ? -1 : 1;
    return b.verification.verifiedAt.localeCompare(a.verification.verifiedAt);
  });
}

export function resolvePackListingIds(
  pack: VerifiedPack,
  listings: PropertyListing[],
  verifications: Record<string, ListingVerificationRecord>
): string[] {
  const existingIds = new Set(listings.map((l) => l.id));
  if (pack.mode === 'manual') {
    return Array.from(new Set(pack.listingIds)).filter((id) => existingIds.has(id));
  }
  const todayPublished = getVerifiedListingsList(listings, verifications, {
    onlyToday: true,
    onlyPublished: true,
    provinceFilter: pack.provinceFilter,
  });
  return todayPublished.slice(0, Math.max(1, pack.count)).map((e) => e.listing.id);
}

export function loadVerifiedPacks(): VerifiedPack[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(VERIFIED_PACKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is VerifiedPack =>
        Boolean(p) &&
        typeof p.id === 'string' &&
        typeof p.name === 'string' &&
        typeof p.price === 'number' &&
        Number.isFinite(p.price) &&
        p.price > 0 &&
        typeof p.count === 'number' &&
        Array.isArray(p.listingIds)
    );
  } catch {
    return [];
  }
}

export function saveVerifiedPacks(packs: VerifiedPack[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VERIFIED_PACKS_KEY, JSON.stringify(packs.slice(0, 100)));
  } catch {
    // ignore storage errors
  }
}
