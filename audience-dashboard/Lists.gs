/**
 * Audience Dashboard — part 2 of the server code (lists, buyers, helpers).
 * Lives next to Code.gs and Logic.gs; all three share one global scope.
 */

/* ------------------------------------------------------------------ */
/* Build a broadcast list:                                             */
/*   merge selected audiences − overlaps − subtracted audiences − buyers */
/* ------------------------------------------------------------------ */

function buildList(bases, subtract, phoneOnly) {
  guard_();
  return buildList_(bases, subtract, phoneOnly);
}

/**
 * A picker entry is either a saved audience name, or a sheet tab written as
 * "src:<sheet key>::<tab name>" (see getSheetCatalog). Returns cleaned rows.
 */
function readSelection_(id) {
  var m = String(id).match(/^src:([^:]+)::(.+)$/);
  if (!m) return readAudience_(id);
  return cleanAndDedupe(readSheetTabs_(m[1], [m[2]]), CONFIG.COUNTRY_CODE).rows
    .map(function (r) { return [r[0], r[1], r[2]]; });
}

function selectionLabel_(id) {
  var m = String(id).match(/^src:([^:]+)::(.+)$/);
  return m ? m[2] : String(id);
}

function buildList_(bases, subtract, phoneOnly) {
  bases = [].concat(bases || []).filter(String);
  if (!bases.length) throw new Error('Choose at least one audience to send to.');
  subtract = (subtract || []).filter(function (n) { return bases.indexOf(n) < 0; });

  // 1. Merge: every row from every chosen audience.
  var steps = [], merged = [];
  bases.forEach(function (n) {
    var rows = readSelection_(n);
    steps.push({ label: selectionLabel_(n), count: rows.length, add: true });
    merged = merged.concat(rows);
  });
  // 2. Same person in two merged audiences (email OR phone) -> keep once.
  var rows = merged;
  if (bases.length > 1) {
    rows = cleanAndDedupe(merged, CONFIG.COUNTRY_CODE).rows;
    steps.push({ label: 'In more than one of these audiences', count: -(merged.length - rows.length) });
  }
  // 3. Subtract the chosen old audiences.
  if (subtract.length) {
    var exclude = new Set();
    subtract.forEach(function (n) { keySetOf(readSelection_(n), exclude); });
    var afterSub = removeMatching(rows, exclude);
    steps.push({ label: 'Already in subtracted audiences', count: -afterSub.removed });
    rows = afterSub.rows;
  }
  // 4. Buyers / opt-outs (read live), one line per sheet.
  readExclusions_().lists.forEach(function (l) {
    var res = removeMatching(rows, l.keys);
    steps.push({ label: l.label, count: -res.removed });
    rows = res.rows;
  });
  // 5. Internal / test entries (only shown when there are some).
  var domains = CONFIG.IGNORE_EMAIL_DOMAINS || [], before = rows.length;
  rows = rows.filter(function (r) {
    return !domains.some(function (d) { return r[1] && r[1].slice(-d.length - 1) === '@' + d; });
  });
  if (before > rows.length) steps.push({ label: 'Internal / test emails', count: -(before - rows.length) });
  // 6. WhatsApp needs a phone.
  if (phoneOnly) {
    var withPhone = rows.filter(function (r) { return r[2]; });
    steps.push({ label: 'No phone number', count: -(rows.length - withPhone.length) });
    rows = withPhone;
  }
  return { bases: bases, subtract: subtract, phoneOnly: !!phoneOnly, steps: steps,
    mergedTotal: merged.length, final: rows.length, rows: rows };
}

/** Save a built list as a new audience so it can be subtracted later. */
function saveListAsAudience(newName, bases, subtract, phoneOnly) {
  var user = guard_();
  var lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    newName = checkNewName_(newName);
    var built = buildList_(bases, subtract, phoneOnly);
    writeAudienceTab_(newName, built.rows);
    var source = 'Built from ' + built.bases.map(selectionLabel_).join(' + ') +
      (built.subtract.length ? ' minus ' + built.subtract.map(selectionLabel_).join(', ') : '');
    db_().getSheetByName(META_TAB).appendRow([newName, built.rows.length, countPhones_(built.rows),
      built.mergedTotal, 0, 0, 0, source, new Date(), user]);
    log_(user, 'Saved list as audience', newName + ' (' + built.rows.length + ') — ' + source);
    return { name: newName, saved: built.rows.length };
  } finally {
    lock.releaseLock();
  }
}

function getAudienceRows(name) {
  guard_();
  return readAudience_(name);
}

function deleteAudience(name) {
  var user = guard_();
  var lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    if (!deleteAudience_(name)) throw new Error('Audience not found: ' + name);
    log_(user, 'Deleted audience', name);
    return true;
  } finally {
    lock.releaseLock();
  }
}

