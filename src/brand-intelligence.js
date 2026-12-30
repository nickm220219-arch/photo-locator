/**
 * Comprehensive UK & International Retail, Supermarket, High-Street, Transit & Street-Brand Intelligence
 * + Geospatial Precision % Calculator.
 */

export const BRAND_DATABASE = [
  // --- UK Supermarkets & Grocery ---
  {
    id: 'sainsburys',
    name: "Sainsbury's",
    aliases: ["sainsbury's", 'sainsburys', 'sainsbury', "sainsbury's local", 'nectar', 'tu clothing', 'taste the difference'],
    category: 'UK Supermarket',
    countryCodes: ['GB'],
    footprint: 'United Kingdom (Nationwide)',
    defaultLat: 52.4862,
    defaultLon: -1.8904,
    defaultRadiusKm: 320,
    visualSignature: 'Warm orange (#F06C00) serif/sans wordmark, orange & dark-plum "Sainsbury\'s Local" fascia, purple Nectar loyalty tags, orange carrier bags.'
  },
  {
    id: 'tesco',
    name: 'Tesco',
    aliases: ['tesco', 'tesco express', 'tesco extra', 'tesco superstore', 'tesco metro', 'clubcard', 'finest*', 'one stop'],
    category: 'UK Supermarket',
    countryCodes: ['GB', 'IE'],
    footprint: 'United Kingdom & Ireland (also CZ/HU/SK in Central Europe — check £ vs €)',
    defaultLat: 52.3555,
    defaultLon: -1.1743,
    defaultRadiusKm: 340,
    visualSignature: 'Bold royal-blue uppercase TESCO wordmark with five red dashed chevron stripes underneath, yellow "Clubcard Price" shelf badges, blue/white delivery vans.'
  },
  {
    id: 'asda',
    name: 'Asda',
    aliases: ['asda', 'asda express', 'asda living', 'george at asda', 'asda superstore'],
    category: 'UK Supermarket',
    countryCodes: ['GB'],
    footprint: 'United Kingdom (strong across Northern England, Midlands, Scotland & Wales)',
    defaultLat: 53.7997,
    defaultLon: -1.5492,
    defaultRadiusKm: 310,
    visualSignature: 'Bright lime-green (#78BE20) bold rounded block uppercase ASDA letters on green or dark charcoal fascia.'
  },
  {
    id: 'morrisons',
    name: 'Morrisons',
    aliases: ['morrisons', 'morrisons daily', 'wm morrison', 'market street morrisons'],
    category: 'UK Supermarket',
    countryCodes: ['GB'],
    footprint: 'United Kingdom (Nationwide, strong Yorkshire/Northern heritage)',
    defaultLat: 53.7948,
    defaultLon: -1.7524,
    defaultRadiusKm: 310,
    visualSignature: 'Dark green & golden-yellow branding with golden leaf/tree rising from the "M" in Morrisons.'
  },
  {
    id: 'waitrose',
    name: 'Waitrose & Partners',
    aliases: ['waitrose', 'waitrose & partners', 'little waitrose', 'john lewis'],
    category: 'UK Supermarket / Department Store',
    countryCodes: ['GB'],
    footprint: 'United Kingdom (heavily concentrated in London, South East & affluent market towns)',
    defaultLat: 51.5074,
    defaultLon: -0.60,
    defaultRadiusKm: 240,
    visualSignature: 'Deep olive/forest green fascia with clean white geometric sans-serif "WAITROSE & PARTNERS" typography.'
  },
  {
    id: 'marks_and_spencer',
    name: 'Marks & Spencer (M&S)',
    aliases: ['marks & spencer', 'marks and spencer', 'm&s', 'm&s food', 'm&s foodhall', 'm&s simply food', 'percy pig'],
    category: 'UK Food & Retail',
    countryCodes: ['GB', 'IE'],
    footprint: 'United Kingdom & Ireland (primary footprint)',
    defaultLat: 52.2,
    defaultLon: -1.3,
    defaultRadiusKm: 330,
    visualSignature: 'Clean black, white, or dark-emerald fascia with minimalist "M&S" or "M&S FOODHALL" uppercase lettering.'
  },
  {
    id: 'coop_uk',
    name: 'Co-op Food (UK)',
    aliases: ['co-op', 'the co-operative', 'coop food'],
    category: 'UK Convenience & Grocery',
    countryCodes: ['GB'],
    footprint: 'United Kingdom (ubiquitous in towns, villages & neighborhoods)',
    defaultLat: 53.4808,
    defaultLon: -2.2426,
    defaultRadiusKm: 340,
    visualSignature: 'Bright cyan-blue (#00B1E7) rounded 1960s cloverleaf "co-op" monogram on slate-grey/charcoal fascia.'
  },
  {
    id: 'iceland_uk',
    name: 'Iceland / The Food Warehouse',
    aliases: ['iceland foods', 'the food warehouse', 'iceland supermarket'],
    category: 'UK Frozen & Grocery',
    countryCodes: ['GB'],
    footprint: 'United Kingdom',
    defaultLat: 53.2,
    defaultLon: -2.9,
    defaultRadiusKm: 320,
    visualSignature: 'Crimson/bright-red fascia with bold white "Iceland" wordmark and grey/orange promotional banners.'
  },
  {
    id: 'booths',
    name: 'Booths',
    aliases: ['booths', 'booths supermarket', 'booths country', 'e.h. booth'],
    category: 'Regional Northern England Supermarket',
    countryCodes: ['GB'],
    footprint: 'Northern England ONLY (Lancashire, Cumbria, Yorkshire, Cheshire)',
    defaultLat: 53.95,
    defaultLon: -2.60,
    defaultRadiusKm: 75,
    visualSignature: 'Classic burgundy/dark-green or cream serif "BOOTHS" signage — strictly located in North West / North Yorkshire England.'
  },
  {
    id: 'scotmid',
    name: 'Scotmid Co-operative',
    aliases: ['scotmid'],
    category: 'Scottish Convenience & Grocery',
    countryCodes: ['GB'],
    footprint: 'Scotland ONLY (Edinburgh, Lothian, Central Belt & Highlands)',
    defaultLat: 55.9533,
    defaultLon: -3.1883,
    defaultRadiusKm: 95,
    visualSignature: 'Red/blue "SCOTMID" co-operative fascia — strictly in Scotland.'
  },
  {
    id: 'aldi_uk',
    name: 'Aldi',
    aliases: ['aldi', 'aldi süd', 'aldi local'],
    category: 'Discount Supermarket',
    countryCodes: ['GB', 'IE', 'DE', 'AU', 'US'],
    footprint: 'UK, Ireland, Germany, Australia, USA (check £ price tags & UK plates for UK)',
    defaultLat: 52.5,
    defaultLon: -1.5,
    defaultRadiusKm: 350,
    visualSignature: 'Dark navy square with light-blue/white tilted "A" bars framed by a red-orange-yellow border.'
  },
  {
    id: 'lidl',
    name: 'Lidl',
    aliases: ['lidl', 'lidl plus'],
    category: 'Discount Supermarket',
    countryCodes: ['GB', 'IE', 'DE', 'FR', 'ES', 'PL'],
    footprint: 'UK & Europe-wide (check £ sterling, English text, and left-hand drive for UK)',
    defaultLat: 52.4,
    defaultLon: -1.5,
    defaultRadiusKm: 350,
    visualSignature: 'Royal-blue square containing a bright yellow circle with a red ring and blue "Lidl" text with a tilted red "i".'
  },
  {
    id: 'premier_stores',
    name: 'Premier Stores',
    aliases: ['premier express', 'premier store', 'premier convenience'],
    category: 'UK Convenience Store',
    countryCodes: ['GB'],
    footprint: 'United Kingdom',
    defaultLat: 52.5,
    defaultLon: -1.5,
    defaultRadiusKm: 330,
    visualSignature: 'Bright yellow and purple fascia with bold italic "Premier" script (Booker/Tesco group).'
  },
  {
    id: 'londis_nisa',
    name: 'Londis / Nisa / Budgens / Costcutter',
    aliases: ['londis', 'nisa local', 'budgens', 'costcutter', 'farmfoods', 'ocado'],
    category: 'UK Convenience / Grocery',
    countryCodes: ['GB'],
    footprint: 'United Kingdom',
    defaultLat: 52.5,
    defaultLon: -1.5,
    defaultRadiusKm: 330,
    visualSignature: 'Distinctive UK local convenience store fascias (Londis white/green/red tree, Nisa Local grey/yellow, Costcutter dark green).'
  },

  // --- UK High Street, Bakery, Coffee, Pharmacy & Retail ---
  {
    id: 'greggs',
    name: 'Greggs',
    aliases: ['greggs'],
    category: 'UK Bakery Chain',
    countryCodes: ['GB'],
    footprint: 'United Kingdom ONLY (high streets, retail parks, stations nationwide)',
    defaultLat: 53.0,
    defaultLon: -1.5,
    defaultRadiusKm: 320,
    visualSignature: 'Royal-blue (#00558F) badge with four orange-gold squares arranged in a 2x2 grid next to bold white "GREGGS" text.'
  },
  {
    id: 'boots',
    name: 'Boots',
    aliases: ['boots', 'boots pharmacy', 'boots chemist', 'boots opticians', 'boots.com'],
    category: 'UK Pharmacy & Beauty',
    countryCodes: ['GB', 'IE'],
    footprint: 'United Kingdom & Ireland',
    defaultLat: 52.5,
    defaultLon: -1.4,
    defaultRadiusKm: 330,
    visualSignature: 'Classic blue oval lozenge emblem containing white flowing 19th-century cursive "Boots" script.'
  },
  {
    id: 'superdrug',
    name: 'Superdrug',
    aliases: ['superdrug'],
    category: 'UK Health & Beauty',
    countryCodes: ['GB', 'IE'],
    footprint: 'United Kingdom & Ireland',
    defaultLat: 52.4,
    defaultLon: -1.4,
    defaultRadiusKm: 330,
    visualSignature: 'Hot pink / magenta fascia with white uppercase "SUPERDRUG" and star emblem.'
  },
  {
    id: 'whsmith',
    name: 'WHSmith / TGJones',
    aliases: ['whsmith', 'w h smith', 'tgjones'],
    category: 'UK Newsagent & Bookseller',
    countryCodes: ['GB'],
    footprint: 'United Kingdom (high streets, railway stations, airports, hospitals)',
    defaultLat: 52.2,
    defaultLon: -1.3,
    defaultRadiusKm: 330,
    visualSignature: 'Deep navy-blue fascia with crisp white "WHSmith" lettering.'
  },
  {
    id: 'poundland',
    name: 'Poundland',
    aliases: ['poundland', 'pep&co'],
    category: 'UK Variety Store',
    countryCodes: ['GB'],
    footprint: 'United Kingdom (called "Dealz" in Republic of Ireland & mainland Europe)',
    defaultLat: 52.58,
    defaultLon: -1.98,
    defaultRadiusKm: 320,
    visualSignature: 'Teal-turquoise & yellow fascia with bold "Poundland" wordmark.'
  },
  {
    id: 'bm_home_bargains',
    name: 'B&M / Home Bargains',
    aliases: ['b&m', 'b&m bargains', 'b&m home store', 'home bargains', 'heron foods'],
    category: 'UK Discount Retail',
    countryCodes: ['GB'],
    footprint: 'United Kingdom',
    defaultLat: 53.4,
    defaultLon: -2.2,
    defaultRadiusKm: 320,
    visualSignature: 'B&M royal-blue & bright-orange bold letters; Home Bargains crimson-red & sky-blue fascia.'
  },
  {
    id: 'argos_currys_diy',
    name: 'Argos / Currys / Screwfix / B&Q / Halfords',
    aliases: ['argos', 'currys', 'currys pc world', 'screwfix', 'b&q', 'wickes', 'toolstation', 'halfords', 'dunelm', 'pets at home'],
    category: 'UK Retail & DIY',
    countryCodes: ['GB', 'IE'],
    footprint: 'United Kingdom (& select Ireland)',
    defaultLat: 52.5,
    defaultLon: -1.5,
    defaultRadiusKm: 330,
    visualSignature: 'Argos red badge with curved white underline; B&Q orange square; Screwfix blue/red bolt slash; Halfords orange/black.'
  },
  {
    id: 'primark',
    name: 'Primark',
    aliases: ['primark'],
    category: 'UK / European Fashion Retail',
    countryCodes: ['GB'],
    footprint: 'United Kingdom & Europe (IMPORTANT: branded "Penneys" in Republic of Ireland!)',
    defaultLat: 52.4,
    defaultLon: -1.5,
    defaultRadiusKm: 340,
    visualSignature: 'Aqua/cyan-blue uppercase "PRIMARK" lettering (if branded "PENNEYS" in same font, location is Republic of Ireland!).'
  },
  {
    id: 'penneys_ie',
    name: 'Penneys (Primark Ireland)',
    aliases: ['penneys'],
    category: 'Irish Fashion Retail',
    countryCodes: ['IE'],
    footprint: 'Republic of Ireland ONLY',
    defaultLat: 53.3498,
    defaultLon: -6.2603,
    defaultRadiusKm: 130,
    visualSignature: 'Cyan/white "PENNEYS" storefront — exclusively used in Republic of Ireland instead of Primark.'
  },
  {
    id: 'tk_maxx',
    name: 'TK Maxx',
    aliases: ['tk maxx', 't.k. maxx'],
    category: 'UK / EU / AU Off-Price Retail',
    countryCodes: ['GB', 'IE', 'DE', 'PL', 'NL', 'AU'],
    footprint: 'UK, Ireland, Europe & Australia (uses "TK" instead of American "TJ Maxx")',
    defaultLat: 52.4,
    defaultLon: -1.5,
    defaultRadiusKm: 350,
    visualSignature: 'Red badge/lettering reading "T·K·maxx" (rules out USA/Canada, which use "T·J·maxx").'
  },
  {
    id: 'uk_highstreet_fashion_food',
    name: 'UK High-Street Chain',
    aliases: ['costa coffee', 'pret a manger', 'caffe nero', 'caffè nero', "gail's", 'wetherspoon', 'jd sports', 'sports direct', 'specsavers', 'timpson', 'waterstones', 'holland & barrett', 'wagamama', "nando's", 'pizzaexpress'],
    category: 'UK High Street & Hospitality',
    countryCodes: ['GB'],
    footprint: 'United Kingdom (primary high-street concentration)',
    defaultLat: 52.3,
    defaultLon: -1.3,
    defaultRadiusKm: 330,
    visualSignature: 'Signature UK high-street hospitality/retail fascia (Costa maroon 3-beans, Pret burgundy + stars, Specsavers green double-oval).'
  },

  // --- UK Post, Banking & Regional Transit ---
  {
    id: 'royal_mail_post_office',
    name: 'Royal Mail / UK Post Office',
    aliases: ['royal mail', 'post office', 'parcelforce'],
    category: 'UK Postal Infrastructure',
    countryCodes: ['GB'],
    footprint: 'United Kingdom (Note: Scottish pillar boxes show the Crown of Scotland instead of EIIR cypher!)',
    defaultLat: 52.5,
    defaultLon: -1.5,
    defaultRadiusKm: 330,
    visualSignature: 'Iconic red cast-iron cylindrical pillar box with royal cypher (EIIR/GR/VR/CIIIR) & red oval "Post Office" roundel.'
  },
  {
    id: 'uk_banks',
    name: 'UK High-Street Bank',
    aliases: ['lloyds bank', 'natwest', 'barclays', 'halifax', 'nationwide building society', 'hsbc uk', 'metro bank', 'bank of scotland', 'royal bank of scotland'],
    category: 'UK Banking',
    countryCodes: ['GB'],
    footprint: 'United Kingdom (Bank of Scotland / RBS fascia strongly narrows to Scotland)',
    defaultLat: 52.4,
    defaultLon: -1.4,
    defaultRadiusKm: 330,
    visualSignature: 'Lloyds black horse on green, NatWest 3 red chevrons/cubes, Barclays cyan eagle, Halifax blue X.'
  },
  {
    id: 'tfl_london',
    name: 'Transport for London (TfL)',
    aliases: ['underground', 'london underground', 'overground', 'elizabeth line', 'dlr', 'transport for london', 'tfl', 'oyster card', 'santander cycles'],
    category: 'Greater London Transit',
    countryCodes: ['GB'],
    footprint: 'Greater London ONLY',
    defaultLat: 51.5074,
    defaultLon: -0.1278,
    defaultRadiusKm: 22,
    visualSignature: 'Red circle crossed by horizontal navy-blue bar (roundel), red London double-decker buses, black-on-white London borough street plaques.'
  },
  {
    id: 'bee_network_manchester',
    name: 'Bee Network / Metrolink (Manchester)',
    aliases: ['bee network', 'metrolink', 'tfgm'],
    category: 'Greater Manchester Transit',
    countryCodes: ['GB'],
    footprint: 'Greater Manchester ONLY',
    defaultLat: 53.4808,
    defaultLon: -2.2426,
    defaultRadiusKm: 18,
    visualSignature: 'Bright yellow buses/trams with black Manchester worker-bee emblem.'
  },

  // --- Key Global Chains for Instant International Disambiguation ---
  {
    id: 'nl_supermarkets',
    name: 'Albert Heijn / Jumbo / HEMA / Kruidvat',
    aliases: ['albert heijn', 'jumbo supermarkten', 'hema', 'kruidvat', 'etos', 'gall & gall'],
    category: 'Dutch Retail',
    countryCodes: ['NL', 'BE'],
    footprint: 'Netherlands (& Flanders, Belgium)',
    defaultLat: 52.25,
    defaultLon: 5.10,
    defaultRadiusKm: 110,
    visualSignature: 'Sky-blue interconnected "ah" monogram (Albert Heijn), bright yellow "JUMBO", red square "HEMA".'
  },
  {
    id: 'de_supermarkets',
    name: 'REWE / EDEKA / dm / Rossmann',
    aliases: ['rewe', 'edeka', 'dm-drogerie', 'rossmann', 'kaufland', 'penny markt'],
    category: 'German Retail',
    countryCodes: ['DE', 'AT'],
    footprint: 'Germany (& Austria)',
    defaultLat: 51.16,
    defaultLon: 10.45,
    defaultRadiusKm: 280,
    visualSignature: 'Red/white REWE block, blue/yellow EDEKA "E" shield, Rossmann red centaur inside "O".'
  },
  {
    id: 'au_retail',
    name: 'Woolworths / Coles / Bunnings',
    aliases: ['woolworths', 'coles', 'bunnings', 'bunnings warehouse', 'chemist warehouse'],
    category: 'Australian Retail',
    countryCodes: ['AU'],
    footprint: 'Australia',
    defaultLat: -33.86,
    defaultLon: 151.20,
    defaultRadiusKm: 900,
    visualSignature: 'Fresh green stylised apple-"W" (Woolworths), bold red "coles", dark-green Bunnings Warehouse with red hammer.'
  },
  {
    id: 'us_retail',
    name: 'US Retail Chain (Walmart / Target / CVS / Walgreens / Regional)',
    aliases: ['walmart', 'target', 'walgreens', 'cvs pharmacy', 'kroger', 'publix', 'h-e-b', 'wawa', "trader joe's", 'in-n-out'],
    category: 'United States Retail',
    countryCodes: ['US'],
    footprint: 'United States (H-E-B = Texas; Publix = Southeast US; Wawa = Mid-Atlantic/FL; In-N-Out = Western US)',
    defaultLat: 39.8,
    defaultLon: -98.5,
    defaultRadiusKm: 1100,
    visualSignature: 'Walmart blue + yellow 6-ray spark, Target red bullseye, Walgreens red script W, CVS red heart/text.'
  }
];

