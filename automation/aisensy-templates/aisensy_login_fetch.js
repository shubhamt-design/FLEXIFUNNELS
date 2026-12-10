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
 *   --login           open the login page and let you log in by hand (CAPTCHA,
 *                     OTP); the session is then saved for later runs
 *   --headed          watch it work
 *   --out <file>      output path (default templates_raw.json)
 *   --url <url>       templates page. Omit it and the script tries the likely
 *                     paths in turn and keeps whichever one yields templates.
 *   --state <file>    save/reuse the signed-in session, so an OTP is a
 *                     once-per-expiry chore instead of every run
 *   --otp-wait <s>    seconds to wait for a hand-typed OTP in --headed mode
 *                     (default 300)
 *   --wait <ms>       extra idle time to let lazy pages finish (default 12000)
 *   --debug           dump every JSON response to debug-responses.json
 *   --page-size <n>   rows per request when paging the "All" list (default 100)
 *   --max-pages <n>   safety cap on requests (default 400)
 *   --delay <ms>      pause between page requests (default 1500). AiSensy
 *                     answers 429 if asked too fast; the script then waits and
 *                     retries the same page, backing off each time.
 */

const fs = require('fs');
const { chromium } = require('playwright');

const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback;
};
// --login: you log in by hand (username, password, CAPTCHA, OTP) in the
// browser window; the script only waits, then saves the session and collects.
const MANUAL_LOGIN = argv.includes('--login');
const HEADED = argv.includes('--headed') || MANUAL_LOGIN;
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
const EXTRA_WAIT = parseInt(flag('wait', '12000'), 10);
const OTP_WAIT = parseInt(flag('otp-wait', '300'), 10) * 1000;
const DEBUG = argv.includes('--debug');
const MAX_PAGES = parseInt(flag('max-pages', '400'), 10);
const PAGE_SIZE = parseInt(flag('page-size', '100'), 10);
const DELAY = parseInt(flag('delay', '1500'), 10); // ms between page requests

// Templates come from .../api/get-templates-by-status. Only harvest from
// endpoints that are about templates: a user record also has a name and a
// status, and the looser pass would otherwise sweep your whole team in.
const TEMPLATE_URL = /template/i;
const NEVER_TEMPLATES = /\/(users|contacts|agents|billing|wallet|subscription|notifications|tags|attributes)\b/i;
const EMAIL = process.env.AISENSY_EMAIL;
const PASSWORD = process.env.AISENSY_PASSWORD;

