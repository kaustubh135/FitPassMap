/**
 * Cult.fit Harvester
 * Fetches all Cult.fit fitness centers across India via:
 *   1. Official city registry (/user/cities) + sitemap fallback slugs
 *   2. Next.js SSR RSC payloads (/lp/cult/center/<citySlug>?pageNumber=1&pageSize=500)
 *   3. Safe coordinate validation & lat/lng swap correction for mainland India
 *   4. Detail page enrichment (/cult/center/... & /play/center/...) guarded by productId equality
 *   5. Authoritative membership tier mapping strictly from listing badge & badgeLabel
 */

const path = require('path');
const {
  sleep,
  fetchTextWithRetry,
  extractRscChunks,
  findObjectWithKeys,
  normalizeIndiaCoords,
  convert12hRangeTo24h,
  writeJsonSafely
} = require('./lib/scraper_utils');

const CITIES_API_URL = 'https://next.cult.fit/user/cities';
const LISTING_SITEMAP_URL = 'https://www.cult.fit/sitemap/listing-pages.xml';
const OUTPUT_FILE = path.join(__dirname, '..', 'data_cultfit_raw.json');

const CITY_SLUG_OVERRIDES = {
  bangalore: 'gyms-in-bangalore',
  'delhi-ncr': 'gyms-in-delhi-ncr',
  mumbai: 'gyms-in-mumbai',
  hyderabad: 'gyms-in-hyderabad'
};

// Slugs that Cult's backend aliases onto a parent city (e.g. delhi/noida/gurgaon -> delhi-ncr)
const KNOWN_ALIAS_SLUGS = new Set([
  'gyms-in-delhi',
  'gyms-in-gurgaon',
  'gyms-in-noida',
  'gyms-in-faridabad',
  'gyms-in-ghaziabad',
  'gyms-in-vizag',
  'gyms-in-andheri-west'
]);

const BASELINE_SLUGS = new Set([
  'gyms-in-bangalore',
  'gyms-in-mumbai',
  'gyms-in-delhi-ncr',
  'gyms-in-hyderabad'
]);

const CITY_CONCURRENCY = 4;
const DETAIL_CONCURRENCY = 8;
const REQUEST_TIMEOUT_MS = 25000;
const DETAIL_TIMEOUT_MS = 15000;
const CDN_PREFIX = 'https://cdn-images.cure.fit/www-curefit-com/image/upload/w_640,q_auto:eco,f_auto,dpr_2/';

function parseListingPageRsc(html) {
  const rsc = extractRscChunks(html);
  for (const line of rsc.split('\n')) {
    if (!line.includes('"areaScopedListings":')) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx < 0) continue;
    try {
      const parsed = JSON.parse(line.slice(colonIdx + 1));
      const found = findObjectWithKeys(parsed, ['areaScopedListings', 'cityId']);
      if (found) return found;
    } catch {
      // continue scanning
    }
  }
  return null;
}

function buildImageUrl(mediaUrl) {
  if (!mediaUrl || typeof mediaUrl !== 'string') return '';
  const trimmed = mediaUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  const cleanPath = trimmed.replace(/^\/+/, '');
  return `${CDN_PREFIX}${cleanPath}`;
}

function buildCenterUrl(item) {
  const href = (item.detailHref || '').trim();
  if (href.startsWith('http://') || href.startsWith('https://')) {
    return href;
  }
  if (href.startsWith('/')) {
    return `https://www.cult.fit${href}`;
  }
  const slugify = (v, fb) =>
    (v || '').trim().toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || fb;
  const areaSlug = slugify(item.areaId || item.area, 'center');
  const titleSlug = slugify(item.title, 'cult-center');
  const prefix = item.badge === 'play' ? '/play/center' : '/cult/center';
  return `https://www.cult.fit${prefix}/${areaSlug}/${titleSlug}/${item.id}`;
}

/**
 * Derive authoritative Cult membership tier, format label, and canonical workouts from listing card metadata.
 */