export const BRAND_FORENSIC_PROMPT_BLOCK = `
UK & GLOBAL STORE / LOGO / STREET SIGNAGE MASTERY:
- Recognize partial, distant, reflected, or carrier-bag logos immediately:
  * UK Supermarkets: Sainsbury's (warm orange #F06C00 wordmark, orange/plum "Sainsbury's Local", purple Nectar tags), Tesco (royal blue TESCO + 5 red chevron stripes below, yellow Clubcard tags, Express/Extra), Asda (bright lime-green block letters), Morrisons (dark green & gold M-leaf tree), Waitrose & Partners (deep forest/olive green fascia, concentrated South/affluent UK), M&S / M&S Foodhall (black/emerald minimalist uppercase), Co-op (cyan-blue 1960s cloverleaf "co-op" on charcoal), Iceland / Food Warehouse (red/white bold), Booths (Northern England ONLY: Lancs/Cumbria/Yorks), Scotmid (Scotland ONLY), Premier (yellow/purple), Londis, Nisa Local, Budgens, Costcutter, Ocado.
  * UK High Street: Greggs (royal-blue rectangle + 4 orange-gold squares in 2x2 grid + white GREGGS — UK ONLY), Boots (blue oval lozenge + white cursive Boots), Superdrug (magenta + star), WHSmith (navy/white), Poundland (teal/yellow — called "Dealz" in Ireland!), B&M (blue/orange), Home Bargains (red/sky-blue), Argos (red curved-underline badge), Currys (purple circle), Screwfix, B&Q (orange block), Halfords, Primark (cyan uppercase — called "PENNEYS" in Republic of Ireland!), TK Maxx (UK/EU/AU — vs "TJ Maxx" in USA!), Costa Coffee (maroon + 3 beans), Pret A Manger (burgundy + stars), Caffè Nero, Wetherspoon, Specsavers (green double-oval), Royal Mail (red pillar postbox: EIIR/GR/VR in England/Wales vs Crown of Scotland in Scotland!), Post Office (red oval), Lloyds (black horse/green), NatWest (3 red cubes), Barclays (cyan eagle), Halifax (blue X).
  * UK Regional & Street Pinpointers: London Underground/Overground roundel & London Borough corner street nameplates (e.g. "CITY OF WESTMINSTER", "CAMDEN", "HACKNEY" — narrows directly to that London borough!), Manchester yellow Bee Network, Glasgow orange SPT, Liverpool yellow Merseyrail, Newcastle yellow Metro cube, UK white zig-zag crossing lines + amber Belisha beacons, UK estate-agent TO LET / FOR SALE boards (often display local area/phone dialing codes like 020 London, 0161 Manchester, 0121 Birmingham, 0113 Leeds, 0141 Glasgow, 0131 Edinburgh, 0117 Bristol!).
  * Global Chains: Albert Heijn/Jumbo/HEMA (NL), REWE/EDEKA/dm/Rossmann (DE), Carrefour/Monoprix/Franprix (FR), Mercadona (ES), Woolworths green-W/Coles/Bunnings (AU), Walmart/Target/Walgreens/CVS/H-E-B/Publix/Wawa (US), Tim Hortons/Shoppers Drug Mart (CA), Lawson/FamilyMart/Don Quijote (JP).`;

