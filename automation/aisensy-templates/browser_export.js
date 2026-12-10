/*
 * AiSensy template export: paste into Chrome's console on your own
 * logged-in AiSensy templates page. Uses your session to page through your
 * templates the way the dashboard does, then downloads them as a file for
 * run.py. Nothing is sent anywhere else.
 *
 * Steps:
 *   1. Log in to AiSensy in Chrome yourself and open Manage > Template Message.
 *   2. Press F12, open the Console tab. (Chrome may ask you to type
 *      "allow pasting" first.) Paste this whole file and press Enter.
 *   3. When it asks, click the "All" tab on the page.
 *   4. Wait for "Downloaded aisensy-templates-....json".
 */
(async () => {
  const LIST = /get-templates-by-status/;
  const PAGE_SIZE = 100;
  const PAUSE_MS = 1500;
  const log = (m) => console.log('%c[export] ' + m, 'color:#1F3864;font-weight:bold');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // 1. Watch for the dashboard's own request for the template list, so we
  //    reuse exactly what it sends (address, sign-in header, filters).
  let captured = null;
  const realFetch = window.fetch;
  const X = XMLHttpRequest.prototype;
  const realOpen = X.open, realSet = X.setRequestHeader, realSend = X.send;
  window.fetch = function (input, init) {
    try {
      const url = typeof input === 'string' ? input : input.url;
      if (!captured && LIST.test(url)) {
        const h = {};
        new Headers((init && init.headers) || (input && input.headers) || {}).forEach((v, k) => { h[k] = v; });
        captured = { url, method: (init && init.method) || 'POST', headers: h, body: init && init.body };
      }
    } catch (e) { /* keep the page working whatever happens here */ }
    return realFetch.apply(this, arguments);
  };
  X.open = function (method, url) { this.__ais = { method, url: String(url), headers: {} }; return realOpen.apply(this, arguments); };
  X.setRequestHeader = function (k, v) { if (this.__ais) this.__ais.headers[k] = v; return realSet.apply(this, arguments); };
  X.send = function (body) {
    if (!captured && this.__ais && LIST.test(this.__ais.url)) captured = { ...this.__ais, body };
    return realSend.apply(this, arguments);
  };
  const unhook = () => { window.fetch = realFetch; X.open = realOpen; X.setRequestHeader = realSet; X.send = realSend; };

  log('Ready. Now click the "All" tab on this page (click a different tab first if All is already selected).');
  for (let i = 0; i < 240 && !captured; i += 1) await sleep(500);
  unhook();
  if (!captured) { log('Did not see the template list load in 2 minutes. Reload the page and try again.'); return; }

  let body;
  try { body = JSON.parse(captured.body); } catch (e) { log('Unexpected request format; send this to whoever set this up.'); return; }
  const url = new URL(captured.url, location.href).toString();
  const headers = { ...captured.headers };
  log(`Found the list request (${body.statusFilter || 'all'}). Collecting ${PAGE_SIZE} at a time...`);

  // 2. Page through it.
  const keyOf = (t) => t._id || t.id || `${t.name}|${t.templateLanguage || t.language || ''}`;
  const pick = (payload) => {
    // the largest array of named objects in the reply
    let best = [];
    const walk = (n, d) => {
      if (!n || typeof n !== 'object' || d > 5) return;
      if (Array.isArray(n)) {
        if (n.length > best.length && n.filter((o) => o && typeof o === 'object' && o.name).length >= n.length / 2) best = n;
        n.forEach((v) => walk(v, d + 1));
      } else Object.values(n).forEach((v) => walk(v, d + 1));
    };
    walk(payload, 0);
    return best;
  };

  const all = [];
  const seen = new Set();
  let skip = 0;
  for (let page = 1; page <= 500; page += 1) {
    body.skip = skip;
    if ('rowsPerPage' in body) body.rowsPerPage = PAGE_SIZE;
    if ('timeStamp' in body) body.timeStamp = new Date().toISOString();
    let res, data;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      res = await realFetch(url, { method: captured.method || 'POST', headers, body: JSON.stringify(body), credentials: 'include' });
      if (res.status !== 429) break;
      const wait = (Number(res.headers.get('retry-after')) || 15 * 2 ** attempt) * 1000;
      log(`AiSensy asked to slow down; waiting ${wait / 1000}s...`);
      await sleep(wait);
    }
    if (!res.ok) { log(`Stopped at page ${page}: HTTP ${res.status}. Saving what was collected.`); break; }
    try { data = await res.json(); } catch (e) { log(`Stopped at page ${page}: reply was not JSON.`); break; }
    const batch = pick(data);
    let fresh = 0;
    for (const t of batch) { const k = keyOf(t); if (!seen.has(k)) { seen.add(k); all.push(t); fresh += 1; } }
    if (page === 1 || page % 10 === 0 || !fresh) log(`page ${page}: ${batch.length} rows, ${all.length} total`);
    if (!batch.length || !fresh) break;
    skip += batch.length;
    await sleep(PAUSE_MS);
  }

  // 3. Save.
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '').replace(/^(\d{8})/, '$1-');
  const name = `aisensy-templates-${stamp}.json`;
  const blob = new Blob([JSON.stringify({ data: all, exportedAt: new Date().toISOString() })], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  log(`Downloaded ${name} with ${all.length} templates. Now run ./refresh.sh --from-downloads`);
})();