function classifyCenter(item) {
  const badge = (item.badge || '').trim().toLowerCase();
  const badgeLabel = (item.badgeLabel || '').trim();
  const formatDesc = (item.distance || '').trim();
  const isLuxury = Boolean(item.isLuxuryStudio);

  let tier = 'Pro';
  if (badge === 'elite') tier = 'Elite';
  else if (badge === 'play') tier = 'Play';

  let centerFormat = 'Pro Gym';
  const workouts = new Set();

  if (badge === 'play') {
    centerFormat = 'Play Sports';
    const rawSports = `${badgeLabel}, ${formatDesc}`
      .replace(/&\s*\+\d+/g, '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s && !s.startsWith('+'));
    rawSports.forEach((s) => workouts.add(s));
    if (workouts.size === 0) workouts.add('Sports');
  } else if (isLuxury) {
    centerFormat = 'Luxury Studio';
    if (/pilates/i.test(item.title)) workouts.add('Pilates');
    if (item.price === 'HYBRID') {
      workouts.add('Gym Workout');
      workouts.add('Group Classes');
    } else {
      workouts.add('Gym Workout');
      workouts.add('Strength Training');
    }
  } else {
    const labelUp = badgeLabel.toUpperCase();
    const descLow = formatDesc.toLowerCase();
    if (labelUp.includes('ELITE GYM + CULT CLASSES') || descLow === 'group classes & gym') {
      centerFormat = `${tier} Gym + Group Classes`;
      ['Gym Workout', 'Group Classes', 'Strength Training', 'Cardio', 'HIIT'].forEach((w) => workouts.add(w));
    } else if (labelUp === 'CULT CLASSES' || descLow === 'group classes') {
      centerFormat = 'Group Classes';
      ['Group Classes', 'HIIT', 'Strength Training', 'Yoga', 'Boxing', 'Dance'].forEach((w) => workouts.add(w));
    } else {
      centerFormat = tier === 'Elite' ? 'Elite Gym' : 'Pro Gym';
      ['Gym Workout', 'Strength Training', 'Cardio'].forEach((w) => workouts.add(w));
    }
  }

  return {
    tier,
    badge,
    badge_label: badgeLabel || centerFormat,
    center_format: centerFormat,
    is_luxury: isLuxury,
    workouts: Array.from(workouts)
  };
}

function slugifyCityOption(cityOpt) {
  const raw = (cityOpt.listingCityId || cityOpt.rawCityId || cityOpt.id || '').trim();
  if (!raw || raw.toLowerCase() === 'other') return null;
  const low = raw.toLowerCase();
  if (CITY_SLUG_OVERRIDES[low]) return CITY_SLUG_OVERRIDES[low];
  const slugPart = low.replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return slugPart ? `gyms-in-${slugPart}` : null;
}

async function discoverCityTargets() {
  const targetsBySlug = new Map();

  // Prioritize baseline metros first so SSR fallback signatures are always captured accurately
  targetsBySlug.set('gyms-in-bangalore', { slug: 'gyms-in-bangalore', label: 'Bangalore' });
  targetsBySlug.set('gyms-in-mumbai', { slug: 'gyms-in-mumbai', label: 'Mumbai' });
  targetsBySlug.set('gyms-in-delhi-ncr', { slug: 'gyms-in-delhi-ncr', label: 'Delhi NCR' });
  targetsBySlug.set('gyms-in-hyderabad', { slug: 'gyms-in-hyderabad', label: 'Hyderabad' });

  try {
    console.log(`[Cult.fit] Fetching official city registry from ${CITIES_API_URL}...`);
    const jsonStr = await fetchTextWithRetry(
      CITIES_API_URL,
      { headers: { 'x-source-app': 'janus-next' } },
      { timeoutMs: 15000, retries: 3 }
    );
    const parsed = JSON.parse(jsonStr);
    const options = parsed?.data?.options || [];
    console.log(`[Cult.fit] City registry returned ${options.length} options.`);
    for (const opt of options) {
      const slug = slugifyCityOption(opt);
      if (!slug || KNOWN_ALIAS_SLUGS.has(slug)) continue;
      if (!targetsBySlug.has(slug)) {
        targetsBySlug.set(slug, { slug, label: opt.label || opt.rawCityId || opt.id });
      }
    }
  } catch (err) {
    console.warn(`[Cult.fit] City API fallback triggered:`, err.message);
  }

  try {
    const xml = await fetchTextWithRetry(LISTING_SITEMAP_URL, {}, { timeoutMs: 15000, retries: 2 });
    const matches = [...xml.matchAll(/\/lp\/cult\/center\/(gyms-in-[^<]+)/g)];
    for (const m of matches) {
      const slug = m[1].trim();
      if (!slug || KNOWN_ALIAS_SLUGS.has(slug) || targetsBySlug.has(slug)) continue;
      const niceLabel = slug
        .replace(/^gyms-in-/, '')
        .split('-')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
      targetsBySlug.set(slug, { slug, label: niceLabel });
    }
  } catch (err) {
    console.warn(`[Cult.fit] Listing sitemap fetch warning:`, err.message);
  }

  return Array.from(targetsBySlug.values());
}

function parseDetailPage(html, expectedId) {
  const rsc = extractRscChunks(html);
  for (const line of rsc.split('\n')) {
    if (!line.includes('"centerTitle":') || !line.includes('"productId":')) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx < 0) continue;
    try {
      const obj = JSON.parse(line.slice(colonIdx + 1));
      const data = findObjectWithKeys(obj, ['productId', 'centerTitle']);
      if (!data) continue;

      // Guard strictly against SSR fallback pages returning a different center
      if (String(data.productId) !== String(expectedId)) {
        return null;
      }

      const rawAddr = (data.centerSummary?.streetAddress || data.addressLine || '')
        .replace(/^•\s*/, '')
        .replace(/\s+/g, ' ')
        .trim();

      const rawRating = parseFloat(data.centerSummary?.rating || data.reviewsDetail?.averageRating || '0');
      const rating = Number.isFinite(rawRating) && rawRating > 0 ? rawRating : 0;

      const revStr = String(data.centerSummary?.numOfReviews || data.reviewsDetail?.numOfReviews || '0');
      const revMatch = revStr.match(/\d+/);
      const ratingCount = revMatch ? parseInt(revMatch[0], 10) : 0;

      // Extract Mon-Sat normal opening hours (avoiding "Closed" on off-hours / holidays)
      let openTime24 = null;
      const schedule = data.timing?.weeksSchedule || [];
      for (const dayEntry of schedule) {
        const slot = Array.isArray(dayEntry?.slots) ? dayEntry.slots[0] : null;
        const parsedRange = convert12hRangeTo24h(slot);
        if (parsedRange) {
          openTime24 = parsedRange;
          break;
        }
      }
      if (!openTime24 && data.hoursLabel) {
        openTime24 = convert12hRangeTo24h(data.hoursLabel);
      }

      const facilities = (data.offerings?.facilities || [])
        .map((f) => (f && f.name ? f.name.trim() : ''))
        .filter(Boolean);

      const reviews = (data.reviewsDetail?.items || data.testimonials || [])
        .slice(0, 5)
        .map((r) => ({
          user_name: (r.name || 'Google Reviewer').trim(),
          star: r.rating ? parseFloat(r.rating) : (rating || 5),
          message: (r.reviewText || r.quote || '').trim()
        }))
        .filter((r) => r.user_name || r.message);

      return {
        address: rawAddr,
        rating,
        rating_count: ratingCount,
        open_time: openTime24,
        opening_hours: schedule,
        facilities,
        telephone: data.contact?.phoneNumber ? String(data.contact.phoneNumber).trim() : '',
        reviews
      };
    } catch {
      // continue scanning lines
    }
  }
  return null;
}

