// Static world content: cities, corridors, continents, traits, skills, codex.
// Numbers that tune the economy live in balance.json, not here.

export type Trait = 'snow' | 'hills' | 'tourist' | 'nightlife' | 'port' | 'campus';
export type VehicleType = 'cab' | 'van' | 'semi' | 'optimus';
export type SkillId = Trait | 'highway' | 'fleet';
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
export const SKILLS: SkillId[] = [...TRAITS, 'highway', 'fleet'];

export const TRAIT_INFO: Record<Trait, { label: string; icon: string }> = {
  snow: { label: 'Snow', icon: '❄' },
  hills: { label: 'Hills', icon: '⛰' },
  tourist: { label: 'Tourist', icon: '★' },
  nightlife: { label: 'Nightlife', icon: '☾' },
  port: { label: 'Port', icon: '⚓' },
  campus: { label: 'Campus', icon: '◆' },
};

export const VEHICLE_INFO: Record<VehicleType, { label: string; blurb: string; model: string }> = {
  cab: { label: 'Cybercab', blurb: 'Two seats. No steering wheel.', model: 'cab' },
  van: { label: 'Robovan', blurb: 'Lots of seats. Best in tourist and campus cities.', model: 'van' },
  semi: { label: 'Semi', blurb: 'Moves freight. Best in port cities.', model: 'semi' },
  optimus: { label: 'Optimus', blurb: 'Works the depot. Every car in the city earns more.', model: 'optimus' },
};

export const SKILL_INFO: Record<SkillId, { label: string; blurb: string }> = {
  snow: { label: 'Snow Driving', blurb: 'Learned from miles in snowy cities.' },
  hills: { label: 'Hill Climbing', blurb: 'Learned from miles in hilly cities.' },
  tourist: { label: 'Landmark Routing', blurb: 'Learned from miles in tourist cities.' },
  nightlife: { label: 'Night Vision', blurb: 'Learned from miles in nightlife cities.' },
  port: { label: 'Dock Logistics', blurb: 'Learned from miles in port cities.' },
  campus: { label: 'Pedestrian Flow', blurb: 'Learned from miles in campus cities.' },
  highway: { label: 'Highway Merge', blurb: 'Learned from miles on completed corridors.' },
  fleet: { label: 'Fleet Learning', blurb: 'Every mile teaches every car. Works everywhere.' },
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

export interface Corridor { id: string; name: string; cities: string[] }

export const CORRIDORS: Corridor[] = [
  { id: 'southwest', name: 'Southwest Loop', cities: ['sfo', 'lax', 'las'] },
  { id: 'lakes', name: 'Great Lakes Line', cities: ['chi', 'yyz', 'nyc'] },
  { id: 'gulf', name: 'Gulf Arc', cities: ['aus', 'mex', 'mia'] },
  { id: 'rockies', name: 'Front Range', cities: ['den', 'aus'] },
  { id: 'cone', name: 'Southern Cone', cities: ['scl', 'bue', 'sao', 'rio'] },
  { id: 'andes', name: 'Andes Link', cities: ['bog', 'scl'] },
  { id: 'channel', name: 'Channel Link', cities: ['lon', 'par', 'ams'] },
  { id: 'alps', name: 'Alpine Express', cities: ['zrh', 'rom', 'ber'] },
  { id: 'iberia', name: 'Iberian Coast', cities: ['lis', 'bcn'] },
  { id: 'nordic', name: 'Nordic Bridge', cities: ['osl', 'ber'] },
  { id: 'cape', name: 'Cape to Cairo', cities: ['cai', 'nbo', 'cpt'] },
  { id: 'gulfsea', name: 'Gulf Stream', cities: ['los', 'cpt'] },
  { id: 'arabian', name: 'Arabian Sea', cities: ['dxb', 'bom', 'blr'] },
  { id: 'strait', name: 'Malacca Strait', cities: ['sin', 'bkk'] },
  { id: 'china', name: 'China Coast', cities: ['hkg', 'sha'] },
  { id: 'eastsea', name: 'East Sea Line', cities: ['sel', 'tyo'] },
  { id: 'tasman', name: 'Tasman Link', cities: ['syd', 'mel', 'akl'] },
];

// Hidden trait pairs. Discovered by owning a city that has both traits.
export interface CodexEntry { id: string; traits: [Trait, Trait]; name: string; text: string }

export const CODEX: CodexEntry[] = [
  { id: 'snow-hills', traits: ['snow', 'hills'], name: 'Switchback Snowline', text: 'Icy hairpins at 3 a.m. and nobody at the wheel to panic.' },
  { id: 'snow-tourist', traits: ['snow', 'tourist'], name: 'Ski Shuttle', text: 'Drops you at the lift with the seats already warm.' },
  { id: 'snow-nightlife', traits: ['snow', 'nightlife'], name: 'Frost Nights', text: 'Home from the bar at minus 20 without waiting outside.' },
  { id: 'snow-port', traits: ['snow', 'port'], name: 'Icebreaker Docks', text: 'The harbour freezes over and the trucks keep going.' },
  { id: 'snow-campus', traits: ['snow', 'campus'], name: 'Winter Term', text: 'Nobody walks to the 8 a.m. lecture in a blizzard anymore.' },
  { id: 'hills-tourist', traits: ['hills', 'tourist'], name: 'Scenic Ridge', text: 'The car stops at every viewpoint. Somebody put that in the config.' },
  { id: 'hills-nightlife', traits: ['hills', 'nightlife'], name: 'Hilltop Lights', text: 'Late rides up the hill with the whole city lit up below.' },
  { id: 'hills-port', traits: ['hills', 'port'], name: 'Harbour Heights', text: 'Steep streets down to the water. Handbrake not included.' },
  { id: 'hills-campus', traits: ['hills', 'campus'], name: 'Lab on the Hill', text: 'Researchers ride up, the car drives itself back down.' },
  { id: 'tourist-nightlife', traits: ['tourist', 'nightlife'], name: 'Neon Postcard', text: 'Sightseeing at 2 a.m., since nobody has to drive.' },
  { id: 'tourist-port', traits: ['tourist', 'port'], name: 'Cruise Terminal', text: 'Three thousand people off one ship and no taxi line.' },
  { id: 'tourist-campus', traits: ['tourist', 'campus'], name: 'Museum Mile', text: 'Students and tourists on the same routes. Nobody gets lost.' },
  { id: 'nightlife-port', traits: ['nightlife', 'port'], name: 'Night Shift Harbour', text: 'The docks and the clubs keep the same hours.' },
  { id: 'nightlife-campus', traits: ['nightlife', 'campus'], name: 'Finals Week', text: 'The library closes at 2. The car is already outside.' },
  { id: 'port-campus', traits: ['port', 'campus'], name: 'Maritime Academy', text: 'Logistics class, taught by the trucks.' },
];

export const START_CITY_SUGGESTIONS = ['sfo', 'aus', 'lon', 'tyo', 'syd', 'sao'];
