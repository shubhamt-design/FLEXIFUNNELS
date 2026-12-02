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
 *   --url <url>       templates page. Omit it and the script tries the likely
 *                     paths in turn and keeps whichever one yields templates.
 *   --state <file>    save/reuse the signed-in session, so an OTP is a
 *                     once-per-expiry chore instead of every run
 *   --otp-wait <s>    seconds to wait for a hand-typed OTP in --headed mode
 *                     (default 300)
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
const TEMPLATES_URL = flag('url', '');
const STATE_FILE = flag('state', '');

// The templates page lives under the signed-in project:
//   /projects/<projectId>/manage/template-message
// The project id is read from the dashboard after login, never guessed. These
// generic paths are only a fallback for an account laid out differently.
const projectPaths = (id) => [
  `/projects/${id}/manage/template-message`,
  `/projects/${id}/manage/templates`,
  `/projects/${id}/templates`,
];
const FALLBACK_PATHS = [
  '/templates',
  '/manage-templates',
  '/template-messages',
  '/whatsapp-templates',
];
const EXTRA_WAIT = parseInt(flag('wait', '8000'), 10);
const OTP_WAIT = parseInt(flag('otp-wait', '300'), 10) * 1000;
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
  const contextOpts = { viewport: { width: 1440, height: 900 } };
  if (STATE_FILE && fs.existsSync(STATE_FILE)) {
    contextOpts.storageState = STATE_FILE;
    console.log(`reusing saved session from ${STATE_FILE}`);
  }
  const context = await browser.newContext(contextOpts);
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
  await page.waitForTimeout(3000);

  const alreadyIn = !/login|signin/i.test(page.url());
  if (alreadyIn) {
    console.log(`saved session still valid, already on ${page.url()}`);
  }

  if (!alreadyIn) {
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

  // An OTP step needs a person. In --headed mode wait for them to finish it;
  // headless, fail fast and say why.
  await page.waitForTimeout(3000);
  const stillOut = () => /login|signin|otp|verify/i.test(page.url());
  if (stillOut() && HEADED) {
    const mins = Math.round(OTP_WAIT / 60000);
    console.log(`\n>>> Still on the login screen. If an OTP box is showing, type the code in the browser window now. Waiting up to ${mins} min...\n`);
  }
  const deadline = Date.now() + (HEADED ? OTP_WAIT : 8000);
  let lastLog = 0;
  while (Date.now() < deadline && stillOut()) {
    await page.waitForTimeout(2000);
    const waited = Math.round((Date.now() - (deadline - (HEADED ? OTP_WAIT : 8000))) / 1000);
    if (HEADED && waited - lastLog >= 30) {
      lastLog = waited;
      console.log(`    still waiting (${waited}s)...`);
    }
  }
  if (/login|signin|otp|verify/i.test(page.url())) {
    await page.screenshot({ path: 'login-failed.png' }).catch(() => {});
    console.error(
      HEADED
        ? `still on ${page.url()} after ${Math.round(OTP_WAIT / 1000)}s. The OTP was not completed, or the login was rejected. Screenshot: login-failed.png. Rerun with --otp-wait 600 for longer.`
        : `still on ${page.url()} after submitting. If an OTP or captcha is in the way, rerun with --headed and finish it by hand. Screenshot: login-failed.png`
    );
    await browser.close();
    process.exit(1);
  }
  console.log(`logged in, landed on ${page.url()}`);
  }

  if (STATE_FILE) {
    await context.storageState({ path: STATE_FILE });
    console.log(`saved session to ${STATE_FILE} (treat it as a credential)`);
  }

  const origin = new URL(page.url()).origin;

  // Find the project id. It is in the dashboard URL; if we landed somewhere
  // without one, open the home page and look again.
  const idFrom = (u) => (u.match(/\/projects\/([a-f0-9]{8,})/i) || [])[1];
  let projectId = idFrom(page.url());
  if (!projectId && !TEMPLATES_URL) {
    await page.goto(origin + '/', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(5000);
    projectId = idFrom(page.url());
  }
  if (projectId) console.log(`project id: ${projectId}`);
  else if (!TEMPLATES_URL) console.log('no project id in the URL; falling back to generic paths');

  const targets = TEMPLATES_URL
    ? [TEMPLATES_URL]
    : [...(projectId ? projectPaths(projectId) : []), ...FALLBACK_PATHS].map((p) => origin + p);

  for (const target of targets) {
    const before = collected.length;
    console.log(`opening ${target}`);
    const resp = await page.goto(target, { waitUntil: 'domcontentloaded' }).catch((e) => {
      console.log(`  could not open: ${e.message.split('\n')[0]}`);
      return null;
    });
    if (resp && resp.status() >= 400) {
      console.log(`  HTTP ${resp.status()}, skipping`);
      continue;
    }
    // AiSensy serves its "YOU SEEM LOST!" page with a 200, so status alone
    // proves nothing — the record count below is what decides.
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(EXTRA_WAIT);
    const gained = collected.length - before;
    console.log(`  +${gained} template records`);
    if (gained > 0) {
      console.log(`  this is the templates page: ${page.url()}`);
      break;
    }
  }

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