/**
 * Computes an intuitive 0-100% Spatial Precision score & human label from radiusKm and tier.
 * Separate from confidence % ("how sure it's inside the area" vs "how tight/pinpoint the area is").
 */
export function computePrecisionMetrics(radiusKm, precisionTier = null, groundedVerified = false) {
  const r = Math.max(0.01, Number(radiusKm) || 50);

  // Smooth logarithmic scale:
  // r = 0.03 km (30m building) -> ~99%
  // r = 0.25 km (street)       -> ~90%
  // r = 1.5 km (neighborhood)  -> ~79%
  // r = 12 km (city)           -> ~62%
  // r = 75 km (sub-region)     -> ~44%
  // r = 330 km (country, UK)   -> ~26%
  // r = 1200 km (large nation) -> ~14%
  // r = 3500 km (continent)    -> ~6%
  let pct = Math.round(83 - 19.5 * Math.log10(r));
  if (groundedVerified && r <= 0.08) pct = Math.max(pct, 98);
  pct = Math.max(4, Math.min(99, pct));

  let precisionLabel;
  let isExact = false;
  if (groundedVerified || r <= 0.08 || precisionTier === 'exact_poi_or_address') {
    if (r <= 0.12) {
      precisionLabel = 'Exact Pinpoint';
      isExact = true;
    } else {
      precisionLabel = 'Street-Level Pinpoint';
      isExact = r <= 0.5;
    }
  } else if (r <= 0.5 || precisionTier === 'street_or_intersection') {
    precisionLabel = 'Street-Level';
    isExact = true;
  } else if (r <= 4 || precisionTier === 'neighborhood') {
    precisionLabel = 'General Neighborhood Area';
  } else if (r <= 30 || precisionTier === 'city') {
    precisionLabel = 'General City / Town Area';
  } else if (r <= 140 || precisionTier === 'region') {
    precisionLabel = 'General Regional Area';
  } else if (r <= 850 || precisionTier === 'country') {
    precisionLabel = 'General Country Area';
  } else {
    precisionLabel = 'Broad Multi-Country Region';
  }

  return {
    precisionPct: pct,
    precisionLabel,
    isExact
  };
}

