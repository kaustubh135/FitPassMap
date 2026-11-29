/**
 * FitSquare Harvester
 * Fetches all gyms from FitSquare using the public XML sitemap,
 * meta description metadata, and JSON-LD structured data.
 */

const path = require('path');
const {
  sleep,
  fetchTextWithRetry,
  cleanUrl,
  normalizeIndiaCoords,
  writeJsonSafely
} = require('./lib/scraper_utils');

const SITEMAP_URL = 'https://fitsquare.in/sitemaps/main.xml';
const OUTPUT_FILE = path.join(__dirname, '..', 'data_fitsquare_raw.json');
const CONCURRENCY_LIMIT = 6;
const DELAY_BETWEEN_BATCHES_MS = 180;

const VALID_TIERS = new Set(['Basic', 'Pro', 'Premium', 'Elite', 'Play', 'Standard']);
const STATE_REGION_NAMES = new Set([
  'mh',
  'ka',
  'dl',
  'tn',
  'ts',
  'maharashtra',
  'karnataka',
  'telangana',
  'tamil nadu',
  'gujarat',
  'rajasthan',
  'haryana',
  'uttar pradesh',
  'west bengal',
  'madhya pradesh',
  'kerala',
  'punjab',
  'andhra pradesh',
  'odisha',
  'bihar',
  'assam',
  'jharkhand',
  'chhattisgarh',
  'uttarakhand',
  'himachal pradesh'
]);

async function getGymUrlsFromSitemap() {
  console.log(`[FitSquare] Fetching sitemap from ${SITEMAP_URL}...`);
  const xml = await fetchTextWithRetry(
    SITEMAP_URL,
    {
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      }
    },
    { timeoutMs: 20000, retries: 3 }
  );
  const regex = /<loc>(https:\/\/fitsquare\.in\/gym\/[^<]+)<\/loc>/g;
  const urls = [];
  let match;
  while ((match = regex.exec(xml)) !== null) {
    const clean = match[1].trim();
    if (!urls.includes(clean)) urls.push(clean);
  }
  console.log(`[FitSquare] Found ${urls.length} gym URLs in sitemap.`);
  return urls;
}

function extractMetaDescription(html) {
  const m1 = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i);
  const m2 = html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);
  return (m1?.[1] || m2?.[1] || '').replace(/&amp;/g, '&').trim();
}

function normalizeTierValue(raw) {
  if (!raw) return null;
  const normalized = raw.trim().charAt(0).toUpperCase() + raw.trim().slice(1).toLowerCase();
  return VALID_TIERS.has(normalized) ? normalized : null;
}

