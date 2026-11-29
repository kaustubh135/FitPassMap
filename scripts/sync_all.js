/**
 * Master Multi-Platform Sync Orchestrator
 * Synchronizes FitPass, FitSquare, and Cult.fit catalogs and compiles the unified dataset.
 *
 * Flags:
 *   --strict                Fail immediately if any platform scraper fails
 *   --skip-fitpass-details  Skip FitPass detail HTML fetches (use API + cached details)
 *   --missing-only          Enrich only FitPass studios missing details
 */

const fs = require('fs');
const path = require('path');
const { scrapeAllGyms: scrapeFitPass } = require('./fetch_fitpass');
const { scrapeAllGyms: scrapeFitSquare } = require('./fetch_fitsquare');
const { scrapeAllGyms: scrapeCultFit } = require('./fetch_cultfit');
const { mergePlatforms } = require('./merge_platforms');

const ROOT_DIR = path.join(__dirname, '..');

async function runStage(label, runner, fallbackFile, strict) {
  try {
    await runner();
    return { label, ok: true };
  } catch (err) {
    const fullPath = path.join(ROOT_DIR, fallbackFile);
    const hasFallback = fs.existsSync(fullPath) && fs.statSync(fullPath).size > 100;
    if (strict || !hasFallback) {
      throw err;
    }
    console.error(
      `[Sync] WARN: ${label} sync failed (${err.message}). Preserving existing ${fallbackFile} for merge.`
    );
    return { label, ok: false, error: err.message };
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const strict = args.has('--strict');
  const skipDetails = args.has('--skip-fitpass-details');
  const missingOnly = args.has('--missing-only');

  console.log('=========================================');
  console.log('Starting Multi-Platform Data Sync');
  console.log('=========================================');

  const results = [];

  console.log('\n[1/4] Syncing FitPass catalog...');
  results.push(
    await runStage(
      'FitPass',
      () => scrapeFitPass({ skipDetails, missingOnly }),
      'data_fitpass_raw.json',
      strict
    )
  );

  console.log('\n[2/4] Syncing FitSquare catalog...');
  results.push(
    await runStage('FitSquare', () => scrapeFitSquare(), 'data_fitsquare_raw.json', strict)
  );

  console.log('\n[3/4] Syncing Cult.fit catalog...');
  results.push(
    await runStage('Cult.fit', () => scrapeCultFit(), 'data_cultfit_raw.json', strict)
  );

  if (results.every((r) => !r.ok)) {
    throw new Error('All platform scrapers failed. Aborting sync.');
  }

  console.log('\n[4/4] Merging and deduplicating across platforms...');
  mergePlatforms();

  console.log('\n=========================================');
  console.log('Multi-Platform Sync Completed Successfully!');
  console.log('=========================================');
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Multi-platform pipeline failed:', err);
    process.exit(1);
  });
}

module.exports = { main };
