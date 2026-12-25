// Pagina de administrare „Însărcinări”: grafic PDF, întruniri, înlocuiri, persoane și Telegram.
// Se încarcă doar pentru administrator. Tot textul venit de la server trece prin esc().
import { extractSchedule } from './insarcinari-pdf.js';

const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
const DAYS = ['Duminică', 'Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă'];
const longDate = iso => { if (!iso) return ''; const [y, m, d] = iso.split('-').map(Number); return DAYS[new Date(y, m - 1, d).getDay()] + ', ' + d + ' ' + MONTHS[m - 1]; };
const shortDate = iso => { if (!iso) return ''; const [y, m, d] = iso.split('-').map(Number); return d + ' ' + MONTHS[m - 1].slice(0, 3) + '.'; };
const when = ts => { if (!ts) return ''; const d = new Date(ts.endsWith('Z') || ts.includes('+') ? ts : ts.replace(' ', 'T') + 'Z'); return d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3) + '., ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const TONE = { confirmed: 'ok', replaced: 'ok', unconfirmed: '', seeking: 'bad', uncovered: 'bad', cannot: 'bad', request_sent: 'wait', candidate_interested: 'wait', awaiting_confirmation: 'wait', needs_admin: 'adm', rejected: '' };
const st = (tone, text) => '<span class="st ' + (tone || '') + '">' + esc(text) + '</span>';
// Fereastra de confirmare a aplicației (în locul celei a browserului): același fundal și card ca la logare.
function ask(title, text, okLabel) {
  return new Promise(res => {
    if (!document.getElementById('insAskCss')) document.head.insertAdjacentHTML('beforeend', '<style id="insAskCss">.ins-ask{align-items:center;z-index:40}.ins-ask .auth-card{padding:24px 22px 22px}.ins-ask h2{margin:0 0 8px}.ins-ask p{margin:0;line-height:1.45}.ins-ask .btns{flex-wrap:nowrap;margin-top:20px}.ins-ask .btns>*{flex:1 1 0;margin-top:0;min-height:50px;font-size:16px;font-weight:700}.ins-ask .pill-btn{color:var(--text)}</style>');
    const w = document.createElement('div'); w.className = 'auth-wrap ins-ask';
    w.innerHTML = '<div class="auth-card" role="dialog" aria-modal="true" aria-labelledby="insAskT"><h2 id="insAskT">' + esc(title) + '</h2><p>' + esc(text) + '</p><div class="btns"><button class="pill-btn" type="button" data-no>Anulează</button><button class="admin-submit" type="button" data-yes>' + esc(okLabel) + '</button></div></div>';
    const key = ev => { if (ev.key === 'Escape') done(false); };
    const done = v => { w.remove(); document.removeEventListener('keydown', key); res(v); };
    w.addEventListener('click', ev => { if (ev.target === w || ev.target.closest('[data-no]')) done(false); else if (ev.target.closest('[data-yes]')) done(true); });
    document.addEventListener('keydown', key); document.body.appendChild(w); w.querySelector('[data-yes]').focus();
  });
}
const loadPdfJs = () => new Promise((res, rej) => { if (window.pdfjsLib) return res(window.pdfjsLib); const s = document.createElement('script'); s.src = PDFJS + 'pdf.min.js'; s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; res(window.pdfjsLib); }; s.onerror = () => rej(new Error('Nu s-a putut încărca cititorul de PDF. Verifică internetul.')); document.head.appendChild(s); });

