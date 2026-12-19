/**
 * Canonical job identity helpers shared by provider normalisation and
 * duplicate-application detection (9.12). Pure text canonicalisation only:
 * a shared canonical form is a resemblance signal, never proof that two
 * postings are the same opening.
 */

function collapse(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * A bracketed group a board adds to a title or company: "(Remote)", "[Berlin]".
 * Bounded to 200 characters so a long run of unclosed brackets cannot make
 * the scan quadratic. No real decoration is that long.
 */
const BRACKETED_DECORATION = /[([{][^)\]}]{0,200}[)\]}]/g;

/** Strip board decoration from a title so the same role keys identically. */
export function canonicalTitle(title: string): string {
  return collapse(
    title
      .toLowerCase()
      .replace(/\((?:m\/f\/d|m\/w\/d|f\/m\/x|all genders)\)/g, ' ')
      .replace(BRACKETED_DECORATION, ' ')
      .replace(/\b(?:job\s*)?(?:id|req(?:uisition)?|ref)[\s#:-]*[a-z0-9-]{3,}\b/g, ' ')
      .replace(/[–—-]\s{0,8}[a-z]{0,4}[\s#:-]{0,8}\d{3,}[a-z0-9-]{0,40}\s{0,8}$/g, ' ')
      .replace(/[^a-z0-9+#.\s]/g, ' '),
  );
}

/** Drop legal/generic suffixes that make "Acme" and "Acme Pvt Ltd" differ. */
export function canonicalCompany(company: string): string {
  return collapse(
    company
      .toLowerCase()
      .replace(BRACKETED_DECORATION, ' ')
      .replace(
        /\b(?:pvt|private|pte|ltd|limited|llp|llc|inc|incorporated|corp|corporation|co|company|gmbh|plc|technologies|technology|solutions|labs|systems|india)\b\.?/g,
        ' ',
      )
      .replace(/[^a-z0-9+&\s]/g, ' '),
  );
}

/** Reduce a location to its leading city, with common city aliases folded. */
export function canonicalLocation(location: string): string {
  const first = location
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .split(/[,/|;·]|\s+[-–—]\s+/)[0]
    ?.replace(/\b(?:hybrid|on-?site|in-?office|remote|wfh)\b/g, ' ');
  const city = collapse((first ?? '').replace(/[^a-z0-9\s]/g, ' '));
  return CITY_ALIASES[city] ?? city;
}

const CITY_ALIASES: Record<string, string> = {
  bengaluru: 'bangalore',
  bangaluru: 'bangalore',
  gurugram: 'gurgaon',
  bombay: 'mumbai',
  calcutta: 'kolkata',
  madras: 'chennai',
  trivandrum: 'thiruvananthapuram',
  'new delhi': 'delhi',
  ncr: 'delhi',
  'san francisco bay area': 'san francisco',
  sf: 'san francisco',
  nyc: 'new york',
  'new york city': 'new york',
};

/** Canonical identity key (title|company|place); remote folds place. */
export function jobIdentityKey(
  title: string,
  company: string,
  location: string,
  isRemote = false,
): string {
  return [
    canonicalTitle(title),
    canonicalCompany(company),
    isRemote ? 'remote' : canonicalLocation(location),
  ].join('|');
}
