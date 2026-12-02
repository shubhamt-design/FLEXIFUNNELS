/**
 * Webinar Performance Dashboard: 10-Minute Business Build (FA webinars).
 *
 * Backend for the Apps Script web app. It reads the sheets the team already
 * fills in, so nobody types anything new:
 *
 *   1. Team sheet, tab "10 Mins Webinar Showup Daily"
 *      Official registrants, attendees, ads leads, ads attendees, live leads.
 *   2. FA Webinar Tracker, tab "Webinars"
 *      Registration sources, reminders, stayed-till-offer, minutes watched.
 *      Its "Benchmarks" tab supplies the floors and targets.
 *   3. Webinar History Sheet, tab "Summary"
 *      Which recording ran (Variant 3 / 4 / Faceless 2) and a cross-check of
 *      attendees and live leads.
 *
 * Only aggregate numbers are read. No lead names, emails or phone numbers
 * reach the browser.
 *
 * Setup: paste this file into Code.gs and the dashboard into Index.html, then
 * Deploy > New deployment > Web app (Execute as: Me). The account that deploys
 * must be able to open all three sheets. Run testRead() once from the editor
 * to check access before deploying.
 */

const CONFIG = {
  TEAM: {
    id: '1svlKM_pKnBr3K_k4eEYWlvjHbnpWtwWRx473_6DaU60',
    tab: '10 Mins Webinar Showup Daily',
  },
  TRACKER: {
    id: '1fBhofH_LPpJJWtYWk_Ll-CbEkGC3te9kMC-INToaPjA',
    tab: 'Webinars',
    benchmarksTab: 'Benchmarks',
  },
  HISTORY: {
    id: '1mm1gDGITxgqOHHKr_sz_kGRA0_skORh6StMTG_wNrno',
    tab: 'Summary',
  },
  // How long a refresh can reuse the last read (seconds). The Refresh button skips this.
  CACHE_SECONDS: 300,
  TIME_ZONE: 'Asia/Kolkata',
  // Attendees per webinar the incentive asks for. Leave null and type it in the
  // dashboard's planner until the incentive rules are confirmed.
  ATTENDEE_TARGET: null,
  // Used only when the tracker's Benchmarks tab cannot be read. Percent units.
  DEFAULT_TARGETS: {
    showUpAll: { floor: 40, good: 45 },
    adsShowUp: {
      morning: { floor: 38, good: 43 },
      weekday: { floor: 38, good: 43 },
      encore: { floor: 40, good: 46 },
    },
    liveLead: { floor: 8, base: 10, good: 12 },
    onTime: { floor: 85, good: 90 },
    read: { floor: 50, good: 75 },
    gotIn: { floor: 85, good: 90 },
    saleValue: 36999,
    closeRate: 24.11,
  },
};

// Sessions whose label or recording says this are one-off events, not FA webinars.
const EVENT_RE = /faceless|affiliate/i;

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Webinar Performance Dashboard')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/**
 * Called from the page with google.script.run. Returns a JSON string.
 * @param {boolean} forceRefresh true skips the cache (Refresh button).
 */
function getDashboardData(forceRefresh) {
  const cache = CacheService.getScriptCache();
  if (!forceRefresh) {
    const hit = getChunked_(cache, 'dashboard_v1');
    if (hit) return hit;
  }
  const json = JSON.stringify(buildDashboardData_());
  try {
    putChunked_(cache, 'dashboard_v1', json, CONFIG.CACHE_SECONDS);
  } catch (err) {
    // A cache failure only costs speed.
  }
  return json;
}

/** Run from the editor to check that the deploying account can read every sheet. */
function testRead() {
  const data = buildDashboardData_();
  data.sources.forEach(function (s) {
    Logger.log((s.ok ? 'OK   ' : 'FAIL ') + s.name + ' (' + s.tab + '): ' + (s.ok ? s.rows + ' rows' : s.error));
  });
  Logger.log('Targets from: ' + data.targets.source);
  Logger.log('Webinars: ' + data.sessions.length + ' · data checks: ' + data.issues.length);
  data.issues.slice(0, 10).forEach(function (i) { Logger.log(i.severity + ': ' + i.where + ': ' + i.text); });
}

