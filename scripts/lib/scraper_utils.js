/**
 * Shared utilities for FitRadar Map scrapers and data pipeline.
 */

const fs = require('fs');
const path = require('path');

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Fetch HTTP response text with timeout and exponential backoff retries.
 */
async function fetchTextWithRetry(url, options = {}, config = {}) {
  const {
    timeoutMs = 20000,
    retries = 3,
    baseDelayMs = 800
  } = config;

  const headers = {
    'User-Agent': DEFAULT_USER_AGENT,
    ...(options.headers || {})
  };

  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...options,
        headers,
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      }
      return await res.text();
    } catch (err) {
      if (attempt === retries - 1) throw err;
      const jitter = Math.floor(Math.random() * 250);
      await sleep(baseDelayMs * (attempt + 1) + jitter);
    }
  }
}

/**
 * Fetch and parse JSON with timeout and retries.
 */
async function fetchJsonWithRetry(url, options = {}, config = {}) {
  const text = await fetchTextWithRetry(url, options, config);
  return JSON.parse(text);
}

/**
 * Decode Next.js App Router `self.__next_f.push([1,"..."])` payload chunks.
 */
function extractRscChunks(html) {
  const chunks = [];
  const regex = /<script>self\.__next_f\.push\(\[\d+,\s*"([\s\S]*?)"\]\)<\/script>/g;
  let match;
  while ((match = regex.exec(html)) !== null) {
    try {
      chunks.push(JSON.parse(`"${match[1]}"`));
    } catch {
      chunks.push(match[1]);
    }
  }
  return chunks.join('\n');
}

/**
 * Recursively find the first object inside a tree containing all required keys.
 */
function findObjectWithKeys(node, requiredKeys) {
  if (!node || typeof node !== 'object') return null;
  if (!Array.isArray(node)) {
    if (requiredKeys.every((k) => Object.prototype.hasOwnProperty.call(node, k))) {
      return node;
    }
    for (const val of Object.values(node)) {
      const match = findObjectWithKeys(val, requiredKeys);
      if (match) return match;
    }
    return null;
  }
  for (const item of node) {
    const match = findObjectWithKeys(item, requiredKeys);
    if (match) return match;
  }
  return null;
}

/**
 * Bracket-balanced JSON value extractor for Next.js RSC payloads.
 * Avoids truncation on escaped quotes or closing brackets inside string fields.
 */
function extractJsonValueAfterKey(str, key) {
  if (!str) return undefined;
  const token = `"${key}":`;
  let searchFrom = 0;

  while (true) {
    const idx = str.indexOf(token, searchFrom);
    if (idx === -1) return undefined;

    let pos = idx + token.length;
    while (pos < str.length && /\s/.test(str[pos])) pos++;
    const ch = str[pos];

    if (ch === '"') {
      let i = pos + 1;
      while (i < str.length) {
        if (str[i] === '\\') {
          i += 2;
          continue;
        }
        if (str[i] === '"') {
          try {
            return JSON.parse(str.slice(pos, i + 1));
          } catch {
            break;
          }
        }
        i++;
      }
    } else if (ch === '[' || ch === '{') {
      const open = ch;
      const close = ch === '[' ? ']' : '}';
      let depth = 0;
      let inStr = false;
      let i = pos;
      while (i < str.length) {
        const c = str[i];
        if (inStr) {
          if (c === '\\') {
            i += 2;
            continue;
          }
          if (c === '"') inStr = false;
        } else {
          if (c === '"') inStr = true;
          else if (c === open) depth++;
          else if (c === close) {
            depth--;
            if (depth === 0) {
              try {
                return JSON.parse(str.slice(pos, i + 1));
              } catch {
                break;
              }
            }
          }
        }
        i++;
      }
    }

    searchFrom = idx + token.length;
  }
}

function cleanUrl(url) {
  if (!url || typeof url !== 'string') return '';
  return url
    .replace(/\\u0026/g, '&')
    .replace(/&amp;/g, '&')
    .replace(/[\\]+$/g, '')
    .replace(/[\\"'}\]]+$/g, '')
    .trim();
}

/**
 * Validate and auto-correct swapped coordinates inside mainland India (lat 6..38, lng 68..98).
 */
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

/**
 * Convert 12-hour range (e.g. "06:00 AM - 10:00 PM") to 24-hour "HH:MM-HH:MM".
 */
function convert12hRangeTo24h(rangeStr) {
  if (!rangeStr || typeof rangeStr !== 'string') return null;
  const m = rangeStr.match(/(\d{1,2}):(\d{2})\s*(AM|PM)\s*-\s*(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!m) return null;
  const to24 = (hStr, mStr, mer) => {
    let h = parseInt(hStr, 10);
    const min = mStr.padStart(2, '0');
    const upper = mer.toUpperCase();
    if (upper === 'AM' && h === 12) h = 0;
    else if (upper === 'PM' && h < 12) h += 12;
    return `${String(h).padStart(2, '0')}:${min}`;
  };
  return `${to24(m[1], m[2], m[3])}-${to24(m[4], m[5], m[6])}`;
}

function writeTextSafely(filePath, content) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, content, 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

/**
 * Guard against accidental dataset wipes from transient upstream blocks before atomically saving JSON.
 */
function writeJsonSafely(filePath, data, options = {}) {
  const {
    extractCount = (d) => (Array.isArray(d) ? d.length : Array.isArray(d?.studios) ? d.studios.length : 0),
    minCount = 1,
    minKeepRatio = 0.35,
    pretty = true,
    label = path.basename(filePath)
  } = options;

  const newCount = extractCount(data);
  if (newCount < minCount) {
    throw new Error(`[${label}] Refusing to overwrite ${filePath}: collected only ${newCount} items (minimum required: ${minCount}).`);
  }

  if (fs.existsSync(filePath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      const prevCount = extractCount(prev);
      if (prevCount > 0 && newCount < prevCount * minKeepRatio) {
        throw new Error(
          `[${label}] Refusing to overwrite ${filePath}: count dropped abnormally from ${prevCount} to ${newCount}.`
        );
      }
    } catch (err) {
      if (err.message.includes('Refusing to overwrite')) throw err;
    }
  }

  const serialized = pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data);
  writeTextSafely(filePath, serialized);
}

module.exports = {
  DEFAULT_USER_AGENT,
  sleep,
  fetchTextWithRetry,
  fetchJsonWithRetry,
  extractRscChunks,
  findObjectWithKeys,
  extractJsonValueAfterKey,
  cleanUrl,
  normalizeIndiaCoords,
  convert12hRangeTo24h,
  writeTextSafely,
  writeJsonSafely
};
