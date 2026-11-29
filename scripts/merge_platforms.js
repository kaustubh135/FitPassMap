/**
 * Multi-Platform Gym Deduplication and Normalization Pipeline
 * Merges FitPass, FitSquare, and Cult.fit datasets into a unified schema.
 */

const fs = require('fs');
const path = require('path');
const {
  cleanUrl,
  normalizeIndiaCoords,
  convert12hRangeTo24h,
  writeJsonSafely,
  writeTextSafely
} = require('./lib/scraper_utils');

const ROOT_DIR = path.join(__dirname, '..');
const FITPASS_DATA_FILE = path.join(ROOT_DIR, 'data_fitpass_raw.json');
const FITSQUARE_DATA_FILE = path.join(ROOT_DIR, 'data_fitsquare_raw.json');
const CULTFIT_DATA_FILE = path.join(ROOT_DIR, 'data_cultfit_raw.json');
const OUTPUT_JSON = path.join(ROOT_DIR, 'studios_data.json');
const OUTPUT_JS = path.join(ROOT_DIR, 'studios_data.js');

const MATCH_MAX_DISTANCE_METERS = 250;
const MATCH_MIN_SIMILARITY = 0.5;
const TIER_DISPLAY_ORDER = ['Basic', 'Pro', 'Premium', 'Elite', 'Play'];

// 1. Canonical Amenity & Workout Normalization Dictionaries
const AMENITY_SYNONYM_MAP = {
  ac: 'Air Conditioning',
  'air conditioner': 'Air Conditioning',
  'air conditioning': 'Air Conditioning',
  wifi: 'Free Wi-Fi',
  'free wifi': 'Free Wi-Fi',
  'free wi-fi': 'Free Wi-Fi',
  'wi-fi': 'Free Wi-Fi',
  parking: 'Parking',
  'bike parking': 'Bike Parking',
  'car parking': 'Car Parking',
  'valet parking': 'Valet Parking',
  'water cooler': 'Drinking Water',
  'drinking water': 'Drinking Water',
  shower: 'Showers',
  showers: 'Showers',
  'changing room': 'Changing Room',
  'changing rooms': 'Changing Room',
  locker: 'Lockers',
  lockers: 'Lockers',
  cctv: 'CCTV Surveillance',
  'cctv surveillance': 'CCTV Surveillance',
  'security guard': 'Security',
  security: 'Security',
  cafe: 'Cafe / Juice Bar',
  cafeteria: 'Cafe / Juice Bar',
  'cafeteria / juice bar': 'Cafe / Juice Bar',
  'juice bar cafe': 'Cafe / Juice Bar',
  'first aid box': 'First Aid',
  'first aid': 'First Aid',
  steam: 'Steam Bath',
  'steam room': 'Steam Bath',
  'steam bath': 'Steam Bath',
  sauna: 'Sauna',
  'shoe rack': 'Shoe Rack',
  'shoe racks': 'Shoe Rack',
  'towel service': 'Towel Service',
  'personal trainer': 'Personal Training',
  'certified trainers': 'Certified Trainers',
  'lounge area': 'Lounge Area',
  'members lounge': 'Lounge Area',
  'sitting area': 'Lounge Area',
  accessibility: 'Wheelchair Accessible',
  'wheel chair accessibile': 'Wheelchair Accessible',
  'wheelchair accessible': 'Wheelchair Accessible',
  'seperate washroom': 'Restrooms',
  washroom: 'Restrooms',
  washrooms: 'Restrooms',
  'unisex washroom': 'Restrooms',
  restrooms: 'Restrooms',
  'male washroom': 'Restrooms (Men)',
  'restrooms (men)': 'Restrooms (Men)',
  'female washroom': 'Restrooms (Women)',
  'restrooms (women)': 'Restrooms (Women)',
  'hand sanitisers': 'Hand Sanitizers',
  'hand sanitizers': 'Hand Sanitizers',
  'ice bath': 'Ice Bath',
  'rental equipments': 'Rental Equipments',
  'contactless attendance': 'Contactless Attendance',
  tv: 'TV'
};

function normalizeAmenity(rawAmenity) {
  if (!rawAmenity) return null;
  const trimmed = String(rawAmenity).trim();
  if (!trimmed) return null;
  return AMENITY_SYNONYM_MAP[trimmed.toLowerCase()] || trimmed;
}