function buildDashboardData_() {
  const ctx = { issues: [], sources: [] };
  const team = readSource_(ctx, 'Team sheet', CONFIG.TEAM.id, CONFIG.TEAM.tab, readTeamRows_);
  const tracker = readSource_(ctx, 'FA Webinar Tracker', CONFIG.TRACKER.id, CONFIG.TRACKER.tab, readTrackerRows_);
  const bench = readSource_(ctx, 'Targets (tracker Benchmarks tab)', CONFIG.TRACKER.id, CONFIG.TRACKER.benchmarksTab, readBenchmarks_);
  const history = readSource_(ctx, 'Webinar History Sheet', CONFIG.HISTORY.id, CONFIG.HISTORY.tab, readHistoryRows_);

  const sessions = joinSessions_(team || [], tracker, history, ctx);
  return {
    mode: 'Live',
    generatedAt: Utilities.formatDate(new Date(), CONFIG.TIME_ZONE, 'd MMM yyyy, h:mm a'),
    sources: ctx.sources,
    targets: mergeTargets_(bench),
    attendeeTarget: CONFIG.ATTENDEE_TARGET,
    sessions: sessions,
    issues: ctx.issues,
  };
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

function readSource_(ctx, name, id, tab, reader) {
  const source = {
    name: name,
    tab: tab,
    url: 'https://docs.google.com/spreadsheets/d/' + id + '/edit',
    ok: false,
    rows: 0,
    error: null,
  };
  ctx.sources.push(source);
  try {
    const sheet = SpreadsheetApp.openById(id).getSheetByName(tab);
    if (!sheet) throw new Error('No tab named "' + tab + '"');
    const values = sheet.getDataRange().getDisplayValues();
    const result = reader(values, ctx);
    source.ok = true;
    source.rows = Array.isArray(result) ? result.length : Object.keys(result).length;
    return result;
  } catch (err) {
    source.error = String(err && err.message ? err.message : err);
    return null;
  }
}

function readTeamRows_(values, ctx) {
  const headerAt = findHeaderRow_(values, ['webinar date', 'leads assigned']);
  if (headerAt < 0) throw new Error('Header row not found (looking for "Webinar Date" and "Leads Assigned")');
  const col = mapColumns_(values[headerAt], {
    day: [/^webinar day$/],
    handler: [/handler/],
    date: [/^webinar date$/],
    registrants: [/^total registrants/, /^zoom total registrants \(before/],
    adsLeads: [/ads leads/],
    adsAttendees: [/ads attendees/],
    peak: [/peak/],
    liveLeads: [/^leads assigned$/],
    attendees: [/^total attendees$/],
    tillPitch: [/till pitch/],
    community: [/^community members$/],
    reminderCalls: [/^total reminder calls/],
    guidedCalls: [/^guided calls \(reminder team\)/],
  }, ['date', 'registrants', 'attendees', 'liveLeads']);

  const rows = [];
  const dateStyles = {};
  let textDates = 0;
  let prev = null;
  for (let r = headerAt + 1; r < values.length; r++) {
    const v = values[r];
    const label = cell_(v, col.day);
    const dateRaw = cell_(v, col.date);
    const registrants = parseNum_(cell_(v, col.registrants));
    if (!label && !dateRaw && registrants === null) continue;

    const where = 'Team sheet, row ' + (r + 1) + (dateRaw ? ' (' + dateRaw + ')' : '');
    const date = parseDate_(dateRaw);
    if (!date) {
      addIssue_(ctx, 'error', null, where, 'The date "' + dateRaw + '" could not be read, so this row is left out. Use YYYY-MM-DD.');
      continue;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateRaw)) {
      textDates++;
      dateStyles[dateRaw.replace(/\d/g, '9').replace(/[A-Za-z]+/g, 'Month')] = dateRaw;
    }
    const dow = dowOf_(date);
    const rec = {
      row: r + 1,
      where: where,
      label: label,
      handler: cell_(v, col.handler),
      date: date,
      dow: dow,
      ampm: ampmFromLabel_(label, dow),
      registrants: registrants,
      adsLeads: parseNum_(cell_(v, col.adsLeads)),
      adsAttendees: parseNum_(cell_(v, col.adsAttendees)),
      peak: parseNum_(cell_(v, col.peak)),
      liveLeads: parseNum_(cell_(v, col.liveLeads)),
      attendees: parseNum_(cell_(v, col.attendees)),
      tillPitch: parseNum_(cell_(v, col.tillPitch)),
      community: parseNum_(cell_(v, col.community)),
      reminderCalls: parseNum_(cell_(v, col.reminderCalls)),
      guidedCalls: parseNum_(cell_(v, col.guidedCalls)),
    };
    checkTeamRow_(ctx, rec, prev);
    rows.push(rec);
    prev = rec;
  }

  if (textDates) {
    const examples = Object.keys(dateStyles).map(function (k) { return '"' + dateStyles[k] + '"'; });
    addIssue_(ctx, 'info', null, 'Team sheet, "Webinar Date" column',
      textDates + ' rows show the date in ' + examples.length + ' different styles (' +
      examples.slice(0, 4).join(', ') + '). This dashboard reads them, but other tools may not. Use YYYY-MM-DD.');
  }
  return rows;
}

function checkTeamRow_(ctx, t, prev) {
  const named = labelWeekday_(t.label);
  if (named && named !== t.dow) {
    addIssue_(ctx, 'warning', t.date, t.where,
      'The row says "' + t.label + '" but ' + prettyDate_(t.date) + ' is a ' + longDow_(t.dow) + '.');
  }
  if (t.attendees !== null && t.tillPitch !== null && t.tillPitch > t.attendees) {
    addIssue_(ctx, 'error', t.date, t.where,
      'Attendees till pitch (' + t.tillPitch + ') is more than total attendees (' + t.attendees + ').');
  }
  if (t.adsLeads !== null && t.adsAttendees !== null && t.adsAttendees > t.adsLeads) {
    addIssue_(ctx, 'error', t.date, t.where,
      'Ads attendees (' + t.adsAttendees + ') is more than ads leads (' + t.adsLeads + ').');
  }
  if (t.registrants !== null && t.community !== null && t.community > t.registrants) {
    addIssue_(ctx, 'error', t.date, t.where,
      'Community members (' + t.community + ') is more than registrants (' + t.registrants + '), so community joining shows over 100%.');
  }
  if (prev && t.tillPitch !== null && t.community !== null &&
      t.tillPitch === prev.tillPitch && t.community === prev.community) {
    addIssue_(ctx, 'warning', t.date, t.where,
      'Attendees till pitch (' + t.tillPitch + ') and community members (' + t.community +
      ') are the same as the row above. They look copied.');
  }
  if (!t.handler) {
    addIssue_(ctx, 'info', t.date, t.where, 'No handler name entered.');
  }
  if (t.attendees === null || t.liveLeads === null) {
    addIssue_(ctx, 'info', t.date, t.where, 'Total attendees or leads assigned is empty, so this webinar is left out of the rates.');
  }
}

function readTrackerRows_(values) {
  const headerAt = findHeaderRow_(values, ['date', 'slot']);
  if (headerAt < 0) throw new Error('Header row not found (looking for "Date" and "Slot")');
  const col = mapColumns_(values[headerAt], {
    date: [/^date$/],
    slot: [/^slot$/],
    sessionType: [/^session type$/],
    handler: [/^handler$/],
    registrants: [/^total registrants$/],
    held: [/^held$/],
    adsReg: [/^ads registrants$/],
    orgReg: [/^organic registrants$/],
    teamReg: [/^reg-team registrants$/],
    lt24: [/^registered < ?24 ?h before$/],
    attended: [/^attended/],
    matched: [/^registrants found in zoom/],
    orgSu: [/^organic show-up/],
    teamSu: [/^reg-team show-up/],
    stayedN: [/^stayed to pitch/],
    stayedPct: [/^stayed till the offer/],
    avgMin: [/^avg minutes watched$/],
    liveLeads: [/^live leads$/],
    onTime: [/^messages on time/],
    notSent: [/^messages not sent$/],
    inList: [/^people in a reminder list$/],
    delivered: [/^delivered %$/],
    read: [/^read the reminder before start$/],
    clicked: [/^clicked the join link$/],
    gotIn: [/^clicked & got in/],
    sessionKey: [/^session key$/],
  }, ['date', 'slot']);

  const rows = [];
  for (let r = headerAt + 1; r < values.length; r++) {
    const v = values[r];
    const slot = cell_(v, col.slot);
    const key = cell_(v, col.sessionKey);
    let date = null;
    let time = null;
    const m = key.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):(\d{2})/);
    if (m) {
      date = m[1];
      time = { h: Number(m[2]), m: Number(m[3]) };
    } else {
      date = parseDate_(cell_(v, col.date));
    }
    if (!date || !slot) continue;
    const dow = dowOf_(date);
    let ampm = time ? (time.h < 15 ? 'AM' : 'PM') : null;
    if (!ampm) ampm = /am\b/i.test(slot) ? 'AM' : /encore|pm\b/i.test(slot) ? 'PM' : (dow === 'Sun' || dow === 'Sat' ? 'AM' : 'PM');
    const handler = cell_(v, col.handler);
    rows.push({
      date: date,
      ampm: ampm,
      timeLabel: time ? clockLabel_(time.h, time.m) : null,
      slot: slot,
      sessionType: cell_(v, col.sessionType) || null,
      handler: /^not recorded$/i.test(handler) ? '' : handler,
      held: cell_(v, col.held).toLowerCase(),
      registrants: parseNum_(cell_(v, col.registrants)),
      adsReg: parseNum_(cell_(v, col.adsReg)),
      orgReg: parseNum_(cell_(v, col.orgReg)),
      teamReg: parseNum_(cell_(v, col.teamReg)),
      lt24: parseNum_(cell_(v, col.lt24)),
      attended: parseNum_(cell_(v, col.attended)),
      matched: parseNum_(cell_(v, col.matched)),
      orgSu: parseNum_(cell_(v, col.orgSu)),
      teamSu: parseNum_(cell_(v, col.teamSu)),
      stayedN: parseNum_(cell_(v, col.stayedN)),
      stayedPct: parseNum_(cell_(v, col.stayedPct)),
      avgMin: parseNum_(cell_(v, col.avgMin)),
      liveLeads: parseNum_(cell_(v, col.liveLeads)),
      onTime: parseNum_(cell_(v, col.onTime)),
      notSent: parseNum_(cell_(v, col.notSent)),
      inList: parseNum_(cell_(v, col.inList)),
      delivered: parseNum_(cell_(v, col.delivered)),
      read: parseNum_(cell_(v, col.read)),
      clicked: parseNum_(cell_(v, col.clicked)),
      gotIn: parseNum_(cell_(v, col.gotIn)),
    });
  }
  return rows;
}