function parseGymPage(html, url) {
  try {
    // 1. Extract JSON-LD SportsActivityLocation / ExerciseGym
    const jsonLdMatches = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g);
    let gymData = null;

    if (jsonLdMatches) {
      for (const block of jsonLdMatches) {
        const rawJson = block.replace(/<\/?script[^>]*>/g, '').trim();
        try {
          const parsed = JSON.parse(rawJson);
          if (Array.isArray(parsed)) {
            gymData = parsed.find(
              (item) => item['@type'] === 'SportsActivityLocation' || item['@type'] === 'ExerciseGym'
            );
          } else if (parsed['@type'] === 'SportsActivityLocation' || parsed['@type'] === 'ExerciseGym') {
            gymData = parsed;
          }
          if (gymData) break;
        } catch {
          // ignore malformed JSON-LD block
        }
      }
    }

    if (!gymData) return null;

    const coords = normalizeIndiaCoords(gymData.geo?.latitude, gymData.geo?.longitude);
    if (!coords) return null;

    const metaDesc = extractMetaDescription(html);

    // 2. Extract membership tier strictly from this gym's own meta description first
    // (avoiding suggested gyms carousel `data-category="..."` elsewhere in HTML)
    const metaTierMatch = metaDesc.match(/Category:\s*(Basic|Pro|Premium|Elite|Play|Standard)\b/i);
    const bodyTierMatch =
      html.match(/Category:\s*(Basic|Pro|Premium|Elite|Play|Standard)\b/i) ||
      html.match(/data-category="(BASIC|PRO|PREMIUM|ELITE|PLAY|STANDARD)"/i);

    const tier =
      normalizeTierValue(metaTierMatch?.[1]) ||
      normalizeTierValue(bodyTierMatch?.[1]) ||
      'Standard';

    // 3. Extract city cleanly without leaking state names like "Maharashtra"
    let city = (gymData.address?.addressRegion || '').trim();
    const locality = (gymData.address?.addressLocality || '').trim();
    if (!city || STATE_REGION_NAMES.has(city.toLowerCase())) {
      const metaCityMatch = metaDesc.match(/\bin\s+[^,]+,\s*([^.]+)\.\s*Category:/i);
      if (metaCityMatch && metaCityMatch[1]) {
        city = metaCityMatch[1].trim();
      } else if (locality) {
        city = locality;
      }
    }

    // 4. Extract gallery images
    const gallery = [];
    const pushImg = (rawUrl) => {
      const clean = cleanUrl(rawUrl);
      if (clean && !gallery.includes(clean)) gallery.push(clean);
    };
    pushImg(gymData.image);
    const imgMatches = html.match(/https:\/\/s3\.ap-south-1\.amazonaws\.com\/ft\.square\/[^\s"'>]+/g);
    if (imgMatches) imgMatches.forEach(pushImg);

    // 5. Extract amenities
    const amenities = [];
    if (Array.isArray(gymData.amenityFeature)) {
      for (const a of gymData.amenityFeature) {
        if (a && a.name) {
          const val = String(a.name).trim();
          if (val && !amenities.includes(val)) amenities.push(val);
        }
      }
    }
    const amenSource = metaDesc || html;
    const amenMatch = amenSource.match(/Amenities:\s*([^.]+)\./i);
    if (amenMatch && amenMatch[1]) {
      for (const item of amenMatch[1].split(',').map((s) => s.trim()).filter(Boolean)) {
        if (!amenities.includes(item)) amenities.push(item);
      }
    }

    // 6. Extract slug
    const slugMatch = url.match(/\/gym\/([^/?#]+)/);
    const slug = slugMatch ? slugMatch[1] : '';

    return {
      slug,
      url,
      name: (gymData.name || '').trim(),
      description: (gymData.description || '').trim(),
      tier,
      telephone: (gymData.telephone || '').trim(),
      email: (gymData.email || '').trim(),
      lat: coords.lat,
      lng: coords.lng,
      address: (gymData.address?.streetAddress || '').trim(),
      locality,
      city,
      postalCode: (gymData.address?.postalCode || '').trim(),
      rating: gymData.aggregateRating ? parseFloat(gymData.aggregateRating.ratingValue) || 0 : 0,
      rating_count: gymData.aggregateRating ? parseInt(gymData.aggregateRating.reviewCount, 10) || 0 : 0,
      image: gallery[0] || '',
      gallery,
      amenities,
      opening_hours: gymData.openingHoursSpecification || []
    };
  } catch (err) {
    console.error(`[FitSquare] Error parsing ${url}:`, err.message);
    return null;
  }
}

async function scrapeAllGyms() {
  const urls = await getGymUrlsFromSitemap();
  if (urls.length === 0) {
    throw new Error('[FitSquare] Sitemap returned 0 gym URLs.');
  }

  const results = [];
  let processed = 0;

  console.log(`[FitSquare] Starting scrape of ${urls.length} gyms with concurrency ${CONCURRENCY_LIMIT}...`);

  for (let i = 0; i < urls.length; i += CONCURRENCY_LIMIT) {
    const chunk = urls.slice(i, i + CONCURRENCY_LIMIT);
    const chunkResults = await Promise.all(
      chunk.map(async (url) => {
        try {
          const html = await fetchTextWithRetry(
            url,
            {
              headers: {
                Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
              }
            },
            { timeoutMs: 20000, retries: 3 }
          );
          return parseGymPage(html, url);
        } catch (err) {
          console.warn(`[FitSquare] Failed to fetch ${url}:`, err.message);
          return null;
        }
      })
    );

    for (const item of chunkResults) {
      if (item && item.lat && item.lng) {
        results.push(item);
      }
    }

    processed += chunk.length;
    if (processed % 30 === 0 || processed === urls.length) {
      console.log(`[FitSquare] Scraped ${processed}/${urls.length} gyms... (Valid: ${results.length})`);
    }

    await sleep(DELAY_BETWEEN_BATCHES_MS);
  }

  writeJsonSafely(OUTPUT_FILE, results, {
    extractCount: (d) => (Array.isArray(d) ? d.length : 0),
    minCount: 50,
    minKeepRatio: 0.4,
    label: 'FitSquare'
  });

  console.log(`[FitSquare] Saved ${results.length} gyms to ${OUTPUT_FILE}`);
  return results;
}

if (require.main === module) {
  scrapeAllGyms().catch((err) => {
    console.error('[FitSquare] Fatal error:', err);
    process.exit(1);
  });
}

module.exports = { scrapeAllGyms, parseGymPage };
