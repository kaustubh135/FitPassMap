/**
 * Multi-Platform Gym Deduplication and Normalization Pipeline
 * Merges FitPass, FitSquare, and Cult.fit datasets into a unified schema.
 */

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.join(__dirname, '..');
const FITPASS_DATA_FILE = fs.existsSync(path.join(ROOT_DIR, 'data_fitpass_raw.json'))
  ? path.join(ROOT_DIR, 'data_fitpass_raw.json')
  : path.join(ROOT_DIR, 'data_raw.json');
const FITSQUARE_DATA_FILE = path.join(ROOT_DIR, 'data_fitsquare_raw.json');
const CULTFIT_DATA_FILE = path.join(ROOT_DIR, 'data_cultfit_raw.json');
const OUTPUT_JSON = path.join(ROOT_DIR, 'studios_data.json');
const OUTPUT_JS = path.join(ROOT_DIR, 'studios_data.js');

const MATCH_MAX_DISTANCE_METERS = 250;
const MATCH_MIN_SIMILARITY = 0.5;
const TIER_DISPLAY_ORDER = ['Basic', 'Pro', 'Premium', 'Elite', 'Play'];

// 1. Canonical Amenity Normalization Dictionary
const AMENITY_SYNONYM_MAP = {
  ac: 'Air Conditioning',
  'air conditioner': 'Air Conditioning',
  'air conditioning': 'Air Conditioning',
  wifi: 'Free Wi-Fi',
  'free wifi': 'Free Wi-Fi',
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
  'security guard': 'Security',
  cafeteria: 'Cafeteria / Juice Bar',
  'juice bar cafe': 'Cafeteria / Juice Bar',
  'first aid box': 'First Aid',
  'first aid': 'First Aid',
  steam: 'Steam Bath',
  'steam room': 'Steam Bath',
  sauna: 'Sauna',
  'shoe rack': 'Shoe Rack',
  'shoe racks': 'Shoe Rack',
  'towel service': 'Towel Service',
  'personal trainer': 'Personal Training',
  'lounge area': 'Lounge Area',
  'seperate washroom': 'Restrooms',
  washroom: 'Restrooms',
  washrooms: 'Restrooms',
  'female washroom': 'Restrooms (Women)',
  'male washroom': 'Restrooms (Men)',
  'unisex washroom': 'Restrooms',
  'hand sanitisers': 'Hand Sanitizers',
  'hand sanitizers': 'Hand Sanitizers',
  tv: 'TV'
};

function normalizeAmenity(rawAmenity) {
  if (!rawAmenity) return null;
  const trimmed = String(rawAmenity).trim();
  if (!trimmed) return null;
  return AMENITY_SYNONYM_MAP[trimmed.toLowerCase()] || trimmed;
}

function cleanUrl(url) {
  if (!url || typeof url !== 'string') return '';
  return url.replace(/[\\]+$/g, '').replace(/[\\"'}\]]+$/g, '').trim();
}

function normalizeIndiaCoords(rawLat, rawLng) {
  let lat = parseFloat(rawLat);
  let lng = parseFloat(rawLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
    return null;
  }
  if (lat > 50 && lng < 40) {
    [lat, lng] = [lng, lat];
  }
  if (lat < 6 || lat > 38 || lng < 68 || lng > 98) {
    return null;
  }
  return { lat, lng };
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
      if (slot) {
        const m = slot.match(/(\d{1,2}):(\d{2})\s*(AM|PM)\s*-\s*(\d{1,2}):(\d{2})\s*(AM|PM)/i);
        if (m) {
          const to24 = (hStr, mStr, mer) => {
            let h = parseInt(hStr, 10);
            const upper = mer.toUpperCase();
            if (upper === 'AM' && h === 12) h = 0;
            else if (upper === 'PM' && h < 12) h += 12;
            return `${String(h).padStart(2, '0')}:${mStr.padStart(2, '0')}`;
          };
          return `${to24(m[1], m[2], m[3])}-${to24(m[4], m[5], m[6])}`;
        }
      }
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
  const coords = normalizeIndiaCoords(fp.lat, fp.lng);
  if (!coords) return null;

  const gallery = (fp.gallery || []).map(cleanUrl).filter(Boolean);
  return {
    platform: 'fitpass',
    idPrefix: `fp-${fp.id}`,
    name: (fp.name || '').trim(),
    locality: (fp.locality || '').trim(),
    city: (fp.city || '').trim(),
    address: (fp.address || '').trim(),
    lat: coords.lat,
    lng: coords.lng,
    verified: fp.verified ?? true,
    open_time: normalizeOpenTime(fp.open_time, null),
    logo: cleanUrl(fp.logo || ''),
    about: (fp.about || '').trim(),
    rating: fp.rating || 0,
    rating_count: fp.rating_count || 0,
    image: cleanUrl(fp.image) || gallery[0] || '',
    gallery,
    amenities: (fp.amenities || []).map(normalizeAmenity).filter(Boolean),
    workouts: (fp.workouts && fp.workouts.length > 0) ? fp.workouts : ['Gym Workout'],
    reviews: Array.isArray(fp.reviews) ? fp.reviews : [],
    postalCode: '',
    telephone: '',
    email: '',
    tier: null,
    details: {
      id: fp.id,
      name: fp.name,
      address: fp.address || '',
      lat: coords.lat,
      lng: coords.lng,
      url: fp.url,
      rating: fp.rating,
      rating_count: fp.rating_count,
      membership: 'All-Inclusive Pass',
      verified: fp.verified ?? true
    }
  };
}

function normalizeFitSquareRecord(fsGym) {
  const coords = normalizeIndiaCoords(fsGym.lat, fsGym.lng);
  if (!coords) return null;

  const gallery = (fsGym.gallery || []).map(cleanUrl).filter(Boolean);
  const tier = fsGym.tier || 'Standard';
  return {
    platform: 'fitsquare',
    idPrefix: `fs-${fsGym.slug}`,
    name: (fsGym.name || '').trim(),
    locality: (fsGym.locality || '').trim(),
    city: (fsGym.city || '').trim(),
    address: (fsGym.address || '').trim(),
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
  return {
    platform: 'cultfit',
    idPrefix: `cf-${cf.id}`,
    name: (cf.name || '').trim(),
    locality: (cf.locality || '').trim(),
    city: (cf.city || '').trim(),
    address: (cf.address || '').trim(),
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
    workouts: (cf.workouts && cf.workouts.length > 0) ? cf.workouts : ['Gym Workout'],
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

  fs.writeFileSync(OUTPUT_JSON, JSON.stringify(outputPayload, null, 2), 'utf-8');
  console.log(`[Merger] Written ${OUTPUT_JSON}`);

  const jsContent = `/**
 * Multi-Platform Gym Explorer Dataset
 * Auto-generated by scripts/merge_platforms.js
 * Updated: ${outputPayload.metadata.updatedAt}
 */
window.STUDIOS_DATA = ${JSON.stringify(outputPayload, null, 2)};
`;
  fs.writeFileSync(OUTPUT_JS, jsContent, 'utf-8');
  console.log(`[Merger] Written ${OUTPUT_JS}`);

  return outputPayload;
}

if (require.main === module) {
  mergePlatforms();
}

module.exports = { mergePlatforms };
