/**
 * Place-name knowledge shared by the provider pre-filter and the matching
 * engine, so both agree which names are the same job market.
 */

/** Cities that share a job market, so a Gurgaon role suits a Delhi candidate. */
export const METROS: readonly (readonly string[])[] = [
  ['delhi', 'new delhi', 'gurgaon', 'gurugram', 'noida', 'ghaziabad', 'faridabad', 'ncr'],
  ['bangalore', 'bengaluru', 'whitefield', 'electronic city'],
  ['mumbai', 'navi mumbai', 'thane', 'pune'],
  ['hyderabad', 'secunderabad', 'gachibowli', 'hitec city', 'telangana'],
  ['chennai', 'madras'],
  ['kochi', 'cochin', 'ernakulam', 'trivandrum', 'thiruvananthapuram'],
  ['san francisco', 'bay area', 'palo alto', 'mountain view', 'san jose', 'sunnyvale'],
  ['new york', 'nyc', 'brooklyn', 'jersey city'],
];

/**
 * Approximate city-centre coordinates for the places postings and profiles
 * actually name, so location fit can grade by distance/commute (Stage 7.05)
 * without a geocoding call: deterministic, offline, and no candidate location
 * ever leaves the process. Coordinates are city-level only — a distance from
 * this table is an approximation for scoring, never a route or travel time.
 */
export interface CityCoordinates {
  /** Display name used in match reasons. */
  name: string;
  latitude: number;
  longitude: number;
  /** Other spellings that mean this city, matched as whole place-name tokens. */
  aliases?: readonly string[];
}

export const CITY_COORDINATES: readonly CityCoordinates[] = [
  {
    name: 'Hyderabad',
    latitude: 17.385,
    longitude: 78.4867,
    aliases: ['secunderabad', 'gachibowli', 'hitec city'],
  },
  {
    name: 'Bengaluru',
    latitude: 12.9716,
    longitude: 77.5946,
    aliases: ['bangalore', 'whitefield', 'electronic city'],
  },
  { name: 'Chennai', latitude: 13.0827, longitude: 80.2707, aliases: ['madras'] },
  { name: 'Mumbai', latitude: 19.076, longitude: 72.8777, aliases: ['bombay'] },
  { name: 'Navi Mumbai', latitude: 19.033, longitude: 73.0297 },
  { name: 'Thane', latitude: 19.2183, longitude: 72.9781 },
  { name: 'Pune', latitude: 18.5204, longitude: 73.8567 },
  { name: 'Delhi', latitude: 28.6139, longitude: 77.209, aliases: ['new delhi'] },
  { name: 'Gurugram', latitude: 28.4595, longitude: 77.0266, aliases: ['gurgaon'] },
  { name: 'Noida', latitude: 28.5355, longitude: 77.391 },
  { name: 'Ghaziabad', latitude: 28.6692, longitude: 77.4538 },
  { name: 'Faridabad', latitude: 28.4089, longitude: 77.3178 },
  { name: 'Kolkata', latitude: 22.5726, longitude: 88.3639, aliases: ['calcutta'] },
  { name: 'Ahmedabad', latitude: 23.0225, longitude: 72.5714 },
  { name: 'Jaipur', latitude: 26.9124, longitude: 75.7873 },
  { name: 'Lucknow', latitude: 26.8467, longitude: 80.9462 },
  { name: 'Kochi', latitude: 9.9312, longitude: 76.2673, aliases: ['cochin', 'ernakulam'] },
  { name: 'Thiruvananthapuram', latitude: 8.5241, longitude: 76.9366, aliases: ['trivandrum'] },
  { name: 'Coimbatore', latitude: 11.0168, longitude: 76.9558 },
  { name: 'Madurai', latitude: 9.9252, longitude: 78.1198 },
  { name: 'Visakhapatnam', latitude: 17.6868, longitude: 83.2185, aliases: ['vizag'] },
  { name: 'Vijayawada', latitude: 16.5062, longitude: 80.648 },
  { name: 'Warangal', latitude: 17.9689, longitude: 79.5941 },
  { name: 'Mysuru', latitude: 12.2958, longitude: 76.6394, aliases: ['mysore'] },
  { name: 'Mangaluru', latitude: 12.9141, longitude: 74.856, aliases: ['mangalore'] },
  { name: 'Indore', latitude: 22.7196, longitude: 75.8577 },
  { name: 'Bhopal', latitude: 23.2599, longitude: 77.4126 },
  { name: 'Nagpur', latitude: 21.1458, longitude: 79.0882 },
  { name: 'Surat', latitude: 21.1702, longitude: 72.8311 },
  { name: 'Vadodara', latitude: 22.3072, longitude: 73.1812, aliases: ['baroda'] },
  { name: 'Chandigarh', latitude: 30.7333, longitude: 76.7794 },
  { name: 'Mohali', latitude: 30.7046, longitude: 76.7179 },
  { name: 'Bhubaneswar', latitude: 20.2961, longitude: 85.8245 },
  { name: 'Patna', latitude: 25.5941, longitude: 85.1376 },
  { name: 'Guwahati', latitude: 26.1445, longitude: 91.7362 },
  { name: 'Dehradun', latitude: 30.3165, longitude: 78.0322 },
  { name: 'Rajahmundry', latitude: 17.0005, longitude: 81.804 },
  { name: 'Bhimavaram', latitude: 16.5449, longitude: 81.5212 },
  { name: 'Tanuku', latitude: 16.7513, longitude: 81.6812 },
  { name: 'Palakollu', latitude: 16.5169, longitude: 81.7334 },
  { name: 'Narsapuram', latitude: 16.4347, longitude: 81.698 },
  { name: 'San Francisco', latitude: 37.7749, longitude: -122.4194, aliases: ['bay area'] },
  { name: 'Palo Alto', latitude: 37.4419, longitude: -122.143 },
  { name: 'Mountain View', latitude: 37.3861, longitude: -122.0839 },
  { name: 'San Jose', latitude: 37.3387, longitude: -121.8853 },
  { name: 'Sunnyvale', latitude: 37.3688, longitude: -122.0363 },
  { name: 'New York', latitude: 40.7128, longitude: -74.006, aliases: ['nyc'] },
  { name: 'Brooklyn', latitude: 40.6782, longitude: -73.9442 },
  { name: 'Jersey City', latitude: 40.7178, longitude: -74.0431 },
];

