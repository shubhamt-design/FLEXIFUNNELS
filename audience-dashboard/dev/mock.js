// Fake backend for previewing Index.html in a normal browser (no Apps Script).
(function () {
  function wait(v, ms) { return new Promise(function (r) { setTimeout(function () { r(v); }, ms || 300); }); }
  var names = ['Webinar – 14 Sep', 'Webinar – 21 Sep', 'Masterclass – 28 Sep', 'Webinar – 5 Oct', 'Instagram leads Oct', 'Webinar – 12 Oct'];
  var sizes = [18420, 9310, 6840, 22150, 4120, 12980];
  var auds = names.map(function (n, i) {
    return { name: n, contacts: sizes[i], withPhone: Math.round(sizes[i] * .93), uploaded: sizes[i] + 1400, duplicates: 1100, invalid: 120,
      buyersRemoved: 180 + i * 7, source: 'upload.csv', createdAt: new Date(Date.now() - (6 - i) * 7 * 864e5).toISOString(), createdBy: 'arman@flexifunnels.com' };
  });
  window.MOCK_API = {
    getState: function () {
      return wait({ user: 'arman@flexifunnels.com', audiences: auds, dbUrl: '#', log: [
        { time: new Date(Date.now() - 3e5).toISOString(), user: 'auto-sync', action: 'Removed new buyers', details: '14 removed: Webinar – 12 Oct −9, Webinar – 5 Oct −5' },
        { time: new Date(Date.now() - 7e6).toISOString(), user: 'arman@flexifunnels.com', action: 'Uploaded audience', details: 'Webinar – 12 Oct: 14,620 rows → 12,980 saved (1,450 duplicates, 31 invalid, 159 buyers removed)' }],
        buyers: { count: 7520, lastSync: new Date(Date.now() - 18e5).toISOString(), sources: [{ label: 'Buyers', count: 3412, url: '#' }, { label: 'Opted-out', count: 2960, url: '#' }, { label: 'Removed by reminder team', count: 1148, url: '#' }] } });
    },
    buildList: function (bases, sub, phoneOnly) {
      var steps = bases.map(function (n) {
        var a = auds.find(function (x) { return x.name === n; });
        return { label: a ? n : n.replace(/^src:[^:]+::/, ''), count: a ? a.contacts : 431, add: true };
      });
      var merged = steps.reduce(function (s, x) { return s + x.count; }, 0);
      if (bases.length > 1) steps.push({ label: 'In more than one of these audiences', count: -Math.round(merged * .18) });
      if (sub.length) steps.push({ label: 'Already in subtracted audiences', count: -Math.round(merged * .2) });
      steps.push({ label: 'Buyers', count: -42 }, { label: 'Opted-out', count: -31 }, { label: 'Removed by reminder team', count: -9 });
      if (phoneOnly) steps.push({ label: 'No phone number', count: -610 });
      var fin = merged + steps.filter(function (x) { return !x.add; }).reduce(function (s, x) { return s + x.count; }, 0);
      return wait({ bases: bases, subtract: sub, phoneOnly: phoneOnly, steps: steps, mergedTotal: merged, final: fin, rows: [['A', 'a@x.com', '919840402282']] }, 700);
    },
    startUpload: function () { return wait('_upload_1'); },
    appendUpload: function () { return wait(1, 200); },
    finishUpload: function (id, name) {
      return wait({ name: name, uploaded: 5, duplicates: 1, invalid: 1, buyers: 1, saved: 2, withPhone: 2 }, 600);
    },
    cancelUpload: function () { return wait(); },
    fetchDriveTable: function () { return wait({ fileName: 'Sheet / Sheet1', table: [['Name', 'Email', 'Phone'], ['Ravi', 'ravi@x.com', '9840402282']] }); },
    saveListAsAudience: function (n) { return wait({ name: n, saved: 100 }); },
    getAudienceRows: function () { return wait([['A', 'a@x.com', '919840402282']]); },
    deleteAudience: function () { return wait(true); },
    getSourcesState: function () {
      var cols = { name: 1, email: 2, phone: 3 };
      function src(id, name, tabs) { return { id: id, name: name, tabs: tabs, total: tabs.reduce(function (t, x) { return t + x.rows; }, 0), scanned: new Date(Date.now() - 2e6).toISOString() }; }
      return wait({ scanned: new Date(Date.now() - 2e6).toISOString(), usedUrl: '#', sources: [
        src('s1', 'August 2026 UTM', [{ name: '11 Oct 2026 7:30 PM Flexi Genie 10 Min Reg team', rows: 339, cols: cols }, { name: '4 Oct 2026 Flexi Genie', rows: 5120, cols: cols }, { name: '27 Sep 2026 TFP Live', rows: 8840, cols: cols }, { name: 'Lead Summary', rows: 0, cols: null }]),
        src('s2', 'TFP Signups: UTM', [{ name: 'TFP Facebook Ads (Training)', rows: 227903, cols: cols }, { name: 'TFP Google Ads (Special)', rows: 57066, cols: cols }, { name: 'Sheet21', rows: 9510, cols: cols }]),
        src('s3', 'PSP Signups: UTM', [{ name: 'PSP Facebook', rows: 41200, cols: cols }]),
        src('s4', 'June-July 2026 UTM', [{ name: 'Webinar 5 Jul', rows: 6100, cols: cols }]), { id: 's5', name: '(not opened yet)', tabs: [], total: 0, error: 'Cannot open this sheet' }] ,
        batches: [{ id: 'B2', name: 'TFP all audience 9th batch', sheet: 'TFP Signups: UTM', tabs: '3 tabs', pulled: 7000, createdAt: new Date(Date.now() - 3e8).toISOString(), by: 'shubham.t@flexifunnels.com', audience: 'TFP all audience 9th batch' },
          { id: 'B1', name: 'Flexi Genie webinar – 11 Oct', sheet: 'TFP Signups: UTM', tabs: '2 tabs', pulled: 10000, createdAt: new Date(Date.now() - 6e8).toISOString(), by: 'arman@flexifunnels.com', audience: '' }] });
    },
    previewPool: function (id, tabs) {
      var per = {}; tabs.forEach(function (t, i) { per[t] = 30000 - i * 9000; });
      return wait({ available: 61240, perTab: per, steps: [{ label: 'Rows in selected tabs', count: 284969, add: true }, { label: 'Duplicates (same email or phone)', count: -171200 },
        { label: 'No valid email or phone', count: -310 }, { label: 'Buyers', count: -3122 }, { label: 'Opted-out', count: -2011 }, { label: 'Removed by reminder team', count: -640 },
        { label: 'Already used in earlier batches', count: -10000 }, { label: 'Internal / test emails', count: -86 }, { label: 'No phone number', count: -36360 }] }, 900);
    },
    pullBatch: function (id, tabs, p, n, name) { var per = {}; per[tabs[0]] = n - 2000; if (tabs[1]) per[tabs[1]] = 2000; return wait({ id: 'B3', name: name, audience: name, pulled: n, perTab: per, rows: [['A', 'a@x.com', '919840402282', tabs[0]]] }, 900); },
    getBatchRows: function () { return wait([['A', 'a@x.com', '919840402282', 'Tab']]); },
    releaseBatch: function () { return wait(true); },
    addBatchToAudiences: function () { return wait({ audience: 'Flexi Genie webinar – 11 Oct' }); },
    addAllBatchesToAudiences: function () { return wait({ added: ['Flexi Genie webinar – 11 Oct'] }); },
    scanSourcesNow: function () { return wait({ sheets: 35 }); },
    addSourceByLink: function () { return wait({ name: 'Sheet' }); },
    getLiveSources: function () { return wait([{ key: 'aug', label: 'August 2026 UTM' }, { key: 'sakshi', label: 'Sakshi 10 Min Data Sheet' }], 100); },
    getSheetCatalog: function () {
      return wait([
        { key: 'aug', label: 'August 2026 UTM', tabs: [{ name: '17 Nov 2026 7:30 PM Flexi Genie 10 Mins Busines', rows: 212 }, { name: '17 Nov 2026 7:30 PM Flexi Genie 10 Mins Reg Team', rows: 640 }, { name: '15 Nov 2026 11 AM Flexi Genie 10 Mins Busines', rows: 1840 }] },
        { key: 'sakshi', label: 'Sakshi 10 Min Data Sheet', tabs: [{ name: '17 Nov 2026 7:30 PM', rows: 96 }, { name: '15 Nov 2026 11 AM', rows: 431 }] },
        { key: 'past', label: 'Active Campaign List Upload 11 - 2026', tabs: [{ name: '12 NOV 2026 10 Mins Workshop missed', rows: 9786 }, { name: '12 NOV 2026 10 Mins Workshop pitch', rows: 410 }, { name: '11 NOV 2026 10 Mins Workshop missed', rows: null }] }
      ], 900);
    },
    getLiveSessions: function (src, all) {
      if (src === 'sakshi') {
        var n = 0;
        var st = function (k, d, tm, rows) { if (!all && ++n > 3) rows = null; var title = d + ' ' + tm; return { key: k, date: k, time: tm, title: title, tabs: [{ name: title, label: title, rows: rows, usable: true, lastEntry: rows ? '15/11/2026 10:58' : '' }] }; };
        return wait({ src: 'sakshi', all: !!all, sheetName: 'Sakshi 10 Min Data Sheet', sheetUrl: '#', checkedAt: new Date().toISOString(), other: [],
          sessions: [st('2026-11-17', '17 Nov 2026', '7:30 PM', 96), st('2026-11-15b', '15 Nov 2026', '7:30 PM', 210), st('2026-11-15', '15 Nov 2026', '11 AM', 431), st('2026-11-12', '12 Nov 2026', '7:30 PM', 388), st('2026-11-11', '11 Nov 2026', '7:30 PM', 402)] }, 500);
      }
      function sess(key, date, time, title, tabs) { return { key: key, date: date, time: time, title: title, tabs: tabs }; }
      function tab(name, label, rows, last) { return { name: name, label: label, rows: rows, usable: rows > 0, lastEntry: last }; }
      var t = '3 Nov 2026 7:30 PM Flexi Genie 10 Mins ';
      return wait({ sheetName: 'August 2026 UTM', sheetUrl: '#', checkedAt: new Date().toISOString(), other: [{ name: 'Sheet96', rows: 120, usable: true }], sessions: [
        sess('a', '2026-11-03', '7:30 PM', t.trim(), [tab(t + 'Busines', 'Busines', 412, '02/11/2026 21:14:05'), tab(t + 'Reg Team', 'Reg Team', 1208, '02/11/2026 21:16:40')]),
        sess('b', '2026-11-01', '7:30 PM', '1 Nov 2026 7:30 PM Flexi Genie 10 Mins', [tab('1 Nov 2026 7:30 PM Flexi Genie 10 Mins Busines', 'Busines', 388, '01/11/2026 19:28:11'), tab('1 Nov 2026 7:30 PM Flexi Genie 10 Mins Reg Team', 'Reg Team', 1102, '01/11/2026 19:29:50')]),
        sess('c', '2026-11-01', '11 AM', '1 Nov 2026 11 AM Flexi Genie 10 Mins', [tab('1 Nov 2026 11 AM Flexi Genie 10 Mins Busines', 'Busines', 2346, '01/11/2026 10:58:02'), tab('1 Nov 2026 11 AM Flexi Genie 10 Mins Reg Team', 'Reg Team', 640, '01/11/2026 10:55:31')]),
        sess('d', '2026-10-29', '', '29 Oct 2026 8 Figure Faceless Product Encore', [tab('29 Oct 2026 8 Figure Faceless Product Encore', '29 Oct 2026 8 Figure Faceless Product Encore', 870), tab('29 Oct 2026 8 Figure Faceless Product Encore Reg', 'Reg', 315)]),
        sess('e', '2026-10-28', '7:30 PM', '28 Oct 2026 7:30 PM Flexi Genie 10 Mins', [tab('28 Oct 2026 7:30 PM Flexi Genie 10 Mins Busines', 'Busines', 401), tab('28 Oct 2026 7:30 PM Flexi Genie 10 Mins Reg Team', 'Reg Team', 990)])] });
    },
    getPastLists: function () {
      var kinds = [['attendee(with buyers)', 'attended (with buyers)', 3100], ['attendee (w/o buyers)', 'attended (no buyers)', 2950], ['pitch', 'pitch', 410], ['non-pitch', 'non-pitch', 2540], ['missed', 'missed', 9786]];
      var days = ['2026-11-12', '2026-11-11', '2026-11-10', '2026-11-09', '2026-11-07'].map(function (d, i) {
        var lbl = ['12 NOV', '11 NOV', '10 NOV', '9 NOV', '07 NOV'][i] + ' 2026 10 Mins Workshop ';
        return { date: d, tabs: kinds.map(function (k) { return { name: lbl + k[0], label: '10 Mins Workshop ' + k[0], kind: k[1], rows: k[2] - i * 37, usable: true }; }) };
      });
      days.forEach(function (d) { d.tabs.forEach(function (t) { t.src = 'past'; t.key = 'past::' + t.name; }); });
      days.unshift({ date: '2026-11-25', tabs: kinds.map(function (k) { var n = '25 NOV 2026 10 Mins Workshop ' + k[0]; return { name: n, label: '10 Mins Workshop ' + k[0], kind: k[1], rows: k[2] + 300, usable: true, src: 'past12', key: 'past12::' + n }; }) });
      return wait({ sheets: [{ name: 'Active Campaign List Upload 11 - 2026', url: '#' }, { name: 'Active Campaign List Upload 12 - 2026', url: '#' }], sheetName: 'Active Campaign List Upload 11 - 2026', sheetUrl: '#', days: days, other: [{ name: 'Attendees 21 Oct-11 Nov (no buyers, unique)', label: 'Attendees 21 Oct-11 Nov (no buyers, unique)', kind: 'attended (no buyers)', rows: 7999, usable: true }] }, 700);
    },
    getLiveList: function (names) {
      var past = names.filter(function (n) { return n.src === 'past'; }).length;
      return wait({ at: new Date().toISOString(), final: 1402 + past * 7400, perTab: {}, rows: [['A', 'a@x.com', '919840402282', names[0]]], steps: [{ label: 'Rows in selected tabs', count: 1620 + past * 9700, add: true },
        { label: 'Duplicates (same email or phone)', count: -164 - past * 2018 }, { label: 'No valid email or phone', count: -3 }, { label: 'Buyers', count: -21 - past * 160 }, { label: 'Opted-out', count: -12 },
        { label: 'Removed by reminder team', count: -4 }, { label: 'Internal / test emails', count: -6 }, { label: 'No phone number', count: -8 - past * 122 }] }, 900);
    },
    syncBuyersNow: function () { return wait({ removed: 0 }); }
  };
})();