async function scrapeAllGyms() {
  const cityTargets = await discoverCityTargets();
  console.log(`[Cult.fit] Probing ${cityTargets.length} city endpoints (concurrency ${CITY_CONCURRENCY})...`);

  const centersById = new Map();
  const baselineSignatures = [];

  const baselineTargets = cityTargets.filter((t) => BASELINE_SLUGS.has(t.slug));
  const remainingTargets = cityTargets.filter((t) => !BASELINE_SLUGS.has(t.slug));

  const fetchCityEntry = async (entry) => {
    const url = `https://next.cult.fit/lp/cult/center/${entry.slug}?pageNumber=1&pageSize=500`;
    try {
      const html = await fetchTextWithRetry(url, {}, { timeoutMs: REQUEST_TIMEOUT_MS, retries: 3 });
      const data = parseListingPageRsc(html);
      const listings = data?.areaScopedListings || [];
      if (listings.length === 0) return;

      if (BASELINE_SLUGS.has(entry.slug)) {
        baselineSignatures.push({
          slug: entry.slug,
          count: listings.length,
          headId: listings[0]?.id
        });
      } else {
        const isBaselineFallback = baselineSignatures.some(
          (sig) => sig.headId && listings.length === sig.count && listings.some((x) => x.id === sig.headId)
        );
        if (isBaselineFallback) return;
      }

      for (const item of listings) {
        if (!item || !item.id || centersById.has(item.id)) continue;
        const coords = normalizeIndiaCoords(item.lat, item.lng);
        if (!coords) continue;

        const classification = classifyCenter(item);
        const gallery = [];
        for (const m of item.mediaList || []) {
          if (m && m.type === 'IMAGE') {
            const fullUrl = buildImageUrl(m.mediaUrl);
            if (fullUrl && !gallery.includes(fullUrl)) {
              gallery.push(fullUrl);
            }
          }
        }

        centersById.set(item.id, {
          id: String(item.id),
          name: (item.title || '').trim(),
          locality: (item.area || '').trim(),
          city: entry.label,
          address: [item.area, entry.label].filter(Boolean).join(', '),
          lat: coords.lat,
          lng: coords.lng,
          url: buildCenterUrl(item),
          detail_href: (item.detailHref || '').trim(),
          tier: classification.tier,
          badge: classification.badge,
          badge_label: classification.badge_label,
          center_format: classification.center_format,
          is_luxury: classification.is_luxury,
          price: (item.price && !item.isLuxuryStudio ? item.price : '').trim(),
          offer: (item.offer || '').trim(),
          workouts: classification.workouts,
          image: gallery[0] || '',
          gallery,
          amenities: [],
          rating: 0,
          rating_count: 0,
          open_time: '06:00-22:00',
          opening_hours: [],
          telephone: '',
          reviews: []
        });
      }
    } catch (err) {
      console.warn(`[Cult.fit] Failed city ${entry.slug}: ${err.message}`);
    }
  };

  for (const t of baselineTargets) {
    await fetchCityEntry(t);
  }
  console.log(`[Cult.fit] Baseline metros collected: ${centersById.size} centers.`);

  for (let i = 0; i < remainingTargets.length; i += CITY_CONCURRENCY) {
    const batch = remainingTargets.slice(i, i + CITY_CONCURRENCY);
    await Promise.all(batch.map(fetchCityEntry));
    if ((i + CITY_CONCURRENCY) % 24 === 0 || i + CITY_CONCURRENCY >= remainingTargets.length) {
      console.log(
        `[Cult.fit] City scan progress: ${Math.min(i + CITY_CONCURRENCY, remainingTargets.length)}/${remainingTargets.length} (Unique centers: ${centersById.size})`
      );
    }
    await sleep(150);
  }

  const allCenters = Array.from(centersById.values());
  console.log(`[Cult.fit] Total unique valid centers collected: ${allCenters.length}. Starting detail enrichment...`);

  // Enrich detail pages for /cult/center/ and /play/center/ routes (skip /luxury/gyms/ since those SSR fallback on next.cult.fit)
  const getEnrichablePath = (href) => {
    if (!href) return null;
    let p = href;
    if (p.startsWith('http://') || p.startsWith('https://')) {
      try {
        p = new URL(p).pathname;
      } catch {
        return null;
      }
    }
    return p.startsWith('/cult/center/') || p.startsWith('/play/center/') ? p : null;
  };
  const enrichable = allCenters.filter((c) => Boolean(getEnrichablePath(c.detail_href)));

  let enrichedCount = 0;
  let successDetails = 0;
  for (let i = 0; i < enrichable.length; i += DETAIL_CONCURRENCY) {
    const batch = enrichable.slice(i, i + DETAIL_CONCURRENCY);
    await Promise.all(
      batch.map(async (center) => {
        try {
          const detailUrl = `https://next.cult.fit${getEnrichablePath(center.detail_href)}`;
          const html = await fetchTextWithRetry(detailUrl, {}, { timeoutMs: DETAIL_TIMEOUT_MS, retries: 2 });
          const details = parseDetailPage(html, center.id);
          if (details) {
            successDetails++;
            if (details.address) center.address = details.address;
            if (details.rating > 0) center.rating = details.rating;
            if (details.rating_count > 0) center.rating_count = details.rating_count;
            if (details.open_time) center.open_time = details.open_time;
            if (details.opening_hours && details.opening_hours.length > 0) {
              center.opening_hours = details.opening_hours;
            }
            if (details.facilities && details.facilities.length > 0) {
              center.amenities = details.facilities;
            }
            if (details.telephone) center.telephone = details.telephone;
            if (details.reviews && details.reviews.length > 0) {
              center.reviews = details.reviews;
            }
          }
        } catch {
          // Non-fatal: center retains clean listing-level fields
        } finally {
          enrichedCount++;
        }
      })
    );
    if (enrichedCount % 80 === 0 || enrichedCount === enrichable.length) {
      console.log(
        `[Cult.fit] Detail enrichment: ${enrichedCount}/${enrichable.length} (Matched details: ${successDetails})`
      );
    }
    await sleep(100);
  }

  writeJsonSafely(OUTPUT_FILE, allCenters, {
    extractCount: (d) => (Array.isArray(d) ? d.length : 0),
    minCount: 200,
    minKeepRatio: 0.4,
    label: 'Cult.fit'
  });

  console.log(`[Cult.fit] Saved ${allCenters.length} centers to ${OUTPUT_FILE}`);
  return allCenters;
}

if (require.main === module) {
  scrapeAllGyms().catch((err) => {
    console.error('[Cult.fit] Fatal error:', err);
    process.exit(1);
  });
}

module.exports = { scrapeAllGyms };
