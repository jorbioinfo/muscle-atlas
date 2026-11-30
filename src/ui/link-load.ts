import { LINK_PARAM } from '../logic/link.ts';

/** The `&`-separated entries of a location hash (with or without `#`); empty for no hash. */
function hashEntries(hash: string): string[] {
  const body = hash.startsWith('#') ? hash.slice(1) : hash;
  return body ? body.split('&') : [];
}

const isLinkEntry = (entry: string) => entry.startsWith(`${LINK_PARAM}=`);

/** Which highlight the address bar asks for: an `h=` link entry wins over `?highlight=`. */
export function pickHighlightSource(search: string, hash: string): 'fragment' | 'param' | 'none' {
  if (hashEntries(hash).some(isLinkEntry)) return 'fragment';
  if (new URLSearchParams(search).has('highlight')) return 'param';
  return 'none';
}

/** The hash without its `h=` entry (`''` when nothing else is left), as `#…`. */
export function dropLinkEntry(hash: string): string {
  const rest = hashEntries(hash).filter((entry) => !isLinkEntry(entry));
  return rest.length ? `#${rest.join('&')}` : '';
}
