/**
 * Receives the sorted AiSensy templates and rewrites this spreadsheet's tabs.
 *
 * Install: in the Google Sheet, Extensions > Apps Script, replace everything
 * with this file, then Deploy > New deployment > Web app, Execute as: Me,
 * Who has access: Anyone. Copy the web app URL and run, on your laptop:
 *
 *   python sheet_sync.py setup "<web app URL>"
 *
 * That makes up a secret, stores it with the URL on your laptop, and sends it
 * here once: the first secret this script receives is the only one it will
 * accept afterwards. To start over with a new secret, run resetSecret() from
 * the Apps Script editor, then run setup again.
 *
 * Every sync replaces the tabs this script made (Summary, one tab per
 * category, All templates). Tabs you add yourself are never touched. The
 * Notes column is yours: whatever you write there is carried over to the same
 * template on the next sync.
 */

const SUMMARY = 'Summary';
const NOTES = 'Notes';
const MANAGED_KEY = 'MANAGED_TABS';

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply_({ ok: false, error: 'body is not JSON' });
  }

  const props = PropertiesService.getScriptProperties();
  const stored = props.getProperty('SECRET');
  if (!body.secret) return reply_({ ok: false, error: 'missing secret' });
  if (!stored) {
    props.setProperty('SECRET', body.secret);
  } else if (stored !== body.secret) {
    return reply_({ ok: false, error: 'wrong secret' });
  }

  const ss = SpreadsheetApp.getActive();
  if (body.ping) return reply_({ ok: true, sheet: ss.getUrl(), name: ss.getName() });

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const n = write_(ss, body);
    return reply_({ ok: true, rows: n, sheet: ss.getUrl() });
  } catch (err) {
    return reply_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function resetSecret() {
  PropertiesService.getScriptProperties().deleteProperty('SECRET');
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function write_(ss, body) {
  const tabs = body.tabs; // [{title, label, description, headers, widths, rows}]
  const notes = collectNotes_(ss);
  const docProps = PropertiesService.getDocumentProperties();
  const before = JSON.parse(docProps.getProperty(MANAGED_KEY) || '[]');
  const now = [SUMMARY].concat(tabs.map(function (t) { return t.title; }));

  let total = 0;
  tabs.forEach(function (t, i) {
    const sh = ss.getSheetByName(t.title) || ss.insertSheet(t.title);
    writeTab_(sh, t, notes);
    ss.setActiveSheet(sh);
    ss.moveActiveSheet(i + 2);
    if (t.title !== body.allTitle) total += t.rows.length;
  });

  writeSummary_(ss, body, tabs.filter(function (t) { return t.title !== body.allTitle; }));

  // Remove tabs this script made last time that are no longer in use,
  // and the blank Sheet1 a new spreadsheet starts with.
  before.forEach(function (name) {
    if (now.indexOf(name) === -1) {
      const sh = ss.getSheetByName(name);
      if (sh) ss.deleteSheet(sh);
    }
  });
  const blank = ss.getSheetByName('Sheet1');
  if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);

  docProps.setProperty(MANAGED_KEY, JSON.stringify(now));
  return total;
}

function collectNotes_(ss) {
  const notes = {};
  ss.getSheets().forEach(function (sh) {
    if (sh.getLastRow() < 2) return;
    const header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    const nameCol = header.indexOf('Template name');
    const noteCol = header.indexOf(NOTES);
    if (nameCol < 0 || noteCol < 0) return;
    const data = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues();
    data.forEach(function (r) {
      const note = String(r[noteCol] || '').trim();
      if (note) notes[String(r[nameCol])] = note;
    });
  });
  return notes;
}

function safe_(v) {
  // The data range is formatted as plain text before writing, so a message
  // that starts with = + - or @ stays text instead of becoming a formula.
  return v == null ? '' : String(v);
}

function writeTab_(sh, t, notes) {
  const headers = t.headers.concat([NOTES]);
  const nameCol = t.headers.indexOf('Template name');
  const rows = t.rows.map(function (r) {
    return r.map(safe_).concat([notes[r[nameCol]] || '']);
  });

  const filter = sh.getFilter();
  if (filter) filter.remove();
  sh.clear();
  if (sh.getMaxRows() < rows.length + 1) sh.insertRowsAfter(sh.getMaxRows(), rows.length + 1 - sh.getMaxRows());
  if (sh.getMaxColumns() < headers.length) sh.insertColumnsAfter(sh.getMaxColumns(), headers.length - sh.getMaxColumns());

  const all = sh.getRange(1, 1, rows.length + 1, headers.length);
  all.setNumberFormat('@').setFontFamily('Arial').setFontSize(10).setVerticalAlignment('top');
  sh.getRange(1, 1, 1, headers.length).setValues([headers])
    .setFontWeight('bold').setFontColor('#FFFFFF').setBackground('#1F3864');
  if (rows.length) sh.getRange(2, 1, rows.length, headers.length).setValues(rows);

  const widths = (t.widths || []).concat([30]);
  widths.forEach(function (w, i) { sh.setColumnWidth(i + 1, Math.round(w * 7)); });
  ['Message', 'Buttons', NOTES].forEach(function (h) {
    const c = headers.indexOf(h);
    if (c >= 0 && rows.length) sh.getRange(2, c + 1, rows.length, 1).setWrap(true);
  });
  sh.setFrozenRows(1);
  all.createFilter();
}

function writeSummary_(ss, body, tabs) {
  let sh = ss.getSheetByName(SUMMARY);
  if (!sh) sh = ss.insertSheet(SUMMARY, 0);
  ss.setActiveSheet(sh);
  ss.moveActiveSheet(1);
  sh.clear();

  const q = function (name) { return "'" + name.replace(/'/g, "''") + "'"; };
  sh.getRange('A1').setValue('Approved UTILITY WhatsApp templates by funnel stage')
    .setFontWeight('bold').setFontSize(13);
  sh.getRange('A2').setValue(body.note + ' Last updated ' + body.generatedAt +
      '. Check? = Yes marks a close call between two categories. The Notes column on each tab is kept between updates.')
    .setFontStyle('italic').setFontSize(9).setFontColor('#595959');

  const rows = [['Category', 'Used for', 'Templates', 'To check']];
  tabs.forEach(function (t) {
    rows.push([t.label, t.description, '=COUNTA(' + q(t.title) + '!A2:A)', '=COUNTIF(' + q(t.title) + '!E2:E,"Yes")']);
  });
  const last = rows.length + 3;
  rows.push(['Total', '', '=SUM(C5:C' + last + ')', '=SUM(D5:D' + last + ')']);
  sh.getRange(4, 1, rows.length, 4).setValues(rows).setFontFamily('Arial').setFontSize(10).setVerticalAlignment('top');
  sh.getRange(4, 1, 1, 4).setFontWeight('bold').setFontColor('#FFFFFF').setBackground('#1F3864');
  sh.getRange(rows.length + 3, 1, 1, 4).setFontWeight('bold');
  sh.getRange(5, 2, rows.length - 1, 1).setWrap(true);
  sh.setColumnWidth(1, 220); sh.setColumnWidth(2, 480); sh.setColumnWidth(3, 90); sh.setColumnWidth(4, 80);
  sh.setFrozenRows(4);
}
