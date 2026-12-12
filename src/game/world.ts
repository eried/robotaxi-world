// Static world content: cities, continents, traits and vehicles.

export type Trait = 'snow' | 'hills' | 'tourist' | 'nightlife' | 'port' | 'campus';
export type VehicleType = 'cab' | 'van' | 'semi' | 'optimus';
export type ContinentId = 'NA' | 'SA' | 'EU' | 'AF' | 'AS' | 'OC';

export interface City {
  id: string;
  name: string;
  lat: number;
  lon: number;
  continent: ContinentId;
  traits: Trait[];
}

export const TRAITS: Trait[] = ['snow', 'hills', 'tourist', 'nightlife', 'port', 'campus'];
export const VEHICLES: VehicleType[] = ['cab', 'van', 'semi', 'optimus'];

export const TRAIT_INFO: Record<Trait, { label: string; icon: string }> = {
  snow: { label: 'Snow', icon: '❄' },
  hills: { label: 'Hills', icon: '⛰' },
  tourist: { label: 'Tourist', icon: '★' },
  nightlife: { label: 'Nightlife', icon: '☾' },
  port: { label: 'Port', icon: '⚓' },
  campus: { label: 'Campus', icon: '◆' },
};

export const VEHICLE_INFO: Record<VehicleType, { label: string; blurb: string; model: string }> = {
  cab: { label: 'Cybercab', blurb: 'Two seats, fast, cheap. The workhorse.', model: 'cab' },
  van: { label: 'Robovan', blurb: 'Takes a whole group in one go. Slow to charge.', model: 'van' },
  semi: { label: 'Semi', blurb: 'A charger on wheels. Tops up every cab it passes.', model: 'semi' },
  optimus: { label: 'Optimus', blurb: 'Stands on a corner and keeps riders from wandering off.', model: 'optimus' },
};

export const CONTINENTS: Record<ContinentId, string> = {
  NA: 'North America',
  SA: 'South America',
  EU: 'Europe',
  AF: 'Africa',
  AS: 'Asia',
  OC: 'Oceania',
};

const c = (id: string, name: string, lat: number, lon: number, continent: ContinentId, ...traits: Trait[]): City => ({
  id, name, lat, lon, continent, traits,
});

export const CITIES: City[] = [
  c('sfo', 'San Francisco', 37.77, -122.42, 'NA', 'hills', 'campus'),
  c('lax', 'Los Angeles', 34.05, -118.24, 'NA', 'tourist', 'campus'),
  c('las', 'Las Vegas', 36.17, -115.14, 'NA', 'nightlife'),
  c('aus', 'Austin', 30.27, -97.74, 'NA', 'campus', 'nightlife'),
  c('den', 'Denver', 39.74, -104.99, 'NA', 'snow', 'hills'),
  c('chi', 'Chicago', 41.88, -87.63, 'NA', 'snow', 'port'),
  c('nyc', 'New York', 40.71, -74.01, 'NA', 'nightlife', 'snow'),
  c('yyz', 'Toronto', 43.65, -79.38, 'NA', 'snow', 'campus'),
  c('mex', 'Mexico City', 19.43, -99.13, 'NA', 'hills', 'tourist'),
  c('mia', 'Miami', 25.76, -80.19, 'NA', 'tourist', 'port'),
  c('scl', 'Santiago', -33.45, -70.67, 'SA', 'hills', 'snow'),
  c('bue', 'Buenos Aires', -34.6, -58.38, 'SA', 'nightlife'),
  c('rio', 'Rio de Janeiro', -22.91, -43.17, 'SA', 'hills', 'nightlife'),
  c('sao', 'São Paulo', -23.55, -46.63, 'SA', 'campus'),
  c('bog', 'Bogotá', 4.71, -74.07, 'SA', 'hills'),
  c('lon', 'London', 51.51, -0.13, 'EU', 'tourist', 'campus'),
  c('par', 'Paris', 48.86, 2.35, 'EU', 'tourist'),
  c('ams', 'Amsterdam', 52.37, 4.9, 'EU', 'port', 'campus'),
  c('ber', 'Berlin', 52.52, 13.4, 'EU', 'nightlife', 'snow'),
  c('osl', 'Oslo', 59.91, 10.75, 'EU', 'snow', 'port'),
  c('bcn', 'Barcelona', 41.39, 2.17, 'EU', 'tourist', 'nightlife'),
  c('rom', 'Rome', 41.9, 12.5, 'EU', 'hills', 'tourist'),
  c('zrh', 'Zurich', 47.38, 8.54, 'EU', 'snow', 'tourist'),
  c('lis', 'Lisbon', 38.72, -9.14, 'EU', 'hills', 'port'),
  c('cai', 'Cairo', 30.04, 31.24, 'AF', 'tourist'),
  c('los', 'Lagos', 6.52, 3.38, 'AF', 'port'),
  c('nbo', 'Nairobi', -1.29, 36.82, 'AF', 'hills', 'campus'),
  c('cpt', 'Cape Town', -33.92, 18.42, 'AF', 'tourist', 'port'),
  c('dxb', 'Dubai', 25.2, 55.27, 'AS', 'tourist', 'nightlife'),
  c('bom', 'Mumbai', 19.08, 72.88, 'AS', 'port'),
  c('blr', 'Bangalore', 12.97, 77.59, 'AS', 'campus'),
  c('sin', 'Singapore', 1.35, 103.82, 'AS', 'port', 'campus'),
  c('hkg', 'Hong Kong', 22.32, 114.17, 'AS', 'hills', 'campus'),
  c('sha', 'Shanghai', 31.23, 121.47, 'AS', 'port', 'nightlife'),
  c('sel', 'Seoul', 37.57, 126.98, 'AS', 'snow', 'nightlife'),
  c('tyo', 'Tokyo', 35.68, 139.69, 'AS', 'nightlife', 'campus'),
  c('bkk', 'Bangkok', 13.76, 100.5, 'AS', 'tourist', 'nightlife'),
  c('syd', 'Sydney', -33.87, 151.21, 'OC', 'port', 'tourist'),
  c('mel', 'Melbourne', -37.81, 144.96, 'OC', 'campus'),
  c('akl', 'Auckland', -36.85, 174.76, 'OC', 'hills', 'port'),
];

export const CITY_BY_ID: Record<string, City> = Object.fromEntries(CITIES.map((x) => [x.id, x]));