// Credentials are needed only when there is no saved session to reuse, or
// it has expired; that is checked once the login page shows which it is.
if (!MANUAL_LOGIN && (!STATE_FILE || !fs.existsSync(STATE_FILE)) && (!EMAIL || !PASSWORD)) {
  console.error('no saved session yet: set AISENSY_EMAIL and AISENSY_PASSWORD for the first login');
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

// Second pass, used only when the strict one finds nothing: a name plus any
// one template-ish field. Looser, so it can pick up list rows that carry no
// body, and summary rows that call their fields something else.
function mightBeTemplate(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return false;
  const name = o.name || o.templateName || o.elementName || o.template_name;
  if (!name || typeof name !== 'string') return false;
  const signals = [
    'components', 'body', 'bodyText', 'templateBody', 'template_body',
    'status', 'templateStatus', 'template_status',
    'category', 'templateCategory', 'template_category',
    'language', 'languageCode', 'language_code',
  ];
  return signals.some((k) => o[k] !== undefined);
}

// Walk any JSON shape and collect arrays of template-looking records.
function harvest(node, found, depth = 0, pred = looksLikeTemplate) {
  if (depth > 6 || !node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    if (node.length && node.filter(pred).length >= Math.ceil(node.length / 2)) {
      node.filter(pred).forEach((t) => found.push(t));
      return;
    }
    node.forEach((v) => harvest(v, found, depth + 1, pred));
    return;
  }
  Object.values(node).forEach((v) => harvest(v, found, depth + 1, pred));
}

// Describe a payload for the diagnostics: where the arrays are and what their
// first item's fields are called. Enough to spot the template list by eye.
function describe(node, path = '$', out = [], depth = 0) {
  if (depth > 5 || !node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    if (node.length) {
      const first = node[0];
      const keys = first && typeof first === 'object' && !Array.isArray(first)
        ? Object.keys(first).slice(0, 14).join(', ')
        : typeof first;
      out.push(`${path}[${node.length}] -> {${keys}}`);
      node.slice(0, 1).forEach((v) => describe(v, `${path}[0]`, out, depth + 1));
    }
    return out;
  }
  Object.entries(node).forEach(([k, v]) => describe(v, `${path}.${k}`, out, depth + 1));
  return out;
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
  const payloads = []; // every JSON response, for diagnostics when nothing matches
  page.on('response', async (resp) => {
    const url = resp.url();
    if (!/aisensy\.com/.test(url)) return;
    // Mostly application/json, but some endpoints answer text/plain with a
    // JSON body, so try to parse those too rather than ignoring them.
    const ct = (resp.headers()['content-type'] || '').toLowerCase();
    if (!ct.includes('json') && !ct.includes('text/plain')) return;
    let payload;
    try {
      payload = await resp.json();
    } catch {
      return;
    }
    if (payloads.length < 300) {
      const req = resp.request();
      payloads.push({
        url,
        payload,
        at: Date.now(),
        method: req.method(),
        postData: req.postData() || null,
        headers: req.headers(),
      });
    }
    if (!TEMPLATE_URL.test(url)) return;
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

  if (!alreadyIn && MANUAL_LOGIN) {
    const mins = Math.round(Math.max(OTP_WAIT, 600000) / 60000);
    console.log(`\n>>> Log in to AiSensy in the browser window: username, password, the "I'm not a robot" check and the OTP.`);
    console.log(`>>> This script will not touch the page. Waiting up to ${mins} min for you to reach the dashboard...\n`);
    const until = Date.now() + Math.max(OTP_WAIT, 600000);
    let ticks = 0;
    try {
      while (Date.now() < until && /login|signin|otp|verify/i.test(page.url())) {
        await page.waitForTimeout(3000);
        ticks += 1;
        if (ticks % 20 === 0) console.log(`    still waiting (${ticks * 3}s)...`);
      }
    } catch (e) {
      console.error('the browser window was closed before the login finished; run it again and leave the window open.');
      process.exit(1);
    }
    if (/login|signin|otp|verify/i.test(page.url())) {
      console.error('not logged in within the time allowed; run it again when you are ready.');
      await browser.close();
      process.exit(1);
    }
    console.log(`logged in, landed on ${page.url()}`);
  }

  if (!alreadyIn && !MANUAL_LOGIN && (!EMAIL || !PASSWORD)) {
    console.error('\nthe saved AiSensy session has expired, so this run needs to log in again.');
    console.error('rerun with --login and log in yourself in the browser window (password, CAPTCHA, OTP):');
    console.error('  ./refresh.sh --login');
    await browser.close();
    process.exit(2);
  }
  if (!alreadyIn && !MANUAL_LOGIN) {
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

  // The page opens on "Explore", AiSensy's stock catalogue. The account's own
  // templates are under "All" (User Generated). Click it the way a person
  // would, by its label, so a headed run shows the click happen.
  const listRecords = [];
  let listCall = null;
  const clickedAt = Date.now();
  let clicked = false;
  for (const loc of [
    page.getByRole('tab', { name: 'All', exact: true }),
    page.locator('button', { hasText: /^\s*All\s*$/ }),
    page.getByText('All', { exact: true }),
  ]) {
    if (await loc.count().catch(() => 0)) {
      await loc.first().scrollIntoViewIfNeeded().catch(() => {});
      await loc.first().click({ timeout: 10000 }).then(() => { clicked = true; }).catch(() => {});
      if (clicked) break;
    }
  }
  console.log(clicked ? '\nclicked the "All" tab' : '\ncould not find an "All" tab on this page');
  if (clicked) {
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(8000);

    // The call that filled the table: the response after the click with the
    // most template-looking records in it.
    let best = null;
    for (const entry of payloads) {
      if (entry.at < clickedAt || NEVER_TEMPLATES.test(entry.url)) continue;
      const found = [];
      harvest(entry.payload, found, 0, mightBeTemplate);
      if (found.length && (!best || found.length > best.n)) best = { ...entry, n: found.length };
    }
    if (best) {
      listCall = best;
      console.log(`the table loads from: ${best.method} ${best.url}`);
      if (best.postData) console.log(`  with body: ${best.postData.slice(0, 300)}`);
      console.log(`  first page held ${best.n} records`);
    } else {
      console.log('clicked "All" but saw no call carrying templates');
    }
  }

  // Page through that same call from inside the signed-in page, the way the
  // dashboard itself does, instead of clicking "next" thousands of times.
  if (listCall) {
    const PAGE_KEYS = ['page', 'pageNo', 'pageNumber', 'page_no', 'currentPage', 'pageIndex'];
    const SKIP_KEYS = ['skip', 'offset', 'start', 'from'];
    const LIMIT_KEYS = ['rowsPerPage', 'limit', 'pageSize', 'perPage', 'size', 'per_page', 'page_size'];

    const u = new URL(listCall.url);
    let body = null;
    try { body = listCall.postData ? JSON.parse(listCall.postData) : null; } catch { body = null; }
    const where = (keys) => {
      for (const k of keys) {
        if (u.searchParams.has(k)) return { in: 'query', key: k, value: Number(u.searchParams.get(k)) };
        if (body && body[k] !== undefined) return { in: 'body', key: k, value: Number(body[k]) };
      }
      return null;
    };
    const pageKey = where(PAGE_KEYS);
    const skipKey = where(SKIP_KEYS);
    const limitKey = where(LIMIT_KEYS);
    console.log(`paging by: ${pageKey ? `${pageKey.key} (${pageKey.in})` : skipKey ? `${skipKey.key} (${skipKey.in})` : 'nothing found'}` +
      `${limitKey ? `, size ${limitKey.key}=${PAGE_SIZE}` : ''}`);

    // Headers the browser will not let a page set, or that it sets itself.
    const headers = {};
    for (const [k, v] of Object.entries(listCall.headers || {})) {
      if (/^(cookie|host|origin|referer|content-length|user-agent|connection|accept-encoding)$/i.test(k)) continue;
      if (/^(sec-|:)/i.test(k)) continue;
      headers[k] = v;
    }

    const setParam = (spec, value) => {
      if (!spec) return;
      if (spec.in === 'query') u.searchParams.set(spec.key, String(value));
      else body[spec.key] = value;
    };

    const seenIds = new Set();
    const keyOf = (t) => t._id || t.id || `${t.name}|${t.templateLanguage || t.language || ''}`;
    let skip = skipKey ? skipKey.value || 0 : 0;
    const firstPage = pageKey ? (Number.isFinite(pageKey.value) ? pageKey.value : 1) : 0;

    if (!pageKey && !skipKey) {
      // No paging parameter: the first response is all there is.
      harvest(listCall.payload, listRecords, 0, mightBeTemplate);
    } else {
      for (let i = 0; i < MAX_PAGES; i += 1) {
        if (limitKey) setParam(limitKey, PAGE_SIZE);
        if (pageKey) setParam(pageKey, firstPage + i);
        if (skipKey) setParam(skipKey, skip);
        if (i > 0) await page.waitForTimeout(DELAY);
        let res;
        for (let attempt = 0; attempt < 6; attempt += 1) {
          res = await page.evaluate(async ({ method, url, data, hdrs }) => {
          try {
            const r = await fetch(url, {
              method,
              headers: hdrs,
              body: method === 'GET' || method === 'HEAD' ? undefined : data,
              credentials: 'include',
            });
            const text = await r.text();
            const retryAfter = Number(r.headers.get('retry-after')) || 0;
            try { return { status: r.status, retryAfter, json: JSON.parse(text) }; } catch { return { status: r.status, retryAfter, json: null }; }
          } catch (e) {
            return { status: 0, json: null, error: String(e) };
          }
          }, { method: listCall.method, url: u.toString(), data: body ? JSON.stringify(body) : null, hdrs: headers });
          if (res.status !== 429) break;
          // Rate limited: wait (Retry-After if given, else 15s, 30s, 60s...) and retry this page.
          const wait = res.retryAfter ? res.retryAfter * 1000 : 15000 * 2 ** attempt;
          console.log(`  page ${i + 1}: rate limited, waiting ${Math.round(wait / 1000)}s then retrying`);
          await page.waitForTimeout(wait);
        }

        if (res.status !== 200 || !res.json) {
          console.log(`  page ${i + 1}: HTTP ${res.status}${res.error ? ` ${res.error}` : ''}, stopping`);
          break;
        }
        const batch = [];
        harvest(res.json, batch, 0, mightBeTemplate);
        let fresh = 0;
        for (const t of batch) {
          const k = keyOf(t);
          if (!seenIds.has(k)) { seenIds.add(k); listRecords.push(t); fresh += 1; }
        }
        if (i % 10 === 0 || !fresh) console.log(`  page ${i + 1}: ${batch.length} rows, ${fresh} new, ${listRecords.length} total`);
        if (!batch.length || !fresh) break;
        skip += batch.length; // advance by what came back, in case the server capped the size
      }
    }
    console.log(`collected ${listRecords.length} templates from the "All" list`);
  }

  // Nothing matched the strict shape: try the loose one, first over the
  // template endpoints only, and only then over everything that is plainly
  // not a template endpoint.
  if (!collected.length && !listRecords.length) {
    console.log('\nno exact matches; retrying with a looser shape');
    for (const pass of [
      { label: 'template endpoints', keep: (u) => TEMPLATE_URL.test(u) },
      { label: 'other endpoints', keep: (u) => !TEMPLATE_URL.test(u) && !NEVER_TEMPLATES.test(u) },
    ]) {
      for (const { url, payload } of payloads) {
        if (!pass.keep(url)) continue;
        const before = collected.length;
        harvest(payload, collected, 0, mightBeTemplate);
        if (collected.length > before) {
          console.log(`  [${pass.label}] ${url} (+${collected.length - before})`);
        }
      }
      if (collected.length) break;
    }
  }

  // Still nothing: show what the page did load, so the shape can be read off.
  if (!collected.length && !listRecords.length) {
    console.log(`\n--- ${payloads.length} JSON responses seen; here is what they held ---`);
    for (const { url, payload } of payloads) {
      const lines = describe(payload);
      if (!lines.length) continue;
      console.log(`\n${url.replace(/\?.*$/, '')}`);
      lines.slice(0, 6).forEach((l) => console.log(`   ${l}`));
    }
    if (DEBUG) {
      fs.writeFileSync('debug-responses.json', JSON.stringify(payloads, null, 2));
      console.log('\nfull responses written to debug-responses.json (may contain account data)');
    } else {
      console.log('\nrerun with --debug to dump the full responses to debug-responses.json');
    }
  }

  // The account's own list, when found, replaces the Explore catalogue.
  const source = listRecords.length ? listRecords : collected;


  // De-duplicate on id, else name + language.
  const unique = [];
  const seen = new Set();
  for (const t of source) {
    const key = t._id || t.id || `${t.name || t.templateName || t.elementName || t.template_name}|${t.templateLanguage || t.language || t.languageCode || t.language_code || ''}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(t);
    }
  }

  // Inventory of everything the page loaded. The account's own templates do
  // not always come from a URL with "template" in it, so list the lot: path,
  // how big its arrays are, and what the first item's fields are called.
  const showInventory = DEBUG || !source.length;
  if (showInventory) console.log(`\nall ${payloads.length} JSON responses seen:`);
  const inventory = new Map();
  for (const { url, payload } of payloads) {
    const path = url.replace(/\?.*$/, '');
    const lines = describe(payload).filter((l) => /\[\d+\]/.test(l));
    if (!lines.length) continue;
    const prev = inventory.get(path);
    if (!prev || lines[0].length > prev.length) inventory.set(path, lines[0]);
  }
  if (showInventory) {
    for (const [path, line] of inventory) {
      console.log(`  ${path}`);
      console.log(`      ${line}`);
    }
  }

  // Always show which template endpoints answered, query string included:
  // that is how we tell the account's own templates from AiSensy's catalogue.
  const tplCalls = payloads.filter(({ url }) => TEMPLATE_URL.test(url));
  if (tplCalls.length && showInventory) {
    console.log('\ntemplate endpoints called:');
    const counts = new Map();
    for (const { url, payload } of tplCalls) {
      const found = [];
      harvest(payload, found, 0, mightBeTemplate);
      counts.set(url, (counts.get(url) || 0) + found.length);
    }
    for (const [url, n] of counts) console.log(`  ${n.toString().padStart(4)}  ${url}`);
  }

  fs.writeFileSync(OUT, JSON.stringify({ data: unique }, null, 2));
  console.log(`\ncaptured ${unique.length} templates -> ${OUT}`);
  if (unique.length) {
    console.log(`fields on the first record: ${Object.keys(unique[0]).join(', ')}`);
  }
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
