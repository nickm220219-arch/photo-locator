import { countryCodeToFlag } from './geocoder.js';
import { computePrecisionMetrics } from './brand-intelligence.js';

export const CLUE_CATEGORIES = [
  { id: 'astronomy', label: 'Sun & Moon' },
  { id: 'architecture', label: 'Bricks, Masonry & Architecture' },
  { id: 'indoor', label: 'Indoor, Sockets & Hardware' },
  { id: 'roads', label: 'Roads & Vehicles' },
  { id: 'infrastructure', label: 'Infrastructure & Street Furniture' },
  { id: 'language', label: 'Language & Scripts' },
  { id: 'nature', label: 'Nature, Terrain & Soil' }
];

export const CLUE_CATALOG = [
  // Sun & Moon
  { id: 'sun_south', category: 'astronomy', label: 'Midday sun in southern sky / shadows point North', hint: 'Northern Hemisphere' },
  { id: 'sun_north', category: 'astronomy', label: 'Midday sun in northern sky / shadows point South', hint: 'Southern Hemisphere' },
  { id: 'sun_overhead', category: 'astronomy', label: 'Sun nearly overhead / very short vertical shadows', hint: 'Tropical / Equatorial' },
  { id: 'moon_northern_tilt', category: 'astronomy', label: 'Crescent moon lit vertically on right (waxing "D")', hint: 'Northern Hemisphere' },
  { id: 'moon_southern_tilt', category: 'astronomy', label: 'Crescent moon tilted opposite (Southern tilt)', hint: 'Southern Hemisphere' },
  { id: 'moon_equatorial_boat', category: 'astronomy', label: 'Horizontal "Cheshire cat" / boat-shaped moon', hint: 'Near Equator' },

  // Bricks, Masonry & Architecture
  { id: 'brick_uk_victorian', category: 'architecture', label: 'Victorian red/brown brick terraces, chimneys & sash windows', hint: 'UK / Ireland' },
  { id: 'brick_dutch_gable', category: 'architecture', label: 'Stepped/bell gables & tall narrow brick townhouses', hint: 'Netherlands / Belgium' },
  { id: 'arch_mediterranean_terracotta', category: 'architecture', label: 'Terracotta barrel tiles & stucco/whitewashed walls', hint: 'Mediterranean' },
  { id: 'arch_us_wood_siding', category: 'architecture', label: 'Wood clapboard siding, shingle roofs & wide porches', hint: 'USA / Canada' },
  { id: 'roof_east_asian_tile', category: 'architecture', label: 'Curved grey/blue ceramic tiled roofs & overhanging eaves', hint: 'East Asia' },
  { id: 'arch_latin_pastel', category: 'architecture', label: 'Colorful pastel plastered facades & metal roll-up shutters', hint: 'Latin America' },
  { id: 'arch_eastern_panel', category: 'architecture', label: 'Prefab concrete panel apartment blocks (Khrushchyovka/panelák)', hint: 'Eastern Europe' },
  { id: 'arch_mena_sandstone', category: 'architecture', label: 'Flat roofs, beige sandstone/concrete & rooftop water tanks', hint: 'Middle East / North Africa' },
  { id: 'arch_australian_federation', category: 'architecture', label: 'Corrugated iron roofs, brick bungalows & wide verandas', hint: 'Australia / NZ' },
  { id: 'arch_nordic_timber', category: 'architecture', label: 'Painted red/yellow/dark timber houses & steep roofs', hint: 'Nordic countries' },

  // Indoor, Sockets & Hardware
  { id: 'plug_type_g_uk', category: 'indoor', label: '3 rectangular pin wall socket with individual switch (Type G)', hint: 'UK, Ireland, UAE' },
  { id: 'plug_type_ab_na_jp', category: 'indoor', label: '2 vertical flat parallel slots ± round ground pin (Type A/B)', hint: 'USA, Canada, Mexico, Japan, Taiwan' },
  { id: 'plug_type_cf_eu', category: 'indoor', label: 'Recessed round 2-pin Schuko / Euro wall socket (Type C/F)', hint: 'Continental Europe, South Korea' },
  { id: 'plug_type_i_au', category: 'indoor', label: 'Angled V-shaped flat blade wall socket (Type I)', hint: 'Australia, NZ, Argentina, China' },
  { id: 'window_tilt_turn', category: 'indoor', label: 'Single-handle tilt-and-turn window (Dreh-Kipp)', hint: 'Germany, Austria, Benelux, Central/East Europe' },
  { id: 'window_sash_cord', category: 'indoor', label: 'Vertical sliding sash window', hint: 'UK, Ireland, USA, Canada' },
  { id: 'switch_uk_pullcord', category: 'indoor', label: 'Bathroom ceiling pull-cord light switch', hint: 'UK / Ireland' },

  // Roads & Vehicles
  { id: 'drive_left', category: 'roads', label: 'Traffic drives on the LEFT side', hint: 'UK, JP, AU, IN, ZA, TH...' },
  { id: 'drive_right', category: 'roads', label: 'Traffic drives on the RIGHT side', hint: 'US, EU, BR, CN, RU...' },
  { id: 'road_yellow_center', category: 'roads', label: 'Yellow center road lines', hint: 'Americas, JP, ZA, NO...' },
  { id: 'road_white_center', category: 'roads', label: 'White center road lines', hint: 'Europe, AU, IN...' },
  { id: 'plate_eu_blue', category: 'roads', label: 'White long plate with blue EU left strip', hint: 'European Union' },
  { id: 'plate_uk_yellow_rear', category: 'roads', label: 'Yellow rear / white front license plates', hint: 'UK / Netherlands' },
  { id: 'plate_north_america', category: 'roads', label: 'Tall rectangular US/Canada style license plates', hint: 'North America' },
  { id: 'plate_japan_kei', category: 'roads', label: 'Yellow/white square plates & boxy kei cars', hint: 'Japan' },
  { id: 'plate_mercosur', category: 'roads', label: 'White plate with blue top band (Mercosur)', hint: 'Brazil / Argentina' },

  // Infrastructure & Street Furniture
  { id: 'pole_concrete_slotted', category: 'infrastructure', label: 'Slotted/holed concrete utility poles', hint: 'Poland, Romania, FR, JP...' },
  { id: 'pole_wooden', category: 'infrastructure', label: 'Round wooden utility poles', hint: 'US, CA, AU, UK, SE...' },
  { id: 'bollard_eu_red_white', category: 'infrastructure', label: 'White roadside bollards with red/orange reflector', hint: 'Central/East Europe, AU' },
  { id: 'hydrant_us_classic', category: 'infrastructure', label: 'Classic cast-iron curbside fire hydrant', hint: 'USA / Canada' },
  { id: 'signs_uk_transport', category: 'infrastructure', label: 'Round black-and-white/blue signs & striped crossings', hint: 'UK / Ireland' },
  { id: 'brand_uk_supermarket', category: 'infrastructure', label: "UK supermarket logo (Sainsbury's orange, Tesco blue/red, Asda lime, Morrisons, Waitrose, Co-op, M&S)", hint: 'United Kingdom' },
  { id: 'brand_uk_highstreet', category: 'infrastructure', label: 'UK high-street logo (Greggs blue/gold, Boots blue oval, WHSmith, Poundland, Royal Mail EIIR)', hint: 'United Kingdom' },

  // Language & Scripts
  { id: 'script_latin', category: 'language', label: 'Latin alphabet (English/European text)', hint: 'Global West / Americas' },
  { id: 'script_cyrillic', category: 'language', label: 'Cyrillic script (Д, Ж, И, П, Я)', hint: 'Russia / Ukraine / Balkans' },
  { id: 'script_arabic', category: 'language', label: 'Arabic script (right-to-left cursive)', hint: 'Middle East / North Africa' },
  { id: 'script_japanese', category: 'language', label: 'Japanese Hiragana/Katakana + Kanji', hint: 'Japan' },
  { id: 'script_korean', category: 'language', label: 'Korean Hangul (circles & straight strokes)', hint: 'South Korea' },
  { id: 'script_chinese', category: 'language', label: 'Chinese Hanzi characters only', hint: 'China / Taiwan / SG' },
  { id: 'script_greek', category: 'language', label: 'Greek alphabet (Ω, Σ, Δ, Λ)', hint: 'Greece / Cyprus' },
  { id: 'script_thai', category: 'language', label: 'Thai script (curled loops, tall characters)', hint: 'Thailand' },
  { id: 'script_devanagari', category: 'language', label: 'Devanagari script (top horizontal bar)', hint: 'India / Nepal' },
  { id: 'script_nordic_letters', category: 'language', label: 'Nordic letters (Å, Ä, Ö, Ø, Æ)', hint: 'Scandinavia / Finland' },

  // Nature, Terrain & Soil
  { id: 'veg_palm_tropical', category: 'nature', label: 'Tropical palm trees / coconut palms', hint: 'Tropics / Subtropics' },
  { id: 'veg_eucalyptus', category: 'nature', label: 'Eucalyptus / gum trees (peeling pale bark)', hint: 'Australia / CA / ZA' },
  { id: 'soil_red_outback', category: 'nature', label: 'Deep red/orange arid soil & scrub', hint: 'Australia Outback' },
  { id: 'soil_red_laterite', category: 'nature', label: 'Reddish-brown tropical clay/laterite soil', hint: 'Brazil / SEA / East Africa' },
  { id: 'veg_boreal_pine', category: 'nature', label: 'Dense boreal pine/spruce & birch forests', hint: 'Nordics / CA / Russia' },
  { id: 'veg_mediterranean_olive', category: 'nature', label: 'Olive trees, cypress & dry limestone hills', hint: 'Mediterranean' },
  { id: 'veg_temperate_broadleaf', category: 'nature', label: 'Lush green temperate deciduous trees & grass', hint: 'W/C Europe, NE US, JP' },
  { id: 'terrain_alpine', category: 'nature', label: 'Snow-capped alpine peaks & glacial valleys', hint: 'Alps / Andes / Rockies' }
];