/** Remove an audience (meta row + tab). Returns false if it does not exist. Caller holds the lock. */
function deleteAudience_(name) {
  var ss = db_();
  var rowIdx = findMetaRow_(name);
  if (rowIdx < 0) return false;
  ss.getSheetByName(META_TAB).deleteRow(rowIdx);
  var tab = audienceSheet_(name);
  if (tab) {
    var cells = tab.getMaxRows() * tab.getMaxColumns(), parent = tab.getParent();
    parent.deleteSheet(tab);
    addStoreCells_(parent.getId(), -cells);
  }
  return true;
}

/**
 * Save cleaned [name, email, phone, ...] rows as a new audience. If the name is
 * taken, " (2)", " (3)" … is added. Returns the name used. Caller holds the lock.
 */
function saveRowsAsAudience_(name, rows, source, user) {
  var base = String(name || '').replace(/[\[\]\*\?\/\\:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Batch';
  var finalName = null;
  for (var i = 1; i < 50 && !finalName; i++) {
    try { finalName = checkNewName_(i === 1 ? base : base + ' (' + i + ')'); } catch (e) { if (!/already exists/.test(e.message)) throw e; }
  }
  if (!finalName) throw new Error('Could not find a free audience name for "' + base + '".');
  var data = rows.map(function (r) { return [r[0], r[1], r[2]]; });
  writeAudienceTab_(finalName, data);
  db_().getSheetByName(META_TAB).appendRow([finalName, data.length, countPhones_(data), data.length, 0, 0, 0,
    source || '', new Date(), user]);
  return finalName;
}

/* ------------------------------------------------------------------ */
/* Buyers                                                              */
/* ------------------------------------------------------------------ */

function syncBuyersNow() {
  guard_();
  return syncBuyers();
}

/** Hourly trigger: remove every buyer from every saved audience. */
function syncBuyers() {
  var lock = LockService.getScriptLock();
  lock.waitLock(120000);
  try {
    var excl = readExclusions_();
    var buyers = excl.all;
    var ss = db_();
    var meta = ss.getSheetByName(META_TAB);
    var metaRows = readMeta_();
    var total = 0, details = [];
    metaRows.forEach(function (r, i) {
      var name = r[M.NAME];
      var rows = readAudience_(name);
      var res = removeMatching(rows, buyers);
      if (!res.removed) return;
      writeAudienceTab_(name, res.rows, true);
      var metaRow = i + 2;
      meta.getRange(metaRow, M.CONTACTS + 1, 1, 2).setValues([[res.rows.length, countPhones_(res.rows)]]);
      meta.getRange(metaRow, M.BUYERS + 1).setValue((+r[M.BUYERS] || 0) + res.removed);
      total += res.removed;
      details.push(name + ' −' + res.removed);
    });
    var props = PropertiesService.getScriptProperties();
    props.setProperty('LAST_SYNC', new Date().toISOString());
    props.setProperty('BUYER_COUNT', String(excl.total));
    props.setProperty('EXCLUDE_SOURCES', JSON.stringify(excl.lists.map(function (l) {
      return { label: l.label, count: l.count, url: l.url };
    })));
    if (total) log_('auto-sync', 'Removed buyers / opt-outs', total + ' removed: ' + details.join(', '));
    return { removed: total, buyers: excl.total, details: details };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Read every do-not-contact sheet in CONFIG.EXCLUDE_SHEETS.
 * Returns { all: Set of every key, total, lists: [{ label, keys, count, url }] }.
 * A sheet that can't be opened throws, so nothing is ever sent to people
 * who should have been removed.
 */
function readExclusions_() {
  var all = new Set(), total = 0;
  var lists = CONFIG.EXCLUDE_SHEETS.map(function (src) {
    var ss;
    try {
      ss = SpreadsheetApp.openById(src.id);
    } catch (e) {
      throw new Error('Cannot open the "' + src.label + '" sheet. Make sure the dashboard owner has access to it.');
    }
    var sh = src.tab ? ss.getSheetByName(src.tab) : ss.getSheets()[0];
    if (!sh) throw new Error('Tab "' + src.tab + '" not found in the "' + src.label + '" sheet.');
    var values = sh.getDataRange().getValues();
    var head = findHeader(values);
    var data = head ? values.slice(head.row + 1) : values;
    var cols = head ? head.cols : { name: 0, email: 1, phone: 2 }; // no header row
    var cleaned = cleanAndDedupe(pickColumns(data, cols), CONFIG.COUNTRY_CODE);
    var keys = keySetOf(cleaned.rows);
    keySetOf(cleaned.rows, all);
    total += cleaned.rows.length;
    return { label: src.label, keys: keys, count: cleaned.rows.length,
      url: 'https://docs.google.com/spreadsheets/d/' + src.id + '/edit' };
  });
  return { all: all, total: total, lists: lists };
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function db_() {
  var id = PropertiesService.getScriptProperties().getProperty('DB_ID');
  if (!id) throw new Error('Run setup() once from the Apps Script editor first.');
  return SpreadsheetApp.openById(id);
}

function readMeta_() {
  var sh = db_().getSheetByName(META_TAB);
  var n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, META_HEADER.length).getValues() : [];
}

function findMetaRow_(name) {
  var rows = readMeta_();
  for (var i = 0; i < rows.length; i++) if (rows[i][M.NAME] === name) return i + 2;
  return -1;
}

function readAudience_(name) {
  if (findMetaRow_(name) < 0) throw new Error('Audience not found: ' + name);
  var sh = audienceSheet_(name);
  if (!sh || sh.getLastRow() < 2) return [];
  return withRetry_(function () { return sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues(); })
    .map(function (r) { return [str_(r[0]), str_(r[1]), str_(r[2])]; });
}

function writeAudienceTab_(name, rows, replace) {
  var sh = audienceSheet_(name);
  if (sh && !replace) throw new Error('A tab named "' + name + '" already exists.');
  if (!sh) sh = newNarrowSheet_(storeForNew_(rows.length), name, 3);
  var cellsBefore = sh.getMaxRows() * sh.getMaxColumns();
  sh.clearContents();
  sh.getRange('A:C').setNumberFormat('@');
  var data = [['Name', 'Email', 'Phone']].concat(rows);
  withRetry_(function () { ensureRows_(sh, data.length); });
  // write in blocks: one huge write is what most often times out
  for (var i = 0; i < data.length; i += 5000) {
    var block = data.slice(i, i + 5000);
    withRetry_(function () { sh.getRange(i + 1, 1, block.length, 3).setValues(block); });
  }
  sh.setFrozenRows(1);
  // Trim spare rows so big audiences don't waste the sheet's cell limit.
  var extra = sh.getMaxRows() - data.length;
  if (extra > 10) sh.deleteRows(data.length + 1, extra - 10);
  addStoreCells_(sh.getParent().getId(), sh.getMaxRows() * sh.getMaxColumns() - cellsBefore);
}

/**
 * Google counts EVERY cell of a tab's grid (26 columns × 1,000 rows by default)
 * towards the 10-million-cell limit of a spreadsheet, even empty ones. Tabs are
 * therefore created only as wide as they need to be.
 */
function newNarrowSheet_(ss, name, cols) {
  var sh = ss.insertSheet(name);
  trimSheet_(sh, cols);
  return sh;
}

/**
 * Delete EMPTY columns beyond max(`cols`, last used column) and spare empty rows
 * below the last used row. Never removes a cell that has anything in it.
 */
function trimSheet_(sh, cols) {
  var keepCols = Math.max(1, cols || 0, sh.getLastColumn());
  var maxCols = sh.getMaxColumns();
  if (maxCols > keepCols) sh.deleteColumns(keepCols + 1, maxCols - keepCols);
  var keepRows = Math.max(2, sh.getLastRow() + 1);
  var maxRows = sh.getMaxRows();
  if (maxRows > keepRows) sh.deleteRows(keepRows + 1, maxRows - keepRows);
}

/** New tabs have 1,000 rows; writing past the end throws, so grow first. */
function ensureRows_(sh, needed) {
  var max = sh.getMaxRows();
  if (needed > max) sh.insertRowsAfter(max, needed - max);
}

function checkNewName_(name) {
  name = String(name || '').replace(/[\[\]\*\?\/\\:]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name) throw new Error('Please give the audience a name.');
  if (name.length > 90) throw new Error('Name is too long (max 90 characters).');
  if (name.charAt(0) === '_') throw new Error('Name cannot start with "_".');
  var lower = name.toLowerCase();
  var clash = readMeta_().some(function (r) { return String(r[M.NAME]).toLowerCase() === lower; }) ||
    db_().getSheets().some(function (s) { return s.getName().toLowerCase() === lower; });
  if (clash) throw new Error('An audience called "' + name + '" already exists. Pick another name.');
  return name;
}

function countPhones_(rows) {
  var n = 0;
  for (var i = 0; i < rows.length; i++) if (rows[i][2]) n++;
  return n;
}

function str_(v) {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? v.toFixed(0) : String(v);
  return String(v).trim();
}

function log_(user, action, details) {
  db_().getSheetByName(LOG_TAB).appendRow([new Date(), user, action, details]);
}