export function mount({ api, main }) {
  if (document.getElementById('assignmentMonitor')) return;
  const sec = document.createElement('section');
  sec.id = 'assignmentMonitor'; sec.className = 'view'; sec.setAttribute('aria-label', 'Însărcinări');
  sec.innerHTML = '<div><div class="eyebrow">Administrare · Orhei Vest</div><h2 class="view-title">Însărcinări</h2></div><div class="tabs" role="tablist">' + ['Grafic', 'Întruniri', 'Înlocuiri', 'Persoane'].map((t, i) => '<button class="pill-btn" type="button" role="tab" data-tab="' + i + '">' + t + '</button>').join('') + '</div><div id="insBody" class="ins-body"></div>';
  main.appendChild(sec);
  const body = sec.querySelector('#insBody');
  let state = { tab: 0, overview: null, draft: null, date: null };
  const say = (el, text) => { if (el) el.textContent = text; };
  const fail = e => { body.insertAdjacentHTML('afterbegin', '<p class="notice ins-err">Nu s-a putut încărca: ' + esc(e.message) + '</p>'); };
  const roleName = id => state.overview?.roles.find(r => r.id === id)?.name || id;

  sec.querySelector('.tabs').addEventListener('click', ev => { const b = ev.target.closest('[data-tab]'); if (!b) return; state.tab = +b.dataset.tab; render(); });

  async function render() {
    sec.querySelectorAll('[data-tab]').forEach(b => { const on = +b.dataset.tab === state.tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
    body.innerHTML = '<p class="empty-state">Se încarcă…</p>';
    try {
      state.overview = await api('/api/insarcinari/overview');
      if (state.tab === 0) await renderPlans();
      if (state.tab === 1) await renderMeetings();
      if (state.tab === 2) await renderReplacements();
      if (state.tab === 3) await renderPeople();
    } catch (e) { body.innerHTML = ''; fail(e); }
    // Filele rămân la vedere: dacă pagina a rămas derulată sub bara de sus (de ex. după o ciornă lungă), urcăm la ele.
    if (sec.querySelector('.tabs').getBoundingClientRect().top < 72) sec.scrollIntoView({ block: 'start' });
  }

  // ---------------- Grafic ----------------
  async function renderPlans() {
    if (state.draft) return renderDraft(state.draft);
    const plans = state.overview.plans, active = plans.filter(p => p.status === 'approved');
    body.innerHTML =
      '<div class="panel"><div class="section-head"><h3>Graficul activ</h3>' + (active.length ? st('ok', 'Activ') : st('', 'Niciunul')) + '</div>' +
      (active.length ? active.map(p => '<p class="subtle">' + esc(shortDate(p.period_start)) + ' – ' + esc(shortDate(p.period_end)) + ' · ' + esc(p.meetings) + ' întruniri · activat ' + esc(when(p.approved_at)) + '</p><p class="subtle">' + esc(p.source_filename) + '</p>').join('') : '<p class="subtle">Încarcă PDF-ul cu programul oficial ca să pornească notificările.</p>') + '</div>' +
      '<div class="panel"><h3>Încarcă un grafic nou</h3><p class="subtle" style="margin-top:4px">Alege PDF-ul cu programul oficial. Îl citesc și îți arăt ce am găsit înainte să schimb ceva.</p>' +
      '<label class="file-pick"><svg class="ic" aria-hidden="true"><use href="#i-calendar"/></svg><div><strong id="insFileName">Alege fișierul PDF</strong><span id="insFileInfo">Apasă aici</span></div><input id="insPdf" type="file" accept="application/pdf,.pdf" class="sr-only"></label>' +
      '<button class="admin-submit" id="insRead" type="button">Citește PDF-ul</button><p class="subtle ins-msg" id="insMsg" role="status"></p></div>' +
      '<div class="panel"><h3>Istoricul importurilor</h3><div class="rows">' + (plans.length ? plans.map(p => '<div class="row"><div><strong>' + esc(p.source_filename) + '</strong><br><small>' + esc(shortDate(p.period_start)) + ' – ' + esc(shortDate(p.period_end)) + ' · încărcat ' + esc(when(p.created_at)) + '</small></div>' +
        (p.status === 'draft' ? '<div class="btns ins-inline"><span class="st wait">Ciornă</span><button class="small-action" type="button" data-open="' + esc(p.id) + '">Deschide</button></div>' : st(p.status === 'approved' ? 'ok' : '', p.status === 'approved' ? 'Activ' : 'Înlocuit')) + '</div>').join('') : '<p class="empty-state">Încă nu ai încărcat niciun grafic.</p>') + '</div></div>';
    const input = body.querySelector('#insPdf'), msg = body.querySelector('#insMsg');
    input.onchange = () => { const f = input.files[0]; say(body.querySelector('#insFileName'), f ? f.name : 'Alege fișierul PDF'); say(body.querySelector('#insFileInfo'), f ? 'Fișier ales · ' + Math.ceil(f.size / 1024) + ' KB' : 'Apasă aici'); };
    body.querySelector('#insRead').onclick = async ev => {
      const f = input.files[0]; if (!f) return say(msg, 'Alege mai întâi fișierul PDF.');
      if (f.size > 8e6) return say(msg, 'Fișierul e prea mare pentru un grafic.');
      ev.target.disabled = true; say(msg, 'Citesc PDF-ul…');
      try {
        const lib = await loadPdfJs(), parsed = await extractSchedule(lib, new Uint8Array(await f.arrayBuffer()));
        say(msg, 'Verific numele în registru…');
        state.draft = await api('/api/insarcinari/import', { method: 'POST', body: JSON.stringify({ source_filename: f.name, meetings: parsed.meetings.map(({ date, time, cells }) => ({ date, time, cells })), warnings: parsed.warnings, pages: parsed.pages }) });
        render();
      } catch (e) { say(msg, 'Nu am putut citi PDF-ul: ' + e.message); ev.target.disabled = false; }
    };
    body.querySelectorAll('[data-open]').forEach(b => b.onclick = async () => { try { state.draft = await api('/api/insarcinari/plans/' + encodeURIComponent(b.dataset.open)); render(); } catch (e) { fail(e); } });
  }

  function renderDraft(d) {
    const items = d.items, open = items.filter(i => i.open), flagged = items.filter(i => i.flag);
    const people = d.people.slice().sort((a, b) => a.name.localeCompare(b.name, 'ro'));
    const label = { unknown: ['bad', 'Nume necunoscut'], ambiguous: ['bad', 'Neclar'], ineligible: ['bad', 'Neeligibil'] };
    const flagHtml = it => {
      const [tone, text] = label[it.flag], done = !it.open;
      let choice = '';
      if (it.flag === 'ineligible') choice = '<p class="src">' + esc(it.person) + ' nu are în registru rolul ' + esc(roleName(it.role_id)) + '.</p>';
      else choice = '<p class="src">În PDF scrie: „' + esc(it.source_text.replace(/\n/g, ' ')) + '”' + (it.flag === 'ambiguous' ? ' și „' + esc(it.raw) + '” se potrivește cu ' + it.candidates.length + ' persoane.' : '') + '</p>';
      const opts = (it.flag === 'ineligible' ? '<option value="keep">Păstrează-l doar de data aceasta</option>' : '<option value="">Alege persoana din registru</option>') +
        (it.flag === 'ambiguous' ? it.candidate_names.map(c => '<option value="p:' + esc(c.id) + '">' + esc(c.name) + '</option>').join('') + '<option disabled>──────────</option>' : '') +
        people.map(p => '<option value="p:' + esc(p.id) + '">' + esc(p.name) + (p.roles.includes(it.role_id) ? '' : ' (fără acest rol)') + '</option>').join('') + '<option value="ignore">Nu e o persoană, ignoră textul</option>';
      return '<div class="flag' + (done ? ' done' : '') + '" data-key="' + esc(it.key) + '"><div class="section-head"><strong>' + esc(longDate(it.date)) + ' · ' + esc(roleName(it.role_id)) + '</strong>' + (done ? st('ok', 'Rezolvat') : st(tone, text)) + '</div>' + choice +
        (done ? '<p class="src">Ales: ' + esc(it.decision?.ignored ? 'text ignorat' : it.person + (it.decision?.keep_ineligible ? ' (păstrat de tine)' : '')) + '</p><div class="btns"><button class="small-action" type="button" data-undo>Schimbă</button></div>' :
          '<select aria-label="Alege pentru ' + esc(roleName(it.role_id)) + '">' + opts + '</select>' + (it.flag !== 'ineligible' ? '<label><input type="checkbox" data-remember checked>Ține minte „' + esc(it.raw) + '” pentru importurile următoare</label>' : '') + '<div class="btns"><button class="action" type="button" data-save>Salvează alegerea</button></div>') + '</div>';
    };
    const byDate = d.meetings.map(m => {
      const its = items.filter(i => i.date === m.date && !(i.decision?.ignored));
      return '<h4>' + esc(longDate(m.date)) + (m.time ? ' · ' + esc(m.time) : '') + '</h4><div class="rows">' + (m.blank ? '<div class="row"><small>Fără repartizări în PDF</small></div>' :
        d.roles.map(r => { const xs = its.filter(i => i.role_id === r.id); if (!xs.length) return '<div class="row"><strong>' + esc(r.name) + '</strong><small>Gol în PDF</small></div>'; return '<div class="row"><strong>' + esc(r.name) + '</strong>' + (xs.some(i => i.open) ? st('bad', 'De verificat') : '<small>' + esc(xs.map(i => i.person).join(', ')) + '</small>') + '</div>'; }).join('')) + '</div>';
    });
    const editable = d.plan.status === 'draft';
    body.innerHTML =
      '<div class="panel"><div class="section-head"><h3>Ce am citit din PDF</h3>' + (editable ? st('wait', 'Ciornă') : st('ok', d.plan.status === 'approved' ? 'Activ' : 'Înlocuit')) + '</div><p class="subtle">' + esc(d.plan.file) + ' · ' + esc(shortDate(d.plan.period_start)) + ' – ' + esc(shortDate(d.plan.period_end)) + '</p>' +
      '<div class="stats"><div class="stat"><b>' + d.meetings.length + '</b><span>întruniri</span></div><div class="stat"><b>' + items.filter(i => !i.decision?.ignored).length + '</b><span>repartizări</span></div><div class="stat"><b>' + open.length + '</b><span>de verificat</span></div></div>' +
      (d.plan.warnings.length ? '<p class="notice" style="margin-top:12px">' + d.plan.warnings.map(esc).join('<br>') + '</p>' : '') + '</div>' +
      (flagged.length ? '<div class="panel"><h3>' + (open.length ? 'De verificat înainte de activare' : 'Verificate') + '</h3>' + flagged.map(flagHtml).join('') + '</div>' : '') +
      '<div class="panel"><h3>Graficul citit</h3><div class="meet" id="insMeet">' + byDate.slice(0, 3).join('') + '</div>' + (byDate.length > 3 ? '<div class="btns"><button class="action" type="button" id="insAll">Arată toate cele ' + byDate.length + ' întruniri</button></div>' : '') + '</div>' +
      '<div class="panel">' + (d.overlap?.length && editable ? '<p class="notice">Graficul activ are întruniri în aceleași zile. La activare, acele zile trec în istoric și nu se șterg.</p>' : '') +
      '<div class="btns">' + (editable ? '<button class="admin-submit" type="button" id="insActivate"' + (open.length ? ' disabled' : '') + '>' + (open.length ? 'Activează graficul (' + open.length + ' de verificat)' : 'Activează graficul') + '</button><button class="action" type="button" id="insDelete">Șterge ciorna</button>' : '') + '<button class="action" type="button" id="insBack">Înapoi la grafice</button></div><p class="subtle ins-msg" id="insDmsg" role="status"></p></div>';
    const dmsg = body.querySelector('#insDmsg');
    body.querySelector('#insAll')?.addEventListener('click', ev => { body.querySelector('#insMeet').innerHTML = byDate.join(''); ev.target.remove(); });
    body.querySelector('#insBack').onclick = () => { state.draft = null; render(); };
    body.querySelectorAll('.flag').forEach(f => {
      const key = f.dataset.key;
      const post = async payload => { try { state.draft = await api('/api/insarcinari/plans/' + encodeURIComponent(d.plan.id) + '/resolve', { method: 'POST', body: JSON.stringify({ key, ...payload }) }); renderDraft(state.draft); } catch (e) { say(dmsg, e.message); } };
      f.querySelector('[data-save]')?.addEventListener('click', () => { const v = f.querySelector('select').value; if (!v) return say(dmsg, 'Alege persoana mai întâi.'); if (v === 'keep') return post({ action: 'keep' }); if (v === 'ignore') return post({ action: 'ignore' }); post({ action: 'person', person_id: v.slice(2), remember: !!f.querySelector('[data-remember]')?.checked }); });
      f.querySelector('[data-undo]')?.addEventListener('click', () => post({ action: 'undo' }));
    });
    body.querySelector('#insActivate')?.addEventListener('click', async ev => {
      if (!(await ask('Activezi graficul?', 'Din ziua fiecărei întruniri, botul trimite mesajele la 08:00.', 'Activează'))) return;
      ev.target.disabled = true; say(dmsg, 'Se activează…');
      try { await api('/api/insarcinari/plans/' + encodeURIComponent(d.plan.id) + '/activate', { method: 'POST' }); state.draft = null; render(); } catch (e) { say(dmsg, e.message); ev.target.disabled = false; }
    });
    body.querySelector('#insDelete')?.addEventListener('click', async () => {
      if (!(await ask('Ștergi ciorna?', 'Graficul activ nu se schimbă.', 'Șterge'))) return;
      try { await api('/api/insarcinari/plans/' + encodeURIComponent(d.plan.id), { method: 'DELETE' }); state.draft = null; render(); } catch (e) { say(dmsg, e.message); }
    });
  }

  // ---------------- Întruniri ----------------
  async function renderMeetings() {
    const d = await api('/api/insarcinari/meetings' + (state.date ? '?date=' + encodeURIComponent(state.date) : ''));
    if (!d.date) { body.innerHTML = '<div class="panel"><p class="empty-state">Nu există un grafic activ. Încarcă PDF-ul în fila Grafic.</p></div>'; return; }
    state.date = d.date;
    const i = d.dates.indexOf(d.date), c = k => d.entries.filter(x => k.includes(x.status)).length;
    body.innerHTML = '<div class="panel"><div class="monthbar"><button class="tint" type="button" id="insPrev" aria-label="Întrunirea anterioară"' + (i <= 0 ? ' disabled' : '') + '>‹</button><strong>' + esc(longDate(d.date)) + '</strong><button class="tint" type="button" id="insNext" aria-label="Întrunirea următoare"' + (i >= d.dates.length - 1 ? ' disabled' : '') + '>›</button></div>' +
      '<div class="stats"><div class="stat"><b>' + c(['confirmed', 'replaced']) + '</b><span>confirmate</span></div><div class="stat"><b>' + c(['unconfirmed']) + '</b><span>neconfirmate</span></div><div class="stat"><b>' + c(['seeking', 'request_sent', 'uncovered', 'needs_admin', 'awaiting_confirmation']) + '</b><span>în înlocuire</span></div></div>' +
      '<div class="rows" style="margin-top:12px">' + (d.entries.length ? d.entries.map(x => '<div class="row"><div><strong>' + esc(x.role) + '</strong><br><small>' + (x.current_person_id !== x.person_id ? esc(x.original_name) + ' → ' : '') + esc(x.current_name) + (x.linked ? '' : ' · fără Telegram') + '</small></div>' + st(TONE[x.status], x.label) + '</div>').join('') : '<p class="empty-state">Fără repartizări în această zi.</p>') + '</div>' +
      '<div class="legend"><span class="st ok">Confirmat</span><span class="st wait">În așteptare</span><span class="st adm">Aprobarea ta</span><span class="st bad">Problemă</span><span class="st">Fără răspuns</span></div>' +
      '<div class="btns"><button class="action" type="button" id="insNotify">Trimite acum mesajele pentru această zi</button><button class="action" type="button" id="insReport">Trimite raportul în grup</button></div><p class="subtle ins-msg" id="insMmsg" role="status"></p></div>';
    body.querySelector('#insReport').onclick = async ev => { if (!(await ask('Trimiți raportul în grup?', 'Dacă nu, pleacă singur cu 90 de minute înainte de întrunire.', 'Trimite'))) return; ev.target.disabled = true; try { const r = await api('/api/insarcinari/meetings/' + encodeURIComponent(d.meeting_id) + '/report', { method: 'POST' }); say(body.querySelector('#insMmsg'), r.ok ? 'Raportul a plecat în grup.' : 'Raportul nu a putut fi trimis.'); } catch (e) { say(body.querySelector('#insMmsg'), e.message); } ev.target.disabled = false; };
    body.querySelector('#insPrev').onclick = () => { state.date = d.dates[i - 1]; render(); };
    body.querySelector('#insNext').onclick = () => { state.date = d.dates[i + 1]; render(); };
    body.querySelector('#insNotify').onclick = async ev => {
      const tm = state.overview.settings.test_mode;
      if (!(await ask('Trimiți mesajele acum?', tm ? 'Botul e în test: mesajele pentru ceilalți ajung în grupul de test, cu numele lor.' : 'Toți cei repartizați în această zi primesc mesajul cu butoanele.', 'Trimite'))) return;
      ev.target.disabled = true;
      try { const r = await api('/api/insarcinari/meetings/' + encodeURIComponent(d.meeting_id) + '/notify', { method: 'POST' }); say(body.querySelector('#insMmsg'), 'Trimise: ' + r.sent + (r.blocked ? ' · oprite de modul de test: ' + r.blocked : '') + (r.failed ? ' · fără Telegram sau eșuate: ' + r.failed : '') + (r.total ? '' : ' · nimeni nu mai așteaptă confirmare') + '.'); } catch (e) { say(body.querySelector('#insMmsg'), e.message); }
      ev.target.disabled = false;
    };
  }

  // ---------------- Înlocuiri ----------------
  async function renderReplacements() {
    const [{ replacements: rs }, { events }] = await Promise.all([api('/api/insarcinari/replacements'), api('/api/insarcinari/history')]);
    const pending = rs.filter(r => r.status === 'admin'), going = rs.filter(r => r.status === 'open' || r.status === 'candidate'), done = rs.filter(r => r.status === 'done' || r.status === 'cancelled');
    const head = r => esc(r.role) + ' · ' + esc(longDate(r.meeting_date).toLowerCase());
    body.innerHTML = '<div class="panel"><h3>Așteaptă aprobarea ta</h3>' + (pending.length ? pending.map(r => '<div class="flag adm"><div class="section-head"><strong>' + head(r) + '</strong>' + st('adm', 'Aprobarea ta') + '</div><p class="src">' + esc(r.candidate_name) + ' vrea să-l înlocuiască pe ' + esc(r.original_name) + ', dar nu are acest rol în registru.</p><div class="btns"><button class="admin-submit" type="button" data-approve="' + esc(r.id) + '">Aprobă înlocuirea</button><button class="action" type="button" data-reject="' + esc(r.id) + '">Respinge</button></div></div>').join('') : '<p class="empty-state">Nimic de aprobat acum.</p>') + '</div>' +
      '<div class="panel"><h3>În curs</h3><div class="rows">' + (going.length ? going.map(r => '<div class="row"><div><strong>' + head(r) + '</strong><br><small>' + esc(r.original_name) + ' caută înlocuitor · trimis la ' + r.offers + ' persoane' + (r.declined ? ', ' + r.declined + ' au refuzat' : '') + (r.status === 'candidate' ? ' · ' + esc(r.candidate_name) + ' a spus „Pot prelua” și trebuie să confirme' : '') + '</small></div>' + (r.status === 'candidate' ? st('wait', 'În așteptare') : r.uncovered ? st('bad', 'Neacoperită') : st('bad', 'Caută înlocuitor')) + '</div>').join('') : '<p class="empty-state">Nicio înlocuire în curs.</p>') + '</div></div>' +
      '<div class="panel"><h3>Înlocuiri încheiate</h3><div class="rows">' + (done.length ? done.map(r => '<div class="row"><div><strong>' + head(r) + '</strong><br><small>' + esc(r.original_name) + ' → ' + esc(r.candidate_name || '—') + ' · cerut ' + esc(when(r.requested_at)) + (r.accepted_at ? ' · preluat ' + esc(when(r.accepted_at)) : '') + (r.confirmed_at ? ' · confirmat ' + esc(when(r.confirmed_at)) : '') + (r.admin_decision === 'approved' ? ' · aprobat de tine' : '') + '</small></div>' + st('ok', 'Înlocuire confirmată') + '</div>').join('') : '<p class="empty-state">Încă nu au fost înlocuiri.</p>') + '</div></div>' +
      '<div class="panel"><h3>Istoric</h3><div class="rows">' + (events.length ? events.slice(0, 60).map(v => '<div class="row"><div><strong>' + esc(eventText(v)) + '</strong><br><small>' + esc(when(v.at)) + '</small></div></div>').join('') : '<p class="empty-state">Fără evenimente.</p>') + '</div></div><p class="subtle ins-msg" id="insRmsg" role="status"></p>';
    body.querySelectorAll('[data-approve],[data-reject]').forEach(b => b.onclick = async () => {
      const ok = !!b.dataset.approve, id = b.dataset.approve || b.dataset.reject;
      try { await api('/api/insarcinari/replacements/' + encodeURIComponent(id) + '/' + (ok ? 'approve' : 'reject'), { method: 'POST' }); render(); } catch (e) { say(body.querySelector('#insRmsg'), e.message); }
    });
  }
  const eventText = v => {
    const d = v.details || {}, p = v.person || '', r = d.role ? d.role + (d.date ? ' (' + shortDate(d.date) + ')' : '') : '';
    return ({
      plan_imported: 'PDF încărcat: ' + (d.file || '') + ' · ' + (d.meetings || 0) + ' întruniri', plan_activated: 'Grafic activat: ' + (d.file || ''), plan_draft_deleted: 'Ciornă ștearsă: ' + (d.file || ''), alias_saved: 'Nume ținut minte: „' + (d.alias || '') + '” = ' + (d.person || ''),
      confirmed: p + ' a confirmat ' + r, cannot_attend: p + ' nu poate la ' + r, candidate_accepted: p + ' vrea să preia ' + r, ineligible_request: p + ' (neeligibil) vrea să preia ' + r, offer_declined: p + ' a refuzat oferta', candidate_withdrew: p + ' a renunțat la preluare',
      replacement_confirmed: 'Înlocuire confirmată: ' + r + ', ' + (d.from || '') + ' → ' + (d.to || ''), uncovered: 'Neacoperită: ' + r, admin_approved: 'Ai aprobat înlocuirea: ' + r + ' → ' + p, admin_rejected: 'Ai respins cererea lui ' + (d.candidate || p) + ': ' + r,
      telegram_linked: p + ' și-a conectat Telegramul', telegram_unlinked: p + ' a fost deconectat de la Telegram', identity_requested: 'Cerere de identificare pentru ' + p, identity_rejected: 'Identificare respinsă pentru ' + p, group_linked: 'Grupul Telegram a fost legat', group_unlinked: 'Grupul Telegram a fost dezlegat',
      admin_linked: 'Contul tău de admin s-a conectat la bot', test_mode: 'Modul de test ' + (d.on ? 'pornit' : 'oprit'), person_test_flag: p + (d.allowed ? ' marcat de test' : ' scos din test'), manual_notify: 'Mesaje trimise manual: ' + (d.sent || 0), group_report: 'Raport trimis în grup' + (d.date ? ' pentru ' + shortDate(d.date) : ''), test_press: 'Test: buton apăsat în grup pentru ' + p
    })[v.type] || v.type;
  };

  // ---------------- Persoane și Telegram ----------------
  async function renderPeople() {
    const o = state.overview, s = o.settings, linked = o.people.filter(p => p.linked).length;
    body.innerHTML = '<div class="panel"><div class="section-head"><h3>Telegram</h3>' + (s.test_mode ? st('wait', 'Mod de test') : st('ok', 'Pentru toți')) + '</div>' +
      '<p class="subtle">' + (s.test_mode ? 'Botul scrie doar ție, grupului legat și persoanelor marcate „de test”. Mesajele pentru ceilalți ajung în grup, cu numele lor, iar butoanele de acolo se pot apăsa în locul lor. Ceilalți nu primesc nimic.' : 'Botul trimite mesajele tuturor celor conectați.') + '</p>' +
      '<div class="stats"><div class="stat"><b>' + linked + '</b><span>din ' + o.people.length + ' conectați</span></div><div class="stat"><b>' + (s.group_linked ? 'Da' : 'Nu') + '</b><span>grup legat' + (s.group_title ? ': ' + esc(s.group_title) : '') + '</span></div><div class="stat"><b>' + (s.admin_linked ? 'Da' : 'Nu') + '</b><span>tu primești rapoarte</span></div></div>' +
      (s.group_linked ? '' : '<p class="notice" style="margin-top:12px">Ca să legi grupul: adaugă botul @' + esc(s.bot) + ' în grup și scrie acolo /leaga.</p>') +
      '<div class="btns">' + (s.admin_linked ? '' : '<button class="action" type="button" id="insAdminLink">Leagă contul meu de admin</button>') + '<button class="action" type="button" id="insTest">' + (s.test_mode ? 'Pornește pentru toți' : 'Treci înapoi în test') + '</button>' + (s.group_linked ? '<button class="action" type="button" id="insUngroup">Dezleagă grupul</button>' : '') + '</div><p class="subtle ins-msg" id="insPmsg" role="status"></p></div>' +
      (o.identity_requests.length ? '<div class="panel"><h3>Cine s-a prezentat la bot</h3>' + o.identity_requests.map(q => '<div class="flag adm"><div class="section-head"><strong>Contul Telegram ' + esc(q.username ? '@' + q.username : q.telegram_name || '') + '</strong>' + st('adm', 'Aprobarea ta') + '</div><p class="src">Spune că este ' + esc(q.claimed) + '.</p><div class="btns"><button class="admin-submit" type="button" data-idok="' + esc(q.id) + '">Confirmă că e ' + esc(q.claimed) + '</button><button class="action" type="button" data-idno="' + esc(q.id) + '">Respinge</button></div></div>').join('') + '</div>' : '') +
      '<div class="panel"><div class="section-head"><h3>Registrul</h3><span class="tag">' + o.people.length + ' persoane</span></div><input class="profile-search" id="insSearch" type="search" placeholder="Caută un nume" style="margin-top:8px"><div class="rows" id="insPeople">' +
      o.people.map(p => '<div class="row" data-name="' + esc(p.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()) + '"><div><strong>' + esc(p.name) + '</strong><br><small>' + esc(p.roles.map(roleName).join(', ') || 'Fără roluri') + '</small><label class="ins-test"><input type="checkbox" data-test="' + esc(p.id) + '"' + (p.test ? ' checked' : '') + '>Persoană de test</label></div>' +
        (p.linked ? '<div class="btns ins-inline">' + st('ok', 'Conectat') + '<button class="small-action" type="button" data-unlink="' + esc(p.id) + '">Deconectează</button></div>' : p.pending ? st('wait', 'Așteaptă confirmarea') : '<button class="small-action" type="button" data-link="' + esc(p.id) + '">Copiază linkul</button>') + '</div>').join('') + '</div></div>';
    const pmsg = body.querySelector('#insPmsg');
    const copy = async (link, who) => { try { await navigator.clipboard.writeText(link); say(pmsg, 'Linkul pentru ' + who + ' e copiat. Trimite-i-l; e valabil 7 zile și merge o singură dată.'); } catch { prompt('Copiază linkul pentru ' + who + ':', link); } };
    body.querySelector('#insSearch').oninput = ev => { const q = ev.target.value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); body.querySelectorAll('#insPeople .row').forEach(r => r.hidden = !!q && !r.dataset.name.includes(q)); };
    body.querySelector('#insAdminLink')?.addEventListener('click', async () => { try { const r = await api('/api/insarcinari/admin-link', { method: 'POST' }); window.open(r.link, '_blank', 'noopener'); say(pmsg, 'Am deschis botul. Apasă Start acolo; linkul e valabil 15 minute.'); } catch (e) { say(pmsg, e.message); } });
    body.querySelector('#insTest').onclick = async () => {
      const on = !s.test_mode;
      if (!on && !(await ask('Pornești botul pentru toți?', 'De acum, toți cei conectați primesc mesajele de la 08:00 și cererile de înlocuire.', 'Pornește'))) return;
      try { await api('/api/insarcinari/settings', { method: 'POST', body: JSON.stringify({ test_mode: on }) }); render(); } catch (e) { say(pmsg, e.message); }
    };
    body.querySelector('#insUngroup')?.addEventListener('click', async () => { if (!(await ask('Dezlegi grupul?', 'Cererile de înlocuire nu mai apar acolo până îl legi din nou.', 'Dezleagă'))) return; try { await api('/api/insarcinari/settings', { method: 'POST', body: JSON.stringify({ unlink_group: true }) }); render(); } catch (e) { say(pmsg, e.message); } });
    body.querySelectorAll('[data-link]').forEach(b => b.onclick = async () => { const p = o.people.find(x => x.id === b.dataset.link); try { const r = await api('/api/insarcinari/people/' + encodeURIComponent(p.id) + '/link', { method: 'POST' }); copy(r.link, p.name); } catch (e) { say(pmsg, e.message); } });
    body.querySelectorAll('[data-unlink]').forEach(b => b.onclick = async () => { const p = o.people.find(x => x.id === b.dataset.unlink); if (!(await ask('Deconectezi Telegramul?', p.name + ' nu mai primește mesajele botului până se conectează din nou.', 'Deconectează'))) return; try { await api('/api/insarcinari/people/' + encodeURIComponent(p.id) + '/unlink', { method: 'POST' }); render(); } catch (e) { say(pmsg, e.message); } });
    body.querySelectorAll('[data-test]').forEach(c => c.onchange = async () => { try { await api('/api/insarcinari/people/' + encodeURIComponent(c.dataset.test) + '/test', { method: 'POST', body: JSON.stringify({ allowed: c.checked }) }); say(pmsg, 'Salvat.'); } catch (e) { c.checked = !c.checked; say(pmsg, e.message); } });
    body.querySelectorAll('[data-idok],[data-idno]').forEach(b => b.onclick = async () => { const ok = !!b.dataset.idok; try { await api('/api/insarcinari/identity/' + encodeURIComponent(b.dataset.idok || b.dataset.idno) + '/' + (ok ? 'approve' : 'reject'), { method: 'POST' }); render(); } catch (e) { say(pmsg, e.message); } });
  }

  return { show: () => render() };
}