const CLUE_MAP = new Map(CLUE_CATALOG.map((c) => [c.id, c]));

const COUNTRIES = [
  { code: 'GB', name: 'United Kingdom', lat: 51.5074, lon: -0.1278, radiusKm: 350, hem: 'N', drive: 'L', plug: 'G', traits: { sun_south: 2, moon_northern_tilt: 2, brick_uk_victorian: 5, plug_type_g_uk: 6, window_sash_cord: 4, switch_uk_pullcord: 5, drive_left: 4, road_white_center: 2, plate_uk_yellow_rear: 5, signs_uk_transport: 5, brand_uk_supermarket: 6, brand_uk_highstreet: 6, pole_wooden: 2, script_latin: 1, veg_temperate_broadleaf: 2 } },
  { code: 'IE', name: 'Ireland', lat: 53.3498, lon: -6.2603, radiusKm: 200, hem: 'N', drive: 'L', plug: 'G', traits: { sun_south: 2, moon_northern_tilt: 2, brick_uk_victorian: 4, plug_type_g_uk: 6, window_sash_cord: 4, switch_uk_pullcord: 4, drive_left: 4, road_white_center: 2, plate_eu_blue: 3, signs_uk_transport: 3, pole_wooden: 2, script_latin: 1, veg_temperate_broadleaf: 3 } },
  { code: 'NL', name: 'Netherlands', lat: 52.3676, lon: 4.9041, radiusKm: 150, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, brick_dutch_gable: 5, plug_type_cf_eu: 4, window_tilt_turn: 4, drive_right: 3, road_white_center: 2, plate_eu_blue: 3, plate_uk_yellow_rear: 3, script_latin: 1, veg_temperate_broadleaf: 2 } },
  { code: 'BE', name: 'Belgium', lat: 50.8503, lon: 4.3517, radiusKm: 130, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, brick_dutch_gable: 4, plug_type_cf_eu: 4, window_tilt_turn: 3, drive_right: 3, road_white_center: 2, plate_eu_blue: 3, pole_concrete_slotted: 2, script_latin: 1, veg_temperate_broadleaf: 2 } },
  { code: 'FR', name: 'France', lat: 46.6034, lon: 1.8883, radiusKm: 450, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, arch_mediterranean_terracotta: 3, plug_type_cf_eu: 4, window_tilt_turn: 2, drive_right: 3, road_white_center: 2, plate_eu_blue: 3, pole_concrete_slotted: 3, bollard_eu_red_white: 2, script_latin: 1, veg_mediterranean_olive: 2, veg_temperate_broadleaf: 2, terrain_alpine: 2 } },
  { code: 'DE', name: 'Germany', lat: 51.1657, lon: 10.4515, radiusKm: 350, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, plug_type_cf_eu: 5, window_tilt_turn: 5, drive_right: 3, road_white_center: 2, plate_eu_blue: 3, bollard_eu_red_white: 3, script_latin: 1, veg_temperate_broadleaf: 2, terrain_alpine: 2 } },
  { code: 'ES', name: 'Spain', lat: 40.4168, lon: -3.7038, radiusKm: 400, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, arch_mediterranean_terracotta: 5, plug_type_cf_eu: 4, window_tilt_turn: 2, drive_right: 3, road_white_center: 2, plate_eu_blue: 3, bollard_eu_red_white: 2, script_latin: 1, veg_mediterranean_olive: 4, veg_palm_tropical: 1 } },
  { code: 'PT', name: 'Portugal', lat: 39.3999, lon: -8.2245, radiusKm: 250, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, arch_mediterranean_terracotta: 5, plug_type_cf_eu: 4, drive_right: 3, road_white_center: 2, plate_eu_blue: 3, script_latin: 1, veg_mediterranean_olive: 4, veg_eucalyptus: 2 } },
  { code: 'IT', name: 'Italy', lat: 41.8719, lon: 12.5674, radiusKm: 420, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, arch_mediterranean_terracotta: 5, plug_type_cf_eu: 4, window_tilt_turn: 3, drive_right: 3, road_white_center: 2, plate_eu_blue: 3, bollard_eu_red_white: 2, script_latin: 1, veg_mediterranean_olive: 5, terrain_alpine: 3 } },
  { code: 'GR', name: 'Greece', lat: 39.0742, lon: 21.8243, radiusKm: 300, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, arch_mediterranean_terracotta: 5, plug_type_cf_eu: 4, drive_right: 3, road_white_center: 2, plate_eu_blue: 3, bollard_eu_red_white: 2, script_greek: 6, veg_mediterranean_olive: 5 } },
  { code: 'CH', name: 'Switzerland', lat: 46.8182, lon: 8.2275, radiusKm: 150, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, plug_type_cf_eu: 3, window_tilt_turn: 5, drive_right: 3, road_white_center: 2, bollard_eu_red_white: 2, script_latin: 1, terrain_alpine: 5, veg_temperate_broadleaf: 2 } },
  { code: 'AT', name: 'Austria', lat: 47.5162, lon: 14.5501, radiusKm: 200, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, plug_type_cf_eu: 5, window_tilt_turn: 5, drive_right: 3, road_white_center: 2, plate_eu_blue: 3, bollard_eu_red_white: 4, script_latin: 1, terrain_alpine: 5 } },
  { code: 'PL', name: 'Poland', lat: 51.9194, lon: 19.1451, radiusKm: 300, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, arch_eastern_panel: 4, plug_type_cf_eu: 4, window_tilt_turn: 4, drive_right: 3, road_white_center: 2, plate_eu_blue: 3, pole_concrete_slotted: 4, bollard_eu_red_white: 4, script_latin: 1, veg_temperate_broadleaf: 2 } },
  { code: 'CZ', name: 'Czechia', lat: 49.8175, lon: 15.473, radiusKm: 200, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, arch_eastern_panel: 4, plug_type_cf_eu: 4, window_tilt_turn: 4, drive_right: 3, road_white_center: 2, plate_eu_blue: 3, bollard_eu_red_white: 3, script_latin: 1, veg_temperate_broadleaf: 2 } },
  { code: 'RO', name: 'Romania', lat: 45.9432, lon: 24.9668, radiusKm: 280, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, arch_eastern_panel: 4, plug_type_cf_eu: 4, window_tilt_turn: 4, drive_right: 3, road_white_center: 2, plate_eu_blue: 3, pole_concrete_slotted: 5, bollard_eu_red_white: 3, script_latin: 1 } },
  { code: 'SE', name: 'Sweden', lat: 60.1282, lon: 18.6435, radiusKm: 450, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, arch_nordic_timber: 5, plug_type_cf_eu: 4, drive_right: 3, road_white_center: 2, plate_eu_blue: 3, pole_wooden: 3, script_nordic_letters: 5, script_latin: 1, veg_boreal_pine: 5 } },
  { code: 'NO', name: 'Norway', lat: 60.472, lon: 8.4689, radiusKm: 450, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, arch_nordic_timber: 5, plug_type_cf_eu: 4, drive_right: 3, road_yellow_center: 3, pole_wooden: 3, script_nordic_letters: 5, script_latin: 1, veg_boreal_pine: 4, terrain_alpine: 4 } },
  { code: 'FI', name: 'Finland', lat: 61.9241, lon: 25.7482, radiusKm: 400, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, arch_nordic_timber: 4, plug_type_cf_eu: 4, drive_right: 3, road_white_center: 2, plate_eu_blue: 3, pole_wooden: 3, script_nordic_letters: 4, script_latin: 1, veg_boreal_pine: 5 } },
  { code: 'RU', name: 'Russia', lat: 55.7558, lon: 37.6173, radiusKm: 1200, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, arch_eastern_panel: 5, plug_type_cf_eu: 4, window_tilt_turn: 3, drive_right: 3, road_white_center: 2, script_cyrillic: 6, veg_boreal_pine: 5, veg_temperate_broadleaf: 2 } },
  { code: 'UA', name: 'Ukraine', lat: 48.3794, lon: 31.1656, radiusKm: 500, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, arch_eastern_panel: 5, plug_type_cf_eu: 4, window_tilt_turn: 3, drive_right: 3, road_white_center: 2, script_cyrillic: 6, veg_temperate_broadleaf: 2 } },
  { code: 'TR', name: 'Turkey', lat: 38.9637, lon: 35.2433, radiusKm: 550, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, arch_mediterranean_terracotta: 3, arch_mena_sandstone: 3, plug_type_cf_eu: 4, window_tilt_turn: 3, drive_right: 3, road_white_center: 2, bollard_eu_red_white: 3, script_latin: 1, veg_mediterranean_olive: 3 } },
  { code: 'US', name: 'United States', lat: 39.8283, lon: -98.5795, radiusKm: 1400, hem: 'N', drive: 'R', plug: 'AB', traits: { sun_south: 2, moon_northern_tilt: 2, arch_us_wood_siding: 5, plug_type_ab_na_jp: 5, window_sash_cord: 4, drive_right: 3, road_yellow_center: 4, plate_north_america: 5, pole_wooden: 4, hydrant_us_classic: 5, script_latin: 1, veg_temperate_broadleaf: 2, veg_palm_tropical: 1, terrain_alpine: 2 } },
  { code: 'CA', name: 'Canada', lat: 56.1304, lon: -106.3468, radiusKm: 1200, hem: 'N', drive: 'R', plug: 'AB', traits: { sun_south: 2, moon_northern_tilt: 2, arch_us_wood_siding: 4, plug_type_ab_na_jp: 5, window_sash_cord: 3, drive_right: 3, road_yellow_center: 4, plate_north_america: 5, pole_wooden: 4, hydrant_us_classic: 4, script_latin: 1, veg_boreal_pine: 5, terrain_alpine: 3 } },
  { code: 'MX', name: 'Mexico', lat: 23.6345, lon: -102.5528, radiusKm: 700, hem: 'N', drive: 'R', plug: 'AB', traits: { sun_overhead: 2, arch_latin_pastel: 5, plug_type_ab_na_jp: 5, drive_right: 3, road_yellow_center: 3, plate_north_america: 3, script_latin: 1, veg_palm_tropical: 3 } },
  { code: 'BR', name: 'Brazil', lat: -14.235, lon: -51.9253, radiusKm: 1200, hem: 'S', drive: 'R', plug: 'N', traits: { sun_north: 2, sun_overhead: 2, moon_southern_tilt: 2, moon_equatorial_boat: 2, arch_latin_pastel: 5, drive_right: 3, road_yellow_center: 3, plate_mercosur: 5, soil_red_laterite: 4, script_latin: 1, veg_palm_tropical: 4 } },
  { code: 'AR', name: 'Argentina', lat: -38.4161, lon: -63.6167, radiusKm: 900, hem: 'S', drive: 'R', plug: 'I', traits: { sun_north: 3, moon_southern_tilt: 3, arch_latin_pastel: 3, plug_type_i_au: 5, drive_right: 3, road_yellow_center: 2, plate_mercosur: 5, script_latin: 1, terrain_alpine: 3 } },
  { code: 'CL', name: 'Chile', lat: -35.6751, lon: -71.543, radiusKm: 800, hem: 'S', drive: 'R', plug: 'CF', traits: { sun_north: 3, moon_southern_tilt: 3, arch_latin_pastel: 3, plug_type_cf_eu: 2, drive_right: 3, road_white_center: 2, script_latin: 1, terrain_alpine: 5 } },
  { code: 'CO', name: 'Colombia', lat: 4.5709, lon: -74.2973, radiusKm: 450, hem: 'E', drive: 'R', plug: 'AB', traits: { sun_overhead: 3, moon_equatorial_boat: 3, arch_latin_pastel: 5, plug_type_ab_na_jp: 4, drive_right: 3, road_yellow_center: 3, soil_red_laterite: 3, script_latin: 1, veg_palm_tropical: 3 } },
  { code: 'JP', name: 'Japan', lat: 36.2048, lon: 138.2529, radiusKm: 450, hem: 'N', drive: 'L', plug: 'AB', traits: { sun_south: 2, moon_northern_tilt: 2, roof_east_asian_tile: 5, plug_type_ab_na_jp: 4, drive_left: 4, road_yellow_center: 2, plate_japan_kei: 6, pole_concrete_slotted: 3, script_japanese: 6, veg_temperate_broadleaf: 2, terrain_alpine: 2 } },
  { code: 'KR', name: 'South Korea', lat: 35.9078, lon: 127.7669, radiusKm: 220, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, moon_northern_tilt: 2, roof_east_asian_tile: 4, plug_type_cf_eu: 4, drive_right: 3, road_yellow_center: 3, script_korean: 6, veg_temperate_broadleaf: 2 } },
  { code: 'CN', name: 'China', lat: 35.8617, lon: 104.1954, radiusKm: 1300, hem: 'N', drive: 'R', plug: 'I', traits: { sun_south: 2, moon_northern_tilt: 2, roof_east_asian_tile: 5, plug_type_i_au: 4, drive_right: 3, road_yellow_center: 2, script_chinese: 6, veg_temperate_broadleaf: 2 } },
  { code: 'TW', name: 'Taiwan', lat: 23.6978, lon: 120.9605, radiusKm: 180, hem: 'N', drive: 'R', plug: 'AB', traits: { sun_overhead: 2, roof_east_asian_tile: 4, plug_type_ab_na_jp: 4, drive_right: 3, road_yellow_center: 2, script_chinese: 6, veg_palm_tropical: 3 } },
  { code: 'TH', name: 'Thailand', lat: 15.87, lon: 100.9925, radiusKm: 450, hem: 'E', drive: 'L', plug: 'AB', traits: { sun_overhead: 3, moon_equatorial_boat: 3, roof_east_asian_tile: 2, plug_type_ab_na_jp: 2, drive_left: 4, road_yellow_center: 3, soil_red_laterite: 3, script_thai: 6, veg_palm_tropical: 5 } },
  { code: 'IN', name: 'India', lat: 20.5937, lon: 78.9629, radiusKm: 1000, hem: 'N', drive: 'L', plug: 'D', traits: { sun_overhead: 3, moon_equatorial_boat: 2, drive_left: 4, road_white_center: 2, soil_red_laterite: 3, script_devanagari: 6, veg_palm_tropical: 3 } },
  { code: 'AU', name: 'Australia', lat: -25.2744, lon: 133.7751, radiusKm: 1300, hem: 'S', drive: 'L', plug: 'I', traits: { sun_north: 4, moon_southern_tilt: 3, arch_australian_federation: 5, plug_type_i_au: 6, drive_left: 4, road_white_center: 2, pole_wooden: 2, bollard_eu_red_white: 2, veg_eucalyptus: 5, soil_red_outback: 6, script_latin: 1 } },
  { code: 'NZ', name: 'New Zealand', lat: -40.9006, lon: 174.886, radiusKm: 450, hem: 'S', drive: 'L', plug: 'I', traits: { sun_north: 4, moon_southern_tilt: 3, arch_australian_federation: 4, plug_type_i_au: 6, drive_left: 4, road_white_center: 2, veg_eucalyptus: 2, script_latin: 1, terrain_alpine: 4 } },
  { code: 'ZA', name: 'South Africa', lat: -30.5595, lon: 22.9375, radiusKm: 650, hem: 'S', drive: 'L', plug: 'M', traits: { sun_north: 4, moon_southern_tilt: 3, drive_left: 4, road_yellow_center: 3, veg_eucalyptus: 3, script_latin: 1 } },
  { code: 'EG', name: 'Egypt', lat: 26.8206, lon: 30.8025, radiusKm: 450, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, arch_mena_sandstone: 5, plug_type_cf_eu: 3, drive_right: 3, road_white_center: 2, script_arabic: 6, veg_palm_tropical: 3 } },
  { code: 'MA', name: 'Morocco', lat: 31.7917, lon: -7.0926, radiusKm: 400, hem: 'N', drive: 'R', plug: 'CF', traits: { sun_south: 2, arch_mena_sandstone: 5, plug_type_cf_eu: 3, drive_right: 3, road_white_center: 2, script_arabic: 6, veg_mediterranean_olive: 3, veg_palm_tropical: 2 } },
  { code: 'AE', name: 'United Arab Emirates', lat: 23.4241, lon: 53.8478, radiusKm: 250, hem: 'N', drive: 'R', plug: 'G', traits: { sun_overhead: 2, arch_mena_sandstone: 5, plug_type_g_uk: 5, drive_right: 3, road_yellow_center: 2, script_arabic: 6, veg_palm_tropical: 3 } }
];

