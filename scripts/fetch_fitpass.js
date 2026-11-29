/**
 * FitPass Harvester & Enricher
 * Sweeps FitPass regional anchor hubs across India (~1,000 km API radius per query),
 * enriches studio pages via JSON-LD + bracket-balanced RSC extraction,
 * and safely saves canonical data to data_fitpass_raw.json.
 */

const fs = require('fs');
const path = require('path');
const CryptoJS = require('crypto-js');
const {
  sleep,
  fetchTextWithRetry,
  extractRscChunks,
  extractJsonValueAfterKey,
  cleanUrl,
  normalizeIndiaCoords,
  writeJsonSafely
} = require('./lib/scraper_utils');

const SECRET_KEY = 's1d2f1j4';
const OUTPUT_FILE = path.join(__dirname, '..', 'data_fitpass_raw.json');
const DEFAULT_REF_COORDS = { lat: 19.1742, lng: 72.86041 };

// FitPass listing API returns studios within ~970 km of the query point.
// These 5 regional hubs overlap cleanly across mainland India.
const REGIONAL_HUBS = [
  { name: 'Mumbai', lat: 19.1742, lng: 72.86041 },
  { name: 'Delhi NCR', lat: 28.6139, lng: 77.2090 },
  { name: 'Bengaluru', lat: 12.9716, lng: 77.5946 },
  { name: 'Kolkata', lat: 22.5726, lng: 88.3639 },
  { name: 'Guwahati', lat: 26.1445, lng: 91.7362 }
];

const API_URL = 'https://fitpass.co.in/api/service';
const API_INNER_HEADERS = {
  'X-FITPASS-PAYLOAD':
    '960Q8XJxoh/dlIBO9Yh55Me5oTU6X5YjbE2y+DCQvSpZ2TZfPCD+tuSEKoDyO4nwNK0OZ/KsLZbaXuxKikG/5yWvawH8tQPy9Hb1RfmcyJtmOQqj3WL9MLMwolFs+FN2vnQflwxNgzgLg7ATfh5umqQ7zLmrHiUp1tepq1127JiuJqoAxZA05SwO55vBvmyouKUdCWoH4YaD039hk8fO2Qns+Zi8laGU2OsAbWsEh36bD8tpKW59eZeRHD2Ez3NqLuCguRy5GwrKAERGcKAAfKHSVxuRkW9BWdhqSxJzs7VlNeEeiMns/Rjtg/ZFArpOB902vL4DXojEEbkGBzwOkA==',
  'X-FITPASS-APP-KEY': 'fhskjdhfkjsdahgkjadsfmgbasdiughdiag',
  'X-AUTH-TOKEN': 'kJwPeUVPULvxWmGJsEXmnZBNdgRZlf',
  'Content-Type': 'application/json',
  'X-IS-LOGIN-USER': true,
  'X-Device-Type': 'web'
};

const API_OUTER_HEADERS = {
  'Content-Type': 'application/json',
  'X-AUTHKEY': '3C4425E3C88F861D2DF6DC6230E5E784',
  'X-APPKEY': '62348296685DDBB064D0796B63667697',
  'X-FITPASS-PAYLOAD': '{}',
  'TRACKING-SOURCE': '{}'
};

const PAGE_BATCH_SIZE = 6;
const MAX_PAGES_PER_HUB = 250;
const DETAIL_CONCURRENCY = 16;

function encryptPayload(data) {
  const text = typeof data === 'string' ? data : JSON.stringify(data);
  return CryptoJS.AES.encrypt(text, SECRET_KEY).toString();
}

function decryptResponse(cipherText) {
  const bytes = CryptoJS.AES.decrypt(cipherText, SECRET_KEY);
  return JSON.parse(bytes.toString(CryptoJS.enc.Utf8));
}

function calcDistanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 100) / 100;
}

async function fetchListingPage(pageNumber, lat, lng) {
  const payload = {
    params: {
      request_url_string: '',
      page_number: pageNumber,
      latitude: lat,
      longitude: lng
    },
    service: 'studio_listing_website',
    tracking_source: '{}',
    user_details: false,
    fitshop: false,
    headers: API_INNER_HEADERS
  };

  const body = JSON.stringify({ json: encryptPayload(payload) });
  const text = await fetchTextWithRetry(
    API_URL,
    {
      method: 'POST',
      headers: {
        ...API_OUTER_HEADERS,
        'FITPASS-TRACEID': `web-sync-${Date.now()}-${pageNumber}`
      },
      body
    },
    { timeoutMs: 18000, retries: 3, baseDelayMs: 900 }
  );

  const parsed = JSON.parse(text);
  if (!parsed || !parsed.data) {
    throw new Error(`Invalid FitPass API payload on page ${pageNumber}`);
  }
  return decryptResponse(parsed.data);
}

function loadExistingCache() {
  const cache = new Map();
  if (!fs.existsSync(OUTPUT_FILE)) return cache;
  try {
    const raw = JSON.parse(fs.readFileSync(OUTPUT_FILE, 'utf-8'));
    const list = Array.isArray(raw) ? raw : raw.studios || [];
    for (const s of list) {
      if (s && s.id !== undefined) cache.set(String(s.id), s);
    }
  } catch (err) {
    console.warn(`[FitPass] Could not read existing cache: ${err.message}`);
  }
  return cache;
}

