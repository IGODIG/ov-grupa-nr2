// Citirea graficului PDF „Planificarea însărcinărilor” după pozițiile textului (coloane și rânduri), nu pe linii simple.
// Coloanele se găsesc din antetul tabelului, deci ordinea lor poate varia; tot ce nu se potrivește apare ca avertisment.

const strip = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const ROLE_RULES = [
  ['kingdom_hall_opening', s => /deschid|regat/.test(s)],
  ['order_entry', s => /intrare/.test(s)],
  ['order_hall', s => /ordine/.test(s) && /sala/.test(s)],
  ['microphone', s => /microfon/.test(s)],
  ['stage', s => /scen|pupitru/.test(s)],
  ['sound', s => /sonor/.test(s)],
  ['meeting_attendance', s => /prezen/.test(s)],
  ['cloakroom', s => /garder|aerisi/.test(s)]
];
const DATE_RE = /^(\d{2})\.(\d{2})\.(\d{4})$/;
const TIME_RE = /^([01]\d|2[0-3])[:.]([0-5]\d)$/;

function columnsFromHeader(items) {
  const head = items.find(i => strip(i.text) === 'data');
  if (!head) return null;
  const band = items.filter(i => Math.abs(i.y - head.y) <= 22 && i.x > head.x + 30);
  const groups = [];
  for (const it of band.sort((a, b) => a.x - b.x)) {
    const g = groups.find(g => Math.abs(g.x - it.x) <= 6);
    if (g) g.parts.push(it); else groups.push({ x: it.x, parts: [it] });
  }
  const cols = [];
  for (const g of groups) {
    const text = strip(g.parts.sort((a, b) => a.y - b.y).map(p => p.text).join(' '));
    const rule = ROLE_RULES.find(([, f]) => f(text));
    cols.push({ x: g.x, role_id: rule ? rule[0] : null, header: g.parts.map(p => p.text).join(' ') });
  }
  return { cols: cols.sort((a, b) => a.x - b.x), headBottom: Math.max(...band.map(i => i.y), head.y) + 6, dateX: head.x };
}

// pdfjsLib: biblioteca pdf.js; data: Uint8Array/ArrayBuffer al fișierului.
export async function extractSchedule(pdfjsLib, data) {
  const doc = await pdfjsLib.getDocument({ data }).promise;
  const meetings = [], warnings = [];
  let layout = null;
  for (let pn = 1; pn <= doc.numPages; pn++) {
    const page = await doc.getPage(pn), vp = page.getViewport({ scale: 1 }), tc = await page.getTextContent();
    const items = tc.items.map(it => { const p = vp.convertToViewportPoint(it.transform[4], it.transform[5]); return { text: String(it.str || '').trim(), x: p[0], y: p[1], w: it.width || 0 }; }).filter(i => i.text);
    const found = columnsFromHeader(items);
    if (found) {
      const missing = ROLE_RULES.map(r => r[0]).filter(id => !found.cols.some(c => c.role_id === id));
      const unknown = found.cols.filter(c => !c.role_id);
      if (missing.length || unknown.length) throw new Error('Nu am recunoscut toate coloanele tabelului pe pagina ' + pn + (unknown.length ? ' (antet necunoscut: ' + unknown.map(c => c.header).join(', ') + ')' : '') + '.');
      layout = found;
    }
    if (!layout) throw new Error('Nu am găsit antetul tabelului (rândul cu „Data” și rolurile) pe pagina ' + pn + '.');
    const cols = layout.cols, top = found ? found.headBottom : 0;
    const footer = items.find(i => /^tiparit/.test(strip(i.text)));
    const bottomLimit = footer ? footer.y - 4 : vp.height;
    const dates = items.filter(i => DATE_RE.test(i.text) && i.x < cols[0].x - 10 && i.y > top && i.y < bottomLimit).sort((a, b) => a.y - b.y);
    const used = new Set();
    dates.forEach(d => used.add(d));
    dates.forEach((d, di) => {
      const [, dd, mm, yyyy] = d.text.match(DATE_RE);
      const rowTop = di === 0 ? top : (dates[di - 1].y + d.y) / 2, rowBottom = di === dates.length - 1 ? bottomLimit : (d.y + dates[di + 1].y) / 2;
      const inRow = items.filter(i => i !== d && i.y > rowTop && i.y <= rowBottom);
      let time = null;
      const cells = new Map();
      for (const it of inRow) {
        if (it.x < cols[0].x - 3) { const t = it.text.match(TIME_RE); if (t) { time = t[1] + ':' + t[2]; used.add(it); } continue; }
        let col = null;
        for (const c of cols) if (it.x >= c.x - 3) col = c;
        if (!col) continue;
        used.add(it);
        if (!cells.has(col.role_id)) cells.set(col.role_id, []);
        cells.get(col.role_id).push(it);
      }
      meetings.push({
        date: yyyy + '-' + mm + '-' + dd, time, page: pn,
        cells: [...cells.entries()].map(([role_id, parts]) => ({ role_id, text: parts.sort((a, b) => a.y - b.y || a.x - b.x).map(p => p.text).join('\n') }))
      });
    });
    // Text din zona tabelului care n-a intrat în nicio celulă: îl arătăm, nu-l pierdem.
    for (const it of items) if (!used.has(it) && it.y > top && it.y < bottomLimit && !DATE_RE.test(it.text)) warnings.push('Pagina ' + pn + ': text necitit „' + it.text.slice(0, 60) + '”');
  }
  return { meetings, warnings, pages: doc.numPages };
}