/**
 * Matches detected text, AI brand lists, landmarks, and summary against BRAND_DATABASE
 * so recognized UK & global store logos get rich structured metadata.
 */
export function matchDetectedBrands(visionData = {}) {
  const haystacks = [];

  if (Array.isArray(visionData.detectedBrands)) {
    for (const b of visionData.detectedBrands) {
      if (typeof b === 'string') haystacks.push(b);
      else if (b?.name) haystacks.push(b.name, b.logoOrVisualCue || '');
    }
  }
  if (Array.isArray(visionData.languageAndText?.brandsOrDomains)) {
    haystacks.push(...visionData.languageAndText.brandsOrDomains);
  }
  if (Array.isArray(visionData.languageAndText?.detectedText)) {
    haystacks.push(...visionData.languageAndText.detectedText);
  }
  if (Array.isArray(visionData.landmarks?.recognizableLandmarks)) {
    haystacks.push(...visionData.landmarks.recognizableLandmarks);
  }
  if (typeof visionData.summary === 'string') {
    haystacks.push(visionData.summary);
  }

  const combined = ` ${haystacks.join(' | ').toLowerCase()} `;
  const matched = [];
  const seenIds = new Set();

  // First include rich database matches
  for (const entry of BRAND_DATABASE) {
    const hit = entry.aliases.some((alias) => {
      const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
      return re.test(combined);
    });
    if (hit && !seenIds.has(entry.id)) {
      seenIds.add(entry.id);
      matched.push({
        id: entry.id,
        name: entry.name,
        category: entry.category,
        countryCodes: entry.countryCodes,
        footprint: entry.footprint,
        visualSignature: entry.visualSignature,
        fromDatabase: true
      });
    }
  }

  // Also include any additional brands explicitly reported by the vision model not already in matched
  if (Array.isArray(visionData.detectedBrands)) {
    for (const raw of visionData.detectedBrands) {
      const name = typeof raw === 'string' ? raw.trim() : String(raw?.name || '').trim();
      if (!name) continue;
      const already = matched.some((m) => m.name.toLowerCase().includes(name.toLowerCase()) || name.toLowerCase().includes(m.name.toLowerCase()));
      if (!already) {
        matched.push({
          id: `custom_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
          name,
          category: raw?.category || 'Detected Brand / Store',
          countryCodes: [],
          footprint: raw?.footprintRegion || raw?.narrowsTo || 'Identified from visual signage/logo',
          visualSignature: raw?.logoOrVisualCue || 'Detected directly by AI Vision OCR & logo recognition',
          fromDatabase: false
        });
      }
    }
  }

  return matched.slice(0, 10);
}
