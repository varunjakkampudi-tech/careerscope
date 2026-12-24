import { describe, expect, it } from 'vitest';
import { cityOf, countryOfPlace, distanceKm, isCountryOnlyPlace } from './locations.js';

describe('cityOf', () => {
  it('resolves aliases and longer names first', () => {
    expect(cityOf('Whitefield, Bengaluru, Karnataka')?.name).toBe('Bengaluru');
    expect(cityOf('Navi Mumbai, Maharashtra')?.name).toBe('Navi Mumbai');
    expect(cityOf('Gachibowli, Hyderabad')?.name).toBe('Hyderabad');
    expect(cityOf('Vizag')?.name).toBe('Visakhapatnam');
  });

  it('never resolves a substring inside an unrelated place', () => {
    expect(cityOf('Puneet Nagar')).toBeNull();
    expect(cityOf('Somewhere unlisted')).toBeNull();
    expect(cityOf('')).toBeNull();
  });
});

describe('distanceKm', () => {
  it('approximates known city pairs', () => {
    const hyderabad = cityOf('Hyderabad')!;
    const warangal = cityOf('Warangal')!;
    const bengaluru = cityOf('Bengaluru')!;
    expect(distanceKm(hyderabad, hyderabad)).toBe(0);
    expect(distanceKm(hyderabad, warangal)).toBeGreaterThan(120);
    expect(distanceKm(hyderabad, warangal)).toBeLessThan(160);
    expect(distanceKm(hyderabad, bengaluru)).toBeGreaterThan(480);
    expect(distanceKm(hyderabad, bengaluru)).toBeLessThan(540);
    expect(distanceKm(warangal, hyderabad)).toBeCloseTo(distanceKm(hyderabad, warangal), 6);
  });
});

describe('countryOfPlace', () => {
  it('reads explicit countries and implies them from known cities', () => {
    expect(countryOfPlace('India')).toBe('india');
    expect(countryOfPlace('Hyderabad')).toBe('india');
    expect(countryOfPlace('Whitefield, Bengaluru')).toBe('india');
    expect(countryOfPlace('New York, NY')).toBe('us');
    expect(countryOfPlace('Austin, TX')).toBeNull();
    expect(countryOfPlace('')).toBeNull();
    expect(isCountryOnlyPlace('India')).toBe(true);
    expect(isCountryOnlyPlace('Hyderabad, India')).toBe(false);
  });
});