const WORKOUT_EXACT_MAP = {
  'gym workout': 'Gym Workout',
  'gym workouts': 'Gym Workout',
  'gm workouts': 'Gym Workout',
  'group classes': 'Group Classes',
  'cardio': 'Cardio',
  'cardio workout': 'Cardio',
  'floor cardio': 'Cardio',
  'kardio combat': 'Kickboxing',
  'abs': 'Abs Workout',
  'abs workout': 'Abs Workout',
  'abs exercise': 'Abs Workout',
  'abs batch': 'Abs Workout',
  'steeper abs': 'Abs Workout',
  'abt': 'Abs Workout',
  'abt(abs, butt, thigh)': 'Abs Workout',
  'abt (abs, butt, thighs)': 'Abs Workout',
  'core': 'Core Workout',
  'core workout': 'Core Workout',
  'core workouts': 'Core Workout',
  'core worout': 'Core Workout',
  'core training': 'Core Workout',
  'core killer': 'Core Workout',
  'strength': 'Strength Training',
  'strength training': 'Strength Training',
  'strength workout': 'Strength Training',
  'weight training': 'Strength Training',
  'weight lifting training': 'Strength Training',
  'strength & conditioning': 'Strength Training',
  'strength and conditioning': 'Strength Training',
  'strength & resistance lower body': 'Strength Training',
  'strength & resistance upper body': 'Strength Training',
  'functional strength': 'Strength Training',
  'strength:fit': 'Strength Training',
  'strength & resistance': 'Strength Training',
  'tabata': 'Tabata',
  'pregnancy yoga & garbh sanskar': 'Prenatal Yoga',
  'upper body': 'Strength Training',
  'upper body workout': 'Strength Training',
  'leg day': 'Strength Training',
  'legs workout': 'Strength Training',
  'lower body/legs workout': 'Strength Training',
  'chest workout': 'Strength Training',
  'pull workout': 'Strength Training',
  'body weight': 'Strength Training',
  'bodyworkout': 'Full Body Workout',
  'full body': 'Full Body Workout',
  'full body blast': 'Full Body Workout',
  'fully body workout': 'Full Body Workout',
  'body tone': 'Body Conditioning',
  'body conditioning': 'Body Conditioning',
  'body tone and conditioning': 'Body Conditioning',
  'body tone & conditioning': 'Body Conditioning',
  'crossfit': 'CrossFit',
  'cross fit': 'CrossFit',
  'cross-fit group sessions': 'CrossFit',
  'crossfit group activity': 'CrossFit',
  'crossfit training': 'CrossFit',
  'crossfit workout': 'CrossFit',
  'mix circut': 'Circuit Training',
  'circuit': 'Circuit Training',
  'circuit training': 'Circuit Training',
  'mix workout': 'Circuit Training',
  'functional': 'Functional Training',
  'function training': 'Functional Training',
  'functional training': 'Functional Training',
  'functional training group activity': 'Functional Training',
  'functional workout': 'Functional Training',
  'hiit': 'HIIT',
  'h i i t': 'HIIT',
  'hiit training': 'HIIT',
  'hiit group activity': 'HIIT',
  'burn:fit': 'HIIT',
  'burn warrior:fit': 'HIIT',
  'warrior:fit': 'HIIT',
  'metabolic dril': 'HIIT',
  'battle ropes': 'Functional Training',
  'swiss ball workout': 'Functional Training',
  'trampoline workout': 'Functional Training',
  'yoga': 'Yoga',
  'yog:fit': 'Yoga',
  'basic yoga': 'Yoga',
  'advance yoga': 'Yoga',
  'intermediate yoga': 'Yoga',
  'gentle yoga': 'Yoga',
  'dynamic yoga': 'Yoga',
  'fitness yoga': 'Yoga',
  'functional yoga': 'Yoga',
  'stretching yoga': 'Yoga',
  'musical yoga': 'Yoga',
  'therapy yoga': 'Yoga',
  'weight loss yoga': 'Yoga',
  'slimming yoga': 'Yoga',
  'traditional yoga': 'Yoga',
  'hatha yoga': 'Yoga',
  'vinyasa yoga': 'Yoga',
  'vinyasa flow': 'Yoga',
  'vinyasa flow yoga': 'Yoga',
  'hatha vinyasa flow': 'Yoga',
  'hatha vinyasa yoga': 'Yoga',
  'ashtanga yoga': 'Yoga',
  'yin yoga': 'Yoga',
  'multiple yogasan': 'Yoga',
  'power yoga': 'Power Yoga',
  'poweryoga': 'Power Yoga',
  'sweat power yoga': 'Power Yoga',
  'aerial yoga': 'Aerial Yoga',
  'pregnancy yoga': 'Prenatal Yoga',
  'prenatal yoga': 'Prenatal Yoga',
  'garbhasanskar yoga': 'Prenatal Yoga',
  'garbh sanskar': 'Prenatal Yoga',
  'pilates': 'Pilates',
  'pilate': 'Pilates',
  'mat pilates': 'Pilates',
  'pilates for beginners': 'Pilates',
  'zumba': 'Zumba',
  'zumba classes': 'Zumba',
  'aerobic': 'Aerobics',
  'aerobics': 'Aerobics',
  'aerobics workout': 'Aerobics',
  'dance aerobics': 'Aerobics',
  'fusion aerobics': 'Aerobics',
  'step aerobics': 'Aerobics',
  'stepper': 'Aerobics',
  'stepper aerobics': 'Aerobics',
  'steeper workout': 'Aerobics',
  'dance': 'Dance',
  'dance batch': 'Dance',
  'dance class': 'Dance',
  'dance workout': 'Dance',
  'dance only for adults': 'Dance',
  'fitness dance': 'Dance',
  'fitness with dance': 'Dance',
  'classical dance': 'Dance',
  'katthak dance': 'Dance',
  'bharatanatyam': 'Dance',
  'garba': 'Dance',
  'garba workshop': 'Dance',
  'rhythm:fit': 'Dance',
  'hip and thigh': 'Legs & Glutes',
  'hips & thigh': 'Legs & Glutes',
  'hips and thighs': 'Legs & Glutes',
  'zumba yoga': ['Zumba', 'Yoga'],
  'bolly dance': 'Bollywood Dance',
  'bolly fit': 'Bollywood Dance',
  'bollyfit': 'Bollywood Dance',
  'bollybeat': 'Bollywood Dance',
  'bollywood': 'Bollywood Dance',
  'bollywood dance': 'Bollywood Dance',
  'bollywood aerobics': 'Bollywood Dance',
  'bollywood dance fitness': 'Bollywood Dance',
  'bollywood fitness': 'Bollywood Dance',
  'bollywood fitness workout': 'Bollywood Dance',
  'bollywood freestyle': 'Bollywood Dance',
  'spinning': 'Spinning',
  'spin bikes': 'Spinning',
  'spinning workout': 'Spinning',
  'spinning bike cardio': 'Spinning',
  'boxing': 'Boxing',
  'kick boxing': 'Kickboxing',
  'kick-boxing': 'Kickboxing',
  'kickboxing': 'Kickboxing',
  'cardio kick boxing': 'Kickboxing',
  'cardio kick': 'Kickboxing',
  'mma': 'MMA',
  'mma essential': 'MMA',
  'mixed martial art': 'MMA',
  'mixed martial arts': 'MMA',
  'bjj': 'MMA',
  'brazilian jiu jitsu': 'MMA',
  'muay thai': 'MMA',
  'karate': 'Karate',
  'taekwondo': 'Taekwondo',
  'wrestling': 'Wrestling',
  'kalaripayattu': 'Martial Arts',
  'calisthenic': 'Calisthenics',
  'calisthenics': 'Calisthenics',
  'self calisthenics': 'Calisthenics',
  'gymnastics : animal moves': 'Calisthenics',
  'swimming': 'Swimming',
  'swimming normal': 'Swimming',
  'temperature control swimming': 'Swimming',
  'badminton': 'Badminton',
  'cricket': 'Cricket',
  'cricket bowling machine': 'Cricket',
  'box cricket': 'Cricket',
  'manual nets': 'Cricket',
  'football': 'Football',
  'football 5a side': 'Football',
  'table tennis': 'Table Tennis',
  'pickleball': 'Pickleball',
  'basketball': 'Basketball',
  'tennis': 'Tennis',
  'snooker': 'Snooker',
  'shooting': 'Shooting',
  'sports air gun': 'Shooting',
  'air gun open sight': 'Shooting',
  'floor exercise': 'Floor Workout',
  'floor exercises': 'Floor Workout',
  'floor workout': 'Floor Workout',
  'boot camp': 'Bootcamp',
  'bootcamp': 'Bootcamp',
  'meditation': 'Meditation',
  'soul:fit': 'Meditation',
  'soul.fit': 'Meditation',
  'streching': 'Stretching & Mobility',
  'stretching': 'Stretching & Mobility',
  'mobility': 'Stretching & Mobility',
  'mobility and stability': 'Stretching & Mobility',
  'flexibility training': 'Stretching & Mobility',
  'endurance / mobility / agility': 'Mobility & Agility',
  'lower body and core dril': 'Core Workout',
  'fat loss': 'Weight Loss',
  'fat loss training': 'Weight Loss',
  'fatloss batch': 'Weight Loss',
  'weight loss': 'Weight Loss',
  'weight loss training': 'Weight Loss',
  'weight loss or grain': 'Weight Loss',
  'leg workout & weighit loss': 'Weight Loss',
  "kid's yoga": 'Kids Fitness',
  'kids dance': 'Kids Fitness',
  'kids gymnastics': 'Kids Fitness',
  'kids karate': 'Kids Fitness',
  'kids karate & calisthenics group training': 'Kids Fitness',
  'kids training': 'Kids Fitness'
};