function placeTokens(place: string): string {
  return ` ${place
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;
}

/**
 * The known city a free-text place names, or null. Whole-token matching only,
 * longest name first, so "Navi Mumbai" wins over "Mumbai" and an unrelated
 * "Puneet Nagar" never resolves to Pune.
 */
export function cityOf(place: string): CityCoordinates | null {
  const value = placeTokens(place);
  let best: CityCoordinates | null = null;
  let bestLength = 0;
  for (const city of CITY_COORDINATES) {
    for (const spelling of [city.name, ...(city.aliases ?? [])]) {
      const name = spelling
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
      if (name.length > bestLength && value.includes(` ${name} `)) {
        best = city;
        bestLength = name.length;
      }
    }
  }
  return best;
}

/**
 * Every known city a free-text place names, de-duplicated. A multi-city
 * posting ("Visakhapatnam / Hyderabad") is several possible workplaces;
 * grading it by the single longest name (cityOf) measured distance to a
 * city the candidate may never need to reach. Overlapping names keep the
 * longer spelling's city ("Navi Mumbai" is not also "Mumbai").
 */
export function citiesOf(place: string): CityCoordinates[] {
  const value = placeTokens(place);
  const hits: { city: CityCoordinates; start: number; end: number }[] = [];
  for (const city of CITY_COORDINATES) {
    for (const spelling of [city.name, ...(city.aliases ?? [])]) {
      const name = spelling
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
      let at = value.indexOf(` ${name} `);
      while (at !== -1) {
        hits.push({ city, start: at + 1, end: at + 1 + name.length });
        at = value.indexOf(` ${name} `, at + 1);
      }
    }
  }
  // Longest span first: a hit contained in a longer hit is the same place.
  hits.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
  const kept: typeof hits = [];
  for (const hit of hits) {
    if (kept.some((k) => hit.start >= k.start && hit.end <= k.end)) continue;
    kept.push(hit);
  }
  const seen = new Set<string>();
  return kept
    .sort((a, b) => a.start - b.start)
    .filter((hit) => {
      if (seen.has(hit.city.name)) return false;
      seen.add(hit.city.name);
      return true;
    })
    .map((hit) => hit.city);
}

/** Known cities outside India in the table above; every other known city is Indian. */
const US_CITY_NAMES = new Set([
  'San Francisco',
  'Palo Alto',
  'Mountain View',
  'San Jose',
  'Sunnyvale',
  'New York',
  'Brooklyn',
  'Jersey City',
]);

/**
 * The country a free-text place names, or null. An explicit country word
 * wins; otherwise a known city implies its country, so a candidate who
 * asked for "India" matches a Hyderabad posting and a posting that says
 * only "India" is not treated as a different place from Hyderabad.
 */
export function countryOfPlace(place: string): 'india' | 'us' | 'uk' | null {
  const value = placeTokens(place);
  if (value.includes(' india ')) return 'india';
  if (value.includes(' united states ') || value.includes(' usa ') || value.includes(' us '))
    return 'us';
  if (value.includes(' united kingdom ') || value.includes(' uk ')) return 'uk';
  const city = cityOf(place);
  if (!city) return null;
  return US_CITY_NAMES.has(city.name) ? 'us' : 'india';
}

/** True when the place names a country and no city ("India", "USA"). */
export function isCountryOnlyPlace(place: string): boolean {
  const tokens = place
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim();
  return [
    'india',
    'us',
    'usa',
    'united states',
    'united states of america',
    'uk',
    'united kingdom',
    'great britain',
  ].includes(tokens);
}

/** Straight-line distance in kilometres between two known cities (haversine). */
export function distanceKm(from: CityCoordinates, to: CityCoordinates): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(to.latitude - from.latitude);
  const dLon = radians(to.longitude - from.longitude);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