function readBenchmarks_(values) {
  const out = {};
  values.forEach(function (v) {
    const label = String(v[0] || '').trim().toLowerCase();
    if (!label) return;
    const a = parseNum_(v[1]);
    const b = parseNum_(v[2]);
    const c = parseNum_(v[3]);
    if (/^sunday 11 am/.test(label)) out.adsMorning = { floor: a, good: b };
    else if (/^weekday 7[:.]30/.test(label)) out.adsWeekday = { floor: a, good: b };
    else if (/^sunday 7[:.]30 pm encore/.test(label)) out.adsEncore = { floor: a, good: b };
    else if (/^live leads \(%/.test(label)) out.liveLead = { floor: a, base: b, good: c };
    else if (/^sends on time/.test(label)) out.onTime = { floor: a, good: b };
    else if (/^read before/.test(label)) out.read = { floor: a, good: b };
    else if (/^clicked and got in/.test(label)) out.gotIn = { floor: a, good: b };
    else if (/^value of one full sale/.test(label)) out.saleValue = a;
    else if (/^live lead\W+sale ratio/.test(label)) out.closeRate = a;
    else if (/^joined % \(all registrants\)/.test(label)) out.showUpAll = { floor: a, good: b };
  });
  return out;
}

function readHistoryRows_(values) {
  const headerAt = findHeaderRow_(values, ['webinar', 'live leads']);
  if (headerAt < 0) throw new Error('Header row not found (looking for "Webinar" and "Live leads")');
  const col = mapColumns_(values[headerAt], {
    id: [/^webinar id$/],
    date: [/^date$/],
    webinar: [/^webinar$/],
    attendees: [/^attendees$/],
    liveLeads: [/^live leads$/],
    chatted: [/^people who chatted$/],
    questions: [/^questions asked$/],
  }, ['webinar', 'liveLeads']);

  const rows = [];
  for (let r = headerAt + 1; r < values.length; r++) {
    const v = values[r];
    const name = cell_(v, col.webinar);
    if (!name) continue;
    const idDate = cell_(v, col.id).match(/^(\d{4}-\d{2}-\d{2})/);
    const date = idDate ? idDate[1] : parseDate_(cell_(v, col.date));
    if (!date) continue;
    rows.push({
      date: date,
      ampm: /\bam\b/i.test(name) ? 'AM' : 'PM',
      name: name,
      variant: name.split(/\s+[–—-]\s+/)[0].trim(),
      attendees: parseNum_(cell_(v, col.attendees)),
      liveLeads: parseNum_(cell_(v, col.liveLeads)),
      chatted: parseNum_(cell_(v, col.chatted)),
      questions: parseNum_(cell_(v, col.questions)),
    });
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* Joining the three sources into one row per webinar                  */
/* ------------------------------------------------------------------ */

function joinSessions_(team, tracker, history, ctx) {
  const sessions = [];
  const byKey = {};

  team.forEach(function (t) {
    const isEvent = EVENT_RE.test(t.label);
    let key = t.date + '|' + t.ampm;
    if (byKey[key] && !isEvent) {
      addIssue_(ctx, 'warning', t.date, t.where,
        'There is already a row for ' + prettyDate_(t.date) + ' (' + (t.ampm === 'AM' ? 'morning' : 'evening') +
        '). If these are two different sessions, add the time to the day label, e.g. "Saturday 11 AM".');
    }
    if (isEvent || byKey[key]) key += '|row' + t.row;
    const s = { key: key, date: t.date, ampm: t.ampm, team: t, tracker: null, history: null, isEvent: isEvent };
    if (!byKey[key]) byKey[key] = s;
    sessions.push(s);
  });

  if (tracker) {
    tracker.forEach(function (k) {
      const key = k.date + '|' + k.ampm;
      const s = byKey[key];
      if (s && !s.tracker) {
        s.tracker = k;
        if (k.held === 'no' && s.team && s.team.attendees) {
          addIssue_(ctx, 'warning', k.date, 'FA Webinar Tracker',
            'The tracker marks the ' + k.slot + ' session on ' + shortDate_(k.date) + ' ' + k.date.slice(0, 4) + ' as not held, but the team sheet has ' +
            s.team.attendees + ' attendees for it.');
        }
      } else if (!s && k.held !== 'no') {
        const fresh = { key: key, date: k.date, ampm: k.ampm, team: null, tracker: k, history: null, isEvent: false };
        byKey[key] = fresh;
        sessions.push(fresh);
      }
    });
  }

  if (history) {
    history.forEach(function (h) {
      const s = byKey[h.date + '|' + h.ampm];
      if (!s) {
        addIssue_(ctx, 'info', h.date, 'Webinar History Sheet',
          '"' + h.name + '" on ' + prettyDate_(h.date) + ' has no matching row in the team sheet.');
        return;
      }
      if (s.history) return;
      s.history = h;
      if (EVENT_RE.test(h.variant)) s.isEvent = true;
      const t = s.team;
      if (t && h.liveLeads !== null && t.liveLeads !== null && h.attendees !== null && t.attendees !== null &&
          (h.liveLeads !== t.liveLeads || Math.abs(h.attendees - t.attendees) > Math.max(5, 0.1 * t.attendees))) {
        addIssue_(ctx, 'warning', h.date, 'Team sheet vs Webinar History Sheet',
          prettyDate_(h.date) + ': the team sheet says ' + t.liveLeads + ' live leads from ' + t.attendees +
          ' attendees (' + pct1_(t.liveLeads, t.attendees) + '); the History Sheet says ' + h.liveLeads + ' from ' +
          h.attendees + ' (' + pct1_(h.liveLeads, h.attendees) + '). Agree which one is official.');
      }
    });
  }

  if (tracker) {
    sessions.forEach(function (s) {
      if (s.team && !s.tracker && !s.isEvent) {
        addIssue_(ctx, 'info', s.date, s.team.where,
          'No matching webinar in the FA Webinar Tracker, so it is hidden when Type is "FA webinars". ' +
          'If it is a one-off event, add "faceless" or "affiliate" to the day label; if it is an FA webinar, check the tracker.');
      }
    });
  }

  return sessions.map(function (s) { return flatten_(s, !!tracker); })
    .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.ampm < b.ampm ? -1 : a.ampm > b.ampm ? 1 : 0); });
}