const WOMEN_ONLY_REGEX = /(\(\s*(?:only\s*(?:for\s*)?)?(?:women|womens|woman|ladies|female)\s*(?:only)?\s*\)|\bonly\s*(?:for\s*)?(?:women|womens|woman|ladies|female)\b|\bfor\s*(?:women|womens|woman|ladies)\b)/i;

function canonicalizeWorkoutSegment(segment) {
  let cleaned = segment
    .replace(/[`'’]+$/g, '')
    .replace(/\.+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;

  const lower = cleaned.toLowerCase();
  if (WORKOUT_EXACT_MAP[lower]) return WORKOUT_EXACT_MAP[lower];

  // Partial pattern matches for multi-word combos not explicitly listed
  if (lower === 'cardio abs' || lower === 'cardio and abs' || lower === 'core abs') {
    return ['Cardio', 'Abs Workout'];
  }
  if (lower === 'strength and cardio') {
    return ['Strength Training', 'Cardio'];
  }
  if (lower === 'cardio kick & boxing' || lower === 'cardio kick &') return 'Kickboxing';
  if (lower.startsWith('hip') && lower.includes('thigh')) return 'Legs & Glutes';

  return cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
}

function normalizeWorkouts(rawList) {
  if (!Array.isArray(rawList) || rawList.length === 0) return ['Gym Workout'];
  const out = new Set();

  for (const raw of rawList) {
    if (!raw || typeof raw !== 'string') continue;
    let str = raw.trim();
    if (!str) continue;

    const isWomenOnly = WOMEN_ONLY_REGEX.test(str);
    str = str
      .replace(WOMEN_ONLY_REGEX, ' ')
      .replace(/\((?:unisex|group activity|moderate intensity|lower body|upper body|for girls & boys|only for adults|gigaplex it park only|gera commerzone only|mats court|synthetic court|wooden court|nets artificial grass|nets cement|only for men|abs,\s*butt,\s*thighs?)\)/gi, ' ')
      .replace(/\(+\s*\)*/g, ' ')
      .replace(/\s*\)\s*$/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!str) continue;

    // Split compound entries unless exact match exists as a single canonical
    const direct = WORKOUT_EXACT_MAP[str.toLowerCase()];
    const segments = direct
      ? [str]
      : str.split(/\s*(?:,|\/|\+|&|\band\b|\bwith\b)\s*/i).filter(Boolean);

    for (const seg of segments) {
      const mapped = canonicalizeWorkoutSegment(seg);
      if (!mapped) continue;
      const items = Array.isArray(mapped) ? mapped : [mapped];
      for (const item of items) {
        if (!item) continue;
        // Skip internal placeholder/junk/too-generic fragments
        if (/^(apm|srx|tag|l\.a\.b|limitless|fusion|reebok|tonig tables|acrobatics|acupressure therapy|parkour|bounce|burn|tone|workout|fitness|sauna|steam session)$/i.test(item)) {
          continue;
        }
        out.add(isWomenOnly ? `${item} (Women Only)` : item);
      }
    }
  }

  return out.size > 0 ? Array.from(out) : ['Gym Workout'];
}

const CITY_ALIAS_MAP = {
  bangalore: 'Bengaluru',
  bengaluru: 'Bengaluru',
  gurgaon: 'Gurugram',
  gurugram: 'Gurugram',
  bombay: 'Mumbai',
  calcutta: 'Kolkata',
  madras: 'Chennai',
  mysore: 'Mysuru',
  mysuru: 'Mysuru',
  mangalore: 'Mangaluru',
  mangaluru: 'Mangaluru',
  belgaum: 'Belagavi',
  belagavi: 'Belagavi',
  'panvel, navi mumbai': 'Navi Mumbai'
};

const STATE_NAME_SET = new Set([
  'mh', 'ka', 'dl', 'tn', 'ts',
  'maharashtra', 'karnataka', 'telangana', 'tamil nadu', 'gujarat',
  'rajasthan', 'haryana', 'uttar pradesh', 'west bengal', 'madhya pradesh',
  'kerala', 'punjab', 'andhra pradesh', 'odisha', 'bihar', 'assam'
]);

const KNOWN_INDIAN_CITIES = [
  'Mumbai', 'Navi Mumbai', 'Thane', 'Pune', 'Nagpur', 'Nashik', 'Aurangabad', 'Kolhapur',
  'Bengaluru', 'Hyderabad', 'Secunderabad', 'Chennai', 'Kochi', 'Coimbatore', 'Mysuru',
  'Delhi', 'New Delhi', 'Gurugram', 'Noida', 'Faridabad', 'Ghaziabad', 'Chandigarh',
  'Jaipur', 'Jodhpur', 'Udaipur', 'Kota', 'Ahmedabad', 'Surat', 'Vadodara', 'Rajkot',
  'Indore', 'Bhopal', 'Raipur', 'Kolkata', 'Howrah', 'Bhubaneswar', 'Patna', 'Lucknow', 'Kanpur'
];

function normalizeCity(rawCity, locality, address) {
  let city = String(rawCity || '').trim();
  const low = city.toLowerCase();
  if (CITY_ALIAS_MAP[low]) return CITY_ALIAS_MAP[low];

  // If upstream stored a state name (e.g. "Maharashtra"), infer actual city from address/locality
  if (!city || STATE_NAME_SET.has(low)) {
    const haystack = `${locality || ''}, ${address || ''}`.toLowerCase();
    for (const candidate of KNOWN_INDIAN_CITIES) {
      if (haystack.includes(candidate.toLowerCase())) {
        return CITY_ALIAS_MAP[candidate.toLowerCase()] || candidate;
      }
    }
    if (haystack.includes('bangalore')) return 'Bengaluru';
    if (haystack.includes('gurgaon')) return 'Gurugram';
  }

  return city;
}

function normalizeOpenTime(rawTime, openingHoursArr) {
  if (rawTime && /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(String(rawTime).trim())) {
    return String(rawTime).trim();
  }
  if (Array.isArray(openingHoursArr)) {
    for (const item of openingHoursArr) {
      if (item && item.opens && item.closes) {
        return `${String(item.opens).slice(0, 5)}-${String(item.closes).slice(0, 5)}`;
      }
      const slot = Array.isArray(item?.slots) ? item.slots[0] : null;
      const converted = convert12hRangeTo24h(slot);
      if (converted) return converted;
    }
  }
  return null;
}

// 2. Haversine Distance (in meters)
function getDistanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371e3;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// 3. String Cleaning and Token Matching
const NOISE_TOKENS = new Set([
  'gym', 'fitness', 'studio', 'club', 'centre', 'center',
  'unisex', 'pvt', 'ltd', 'crossfit', 'workout', 'hub', 'health', 'the', 'and'
]);

function cleanNameForMatch(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !NOISE_TOKENS.has(t))
    .sort();
}

function calculateTokenSimilarity(nameA, nameB) {
  const tokensA = cleanNameForMatch(nameA);
  const tokensB = cleanNameForMatch(nameB);

  if (tokensA.length === 0 || tokensB.length === 0) {
    const simpleA = String(nameA || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const simpleB = String(nameB || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    return simpleA && simpleA === simpleB ? 1.0 : 0.0;
  }

  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }

  const union = new Set([...tokensA, ...tokensB]).size;
  return intersection / union;
}

// 4. Weighted Bayesian Rating Aggregator (Zero-Review Guard)
function calculateWeightedRating(sources) {
  let weightedSum = 0;
  let totalReviews = 0;

  for (const s of sources) {
    if (s.rating > 0 && s.rating_count > 0) {
      weightedSum += s.rating * s.rating_count;
      totalReviews += s.rating_count;
    }
  }

  if (totalReviews === 0) {
    for (const s of sources) {
      if (s.rating > 0) return { rating: s.rating, count: s.rating_count || 0 };
    }
    return { rating: 0.0, count: 0 };
  }

  const avg = weightedSum / totalReviews;
  return {
    rating: parseFloat(avg.toFixed(1)),
    count: totalReviews
  };
}

// 5. Evaluate Location Confidence and Address Specificity
function scoreLocationConfidence(details) {
  let score = 0;
  if (!details) return score;

  const addr = (details.address || '').trim();
  if (addr.length > 20) score += 2;
  if (addr.length > 50) score += 2;
  if (/\b[1-9][0-9]{5}\b/.test(addr) || details.postalCode) score += 4;
  if (/\b(above|near|opp|opposite|beside|behind|next to|floor|road|layout|nagar|complex|mall|building|tower)\b/i.test(addr)) {
    score += 3;
  }
  if (details.telephone) score += 3;
  if (details.email) score += 1;

  const latStr = String(details.lat || '');
  const decimals = latStr.includes('.') ? latStr.split('.')[1].length : 0;
  if (decimals >= 6) score += 2;
  if (decimals >= 7) score += 1;
  if (details.verified) score += 1;

  return score;
}

// 6. Platform Record Normalizers -> Uniform Internal Shape
function normalizeFitPassRecord(fp) {
  const id = fp.id ?? fp.studio_id;
  if (id === undefined || id === null) return null;

  const coords = normalizeIndiaCoords(fp.lat ?? fp.latitude, fp.lng ?? fp.longitude);
  if (!coords) return null;

  const rawGallery = Array.isArray(fp.gallery)
    ? fp.gallery
    : Array.isArray(fp.studio_gallery)
      ? fp.studio_gallery
      : [];
  const profileImg = cleanUrl(fp.image || fp.studio_profile_image || '');
  const gallery = rawGallery.map(cleanUrl).filter(Boolean);
  if (gallery.length === 0 && profileImg) gallery.push(profileImg);

  const locality = (fp.locality || fp.studio_locality || '').trim();
  const rawAddress =
    fp.address ||
    [fp.address_line_1, fp.address_line_2, locality, fp.studio_city]
      .map((s) => (s || '').trim())
      .filter(Boolean)
      .join(', ');
  const name = (fp.name || fp.studio_name || 'Fitness Studio').trim();
  const url = cleanUrl(fp.url || fp.public_url) || `https://fitpass.co.in/studio/${id}`;
  const rawRating = parseFloat(fp.rating ?? fp.studio_rating ?? 0) || 0;
  const ratingCount = parseInt(fp.rating_count ?? fp.studio_rating_count ?? 0, 10) || 0;
  const rawWorkouts = fp.workouts || fp.workout_name;

  return {
    platform: 'fitpass',
    idPrefix: `fp-${id}`,
    name,
    locality,
    city: normalizeCity(fp.city || fp.studio_city, locality, rawAddress),
    address: rawAddress,
    lat: coords.lat,
    lng: coords.lng,
    verified: Boolean(fp.verified ?? fp.studio_verified ?? fp.verified_studio ?? true),
    open_time: normalizeOpenTime(fp.open_time, null),
    logo: cleanUrl(fp.logo || fp.studio_logo || ''),
    about: (fp.about || fp.about_studio || '').trim(),
    rating: rawRating,
    rating_count: ratingCount,
    image: profileImg || gallery[0] || '',
    gallery,
    amenities: (fp.amenities || []).map(normalizeAmenity).filter(Boolean),
    workouts: normalizeWorkouts(Array.isArray(rawWorkouts) ? rawWorkouts : rawWorkouts ? [rawWorkouts] : []),
    reviews: Array.isArray(fp.reviews) ? fp.reviews : [],
    postalCode: '',
    telephone: '',
    email: '',
    tier: null,
    details: {
      id,
      name,
      address: rawAddress,
      lat: coords.lat,
      lng: coords.lng,
      url,
      rating: rawRating,
      rating_count: ratingCount,
      membership: 'All-Inclusive Pass',
      verified: Boolean(fp.verified ?? fp.studio_verified ?? fp.verified_studio ?? true)
    }
  };
}

function normalizeFitSquareRecord(fsGym) {
  const coords = normalizeIndiaCoords(fsGym.lat, fsGym.lng);
  if (!coords) return null;

  const gallery = (fsGym.gallery || []).map(cleanUrl).filter(Boolean);
  const tier = fsGym.tier || 'Standard';
  const locality = (fsGym.locality || '').trim();
  const address = (fsGym.address || '').trim();
  return {
    platform: 'fitsquare',
    idPrefix: `fs-${fsGym.slug}`,
    name: (fsGym.name || '').trim(),
    locality,
    city: normalizeCity(fsGym.city, locality, address),
    address,
    lat: coords.lat,
    lng: coords.lng,
    verified: true,
    open_time: normalizeOpenTime(null, fsGym.opening_hours),
    logo: '',
    about: (fsGym.description || '').trim(),
    rating: fsGym.rating || 0,
    rating_count: fsGym.rating_count || 0,
    image: cleanUrl(fsGym.image) || gallery[0] || '',
    gallery,
    amenities: (fsGym.amenities || []).map(normalizeAmenity).filter(Boolean),
    workouts: ['Gym Workout'],
    reviews: [],
    postalCode: fsGym.postalCode || '',
    telephone: fsGym.telephone || '',
    email: fsGym.email || '',
    tier,
    details: {
      slug: fsGym.slug,
      name: fsGym.name,
      address: fsGym.address || '',
      lat: coords.lat,
      lng: coords.lng,
      url: fsGym.url,
      tier,
      membership: `Session Pack (${tier})`,
      rating: fsGym.rating,
      rating_count: fsGym.rating_count,
      telephone: fsGym.telephone,
      email: fsGym.email,
      opening_hours: fsGym.opening_hours
    }
  };
}

function normalizeCultFitRecord(cf) {
  const coords = normalizeIndiaCoords(cf.lat, cf.lng);
  if (!coords) return null;

  const gallery = (cf.gallery || []).map(cleanUrl).filter(Boolean);
  const tier = cf.tier || 'Pro';
  const locality = (cf.locality || '').trim();
  const address = (cf.address || '').trim();
  return {
    platform: 'cultfit',
    idPrefix: `cf-${cf.id}`,
    name: (cf.name || '').trim(),
    locality,
    city: normalizeCity(cf.city, locality, address),
    address,
    lat: coords.lat,
    lng: coords.lng,
    verified: true,
    open_time: normalizeOpenTime(cf.open_time, cf.opening_hours),
    logo: '',
    about: '',
    rating: cf.rating || 0,
    rating_count: cf.rating_count || 0,
    image: cleanUrl(cf.image) || gallery[0] || '',
    gallery,
    amenities: (cf.amenities || []).map(normalizeAmenity).filter(Boolean),
    workouts: normalizeWorkouts(cf.workouts),
    reviews: Array.isArray(cf.reviews) ? cf.reviews : [],
    postalCode: '',
    telephone: cf.telephone || '',
    email: '',
    tier,
    details: {
      id: cf.id,
      name: cf.name,
      address: cf.address || '',
      lat: coords.lat,
      lng: coords.lng,
      url: cf.url,
      tier,
      badge: cf.badge || 'pro',
      badge_label: cf.badge_label || tier,
      center_format: cf.center_format || '',
      is_luxury: Boolean(cf.is_luxury),
      price: cf.price || '',
      offer: cf.offer || '',
      membership: `Cultpass ${tier.toUpperCase()}`,
      rating: cf.rating || 0,
      rating_count: cf.rating_count || 0,
      telephone: cf.telephone || ''
    }
  };
}

// 7. Entity Aggregation Helpers
function createEntity(cand) {
  return {
    _idParts: [cand.idPrefix],
    _sources: [cand],
    name: cand.name,
    locality: cand.locality,
    city: cand.city,
    address: cand.address,
    lat: cand.lat,
    lng: cand.lng,
    location_source: cand.platform,
    _bestLocScore: scoreLocationConfidence(cand),
    verified: cand.verified,
    open_time: cand.open_time,
    logo: cand.logo,
    about: cand.about,
    rating: cand.rating,
    rating_count: cand.rating_count,
    image: cand.image,
    _seenUrls: new Set(cand.gallery),
    gallery_detailed: cand.gallery.map((url) => ({ url, platform: cand.platform })),
    _amenities: new Set(cand.amenities),
    _workouts: new Set(cand.workouts),
    _reviews: [...cand.reviews],
    platforms: [cand.platform],
    platform_details: {
      [cand.platform]: { ...cand.details }
    }
  };
}

function mergeIntoEntity(entity, cand, distMeters) {
  entity._idParts.push(cand.idPrefix);
  entity._sources.push(cand);
  entity.platforms.push(cand.platform);

  const incomingDetails = { ...cand.details };
  if (typeof distMeters === 'number') {
    incomingDetails.coord_delta_meters = Math.round(distMeters);
  }
  entity.platform_details[cand.platform] = incomingDetails;

  if (!entity.locality && cand.locality) entity.locality = cand.locality;
  if (!entity.city && cand.city) entity.city = cand.city;
  if (!entity.image && cand.image) entity.image = cand.image;
  if (!entity.logo && cand.logo) entity.logo = cand.logo;
  if (!entity.about && cand.about) entity.about = cand.about;
  if (!entity.open_time && cand.open_time) entity.open_time = cand.open_time;
  if (cand.verified) entity.verified = true;

  cand.amenities.forEach((a) => entity._amenities.add(a));
  cand.workouts.forEach((w) => entity._workouts.add(w));

  for (const url of cand.gallery) {
    if (!entity._seenUrls.has(url)) {
      entity._seenUrls.add(url);
      entity.gallery_detailed.push({ url, platform: cand.platform });
    }
  }

  for (const rev of cand.reviews) {
    if (entity._reviews.length < 6) {
      entity._reviews.push(rev);
    }
  }

  const candScore = scoreLocationConfidence(cand);
  if (candScore >= entity._bestLocScore) {
    entity._bestLocScore = candScore;
    entity.lat = cand.lat;
    entity.lng = cand.lng;
    entity.address = cand.address || entity.address;
    entity.location_source = cand.platform;
  }

  const ratingInfo = calculateWeightedRating(entity._sources);
  entity.rating = ratingInfo.rating;
  entity.rating_count = ratingInfo.count;
}

function finalizeEntity(entity) {
  const id = entity._idParts.length > 1
    ? `m-${entity._idParts.join('_')}`
    : entity._idParts[0];

  const out = {
    id,
    name: entity.name,
    locality: entity.locality,
    city: entity.city,
    address: entity.address,
    lat: entity.lat,
    lng: entity.lng,
    rating: entity.rating,
    rating_count: entity.rating_count,
    image: entity.image || (entity.gallery_detailed[0] ? entity.gallery_detailed[0].url : ''),
    gallery: entity.gallery_detailed.map((g) => g.url),
    gallery_detailed: entity.gallery_detailed,
    amenities: Array.from(entity._amenities),
    workouts: Array.from(entity._workouts),
    platforms: entity.platforms,
    platform_details: entity.platform_details
  };

  if (entity.platforms.length > 1) out.location_source = entity.location_source;
  if (entity.open_time) out.open_time = entity.open_time;
  if (entity.verified !== undefined) out.verified = entity.verified;
  if (entity.logo) out.logo = entity.logo;
  if (entity.about) out.about = entity.about;
  if (entity._reviews.length > 0) out.reviews = entity._reviews.slice(0, 6);

  return out;
}

// 8. Main 3-Way Merger
function mergePlatforms() {
  console.log('[Merger] Reading platform datasets...');

  const loadJsonArray = (filePath, extractFn) => {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return extractFn(parsed);
  };

  const fitpassRaw = loadJsonArray(FITPASS_DATA_FILE, (r) => (Array.isArray(r) ? r : r.studios || []));
  const fitsquareRaw = loadJsonArray(FITSQUARE_DATA_FILE, (r) => (Array.isArray(r) ? r : r.studios || []));
  const cultfitRaw = loadJsonArray(CULTFIT_DATA_FILE, (r) => (Array.isArray(r) ? r : r.studios || []));

  console.log(`[Merger] Raw loaded -> FitPass: ${fitpassRaw.length}, FitSquare: ${fitsquareRaw.length}, Cult.fit: ${cultfitRaw.length}`);

  const fpCandidates = fitpassRaw.map(normalizeFitPassRecord).filter(Boolean);
  const fsCandidates = fitsquareRaw.map(normalizeFitSquareRecord).filter(Boolean);
  const cfCandidates = cultfitRaw.map(normalizeCultFitRecord).filter(Boolean);

  const entities = fpCandidates.map(createEntity);
  const discoveredTiers = new Set();

  // Merge secondary platform candidates into unified entities list
  const mergePlatformList = (candidates) => {
    let matched = 0;
    let standalone = 0;

    for (const cand of candidates) {
      if (cand.tier) discoveredTiers.add(cand.tier);

      let bestEntity = null;
      let bestDist = 0;
      let highestSim = 0;

      for (const entity of entities) {
        if (entity.platforms.includes(cand.platform)) continue;
        // Fast bounding-box pre-filter (~330m)
        if (Math.abs(entity.lat - cand.lat) > 0.003 || Math.abs(entity.lng - cand.lng) > 0.003) {
          continue;
        }
        const dist = getDistanceMeters(entity.lat, entity.lng, cand.lat, cand.lng);
        if (dist <= MATCH_MAX_DISTANCE_METERS) {
          const sim = calculateTokenSimilarity(entity.name, cand.name);
          if (sim >= MATCH_MIN_SIMILARITY && sim > highestSim) {
            highestSim = sim;
            bestEntity = entity;
            bestDist = dist;
          }
        }
      }

      if (bestEntity) {
        matched++;
        mergeIntoEntity(bestEntity, cand, bestDist);
      } else {
        standalone++;
        entities.push(createEntity(cand));
      }
    }
    return { matched, standalone };
  };

  const fsStats = mergePlatformList(fsCandidates);
  const cfStats = mergePlatformList(cfCandidates);

  const unifiedStudios = entities.map(finalizeEntity);

  const allWorkouts = new Set();
  const allAmenities = new Set();
  unifiedStudios.forEach((s) => {
    (s.workouts || []).forEach((w) => allWorkouts.add(w));
    (s.amenities || []).forEach((a) => allAmenities.add(a));
  });

  const sortedTiers = Array.from(discoveredTiers).sort((a, b) => {
    const idxA = TIER_DISPLAY_ORDER.indexOf(a);
    const idxB = TIER_DISPLAY_ORDER.indexOf(b);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.localeCompare(b);
  });

  const platformCounts = {
    fitpass: unifiedStudios.filter((s) => s.platforms.includes('fitpass')).length,
    fitsquare: unifiedStudios.filter((s) => s.platforms.includes('fitsquare')).length,
    cultfit: unifiedStudios.filter((s) => s.platforms.includes('cultfit')).length,
    multiPlatform: unifiedStudios.filter((s) => s.platforms.length > 1).length,
    both: unifiedStudios.filter((s) => s.platforms.length > 1).length
  };

  console.log('[Merger] Merge Complete!');
  console.log(`  - Total Unified Gyms: ${unifiedStudios.length}`);
  console.log(`  - FitPass: ${platformCounts.fitpass}`);
  console.log(`  - FitSquare: ${platformCounts.fitsquare} (Matched: ${fsStats.matched}, Standalone: ${fsStats.standalone})`);
  console.log(`  - Cult.fit: ${platformCounts.cultfit} (Matched: ${cfStats.matched}, Standalone: ${cfStats.standalone})`);
  console.log(`  - Multi-Platform Gyms (2+): ${platformCounts.multiPlatform}`);
  console.log(`  - Discovered Membership Tiers:`, sortedTiers);

  const outputPayload = {
    metadata: {
      totalStudios: unifiedStudios.length,
      platformCounts,
      tiers: sortedTiers,
      workouts: Array.from(allWorkouts).sort(),
      amenities: Array.from(allAmenities).sort(),
      updatedAt: new Date().toISOString()
    },
    studios: unifiedStudios
  };

  writeJsonSafely(OUTPUT_JSON, outputPayload, {
    extractCount: (d) => (Array.isArray(d?.studios) ? d.studios.length : 0),
    minCount: 500,
    minKeepRatio: 0.4,
    pretty: false,
    label: 'Merger'
  });
  console.log(`[Merger] Written ${OUTPUT_JSON}`);

  const jsContent = `/**
 * Multi-Platform Gym Explorer Dataset
 * Auto-generated by scripts/merge_platforms.js
 * Updated: ${outputPayload.metadata.updatedAt}
 */
window.STUDIOS_DATA = ${JSON.stringify(outputPayload)};
`;
  writeTextSafely(OUTPUT_JS, jsContent);
  console.log(`[Merger] Written ${OUTPUT_JS}`);

  return outputPayload;
}

if (require.main === module) {
  mergePlatforms();
}

module.exports = { mergePlatforms };