function normalizeListingRecord(raw, cached) {
  const coords = normalizeIndiaCoords(raw.latitude ?? raw.lat, raw.longitude ?? raw.lng);
  if (!coords) return null;

  const workouts = Array.isArray(raw.workout_name)
    ? raw.workout_name.map((w) => String(w).trim()).filter(Boolean)
    : raw.workout_name
      ? [String(raw.workout_name).trim()]
      : ['Gym Workout'];

  const addr1 = (raw.address_line_1 || '').trim();
  const addr2 = (raw.address_line_2 || '').trim();
  const fullAddr = [addr1, addr2, raw.studio_locality, raw.studio_city].filter(Boolean).join(', ');

  const gallery = [];
  const pushImg = (url) => {
    const clean = cleanUrl(url);
    if (clean && !gallery.includes(clean)) gallery.push(clean);
  };
  if (Array.isArray(raw.studio_gallery)) raw.studio_gallery.forEach(pushImg);
  pushImg(raw.studio_profile_image);
  if (cached && Array.isArray(cached.gallery)) cached.gallery.forEach(pushImg);

  const openTimeRaw =
    typeof raw.open_time === 'string' && /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(raw.open_time.trim())
      ? raw.open_time.trim()
      : cached?.open_time || '06:00-22:00';

  const id = raw.studio_id;
  return {
    id,
    name: (raw.studio_name || cached?.name || 'Fitness Studio').trim(),
    locality: (raw.studio_locality || cached?.locality || '').trim(),
    city: (raw.studio_city || cached?.city || '').trim(),
    distance: calcDistanceKm(DEFAULT_REF_COORDS.lat, DEFAULT_REF_COORDS.lng, coords.lat, coords.lng),
    lat: coords.lat,
    lng: coords.lng,
    rating: parseFloat(raw.studio_rating || 0) || cached?.rating || 0,
    rating_count: parseInt(raw.studio_rating_count || 0, 10) || cached?.rating_count || 0,
    verified: Boolean(raw.studio_verified || raw.verified_studio),
    open_time: openTimeRaw,
    address: fullAddr || cached?.address || '',
    workouts: workouts.length > 0 ? workouts : ['Gym Workout'],
    amenities: Array.isArray(cached?.amenities) ? cached.amenities : [],
    about: typeof cached?.about === 'string' ? cached.about : '',
    logo: cleanUrl(raw.studio_logo || cached?.logo || ''),
    image: cleanUrl(raw.studio_profile_image) || gallery[0] || '',
    gallery: gallery.slice(0, 10),
    url: cleanUrl(raw.public_url) || cached?.url || `https://fitpass.co.in/studio/${id}`,
    reviews: Array.isArray(cached?.reviews) ? cached.reviews : []
  };
}

function parseDetailPage(html) {
  const result = {
    about: '',
    amenities: [],
    gallery: [],
    reviews: []
  };

  // 1. Prefer structured JSON-LD @graph HealthClub amenities when available
  const ldMatches = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g) || [];
  for (const block of ldMatches) {
    const rawJson = block.replace(/<\/?script[^>]*>/g, '').trim();
    try {
      const parsed = JSON.parse(rawJson);
      const nodes = Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed];
      for (const node of nodes) {
        if (node && Array.isArray(node.amenityFeature) && node.amenityFeature.length > 0) {
          for (const a of node.amenityFeature) {
            const name = a && a.name ? String(a.name).trim() : '';
            if (name && !result.amenities.includes(name)) {
              result.amenities.push(name);
            }
          }
        }
      }
    } catch {
      // ignore malformed JSON-LD block
    }
  }

  // 2. Bracket-balanced extraction from decoded Next.js RSC stream
  const rsc = extractRscChunks(html);
  if (rsc) {
    const aboutVal = extractJsonValueAfterKey(rsc, 'about_studio');
    if (typeof aboutVal === 'string' && aboutVal.trim()) {
      result.about = aboutVal.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    }

    if (result.amenities.length === 0) {
      const amenVal = extractJsonValueAfterKey(rsc, 'amenityFeature');
      if (Array.isArray(amenVal)) {
        for (const a of amenVal) {
          const name = a && a.name ? String(a.name).trim() : '';
          if (name && !result.amenities.includes(name)) {
            result.amenities.push(name);
          }
        }
      }
    }

    const galVal = extractJsonValueAfterKey(rsc, 'studio_gallery');
    if (Array.isArray(galVal)) {
      for (const item of galVal) {
        const url = cleanUrl(typeof item === 'string' ? item : item?.url || item?.image_url);
        if (url && !result.gallery.includes(url)) {
          result.gallery.push(url);
        }
      }
    }

    const revVal = extractJsonValueAfterKey(rsc, 'review_list');
    if (Array.isArray(revVal)) {
      result.reviews = revVal.slice(0, 5);
    }
  }

  return result;
}