function flatten_(s, trackerRead) {
  const t = s.team || {};
  const k = s.tracker || {};
  const h = s.history || {};
  const dow = dowOf_(s.date);
  const isSunPM = dow === 'Sun' && s.ampm === 'PM';

  const labelTime = (t.label || '').match(/(\d{1,2}(?:[:.]\d{2})?)\s*(am|pm)/i);
  let time = k.timeLabel || (labelTime ? labelTime[1].replace('.', ':') + ' ' + labelTime[2].toUpperCase() : null);
  if (!time && !s.isEvent) time = s.ampm === 'PM' ? '7:30 PM' : (dow === 'Sun' ? '11 AM' : null);

  const slotGroup = s.ampm === 'AM' ? dow + ' morning' : isSunPM ? 'Sun encore' : dow + ' 7:30 PM';
  let nameTail = isSunPM && !s.isEvent ? 'Encore' + (time ? ' ' + time : '') : (time || '');
  if (s.isEvent || !nameTail) nameTail = [nameTail, t.label].filter(Boolean).join(' · ');

  let type;
  if (s.isEvent) type = 'Event';
  else if (s.tracker) type = k.sessionType || 'Evergreen';
  else type = trackerRead ? 'Not in tracker' : 'Webinar';

  return {
    id: s.key,
    date: s.date,
    ampm: s.ampm,
    dow: dow,
    name: dow + ' ' + shortDate_(s.date) + (nameTail ? ' · ' + nameTail : ''),
    slotGroup: slotGroup,
    targetGroup: s.ampm === 'AM' ? 'morning' : isSunPM ? 'encore' : 'weekday',
    type: type,
    handler: t.handler || k.handler || '',
    variant: h.variant || '',
    teamRow: t.row || null,
    held: k.held || null,
    // Official numbers: the team sheet, then the tracker when the team row is missing.
    registrants: firstNum_(t.registrants, k.registrants),
    adsLeads: firstNum_(t.adsLeads, k.adsReg),
    adsAttendees: num_(t.adsAttendees),
    attendees: firstNum_(t.attendees, k.attended),
    liveLeads: firstNum_(t.liveLeads, k.liveLeads),
    peak: num_(t.peak),
    tillPitch: num_(t.tillPitch),
    community: num_(t.community),
    reminderCalls: num_(t.reminderCalls),
    guidedCalls: num_(t.guidedCalls),
    // From the tracker.
    orgReg: num_(k.orgReg),
    teamReg: num_(k.teamReg),
    lt24: num_(k.lt24),
    matched: num_(k.matched),
    orgSu: num_(k.orgSu),
    teamSu: num_(k.teamSu),
    stayedN: num_(k.stayedN),
    stayedPct: num_(k.stayedPct),
    avgMin: num_(k.avgMin),
    onTime: num_(k.onTime),
    notSent: num_(k.notSent),
    inList: num_(k.inList),
    delivered: num_(k.delivered),
    read: num_(k.read),
    clicked: num_(k.clicked),
    gotIn: num_(k.gotIn),
    trackerRegistrants: num_(k.registrants),
    // From the History Sheet.
    histAttendees: num_(h.attendees),
    histLeads: num_(h.liveLeads),
    chatted: num_(h.chatted),
    questions: num_(h.questions),
    inTeam: !!s.team,
    inTracker: !!s.tracker,
    inHistory: !!s.history,
  };
}

