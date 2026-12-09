#!/usr/bin/env node
// Drives the deployed app's own Activity Simulator (the real GUI widget)
// headlessly via Playwright, so real DOM events fire and Pendo/Novus sees
// genuine-looking traffic — no app code changes, no synthetic API calls.
//
// Usage:
//   node scripts/simulate-spike.mjs [--visitors 50] [--pacing burst|quick|hour|day]
//     [--mode happy|frustrated] [--url https://darrenhuggins.github.io/novus-crm-demo/]
//     [--headed]
//
// First run: npx playwright install chromium

import { chromium } from 'playwright';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, arg, i, arr) => {
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = arr[i + 1];
      const hasValue = next && !next.startsWith('--');
      pairs.push([key, hasValue ? next : true]);
    }
    return pairs;
  }, [])
);

const URL = args.url || 'https://darrenhuggins.github.io/novus-crm-demo/';
const VISITORS = Math.max(2, Math.min(200, Number(args.visitors) || 50));
const PACING = args.pacing || 'quick'; // quick | hour | day
const MODE = args.mode || 'happy'; // happy | frustrated
const HEADED = Boolean(args.headed);

const MODE_LABEL = MODE === 'frustrated' ? 'Frustrated Session' : 'Realistic Session';
const PACING_LABEL = {
  burst: 'Burst (1–3s between visitors)',
  quick: 'Quick (10–30s between visitors)',
  hour: 'Spread over ~1 hour',
  day: 'Spread over most of a day',
}[PACING] || 'Quick (10–30s between visitors)';

async function main() {
  console.log(`Launching spike: ${VISITORS} visitors, ${MODE} mode, ${PACING} pacing, against ${URL}`);

  const browser = await chromium.launch({ headless: !HEADED });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log(`[page error] ${msg.text()}`);
  });

  await page.goto(URL, { waitUntil: 'networkidle' });

  // Open the simulator widget — button lives either in the sidebar
  // (.simulate-btn) when logged in, or on the login screen (.simulate-link).
  const openBtn = page.locator('.simulate-btn, .simulate-link').first();
  await openBtn.waitFor({ state: 'visible', timeout: 15000 });
  await openBtn.click();

  const panel = page.locator('.simulator-panel');
  await panel.waitFor({ state: 'visible' });

  // Pick session mode (Realistic vs Frustrated)
  await page.locator('.modal-tab', { hasText: MODE_LABEL }).click();

  // Set visitor count and pacing for the long run
  await page.locator('.longrun-fields input[type="number"]').fill(String(VISITORS));
  await page.locator('.longrun-fields select').selectOption({ label: PACING_LABEL });

  // Kick off the long run
  await page.locator('button', { hasText: 'Start Long Run' }).click();
  console.log('Long run started — streaming log lines below (Ctrl+C to stop early):');

  let lastLogCount = 0;
  let lastStatus = '';

  while (true) {
    await page.waitForTimeout(2000);

    const lines = await page.locator('.simulator-log p').allTextContents();
    for (const line of lines.slice(lastLogCount)) console.log(`  ${line}`);
    lastLogCount = lines.length;

    const statusEl = page.locator('.longrun-panel .substat');
    const status = (await statusEl.count()) ? await statusEl.first().textContent() : '';
    if (status && status !== lastStatus) {
      console.log(`[status] ${status.trim()}`);
      lastStatus = status;
    }

    // The long-run panel's status line disappears once the queue finishes.
    const stillRunning = await statusEl.count();
    if (!stillRunning) break;
  }

  console.log('Spike complete.');
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
