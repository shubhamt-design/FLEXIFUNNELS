/** Summarise a captured templates_raw.json without printing message content.
 *  node inspect_raw.js [file]   — names, categories and button labels only. */
const file = process.argv[2] || 'templates_raw.json';
const data = (JSON.parse(require('fs').readFileSync(file, 'utf8')).data) || [];
console.log(`${data.length} records in ${file}\n`);
const count = (fn) => {
  const m = new Map();
  data.forEach((t) => { const k = fn(t) || '(none)'; m.set(k, (m.get(k) || 0) + 1); });
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};
console.log('category:', count((t) => t.category).map(([k, v]) => `${k}=${v}`).join('  '));
console.log('status:  ', count((t) => t.status || t.templateStatus).map(([k, v]) => `${k}=${v}`).join('  '));
console.log('language:', count((t) => t.templateLanguage || t.language).map(([k, v]) => `${k}=${v}`).join('  '));
console.log('\nnames:');
data.forEach((t, i) => {
  const cta = []
    .concat(t.callToAction || [], t.quickReplies || [])
    .map((b) => (typeof b === 'string' ? b : b.text || b.buttonText || b.title || ''))
    .filter(Boolean)
    .join(' / ');
  console.log(`${String(i + 1).padStart(3)}. ${t.name}${cta ? `   [${cta}]` : ''}`);
});
