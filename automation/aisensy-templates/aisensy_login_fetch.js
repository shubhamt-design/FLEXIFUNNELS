/**
 * Log in to the AiSensy dashboard and dump every template the dashboard loads.
 *
 *   AISENSY_EMAIL=... AISENSY_PASSWORD=... node aisensy_login_fetch.js
 *
 * It does not scrape the rendered table. It listens to the dashboard's own
 * network calls and keeps any JSON response that carries a list of templates,
 * so it survives a redesign of the page. Output: templates_raw.json, which
 * run.py reads with --source file.
 *
 * Flags:
 *   --headed          watch it work (first run, or when login needs an OTP)
 *   --out <file>      output path (default templates_raw.json)
 *   --url <url>       templates page (default https://app.aisensy.com/templates)
 *   --wait <ms>       extra idle time to let lazy pages finish (default 8000)
 */

const fs = require('fs');
const { chromium } = require('playwright');

const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback;
};
const HEADED = argv.includes('--headed');
const OUT = flag('out', 'templates_raw.json');
const TEMPLATES_URL = flag('url', 'https://app.aisensy.com/templates');
const EXTRA_WAIT = parseInt(flag('wait', '8000'), 10);
const EMAIL = process.env.AISENSY_EMAIL;
const PASSWORD = process.env.AISENSY_PASSWORD;

if (!EMAIL || !PASSWORD) {
  console.error('set AISENSY_EMAIL and AISENSY_PASSWORD');
  process.exit(2);
}

// A record looks like a template if it has a name and either Meta components
// or a body field, plus a template-ish status or category.
function looksLikeTemplate(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return false;
  const name = o.name || o.templateName || o.elementName;
  if (!name) return false;
  const hasContent = o.components || o.body || o.bodyText || o.templateBody;
  const hasMeta = o.status || o.templateStatus || o.category || o.templateCategory;
  return Boolean(hasContent && hasMeta);
}

// Walk any JSON shape and collect arrays of template-looking records.
function harvest(node, found, depth = 0) {
  if (depth > 6 || !node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    if (node.length && node.filter(looksLikeTemplate).length >= Math.ceil(node.length / 2)) {
      node.filter(looksLikeTemplate).forEach((t) => found.push(t));
      return;
    }
    node.forEach((v) => harvest(v, found, depth + 1));
    return;
  }
  Object.values(node).forEach((v) => harvest(v, found, depth + 1));
}

(async () => {
  const browser = await chromium.launch({ headless: !HEADED });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const collected = [];
  const seenUrls = [];
  page.on('response', async (resp) => {
    const url = resp.url();
    if (!/aisensy\.com/.test(url)) return;
    const ct = (resp.headers()['content-type'] || '').toLowerCase();
    if (!ct.includes('json')) return;
    let payload;
    try {
      payload = await resp.json();
    } catch {
      return;
    }
    const before = collected.length;
    harvest(payload, collected);
    if (collected.length > before) seenUrls.push(`${url} (+${collected.length - before})`);
  });

  console.log('opening login page');
  await page.goto('https://app.aisensy.com/login', { waitUntil: 'domcontentloaded' });

  // Field names change; try the usual suspects in order.
  const emailBox = page.locator(
    'input[type="email"], input[name="email"], input[placeholder*="mail" i]'
  ).first();
  await emailBox.waitFor({ timeout: 30000 });
  await emailBox.fill(EMAIL);

  const pwBox = page.locator('input[type="password"], input[name="password"]').first();
  await pwBox.fill(PASSWORD);

  // The dashboard's submit button is a plain "Continue" (not "Continue with
  // Google"), so match it exactly first and fall back to the usual wording.
  let submit = page.getByRole('button', { name: 'Continue', exact: true }).first();
  if (!(await submit.count())) {
    submit = page
      .locator('button[type="submit"], button:has-text("Log in"), button:has-text("Login"), button:has-text("Sign in")')
      .first();
  }
  await Promise.all([
    page.waitForLoadState('networkidle').catch(() => {}),
    submit.click(),
  ]);

  await page.waitForTimeout(4000);
  if (/login|signin/i.test(page.url())) {
    await page.screenshot({ path: 'login-failed.png' }).catch(() => {});
    console.error(`still on ${page.url()} after submitting. If an OTP or captcha is in the way, rerun with --headed and finish it by hand. Screenshot: login-failed.png`);
    await browser.close();
    process.exit(1);
  }
  console.log(`logged in, landed on ${page.url()}`);

  console.log(`opening ${TEMPLATES_URL}`);
  await page.goto(TEMPLATES_URL, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(EXTRA_WAIT);

  // Page through the list if the dashboard paginates. Stop when nothing new
  // arrives or the next control disappears.
  for (let i = 0; i < 40; i += 1) {
    const before = collected.length;
    await page.mouse.wheel(0, 20000).catch(() => {});
    await page.waitForTimeout(1500);
    const next = page.locator(
      'button[aria-label*="next" i], [aria-label*="Next page" i], button:has-text("Next"), li.next:not(.disabled) a'
    ).first();
    if (await next.count() && await next.isEnabled().catch(() => false)) {
      await next.click().catch(() => {});
      await page.waitForTimeout(2500);
    }
    if (collected.length === before) break;
  }

  // De-duplicate on name + language.
  const unique = [];
  const seen = new Set();
  for (const t of collected) {
    const key = `${t.name || t.templateName || t.elementName}|${t.language || t.languageCode || ''}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(t);
    }
  }

  fs.writeFileSync(OUT, JSON.stringify({ data: unique }, null, 2));
  console.log(`\ncaptured ${unique.length} templates -> ${OUT}`);
  seenUrls.slice(0, 15).forEach((u) => console.log(`  from ${u}`));
  if (!unique.length) {
    await page.screenshot({ path: 'no-templates.png', fullPage: true }).catch(() => {});
    console.error('no templates found. Check --url points at the templates page; screenshot: no-templates.png');
  }
  await browser.close();
  process.exit(unique.length ? 0 : 1);
})().catch(async (err) => {
  console.error(err);
  process.exit(1);
});