async function scrapeAllGyms(options = {}) {
  const {
    skipDetails = process.argv.includes('--skip-details'),
    missingOnly = process.argv.includes('--missing-only')
  } = options;

  console.log('[FitPass] Sweeping regional anchor hubs across India...');
  const cacheById = loadExistingCache();
  const studiosById = new Map();

  for (const hub of REGIONAL_HUBS) {
    let page = 1;
    let hubFetched = 0;
    let hubNew = 0;
    let done = false;

    while (!done && page <= MAX_PAGES_PER_HUB) {
      const batchPages = Array.from({ length: PAGE_BATCH_SIZE }, (_, idx) => page + idx);
      const responses = await Promise.all(
        batchPages.map((p) =>
          fetchListingPage(p, hub.lat, hub.lng).catch((err) => ({
            code: 500,
            _err: err.message,
            _page: p
          }))
        )
      );

      for (const resp of responses) {
        if (resp._err) {
          console.warn(`[FitPass] Hub ${hub.name} page ${resp._page} failed: ${resp._err}`);
          continue;
        }
        if (resp.code !== 200 || !resp.result || !Array.isArray(resp.result.studios) || resp.result.studios.length === 0) {
          done = true;
          break;
        }

        const list = resp.result.studios;
        hubFetched += list.length;

        for (const raw of list) {
          if (!raw || !raw.studio_id) continue;
          const idKey = String(raw.studio_id);
          if (!studiosById.has(idKey)) {
            const normalized = normalizeListingRecord(raw, cacheById.get(idKey));
            if (normalized) {
              studiosById.set(idKey, normalized);
              hubNew++;
            }
          }
        }

        if (list.length < 20) {
          done = true;
          break;
        }
      }

      page += PAGE_BATCH_SIZE;
      await sleep(80);
    }

    console.log(
      `[FitPass] Hub ${hub.name}: fetched=${hubFetched}, newUnique=${hubNew}, totalUnique=${studiosById.size}`
    );
  }

  const allStudios = Array.from(studiosById.values());
  allStudios.sort((a, b) => a.distance - b.distance);
  console.log(`[FitPass] Collected ${allStudios.length} unique FitPass studios across India.`);

  if (!skipDetails) {
    const targets = missingOnly
      ? allStudios.filter((s) => !s.about && s.amenities.length === 0 && s.reviews.length === 0)
      : allStudios;

    console.log(`[FitPass] Enriching details for ${targets.length} studios (concurrency ${DETAIL_CONCURRENCY})...`);
    let processed = 0;
    let updatedCount = 0;

    for (let i = 0; i < targets.length; i += DETAIL_CONCURRENCY) {
      const batch = targets.slice(i, i + DETAIL_CONCURRENCY);
      await Promise.all(
        batch.map(async (studio) => {
          if (!studio.url) return;
          try {
            const html = await fetchTextWithRetry(
              studio.url,
              {},
              { timeoutMs: 12000, retries: 2, baseDelayMs: 600 }
            );
            const details = parseDetailPage(html);
            if (details.about) studio.about = details.about;
            if (details.amenities.length > 0) studio.amenities = details.amenities;
            if (details.reviews.length > 0) studio.reviews = details.reviews;
            if (details.gallery.length > 0) {
              const mergedGallery = [...details.gallery];
              for (const existing of studio.gallery) {
                if (!mergedGallery.includes(existing)) mergedGallery.push(existing);
              }
              studio.gallery = mergedGallery.slice(0, 10);
              if (!studio.image) studio.image = studio.gallery[0] || '';
            }
            if (details.about || details.amenities.length > 0 || details.reviews.length > 0) {
              updatedCount++;
            }
          } catch {
            // Preserve listing data + any cached detail fields on transient errors
          } finally {
            processed++;
          }
        })
      );

      if (processed % 400 === 0 || processed === targets.length) {
        console.log(
          `[FitPass] Detail enrichment: ${processed}/${targets.length} (Enriched: ${updatedCount})`
        );
      }
      await sleep(60);
    }
  } else {
    console.log('[FitPass] Skipping live detail enrichment (--skip-details); using API + cached details.');
  }

  const output = {
    referenceLocation: {
      name: 'Oberoi Mall, Goregaon East, Mumbai',
      lat: DEFAULT_REF_COORDS.lat,
      lng: DEFAULT_REF_COORDS.lng
    },
    metadata: {
      totalStudios: allStudios.length,
      updatedAt: new Date().toISOString()
    },
    studios: allStudios
  };

  writeJsonSafely(OUTPUT_FILE, output, {
    extractCount: (d) => (Array.isArray(d?.studios) ? d.studios.length : 0),
    minCount: 1500,
    minKeepRatio: 0.4,
    label: 'FitPass'
  });

  console.log(`[FitPass] Saved ${allStudios.length} studios to ${OUTPUT_FILE}`);
  return output;
}

if (require.main === module) {
  scrapeAllGyms().catch((err) => {
    console.error('[FitPass] Fatal error:', err);
    process.exit(1);
  });
}

module.exports = { scrapeAllGyms, parseDetailPage };