const EXCLUSIVE_SCRIPTS = ['script_cyrillic', 'script_arabic', 'script_japanese', 'script_korean', 'script_chinese', 'script_greek', 'script_thai', 'script_devanagari'];
const PLUG_CODE_MAP = {
  plug_type_g_uk: 'G',
  plug_type_ab_na_jp: 'AB',
  plug_type_cf_eu: 'CF',
  plug_type_i_au: 'I'
};

export function getClueCatalog() {
  return {
    categories: CLUE_CATEGORIES,
    clues: CLUE_CATALOG
  };
}

export function deduceLocationFromClues(clueIds = []) {
  const uniqueIds = [...new Set((Array.isArray(clueIds) ? clueIds : []).filter((id) => CLUE_MAP.has(id)))];
  if (uniqueIds.length === 0) return [];

  const maxPossibleRaw = uniqueIds.reduce((sum, id) => {
    if ((id.startsWith('script_') && id !== 'script_latin') || id.startsWith('plug_type_')) return sum + 6;
    return sum + 4;
  }, 0);

  const scored = COUNTRIES.map((country) => {
    let score = 0;
    const matchedClues = [];
    const contradictingClues = [];

    for (const id of uniqueIds) {
      const clue = CLUE_MAP.get(id);
      const weight = country.traits[id] || 0;
      if (weight > 0) {
        score += weight;
        matchedClues.push(clue.label);
        continue;
      }

      if (id === 'drive_left' && country.drive === 'R') {
        score -= 6;
        contradictingClues.push('Drives on the RIGHT (not left)');
      } else if (id === 'drive_right' && country.drive === 'L') {
        score -= 6;
        contradictingClues.push('Drives on the LEFT (not right)');
      } else if ((id === 'sun_south' || id === 'moon_northern_tilt') && country.hem === 'S') {
        score -= 5;
        contradictingClues.push('Southern Hemisphere (sun/moon orientation differs)');
      } else if ((id === 'sun_north' || id === 'moon_southern_tilt') && country.hem === 'N') {
        score -= 5;
        contradictingClues.push('Northern Hemisphere (sun/moon orientation differs)');
      } else if (PLUG_CODE_MAP[id] && country.plug && country.plug !== PLUG_CODE_MAP[id]) {
        score -= 5;
        contradictingClues.push(`Uses Type ${country.plug} wall sockets`);
      } else if (EXCLUSIVE_SCRIPTS.includes(id)) {
        score -= 4;
        contradictingClues.push(`Different primary script (not ${clue.label})`);
      }
    }

    const confidence = Math.max(0, Math.min(98, Math.round((Math.max(0, score) / Math.max(1, maxPossibleRaw)) * 100)));
    const { precisionPct, precisionLabel } = computePrecisionMetrics(country.radiusKm, 'country', false);

    return {
      country: country.name,
      countryCode: country.code,
      flag: countryCodeToFlag(country.code),
      lat: country.lat,
      lon: country.lon,
      radiusKm: country.radiusKm,
      score,
      confidence,
      precisionPct,
      precisionLabel,
      matchedClues,
      contradictingClues
    };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.matchedClues.length - a.matchedClues.length;
  });

  return scored.filter((item) => item.score > 0).slice(0, 8);
}