function mergeTargets_(bench) {
  const d = CONFIG.DEFAULT_TARGETS;
  const b = bench || {};
  function pair(src, dflt) {
    if (!src) return { floor: dflt.floor, good: dflt.good };
    return { floor: isNum_(src.floor) ? src.floor : dflt.floor, good: isNum_(src.good) ? src.good : dflt.good };
  }
  const ll = b.liveLead || {};
  return {
    source: bench && Object.keys(bench).length ? 'FA Webinar Tracker (Benchmarks tab)' : 'defaults in Code.gs',
    showUpAll: pair(b.showUpAll, d.showUpAll),
    adsShowUp: {
      morning: pair(b.adsMorning, d.adsShowUp.morning),
      weekday: pair(b.adsWeekday, d.adsShowUp.weekday),
      encore: pair(b.adsEncore, d.adsShowUp.encore),
    },
    liveLead: {
      floor: isNum_(ll.floor) ? ll.floor : d.liveLead.floor,
      base: isNum_(ll.base) ? ll.base : d.liveLead.base,
      good: isNum_(ll.good) ? ll.good : d.liveLead.good,
    },
    onTime: pair(b.onTime, d.onTime),
    read: pair(b.read, d.read),
    gotIn: pair(b.gotIn, d.gotIn),
    saleValue: isNum_(b.saleValue) ? b.saleValue : d.saleValue,
    closeRate: isNum_(b.closeRate) ? b.closeRate : d.closeRate,
  };
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function addIssue_(ctx, severity, date, where, text) {
  ctx.issues.push({ severity: severity, date: date, where: where, text: text });
}

function normHeader_(h) {
  return String(h || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function findHeaderRow_(values, needles) {
  for (let r = 0; r < Math.min(values.length, 10); r++) {
    const cells = values[r].map(normHeader_);
    if (needles.every(function (n) { return cells.indexOf(n) >= 0; })) return r;
  }
  return -1;
}

/** Maps each key to the first column whose header matches one of its patterns (in order). */
function mapColumns_(headerRow, spec, required) {
  const headers = headerRow.map(normHeader_);
  const col = {};
  Object.keys(spec).forEach(function (key) {
    col[key] = -1;
    for (let p = 0; p < spec[key].length && col[key] < 0; p++) {
      for (let c = 0; c < headers.length; c++) {
        if (spec[key][p].test(headers[c])) { col[key] = c; break; }
      }
    }
  });
  const missing = (required || []).filter(function (k) { return col[k] < 0; });
  if (missing.length) throw new Error('Columns not found: ' + missing.join(', '));
  return col;
}

function cell_(row, c) {
  return c >= 0 && c < row.length ? String(row[c] === null || row[c] === undefined ? '' : row[c]).trim() : '';
}

function parseNum_(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  let s = String(v).trim();
  if (!s || s.charAt(0) === '#') return null;
  s = s.replace(/[₹,\s]/g, '').replace(/%$/, '');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

const MONTHS_ = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** Reads "2026-12-01", "01/12/2026" (day first), "1 Dec 2026", "01 December, 26", "25 October,26". */
function parseDate_(v) {
  if (v instanceof Date) return isoDate_(v.getFullYear(), v.getMonth() + 1, v.getDate());
  const s = String(v || '').trim().toLowerCase();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return isoDate_(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (m) return isoDate_(fullYear_(m[3]), +m[2], +m[1]);
  m = s.match(/(\d{1,2})(?:st|nd|rd|th)?[\s\-]*([a-z]{3,9})\.?[\s,\-]*(\d{2,4})\b/);
  if (m && MONTHS_[m[2].slice(0, 3)]) return isoDate_(fullYear_(m[3]), MONTHS_[m[2].slice(0, 3)], +m[1]);
  m = s.match(/([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{2,4})\b/);
  if (m && MONTHS_[m[1].slice(0, 3)]) return isoDate_(fullYear_(m[3]), MONTHS_[m[1].slice(0, 3)], +m[2]);
  return null;
}

function fullYear_(y) {
  return y.length === 2 ? 2000 + Number(y) : Number(y);
}

function isoDate_(y, mo, d) {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2);
}

const DOWS_ = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LONG_DOWS_ = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dowOf_(iso) {
  const p = iso.split('-');
  return DOWS_[new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay()];
}

function longDow_(dow) {
  return LONG_DOWS_[DOWS_.indexOf(dow)];
}

function labelWeekday_(label) {
  const m = String(label || '').toLowerCase().match(/(sun|mon|tues|tue|wednes|wed|thurs|thu|fri|satur|sat)(day)?\b/);
  if (!m) return null;
  return { sun: 'Sun', mon: 'Mon', tue: 'Tue', tues: 'Tue', wed: 'Wed', wednes: 'Wed', thu: 'Thu', thurs: 'Thu', fri: 'Fri', sat: 'Sat', satur: 'Sat' }[m[1]];
}

function ampmFromLabel_(label, dow) {
  const s = String(label || '').toLowerCase();
  if (/encore|7[:.]30|\bpm\b|evening|night/.test(s)) return 'PM';
  if (/\bam\b|morning|\b1[01]\b/.test(s)) return 'AM';
  return dow === 'Sun' || dow === 'Sat' ? 'AM' : 'PM';
}

function clockLabel_(h, m) {
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return h12 + (m ? ':' + ('0' + m).slice(-2) : '') + (h < 12 ? ' AM' : ' PM');
}

function shortDate_(iso) {
  const p = iso.split('-');
  return Number(p[2]) + ' ' + MONTH_NAMES_[Number(p[1]) - 1];
}

function prettyDate_(iso) {
  return dowOf_(iso) + ' ' + shortDate_(iso) + ' ' + iso.slice(0, 4);
}

function pct1_(a, b) {
  return b ? (Math.round((a / b) * 1000) / 10) + '%' : '–';
}

function isNum_(v) {
  return typeof v === 'number' && isFinite(v);
}

function num_(v) {
  return isNum_(v) ? v : null;
}

function firstNum_(a, b) {
  return isNum_(a) ? a : isNum_(b) ? b : null;
}

/* CacheService holds at most 100 KB per value, so long results are split. */
function putChunked_(cache, key, str, ttl) {
  const size = 30000;
  const parts = {};
  const n = Math.ceil(str.length / size);
  for (let i = 0; i < n; i++) parts[key + '_' + i] = str.substr(i * size, size);
  parts[key + '_n'] = String(n);
  cache.putAll(parts, ttl);
}

function getChunked_(cache, key) {
  const n = Number(cache.get(key + '_n'));
  if (!n) return null;
  const keys = [];
  for (let i = 0; i < n; i++) keys.push(key + '_' + i);
  const got = cache.getAll(keys);
  let out = '';
  for (let i = 0; i < keys.length; i++) {
    if (got[keys[i]] === undefined || got[keys[i]] === null) return null;
    out += got[keys[i]];
  }
  return out;
}
