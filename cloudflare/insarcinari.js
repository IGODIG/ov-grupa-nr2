// OV – Grupa Nr. 2 · Modulul Însărcinări
// Import PDF verificat → program activ → Telegram la 08:00 → confirmare sau înlocuire → istoric.
// Folosește numai tabelele assignment_* (registrul separat de 22 de persoane), nu group_members.

const TZ = 'Europe/Chisinau';
const BOT_USERNAME_DEFAULT = 'OrheiVest_bot';
const API_URL_DEFAULT = 'https://ov-grupa-nr2-api.igdigori.workers.dev';
const NOTIFY_FROM = 8 * 60, NOTIFY_UNTIL = 9 * 60;   // 08:00–08:59 ora Chișinăului (reia dacă un minut lipsește)
const REPORT_FROM = 12 * 60, REPORT_UNTIL = 13 * 60; // raportul pentru admin în ziua întrunirii
// Raportul în grup cu 90 de minute înainte. PDF-ul nu are ora, așa că folosim orele obișnuite ale întrunirilor.
const MEETING_TIME = { 3: '18:30', 6: '17:00' }; // miercuri, sâmbătă
const GROUP_REPORT_BEFORE = 90;
// Rolurile din timpul întrunirii se exclud între ele; celelalte se pot cumula (decizie implicită, vezi docs).
const DURING_MEETING = new Set(['order_entry', 'order_hall', 'microphone', 'stage', 'sound']);

export const STATUS_LABELS = {
  unconfirmed: 'Neconfirmat', confirmed: 'Confirmat', cannot: 'Nu poate participa', seeking: 'Caută înlocuitor',
  request_sent: 'Solicitare trimisă', candidate_interested: 'Înlocuitor interesat', awaiting_confirmation: 'În așteptarea confirmării',
  needs_admin: 'Necesită aprobarea administratorului', replaced: 'Înlocuire confirmată', rejected: 'Solicitare respinsă', uncovered: 'Însărcinare neacoperită'
};

// ---------------- utilitare ----------------
const nowIso = () => new Date().toISOString();
const uid = () => crypto.randomUUID();
const tzParts = d => { const o = {}; for (const x of new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d)) if (x.type !== 'literal') o[x.type] = x.value; return o; };
export const localDate = d => { const p = tzParts(d); return p.year + '-' + p.month + '-' + p.day; };
export const localMinute = d => { const p = tzParts(d); return Number(p.hour) * 60 + Number(p.minute); };
// Momentul exact (UTC) pentru o dată și o oră din Chișinău, cu ora de vară inclusă.
const zonedInstant = (date, time) => { const [y, m, d] = date.split('-').map(Number), [hh, mm] = time.split(':').map(Number), target = Date.UTC(y, m - 1, d, hh, mm); let g = target; for (let i = 0; i < 3; i++) { const p = tzParts(new Date(g)); g += target - Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute); } return new Date(g); };
const weekday = date => new Date(date + 'T12:00:00Z').getUTCDay();
const MONTHS = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
const DAYS = ['duminică', 'luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă'];
// „Digori Igor” → „Igor”: în registru numele de familie vine primul.
const firstName = n => { const w = String(n || '').trim().split(/\s+/); return w.length > 1 ? w.slice(1).join(' ') : (w[0] || ''); };
const peopleCount = n => n === 1 ? '1 persoană eligibilă' : n + (n % 100 === 0 || n % 100 >= 20 ? ' de' : '') + ' persoane eligibile';
const roleDate = en => '📌 ' + en.role + ', 📅 ' + niceDate(en.meeting_date);
const roleDateP = en => '📌 ' + en.role + ' (📅 ' + niceDate(en.meeting_date) + ')';
const STATUS_ICON = { confirmed: '✅', unconfirmed: '⏳', replaced: '🎉', uncovered: '🚨', cannot: '❌' };
export const niceDate = iso => { const [y, m, d] = iso.split('-').map(Number); const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); return DAYS[w] + ', ' + d + ' ' + MONTHS[m - 1]; };
export const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').trim().replace(/\s+/g, ' ');
const realDate = s => { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false; const [y, m, d] = s.split('-').map(Number), x = new Date(Date.UTC(y, m - 1, d)); return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d; };
const realTime = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
const enc = new TextEncoder();
const b64url = a => btoa(String.fromCharCode(...new Uint8Array(a))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randCode = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return b64url(a); };
const sha = async x => b64url(await crypto.subtle.digest('SHA-256', enc.encode(x)));
const all = async (e, sql, ...p) => (await e.DB.prepare(sql).bind(...p).all()).results;
const one = (e, sql, ...p) => e.DB.prepare(sql).bind(...p).first();
const run = (e, sql, ...p) => e.DB.prepare(sql).bind(...p).run();
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

const getSetting = async (e, k) => (await one(e, 'SELECT setting_value v FROM telegram_bot_settings WHERE setting_key=?', k))?.v ?? null;
const setSetting = (e, k, v) => run(e, "INSERT INTO telegram_bot_settings(setting_key,setting_value,updated_at) VALUES(?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=excluded.updated_at", k, String(v));
const testMode = async e => (await getSetting(e, 'assign_test_mode')) !== '0'; // pornit implicit
const botName = e => e.TELEGRAM_BOT_USERNAME || BOT_USERNAME_DEFAULT;

const logEvent = (e, type, details, ids = {}) => run(e, 'INSERT INTO assignment_monitor_events(id,plan_id,meeting_id,person_id,event_type,details_json,created_at) VALUES(?,?,?,?,?,?,?)', uid(), ids.plan || null, ids.meeting || null, ids.person || null, type, JSON.stringify(details || {}), nowIso());

// ---------------- Telegram ----------------
export async function tg(e, method, body) {
  if (!e.TELEGRAM_BOT_TOKEN) throw new Error('Tokenul botului lipsește');
  const r = await fetch('https://api.telegram.org/bot' + e.TELEGRAM_BOT_TOKEN + '/' + method, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ ok: false, description: 'HTTP ' + r.status }));
  if (!j.ok) throw new Error('Telegram ' + method + ': ' + (j.description || r.status));
  return j.result;
}
const kb = rows => ({ inline_keyboard: rows });

async function adminChats(e) { return (await all(e, 'SELECT private_chat_id c, telegram_user_id u FROM telegram_admin_accounts WHERE active=1')); }
async function isAdminTg(e, tgUserId) { return !!(await one(e, 'SELECT 1 FROM telegram_admin_accounts WHERE telegram_user_id=? AND active=1', String(tgUserId))); }
async function personByTg(e, tgUserId) { return one(e, 'SELECT p.id,p.full_name,p.test_allowed,a.private_chat_id chat FROM assignment_monitor_telegram_accounts a JOIN assignment_people p ON p.id=a.person_id WHERE a.telegram_user_id=? AND a.active=1 AND p.active=1', String(tgUserId)); }
async function personChat(e, personId) { return one(e, 'SELECT a.private_chat_id chat,p.test_allowed,p.full_name FROM assignment_monitor_telegram_accounts a JOIN assignment_people p ON p.id=a.person_id WHERE a.person_id=? AND a.active=1', personId); }

// În modul de test, botul scrie din proprie inițiativă doar adminului, grupului legat și persoanelor marcate „de test”.
async function mayDeliver(e, chatId) {
  if (!(await testMode(e))) return true;
  const c = String(chatId);
  if ((await adminChats(e)).some(a => String(a.c) === c)) return true;
  if ((await getSetting(e, 'assign_group_chat_id')) === c) return true;
  return !!(await one(e, 'SELECT 1 FROM assignment_monitor_telegram_accounts a JOIN assignment_people p ON p.id=a.person_id WHERE a.private_chat_id=? AND a.active=1 AND p.test_allowed=1', c));
}

// În modul de test, un mesaj personal pentru cineva care nu e „de test” (sau nu are Telegram) ajunge în grupul legat,
// cu numele persoanei pentru care era. Așa se văd toate mesajele odată, fără să scrie nimănui altcuiva.
async function testRedirect(e, chatId, personId) {
  if (!personId || !(await testMode(e))) return null;
  if (chatId && (await mayDeliver(e, chatId))) return null;
  const g = await getSetting(e, 'assign_group_chat_id'); if (!g) return null;
  const p = await one(e, 'SELECT full_name FROM assignment_people WHERE id=?', personId);
  return { chat: g, name: p?.full_name || personId };
}

// Trimite o singură dată pentru aceeași cheie; jurnalizează trimis / eșuat / blocat de modul de test.
export async function notify(e, key, kind, chatId, text, markup, meta = {}) {
  const rd = await testRedirect(e, chatId, meta.person);
  if (rd) { chatId = rd.chat; text = '🧪 TEST · mesaj pentru ' + rd.name + '\n\n' + text; }
  const nid = uid();
  const ins = await run(e, "INSERT OR IGNORE INTO assignment_notifications(id,dedupe_key,kind,chat_id,person_id,entry_id,status,created_at) VALUES(?,?,?,?,?,?,'pending',?)", nid, key, kind, chatId ? String(chatId) : null, meta.person || null, meta.entry || null, nowIso());
  if (!ins.meta?.changes) return { duplicate: true };
  if (!chatId) { await run(e, "UPDATE assignment_notifications SET status='failed',error_text=? WHERE id=?", meta.reason || 'Fără cont Telegram conectat', nid); return { ok: false }; }
  if (!(await mayDeliver(e, chatId))) { await run(e, "UPDATE assignment_notifications SET status='blocked',error_text='Mod de test: destinatar nepermis' WHERE id=?", nid); return { blocked: true }; }
  try {
    const payload = { chat_id: chatId, text, reply_markup: markup || undefined, disable_web_page_preview: true };
    let m;
    try { m = await tg(e, 'sendMessage', payload); }
    catch (err) { // Telegram limitează ritmul (mai ales în grupuri): o singură reîncercare, dacă pauza cerută e scurtă
      const wait = Number((String(err.message).match(/retry after (\d+)/) || [])[1]);
      if (!wait || wait > 10) throw err;
      await new Promise(res => setTimeout(res, wait * 1000 + 300));
      m = await tg(e, 'sendMessage', payload);
    }
    await run(e, "UPDATE assignment_notifications SET status='sent',sent_at=?,telegram_message_id=? WHERE id=?", nowIso(), m?.message_id ?? null, nid);
    return { ok: true, message_id: m?.message_id, chat_id: String(chatId), redirected: !!rd };
  } catch (err) {
    await run(e, "UPDATE assignment_notifications SET status='failed',error_text=? WHERE id=?", String(err.message || err).slice(0, 400), nid);
    return { ok: false };
  }
}
async function notifyAdmins(e, key, text, markup) { for (const a of await adminChats(e)) await notify(e, key + ':' + a.c, 'admin', a.c, text, markup); }
async function postGroup(e, key, text, markup) { const g = await getSetting(e, 'assign_group_chat_id'); if (!g) return null; return notify(e, key, 'group', g, text, markup); }
async function safeEdit(e, chatId, messageId, text, markup) { if (!chatId || !messageId) return; try { await tg(e, 'editMessageText', { chat_id: chatId, message_id: messageId, text, reply_markup: markup || kb([]) }); } catch { /* mesajul poate fi prea vechi sau neschimbat */ } }
async function reply(e, chatId, text, markup) { try { await tg(e, 'sendMessage', { chat_id: chatId, text, reply_markup: markup || undefined }); } catch { } }

// ---------------- registrul și potrivirea numelor ----------------
async function registry(e) {
  const rows = await all(e, 'SELECT p.id,p.full_name,p.normalized_name,p.test_allowed,r.role_id FROM assignment_people p LEFT JOIN assignment_person_roles r ON r.person_id=p.id WHERE p.active=1 ORDER BY p.full_name');
  const people = new Map();
  for (const r of rows) { if (!people.has(r.id)) people.set(r.id, { id: r.id, name: r.full_name, norm: r.normalized_name || norm(r.full_name), test: !!r.test_allowed, roles: new Set() }); if (r.role_id) people.get(r.id).roles.add(r.role_id); }
  const aliases = await all(e, 'SELECT alias_normalized a, person_id p FROM assignment_person_aliases');
  return { people, aliases };
}
const NOISE = new Set(['om', 'de', 'ordine', 'intrare', 'sala', 'microfon', 'scena', 'pupitru', 'sonorizare', 'prezenta', 'la', 'intruniri', 'intrunire', 'garderoba', 'aerisire', 'deschidere', 'regatului', 'data', 'si', 'fr', 'frate', 'sora']);

// Împarte textul unei celule în nume: potriviri exacte (ambele ordini) și aliasuri; restul devine „necunoscut” sau „neclar”.
export function matchCell(text, reg) {
  const words = norm(String(text).replace(/\n/g, ' ')).split(' ').filter(w => w && !NOISE.has(w));
  const variants = [];
  for (const p of reg.people.values()) { const t = p.norm.split(' '); variants.push({ id: p.id, t }); if (t.length > 1) variants.push({ id: p.id, t: t.slice().reverse() }); }
  for (const a of reg.aliases) variants.push({ id: a.p, t: a.a.split(' '), alias: true });
  const found = []; let i = 0, chunk = [];
  const flush = () => { if (!chunk.length) return; const toks = chunk.slice(); chunk = []; const cand = [...reg.people.values()].filter(p => p.norm.split(' ').some(t => toks.includes(t))).map(p => p.id); found.push({ raw: toks.join(' '), person_id: null, candidates: cand, flag: cand.length > 1 ? 'ambiguous' : 'unknown' }); };
  while (i < words.length) {
    let best = null;
    for (const v of variants) if (v.t.length && v.t.every((w, j) => words[i + j] === w) && (!best || v.t.length > best.t.length)) best = v;
    if (best) { flush(); found.push({ raw: words.slice(i, i + best.t.length).join(' '), person_id: best.id, candidates: [best.id], flag: null }); i += best.t.length; } else { chunk.push(words[i]); i++; }
  }
  flush();
  return found;
}

// Construiește elementele ciornei: un element pentru fiecare nume găsit într-o celulă (rol × dată).
function buildItems(meetings, reg) {
  const items = [];
  for (const m of meetings) for (const c of m.cells) {
    const found = matchCell(c.text, reg);
    found.forEach((f, n) => {
      const it = { key: m.date + '|' + c.role_id + '|' + n, date: m.date, role_id: c.role_id, raw: f.raw, source_text: c.text, person_id: f.person_id, candidates: f.candidates, flag: f.flag, decision: null };
      if (it.person_id && !reg.people.get(it.person_id)?.roles.has(it.role_id)) it.flag = 'ineligible';
      items.push(it);
    });
  }
  return items;
}
const itemOpen = it => (it.flag === 'unknown' || it.flag === 'ambiguous') ? !it.decision : it.flag === 'ineligible' ? !it.decision : false;

// ---------------- API pentru administrator ----------------
export async function api(r, e, u, p) {
  if (u.role !== 'admin') return json({ error: 'Interzis' }, 403);
  const m = r.method, seg = p.replace(/^\/api\/insarcinari\/?/, '').split('/').map(decodeURIComponent);
  const body = async () => { const t = await r.text(); if (t.length > 2_000_000) throw Object.assign(new Error('Fișier prea mare'), { status: 413 }); return t ? JSON.parse(t) : {}; };

  if (seg[0] === 'overview' && m === 'GET') return json(await overview(e));
  if (seg[0] === 'import' && m === 'POST') return json(...(await importPlan(e, u, await body())));
  if (seg[0] === 'plans' && seg[1]) {
    const plan = await one(e, 'SELECT * FROM assignment_schedule_plans WHERE id=?', seg[1]);
    if (!plan) return json({ error: 'Graficul nu există.' }, 404);
    if (!seg[2] && m === 'GET') return json(await planView(e, plan));
    if (!seg[2] && m === 'DELETE') {
      if (plan.status !== 'draft') return json({ error: 'Doar o ciornă se poate șterge. Graficele active rămân în istoric.' }, 409);
      await run(e, "DELETE FROM assignment_schedule_plans WHERE id=? AND status='draft'", plan.id);
      await logEvent(e, 'plan_draft_deleted', { file: plan.source_filename });
      return json({ ok: true });
    }
    if (seg[2] === 'resolve' && m === 'POST') return json(...(await resolveItem(e, plan, await body())));
    if (seg[2] === 'activate' && m === 'POST') return json(...(await activatePlan(e, u, plan)));
  }
  if (seg[0] === 'meetings' && !seg[1] && m === 'GET') return json(await meetingsView(e, new URL(r.url).searchParams.get('date')));
  if (seg[0] === 'meetings' && seg[2] === 'notify' && m === 'POST') return json(...(await notifyMeetingNow(e, seg[1])));
  if (seg[0] === 'meetings' && seg[2] === 'report' && m === 'POST') return json(...(await groupReport(e, seg[1], 'rep-now:' + seg[1] + ':' + Math.floor(Date.now() / 60000))));
  if (seg[0] === 'replacements' && !seg[1] && m === 'GET') return json(await replacementsView(e));
  if (seg[0] === 'replacements' && seg[1] && (seg[2] === 'approve' || seg[2] === 'reject') && m === 'POST') return json(...(await adminDecision(e, seg[1], seg[2] === 'approve', 'app')));
  if (seg[0] === 'people' && seg[1] && seg[2] === 'link' && m === 'POST') {
    const person = await one(e, 'SELECT id,full_name FROM assignment_people WHERE id=? AND active=1', seg[1]);
    if (!person) return json({ error: 'Persoana nu există.' }, 404);
    const code = randCode(18), exp = new Date(Date.now() + 7 * 864e5).toISOString();
    await run(e, 'INSERT INTO assignment_link_codes(id,person_id,code_hash,expires_at,created_at) VALUES(?,?,?,?,?)', uid(), person.id, await sha(code), exp, nowIso());
    return json({ ok: true, link: 'https://t.me/' + botName(e) + '?start=p_' + code, expires_at: exp });
  }
  if (seg[0] === 'people' && seg[1] && seg[2] === 'test' && m === 'POST') {
    const b = await body(); const x = await run(e, 'UPDATE assignment_people SET test_allowed=? WHERE id=?', b.allowed ? 1 : 0, seg[1]);
    if (!x.meta?.changes) return json({ error: 'Persoana nu există.' }, 404);
    await logEvent(e, 'person_test_flag', { allowed: !!b.allowed }, { person: seg[1] });
    return json({ ok: true });
  }
  if (seg[0] === 'people' && seg[1] && seg[2] === 'unlink' && m === 'POST') {
    await run(e, 'DELETE FROM assignment_monitor_telegram_accounts WHERE person_id=?', seg[1]);
    await logEvent(e, 'telegram_unlinked', {}, { person: seg[1] });
    return json({ ok: true });
  }
  if (seg[0] === 'identity' && seg[1] && (seg[2] === 'approve' || seg[2] === 'reject') && m === 'POST') return json(...(await identityDecision(e, seg[1], seg[2] === 'approve')));
  if (seg[0] === 'settings' && m === 'POST') {
    const b = await body();
    if ('test_mode' in b) { await setSetting(e, 'assign_test_mode', b.test_mode ? '1' : '0'); await logEvent(e, 'test_mode', { on: !!b.test_mode }); }
    if (b.unlink_group) { await run(e, "DELETE FROM telegram_bot_settings WHERE setting_key='assign_group_chat_id'"); await logEvent(e, 'group_unlinked', {}); }
    return json({ ok: true });
  }
  if (seg[0] === 'admin-link' && m === 'POST') {
    const code = randCode(18), exp = new Date(Date.now() + 15 * 6e4).toISOString();
    await run(e, 'INSERT INTO telegram_admin_link_codes(id,admin_user_id,code_hash,expires_at) VALUES(?,?,?,?)', uid(), u.id, await sha(code), exp);
    return json({ ok: true, link: 'https://t.me/' + botName(e) + '?start=a_' + code, expires_at: exp });
  }
  if (seg[0] === 'history' && m === 'GET') {
    const ev = await all(e, 'SELECT v.event_type,v.details_json,v.created_at,p.full_name person FROM assignment_monitor_events v LEFT JOIN assignment_people p ON p.id=v.person_id ORDER BY v.created_at DESC LIMIT 200');
    return json({ events: ev.map(x => ({ type: x.event_type, at: x.created_at, person: x.person, details: JSON.parse(x.details_json || '{}') })) });
  }
  return json({ error: 'Rută inexistentă' }, 404);
}

async function overview(e) {
  const reg = await registry(e);
  const roles = await all(e, 'SELECT id,role_name name,sort_order FROM assignment_role_catalog WHERE active=1 ORDER BY sort_order');
  const linked = new Set((await all(e, 'SELECT person_id FROM assignment_monitor_telegram_accounts WHERE active=1')).map(x => x.person_id));
  const pendingId = await all(e, "SELECT i.id,i.username,i.telegram_name,i.created_at,p.full_name claimed,p.id person_id FROM assignment_identity_requests i JOIN assignment_people p ON p.id=i.claimed_person_id WHERE i.status='pending' ORDER BY i.created_at");
  const plans = await all(e, "SELECT p.id,p.title,p.source_filename,p.period_start,p.period_end,p.status,p.created_at,p.approved_at,(SELECT COUNT(*) FROM assignment_schedule_meetings m WHERE m.plan_id=p.id AND m.source_status<>'cancelled') meetings FROM assignment_schedule_plans p ORDER BY p.created_at DESC LIMIT 50");
  const people = [...reg.people.values()].map(p => ({ id: p.id, name: p.name, roles: roles.filter(r => p.roles.has(r.id)).map(r => r.id), linked: linked.has(p.id), test: p.test, pending: pendingId.some(x => x.person_id === p.id) }));
  return {
    roles, people, plans, identity_requests: pendingId,
    settings: { test_mode: await testMode(e), group_linked: !!(await getSetting(e, 'assign_group_chat_id')), group_title: await getSetting(e, 'assign_group_title'), admin_linked: (await adminChats(e)).length > 0, bot: botName(e) },
    status_labels: STATUS_LABELS
  };
}

// Clientul trimite textul extras din PDF, pe celule (dată × rol), plus fișierul ca text original. Serverul verifică numele.
async function importPlan(e, u, b) {
  const file = String(b.source_filename || '').slice(0, 200);
  const meetings = Array.isArray(b.meetings) ? b.meetings : [];
  if (!file || !meetings.length) return [{ error: 'N-am găsit nicio dată în PDF. Verifică dacă e graficul cu tabel și text selectabil.' }, 400];
  if (meetings.length > 200) return [{ error: 'Prea multe date într-un singur PDF.' }, 400];
  const roles = new Set((await all(e, 'SELECT id FROM assignment_role_catalog WHERE active=1')).map(x => x.id));
  const seen = new Set(), clean = [];
  for (const mt of meetings) {
    if (!realDate(mt.date)) return [{ error: 'Dată invalidă în PDF: ' + String(mt.date).slice(0, 20) }, 400];
    if (seen.has(mt.date)) return [{ error: 'Data ' + mt.date + ' apare de două ori în PDF. Verifică documentul.' }, 400];
    seen.add(mt.date);
    const cells = (Array.isArray(mt.cells) ? mt.cells : []).filter(c => roles.has(c.role_id) && String(c.text || '').trim()).map(c => ({ role_id: c.role_id, text: String(c.text).slice(0, 300) }));
    clean.push({ date: mt.date, time: realTime(mt.time) ? mt.time : null, cells });
  }
  clean.sort((a, z) => a.date.localeCompare(z.date));
  const reg = await registry(e), items = buildItems(clean, reg);
  const pid = uid(), warnings = (Array.isArray(b.warnings) ? b.warnings : []).map(x => String(x).slice(0, 200)).slice(0, 20);
  await run(e, "INSERT INTO assignment_schedule_plans(id,title,source_filename,period_start,period_end,status,notes_json,raw_json,items_json,uploaded_by,created_at) VALUES(?,?,?,?,?,'draft',?,?,?,?,?)",
    pid, 'Graficul însărcinărilor', file, clean[0].date, clean[clean.length - 1].date, JSON.stringify(warnings), JSON.stringify({ meetings: clean, pages: b.pages || null }), JSON.stringify(items), u.id, nowIso());
  await logEvent(e, 'plan_imported', { file, meetings: clean.length, items: items.length, open: items.filter(itemOpen).length }, { plan: pid });
  return [await planView(e, await one(e, 'SELECT * FROM assignment_schedule_plans WHERE id=?', pid)), 201];
}

async function planView(e, plan) {
  const reg = await registry(e), roles = await all(e, 'SELECT id,role_name name,sort_order FROM assignment_role_catalog WHERE active=1 ORDER BY sort_order');
  const raw = JSON.parse(plan.raw_json || '{"meetings":[]}'), items = JSON.parse(plan.items_json || '[]');
  const name = id => reg.people.get(id)?.name || null;
  let overlap = [];
  if (plan.status === 'draft') overlap = await all(e, "SELECT DISTINCT p.id,p.source_filename FROM assignment_schedule_plans p JOIN assignment_schedule_meetings m ON m.plan_id=p.id WHERE p.status='approved' AND m.source_status<>'cancelled' AND m.meeting_date IN (SELECT value FROM json_each(?))", JSON.stringify(raw.meetings.map(x => x.date)));
  return {
    plan: { id: plan.id, file: plan.source_filename, status: plan.status, period_start: plan.period_start, period_end: plan.period_end, created_at: plan.created_at, warnings: JSON.parse(plan.notes_json || '[]') },
    roles,
    meetings: raw.meetings.map(mt => ({ date: mt.date, time: mt.time, blank: !items.some(i => i.date === mt.date) })),
    items: items.map(i => ({ ...i, person: name(i.decision?.person_id ?? i.person_id), candidate_names: (i.candidates || []).map(c => ({ id: c, name: name(c) })), open: itemOpen(i) })),
    open_count: items.filter(itemOpen).length,
    overlap,
    people: [...reg.people.values()].map(p => ({ id: p.id, name: p.name, roles: [...p.roles] }))
  };
}

async function resolveItem(e, plan, b) {
  if (plan.status !== 'draft') return [{ error: 'Graficul nu mai e ciornă.' }, 409];
  // O ciornă fără datele citite din PDF (din versiunea veche a modulului) nu se poate activa.
  if (!plan.raw_json) return [{ error: 'Această ciornă e din versiunea veche și nu are datele din PDF. Șterge-o și încarcă PDF-ul din nou.' }, 409];
  const items = JSON.parse(plan.items_json || '[]'), it = items.find(x => x.key === b.key);
  if (!it) return [{ error: 'Elementul nu există.' }, 404];
  const reg = await registry(e);
  if (b.action === 'ignore') it.decision = { person_id: null, ignored: true };
  else if (b.action === 'keep' && it.flag === 'ineligible') it.decision = { person_id: it.person_id, keep_ineligible: true };
  else if (b.action === 'person') {
    const p = reg.people.get(String(b.person_id || ''));
    if (!p) return [{ error: 'Alege o persoană din registru.' }, 400];
    it.decision = { person_id: p.id, keep_ineligible: !p.roles.has(it.role_id) };
    if (b.remember && it.raw && (it.flag === 'unknown' || it.flag === 'ambiguous')) {
      await run(e, "INSERT INTO assignment_person_aliases(alias_normalized,person_id,source_label) VALUES(?,?,'Import PDF') ON CONFLICT(alias_normalized) DO UPDATE SET person_id=excluded.person_id", norm(it.raw), p.id);
      await logEvent(e, 'alias_saved', { alias: it.raw, person: p.name }, { plan: plan.id, person: p.id });
    }
  } else if (b.action === 'undo') it.decision = null;
  else return [{ error: 'Acțiune necunoscută.' }, 400];
  await run(e, "UPDATE assignment_schedule_plans SET items_json=? WHERE id=? AND status='draft'", JSON.stringify(items), plan.id);
  return [await planView(e, await one(e, 'SELECT * FROM assignment_schedule_plans WHERE id=?', plan.id))];
}

async function activatePlan(e, u, plan) {
  if (plan.status !== 'draft') return [{ error: 'Graficul nu mai e ciornă.' }, 409];
  if (!plan.raw_json) return [{ error: 'Această ciornă e din versiunea veche și nu are datele din PDF. Șterge-o și încarcă PDF-ul din nou.' }, 409];
  const items = JSON.parse(plan.items_json || '[]'), raw = JSON.parse(plan.raw_json || '{"meetings":[]}');
  const open = items.filter(itemOpen);
  if (open.length) return [{ error: 'Mai sunt ' + open.length + ' nume de verificat.', open: open.length }, 409];
  const dates = raw.meetings.map(x => x.date), now = nowIso();
  const stm = [];
  // Întrunirile din graficele active pentru aceleași zile trec în istoric (nu se șterg).
  stm.push(e.DB.prepare("UPDATE assignment_schedule_meetings SET source_status='cancelled' WHERE source_status<>'cancelled' AND meeting_date IN (SELECT value FROM json_each(?)) AND plan_id IN (SELECT id FROM assignment_schedule_plans WHERE status='approved')").bind(JSON.stringify(dates)));
  const meetIds = {};
  for (const mt of raw.meetings) {
    const mid = uid(); meetIds[mt.date] = mid;
    const has = items.some(i => i.date === mt.date && (i.decision?.person_id ?? i.person_id) && !i.decision?.ignored);
    stm.push(e.DB.prepare('INSERT INTO assignment_schedule_meetings(id,plan_id,meeting_date,meeting_time,source_status) VALUES(?,?,?,?,?)').bind(mid, plan.id, mt.date, mt.time || null, has ? 'scheduled' : 'blank'));
  }
  const seen = new Set();
  for (const it of items) {
    if (it.decision?.ignored) continue;
    const pid = it.decision?.person_id ?? it.person_id; if (!pid) continue;
    const k = it.date + '|' + it.role_id + '|' + pid; if (seen.has(k)) continue; seen.add(k);
    const v = (it.flag === 'ineligible' || it.decision?.keep_ineligible) ? 'ineligible' : 'eligible';
    stm.push(e.DB.prepare("INSERT INTO assignment_schedule_entries(id,meeting_id,role_id,person_id,source_name,validation_status,validation_note,current_person_id,status,status_at) VALUES(?,?,?,?,?,?,?,?,'unconfirmed',?)").bind(uid(), meetIds[it.date], it.role_id, pid, it.source_text || it.raw || '', v, v === 'ineligible' ? 'Păstrat de administrator' : null, pid, now));
  }
  stm.push(e.DB.prepare("UPDATE assignment_schedule_plans SET status='approved',approved_at=?,approved_by=? WHERE id=? AND status='draft'").bind(now, u.id, plan.id));
  stm.push(e.DB.prepare("UPDATE assignment_schedule_plans SET status='archived' WHERE status='approved' AND id<>? AND NOT EXISTS (SELECT 1 FROM assignment_schedule_meetings m WHERE m.plan_id=assignment_schedule_plans.id AND m.source_status<>'cancelled')").bind(plan.id));
  await e.DB.batch(stm);
  await carryOver(e);
  await logEvent(e, 'plan_activated', { file: plan.source_filename, meetings: raw.meetings.length, entries: seen.size }, { plan: plan.id });
  return [{ ok: true, id: plan.id, entries: seen.size }];
}

const ENTRY_SQL = `SELECT x.id,x.role_id,r.role_name role,r.sort_order,x.person_id,o.full_name original_name,x.current_person_id,c.full_name current_name,x.status,x.status_at,x.validation_status,m.id meeting_id,m.meeting_date,m.meeting_time
  FROM assignment_schedule_entries x JOIN assignment_schedule_meetings m ON m.id=x.meeting_id JOIN assignment_schedule_plans pl ON pl.id=m.plan_id
  JOIN assignment_role_catalog r ON r.id=x.role_id JOIN assignment_people o ON o.id=x.person_id LEFT JOIN assignment_people c ON c.id=x.current_person_id`;
const ACTIVE = "pl.status='approved' AND m.source_status='scheduled'";

async function meetingsView(e, date) {
  const dates = (await all(e, `SELECT m.meeting_date d,m.id FROM assignment_schedule_meetings m JOIN assignment_schedule_plans pl ON pl.id=m.plan_id WHERE ${ACTIVE} ORDER BY m.meeting_date`));
  const today = localDate(new Date());
  const pick = date && dates.find(x => x.d === date) ? date : (dates.find(x => x.d >= today) || dates[dates.length - 1])?.d;
  const entries = pick ? await all(e, `${ENTRY_SQL} WHERE ${ACTIVE} AND m.meeting_date=? ORDER BY r.sort_order,o.full_name`, pick) : [];
  const linked = new Set((await all(e, 'SELECT person_id FROM assignment_monitor_telegram_accounts WHERE active=1')).map(x => x.person_id));
  return { dates: dates.map(x => x.d), date: pick || null, meeting_id: dates.find(x => x.d === pick)?.id || null, entries: entries.map(x => ({ ...x, label: STATUS_LABELS[x.status] || x.status, linked: linked.has(x.current_person_id) })) };
}

async function replacementsView(e) {
  const rows = await all(e, `SELECT q.*,r.role_name role,m.meeting_date,o.full_name original_name,c.full_name candidate_name,
    (SELECT COUNT(*) FROM assignment_replacement_offers f WHERE f.replacement_id=q.id) offers,
    (SELECT COUNT(*) FROM assignment_replacement_offers f WHERE f.replacement_id=q.id AND f.response='declined') declined
    FROM assignment_replacements q JOIN assignment_schedule_entries x ON x.id=q.entry_id JOIN assignment_schedule_meetings m ON m.id=x.meeting_id
    JOIN assignment_role_catalog r ON r.id=x.role_id JOIN assignment_people o ON o.id=q.original_person_id LEFT JOIN assignment_people c ON c.id=q.candidate_person_id
    ORDER BY q.requested_at DESC LIMIT 100`);
  return { replacements: rows };
}

// ---------------- notificarea de la 08:00 ----------------
function dayMessage(entry) {
  const fn = firstName(entry.current_name);
  return '☀️ Bună dimineața' + (fn ? ', ' + fn : '') + '!\n\nAstăzi ai o însărcinare la întrunire:\n\n📌 Responsabilitate: ' + entry.role + '\n📅 Data: ' + niceDate(entry.meeting_date) + (entry.meeting_time ? ', ' + entry.meeting_time : '') + '\n\nTe rugăm să confirmi dacă poți. 🙏';
}
const dayButtons = entryId => kb([[{ text: '✅ Voi fi prezent', callback_data: 'c:' + entryId }], [{ text: '🔄 Nu pot — caut înlocuitor', callback_data: 'x:' + entryId }]]);

async function sendDayNotices(e, date, keyPrefix) {
  const entries = await all(e, `${ENTRY_SQL} WHERE ${ACTIVE} AND m.meeting_date=? AND x.status IN ('unconfirmed') ORDER BY r.sort_order`, date);
  let sent = 0, blocked = 0, failed = 0, missing = [];
  for (const en of entries) {
    const acc = await personChat(e, en.current_person_id);
    const res = await notify(e, keyPrefix + ':' + en.role_id + ':' + en.current_person_id, 'day', acc?.chat || null, dayMessage(en), dayButtons(en.id), { person: en.current_person_id, entry: en.id, reason: 'Fără cont Telegram conectat' });
    if (res.ok) sent++; else if (res.blocked) blocked++; else if (!res.duplicate) { failed++; if (!acc) missing.push(en.current_name); }
  }
  return { total: entries.length, sent, blocked, failed, missing };
}

async function notifyMeetingNow(e, meetingId) {
  const mt = await one(e, `SELECT m.meeting_date d FROM assignment_schedule_meetings m JOIN assignment_schedule_plans pl ON pl.id=m.plan_id WHERE m.id=? AND ${ACTIVE}`, meetingId);
  if (!mt) return [{ error: 'Întrunirea nu e în graficul activ.' }, 404];
  const res = await sendDayNotices(e, mt.d, 'now:' + Math.floor(Date.now() / 60000));
  await logEvent(e, 'manual_notify', res, { meeting: meetingId });
  return [{ ok: true, ...res, test_mode: await testMode(e) }];
}

// Raport public în grup: cine e confirmat, cine încă nu, ce înlocuiri se caută (cu buton „Eu aș putea”).
async function groupReport(e, meetingId, key) {
  const m = await one(e, `SELECT m.id,m.meeting_date d,m.meeting_time t FROM assignment_schedule_meetings m JOIN assignment_schedule_plans pl ON pl.id=m.plan_id WHERE m.id=? AND ${ACTIVE}`, meetingId);
  if (!m) return [{ error: 'Întrunirea nu e în graficul activ.' }, 404];
  const entries = await all(e, `${ENTRY_SQL} WHERE m.id=? ORDER BY r.sort_order`, meetingId);
  if (!entries.length) return [{ error: 'Întrunirea nu are repartizări.' }, 409];
  const time = m.t || MEETING_TIME[weekday(m.d)] || '';
  const ok = entries.filter(x => ['confirmed', 'replaced'].includes(x.status)), wait = entries.filter(x => x.status === 'unconfirmed');
  const open = await all(e, "SELECT q.id,q.entry_id FROM assignment_replacements q JOIN assignment_schedule_entries x ON x.id=q.entry_id WHERE x.meeting_id=? AND q.status='open'", meetingId);
  const seeking = entries.filter(x => !ok.includes(x) && !wait.includes(x));
  const line = x => '• ' + x.role + ': ' + x.current_name;
  const text = ['📋 Raport însărcinări', '📅 ' + niceDate(m.d) + (time ? ' · 🕔 ' + time : ''), '',
    '✅ Confirmate (' + ok.length + ')', ...(ok.length ? ok.map(line) : ['—']), '',
    '⏳ Încă neconfirmate (' + wait.length + ')', ...(wait.length ? wait.map(line) : ['—']),
    ...(seeking.length ? ['', '🔄 Se caută înlocuitor (' + seeking.length + ')', ...seeking.map(x => '• ' + x.role + ' (' + x.current_name + ') — ' + (STATUS_LABELS[x.status] || x.status))] : [])].join('\n');
  const rows = open.map(q => { const en = entries.find(x => x.id === q.entry_id); return [{ text: '🙋 Eu aș putea · ' + (en?.role || '').slice(0, 26), callback_data: 'h:' + q.id }]; });
  const g = await getSetting(e, 'assign_group_chat_id');
  if (!g) return [{ error: 'Grupul Telegram nu e legat. Scrie /leaga în grup.' }, 409];
  const res = await postGroup(e, key, text, rows.length ? kb(rows) : null);
  await logEvent(e, 'group_report', { date: m.d, sent: !!res?.ok }, { meeting: meetingId });
  return [{ ok: !!res?.ok, duplicate: !!res?.duplicate }];
}

async function adminReport(e, date, force) {
  const entries = await all(e, `${ENTRY_SQL} WHERE ${ACTIVE} AND m.meeting_date=? ORDER BY r.sort_order`, date);
  if (!entries.length) return false;
  const lines = entries.map(x => (STATUS_ICON[x.status] || '🔄') + ' ' + x.role + ': ' + (x.current_person_id !== x.person_id ? x.original_name + ' → ' + x.current_name : x.current_name) + (x.status === 'confirmed' ? '' : ' (' + (STATUS_LABELS[x.status] || x.status) + ')'));
  await notifyAdmins(e, (force ? 'report-now:' + Date.now() : 'report:' + date), '📋 Raport însărcinări — ' + niceDate(date) + '\n\n' + lines.join('\n'));
  return true;
}

export async function cron(e, now = new Date()) {
  if (!e.TELEGRAM_BOT_TOKEN) return;
  await ensureWebhook(e).catch(() => { });
  await maintain(e, now).catch(err => console.error('maintain', err));
  const date = localDate(now), minute = localMinute(now);
  if (minute >= NOTIFY_FROM && minute < NOTIFY_UNTIL) {
    const res = await sendDayNotices(e, date, 'day:' + date);
    if (res.missing.length) await notifyAdmins(e, 'missing:' + date, '📵 N-au Telegram conectat, deci n-au primit mesajul de azi:\n' + [...new Set(res.missing)].map(n => '• ' + n).join('\n'));
  }
  if (minute >= REPORT_FROM && minute < REPORT_UNTIL) await adminReport(e, date);
  // Raportul din grup: în fereastra 90–60 de minute înainte, o singură dată (cheia nu se repetă).
  for (const m of await all(e, `SELECT m.id,m.meeting_date d,m.meeting_time t FROM assignment_schedule_meetings m JOIN assignment_schedule_plans pl ON pl.id=m.plan_id WHERE ${ACTIVE} AND m.meeting_date=?`, date)) {
    const time = m.t || MEETING_TIME[weekday(date)]; if (!time) continue;
    const left = (zonedInstant(date, time) - now) / 60000;
    if (left <= GROUP_REPORT_BEFORE && left > GROUP_REPORT_BEFORE - 30) { await groupReport(e, m.id, 'rep90:' + date); await sendReminders(e, m.id, time); }
  }
}

// ---------------- întreținere: reimport, cereri trecute sau blocate, mesaje rămase „în așteptare” ----------------
const OPEN_Q = "('open','candidate','admin')";
const CANDIDATE_TIMEOUT_MIN = 60; // cine a apăsat „Pot prelua” are o oră să confirme, apoi cererea se redeschide
// Întrunirea a început deja? (ora din PDF sau ora obișnuită a zilei)
const meetingStarted = (en, now = new Date()) => { const t = en.meeting_time || MEETING_TIME[weekday(en.meeting_date)] || '23:59'; return zonedInstant(en.meeting_date, t) <= now; };

// Închide o cerere de înlocuire și scoate butoanele din grup și din mesajele private.
async function closeRequest(e, qid, reason) {
  const q = await one(e, 'SELECT * FROM assignment_replacements WHERE id=?', qid); if (!q) return;
  const x = await run(e, `UPDATE assignment_replacements SET status='cancelled',closed_at=? WHERE id=? AND status IN ${OPEN_Q}`, nowIso(), qid);
  if (!x.meta?.changes) return;
  const en = await entryFull(e, q.entry_id), text = (en ? roleDateP(en) + '\n\n' : '') + reason;
  await logEvent(e, 'replacement_closed', { replacement: qid, reason }, { person: q.original_person_id });
  if (q.group_message_id) await safeEdit(e, q.group_chat_id, q.group_message_id, text);
  for (const o of await all(e, 'SELECT chat_id,message_id FROM assignment_replacement_offers WHERE replacement_id=?', qid)) await safeEdit(e, o.chat_id, o.message_id, text);
}

// După un grafic nou pentru aceleași zile: confirmările, înlocuirile și cererile deschise trec pe rândul nou
// (aceeași zi, același rol, aceeași persoană din PDF). Cererile care nu mai au rând se închid.
export async function carryOver(e) {
  const rows = await all(e, `SELECT n.id nid,o.status,o.status_at,o.current_person_id cur FROM assignment_schedule_entries n
    JOIN assignment_schedule_meetings nm ON nm.id=n.meeting_id JOIN assignment_schedule_plans np ON np.id=nm.plan_id
    JOIN assignment_schedule_meetings om ON om.meeting_date=nm.meeting_date AND om.id<>nm.id AND om.source_status='cancelled'
    JOIN assignment_schedule_entries o ON o.meeting_id=om.id AND o.role_id=n.role_id AND o.person_id=n.person_id
    WHERE np.status='approved' AND nm.source_status='scheduled' AND n.status='unconfirmed' AND n.current_person_id=n.person_id AND o.status<>'unconfirmed'
    ORDER BY o.status_at DESC`);
  const done = new Set();
  for (const r of rows) {
    if (done.has(r.nid)) continue; done.add(r.nid);
    await run(e, "UPDATE assignment_schedule_entries SET status=?,status_at=?,current_person_id=? WHERE id=? AND status='unconfirmed'", r.status, r.status_at, r.cur, r.nid);
  }
  const orphans = await all(e, `SELECT q.id,q.entry_id,o.role_id,o.person_id,om.meeting_date d FROM assignment_replacements q JOIN assignment_schedule_entries o ON o.id=q.entry_id
    JOIN assignment_schedule_meetings om ON om.id=o.meeting_id JOIN assignment_schedule_plans op ON op.id=om.plan_id
    WHERE q.status IN ${OPEN_Q} AND NOT (op.status='approved' AND om.source_status='scheduled')`);
  for (const q of orphans) {
    const n = await one(e, `SELECT x.id FROM assignment_schedule_entries x JOIN assignment_schedule_meetings m ON m.id=x.meeting_id JOIN assignment_schedule_plans pl ON pl.id=m.plan_id
      WHERE ${ACTIVE} AND m.meeting_date=? AND x.role_id=? AND x.person_id=? AND NOT EXISTS (SELECT 1 FROM assignment_replacements r WHERE r.entry_id=x.id AND r.status IN ${OPEN_Q})`, q.d, q.role_id, q.person_id);
    if (n) { await run(e, 'UPDATE assignment_replacements SET entry_id=? WHERE id=?', n.id, q.id); await logEvent(e, 'replacement_moved', { replacement: q.id, from: q.entry_id, to: n.id }); }
    else await closeRequest(e, q.id, 'ℹ️ Cererea s-a închis: graficul pentru această zi s-a schimbat.');
  }
}

export async function maintain(e, now = new Date()) {
  await carryOver(e);
  // Cereri pentru întruniri care au început deja: nu mai pot fi preluate.
  for (const q of await all(e, `SELECT q.id,x.id entry,m.meeting_date,m.meeting_time FROM assignment_replacements q JOIN assignment_schedule_entries x ON x.id=q.entry_id JOIN assignment_schedule_meetings m ON m.id=x.meeting_id WHERE q.status IN ${OPEN_Q} AND m.meeting_date<=?`, localDate(now)))
    if (meetingStarted(q, now)) await closeRequest(e, q.id, 'ℹ️ Întrunirea a început, deci cererea s-a închis.');
  // Cine a apăsat „Pot prelua” și n-a confirmat într-o oră: cererea se redeschide pentru ceilalți.
  const cut = new Date(now - CANDIDATE_TIMEOUT_MIN * 60000).toISOString();
  for (const q of await all(e, "SELECT * FROM assignment_replacements WHERE status='candidate' AND COALESCE(admin_decided_at,accepted_at)<?", cut)) {
    const x = await run(e, "UPDATE assignment_replacements SET status='open',candidate_person_id=NULL,candidate_eligible=NULL,accepted_at=NULL WHERE id=? AND status='candidate' AND candidate_person_id=?", q.id, q.candidate_person_id);
    if (!x.meta?.changes) continue;
    await run(e, "UPDATE assignment_replacement_offers SET response='declined',responded_at=? WHERE replacement_id=? AND person_id=?", nowIso(), q.id, q.candidate_person_id);
    await setEntryStatus(e, q.entry_id, q.uncovered ? 'uncovered' : 'request_sent');
    await logEvent(e, 'candidate_timeout', { replacement: q.id }, { person: q.candidate_person_id });
    const en = await entryFull(e, q.entry_id), cand = await personChat(e, q.candidate_person_id), name = (await one(e, 'SELECT full_name FROM assignment_people WHERE id=?', q.candidate_person_id))?.full_name || '';
    await notify(e, 'timeout:' + q.id + ':' + q.candidate_person_id, 'timeout', cand?.chat || null, '⌛ N-ai confirmat într-o oră preluarea pentru ' + roleDateP(en) + ', așa că cererea e din nou deschisă. Dacă încă poți, apasă din nou „Eu aș putea” în grup.', null, { person: q.candidate_person_id, entry: en.id });
    await notifyAdmins(e, 'adm-timeout:' + q.id + ':' + q.candidate_person_id, '⌛ ' + name + ' n-a confirmat preluarea: ' + roleDate(en) + '. Cererea e din nou deschisă.');
    const left = await one(e, "SELECT COUNT(*) n FROM assignment_replacement_offers WHERE replacement_id=? AND response='sent'", q.id);
    if (!left.n) await markUncovered(e, q.id);
  }
  // Mesaje rămase „în așteptare” (trimiterea s-a întrerupt): le marcăm eșuate, ca să apară corect în jurnal.
  await run(e, "UPDATE assignment_notifications SET status='failed',error_text='Trimiterea s-a întrerupt' WHERE status='pending' AND created_at<?", new Date(now - 10 * 60000).toISOString());
}

// Memento personal cu 90 de minute înainte: fiecare titular, o singură dată (cheia include persoana).
async function sendReminders(e, meetingId, time) {
  for (const en of await all(e, `${ENTRY_SQL} WHERE m.id=? AND x.status IN ('unconfirmed','confirmed','replaced') ORDER BY r.sort_order`, meetingId)) {
    const acc = await personChat(e, en.current_person_id);
    const head = '⏰ Peste 90 de minute începe întrunirea' + (time ? ' (🕔 ' + time + ')' : '') + '.\n\n📌 Responsabilitatea ta: ' + en.role;
    const open = en.status === 'unconfirmed';
    await notify(e, 'rem90:' + en.meeting_date + ':' + en.role_id + ':' + en.current_person_id, 'reminder', acc?.chat || null, head + (open ? '\n\nÎncă n-ai confirmat. Poți fi prezent?' : '\n\nMulțumim că ești acolo! 🙏'), open ? dayButtons(en.id) : null, { person: en.current_person_id, entry: en.id, reason: 'Fără cont Telegram conectat' });
  }
}

async function ensureWebhook(e) {
  const url = (e.PUBLIC_API_URL || API_URL_DEFAULT) + '/telegram/webhook';
  if ((await getSetting(e, 'assign_webhook_url')) === url) return;
  await tg(e, 'setWebhook', { url, secret_token: e.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ['message', 'callback_query', 'my_chat_member'], drop_pending_updates: false });
  await setSetting(e, 'assign_webhook_url', url);
}

// ---------------- fluxul de înlocuire ----------------
async function entryFull(e, entryId) { return one(e, `${ENTRY_SQL} WHERE x.id=?`, entryId); }
async function setEntryStatus(e, entryId, status) { await run(e, 'UPDATE assignment_schedule_entries SET status=?,status_at=? WHERE id=?', status, nowIso(), entryId); }

// Persoana are deja, la aceeași întrunire, un rol care se desfășoară în același timp?
async function hasConflict(e, personId, entry) {
  const others = await all(e, "SELECT role_id FROM assignment_schedule_entries WHERE meeting_id=? AND current_person_id=? AND id<>?", entry.meeting_id, personId, entry.id);
  return others.some(o => o.role_id === entry.role_id || (DURING_MEETING.has(o.role_id) && DURING_MEETING.has(entry.role_id)));
}
async function eligible(e, personId, roleId) { return !!(await one(e, 'SELECT 1 FROM assignment_person_roles WHERE person_id=? AND role_id=?', personId, roleId)); }

const groupHelpText = (en, origName) => '🔄 Se caută înlocuitor\n\n' + origName + ' nu poate la 📌 ' + en.role + '\n📅 ' + niceDate(en.meeting_date) + '\n\nPoate cineva să preia? 🙌';

async function startReplacement(e, entryId, person, chatId) {
  const en = await entryFull(e, entryId);
  if (!en || en.current_person_id !== person.id) return reply(e, chatId, 'ℹ️ Această însărcinare nu mai este a ta.');
  if (meetingStarted(en)) return reply(e, chatId, 'ℹ️ Întrunirea a început deja, așa că nu mai caut înlocuitor.');
  if (en.status === 'replaced' && en.current_person_id === person.id && en.person_id !== person.id) { /* noul titular poate cere și el înlocuire */ }
  const qid = uid(), now = nowIso();
  try {
    await run(e, "INSERT INTO assignment_replacements(id,entry_id,original_person_id,requested_by,status,requested_at) VALUES(?,?,?,?,'open',?)", qid, entryId, person.id, person.id, now);
  } catch { return reply(e, chatId, '🔄 Căutarea unui înlocuitor pentru această însărcinare e deja în curs.'); }
  await setEntryStatus(e, entryId, 'seeking');
  await logEvent(e, 'cannot_attend', { role: en.role, date: en.meeting_date, replacement: qid }, { meeting: en.meeting_id, person: person.id });
  // Mesaj public în grup, vizibil tuturor; butonul îl poate apăsa oricine, iar botul verifică cine e.
  const g = await postGroup(e, 'grp:' + qid, groupHelpText(en, person.full_name), kb([[{ text: '🙋 Eu aș putea', callback_data: 'h:' + qid }]]));
  if (g?.ok) await run(e, 'UPDATE assignment_replacements SET group_chat_id=?,group_message_id=? WHERE id=?', await getSetting(e, 'assign_group_chat_id'), g.message_id, qid);
  // Solicitările interactive merg doar la persoanele eligibile, conectate și fără conflict.
  const cands = await all(e, "SELECT p.id,p.full_name,a.private_chat_id chat FROM assignment_person_roles pr JOIN assignment_people p ON p.id=pr.person_id LEFT JOIN assignment_monitor_telegram_accounts a ON a.person_id=p.id AND a.active=1 WHERE pr.role_id=? AND p.active=1 AND p.id<>? ORDER BY p.full_name", en.role_id, person.id);
  const toGroup = (await testMode(e)) && !!(await getSetting(e, 'assign_group_chat_id'));
  let sentCount = 0;
  for (const c of cands) {
    if (!c.chat && !toGroup) continue;
    if (await hasConflict(e, c.id, en)) continue;
    const res = await notify(e, 'offer:' + qid + ':' + c.id, 'offer', c.chat, '🔔 Poți ajuta?\n\n' + person.full_name + ' nu poate la ' + roleDate(en) + '.\nPoți prelua tu această responsabilitate?', kb([[{ text: '✅ Pot prelua', callback_data: 't:' + qid }, { text: '❌ Nu pot', callback_data: 'n:' + qid }]]), { person: c.id, entry: entryId });
    if (res.ok) { sentCount++; await run(e, "INSERT OR IGNORE INTO assignment_replacement_offers(replacement_id,person_id,response,chat_id,message_id,sent_at) VALUES(?,?,'sent',?,?,?)", qid, c.id, res.chat_id, res.message_id, nowIso()); }
  }
  if (sentCount) await setEntryStatus(e, entryId, 'request_sent');
  await notifyAdmins(e, 'adm-cannot:' + qid, (sentCount ? '🔄 ' : '⚠️ ') + person.full_name + ' nu poate la ' + roleDate(en) + '.\n' + (sentCount ? 'Am trimis cererea la ' + peopleCount(sentCount) + '.' : 'Nu am cui trimite cererea: nicio persoană eligibilă liberă.'));
  if (!sentCount) await markUncovered(e, qid);
}

async function markUncovered(e, qid) {
  const q = await one(e, "SELECT * FROM assignment_replacements WHERE id=? AND status='open'", qid); if (!q || q.uncovered) return;
  const en = await entryFull(e, q.entry_id);
  await run(e, 'UPDATE assignment_replacements SET uncovered=1 WHERE id=?', qid);
  await setEntryStatus(e, q.entry_id, 'uncovered');
  await logEvent(e, 'uncovered', { role: en.role, date: en.meeting_date, replacement: qid }, { meeting: en.meeting_id, person: q.original_person_id });
  await notifyAdmins(e, 'adm-uncovered:' + qid, '🚨 Însărcinare neacoperită: ' + roleDate(en) + '. Nimeni dintre cei eligibili n-a preluat-o.');
}

// Cineva vrea să preia: din oferta privată (eligibil) sau din butonul din grup (oricine conectat).
async function claim(e, qid, person, chatId, fromGroup, cbId) {
  const q = await one(e, 'SELECT * FROM assignment_replacements WHERE id=?', qid);
  if (!q || q.status !== 'open') return answerOrReply(e, cbId, chatId, 'ℹ️ Cererea s-a închis deja.', fromGroup);
  if (q.original_person_id === person.id) return answerOrReply(e, cbId, chatId, '🙂 Nu poți prelua propria însărcinare.', fromGroup);
  const en = await entryFull(e, q.entry_id);
  if (meetingStarted(en)) { await closeRequest(e, qid, 'ℹ️ Întrunirea a început, deci cererea s-a închis.'); return answerOrReply(e, cbId, chatId, 'ℹ️ Întrunirea a început deja, cererea s-a închis.', fromGroup); }
  if (await hasConflict(e, person.id, en)) return answerOrReply(e, cbId, chatId, '⚠️ Ai deja altă însărcinare în același timp la această întrunire.', fromGroup);
  const ok = await eligible(e, person.id, en.role_id), now = nowIso();
  const x = await run(e, "UPDATE assignment_replacements SET status=?,candidate_person_id=?,candidate_eligible=?,accepted_at=? WHERE id=? AND status='open'", ok ? 'candidate' : 'admin', person.id, ok ? 1 : 0, now, qid);
  if (!x.meta?.changes) return answerOrReply(e, cbId, chatId, '⏳ Altcineva a preluat chiar acum.', fromGroup);
  await run(e, "UPDATE assignment_replacement_offers SET response='accepted',responded_at=? WHERE replacement_id=? AND person_id=?", now, qid, person.id);
  await logEvent(e, ok ? 'candidate_accepted' : 'ineligible_request', { role: en.role, date: en.meeting_date, replacement: qid, eligible: ok }, { meeting: en.meeting_id, person: person.id });
  const priv = (await personChat(e, person.id))?.chat;
  if (ok) {
    await setEntryStatus(e, q.entry_id, 'awaiting_confirmation');
    if (cbId) await tg(e, 'answerCallbackQuery', { callback_query_id: cbId, text: '🙏 Mulțumim! Mai rămâne confirmarea finală, în mesajul de la bot.' }).catch(() => { });
    await notify(e, 'confirm:' + qid + ':' + person.id, 'confirm', priv, '🤝 Ultimul pas\n\nConfirmi că preiei ' + roleDateP(en) + ' în locul lui ' + en.current_name + '?', kb([[{ text: '✅ Confirm preluarea', callback_data: 'k:' + qid }], [{ text: '↩️ Renunț', callback_data: 'q:' + qid }]]), { person: person.id, entry: en.id });
    await notifyAdmins(e, 'adm-accept:' + qid + ':' + person.id, '🙋 ' + person.full_name + ' vrea să preia ' + roleDateP(en) + ' de la ' + en.current_name + '. Așteaptă confirmarea finală.');
  } else {
    await setEntryStatus(e, q.entry_id, 'needs_admin');
    if (cbId) await tg(e, 'answerCallbackQuery', { callback_query_id: cbId, text: '📨 Mulțumim! Cererea ta merge la administrator pentru aprobare.' }).catch(() => { });
    if (priv && !fromGroup) await reply(e, priv, '📨 Cererea ta a ajuns la administrator. Te anunț după ce decide.');
    await notifyAdmins(e, 'adm-inelig:' + qid + ':' + person.id, '🛂 Cere aprobarea ta\n\n' + person.full_name + ' vrea să preia ' + roleDateP(en) + ' de la ' + en.current_name + ', dar nu are acest rol în registru.', kb([[{ text: '✅ Aprobă înlocuirea', callback_data: 'ap:' + qid }], [{ text: '❌ Respinge solicitarea', callback_data: 'rj:' + qid }]]));
  }
}
async function answerOrReply(e, cbId, chatId, text, fromGroup) {
  if (cbId) { try { await tg(e, 'answerCallbackQuery', { callback_query_id: cbId, text, show_alert: true }); return; } catch { } }
  if (!fromGroup) await reply(e, chatId, text);
}

async function declineOffer(e, qid, person) {
  const now = nowIso();
  await run(e, "UPDATE assignment_replacement_offers SET response='declined',responded_at=? WHERE replacement_id=? AND person_id=? AND response='sent'", now, qid, person.id);
  const left = await one(e, "SELECT COUNT(*) n FROM assignment_replacement_offers WHERE replacement_id=? AND response='sent'", qid);
  const q = await one(e, 'SELECT * FROM assignment_replacements WHERE id=?', qid);
  await logEvent(e, 'offer_declined', { replacement: qid }, { person: person.id });
  if (q?.status === 'open' && !left.n) await markUncovered(e, qid);
}

// Confirmarea finală a înlocuitorului: abia acum responsabilitatea trece la el.
async function confirmTakeover(e, qid, person, chatId) {
  const q = await one(e, 'SELECT * FROM assignment_replacements WHERE id=?', qid);
  if (!q || q.status !== 'candidate' || q.candidate_person_id !== person.id) return reply(e, chatId, 'ℹ️ Această cerere nu mai așteaptă confirmarea ta.');
  const en = await entryFull(e, q.entry_id);
  if (await hasConflict(e, person.id, en)) return reply(e, chatId, '⚠️ Între timp ai primit altă însărcinare în același timp. Preluarea nu s-a făcut.');
  const now = nowIso();
  // Întâi se schimbă persoana din grafic, apoi se închide cererea, doar dacă schimbarea a reușit:
  // așa nu mai poate rămâne o preluare „făcută” cu persoana veche în grafic.
  const res = await e.DB.batch([
    e.DB.prepare("UPDATE assignment_schedule_entries SET current_person_id=?,status='replaced',status_at=? WHERE id=? AND current_person_id=? AND EXISTS (SELECT 1 FROM assignment_replacements WHERE id=? AND status='candidate' AND candidate_person_id=?)").bind(person.id, now, q.entry_id, q.original_person_id, qid, person.id),
    e.DB.prepare("UPDATE assignment_replacements SET status='done',confirmed_at=?,closed_at=? WHERE id=? AND status='candidate' AND candidate_person_id=? AND EXISTS (SELECT 1 FROM assignment_schedule_entries WHERE id=? AND current_person_id=? AND status='replaced')").bind(now, now, qid, person.id, q.entry_id, person.id)
  ]);
  if (!res[0].meta?.changes || !res[1].meta?.changes) {
    await notifyAdmins(e, 'adm-takeover-fail:' + qid + ':' + now, '⚠️ Preluarea ' + roleDateP(en) + ' de către ' + person.full_name + ' nu s-a putut înregistra: între timp graficul s-a schimbat. Verifică în aplicație.');
    return reply(e, chatId, '⚠️ Preluarea nu s-a putut înregistra, pentru că între timp graficul s-a schimbat. Am anunțat administratorul.');
  }
  await logEvent(e, 'replacement_confirmed', { role: en.role, date: en.meeting_date, from: en.current_name, to: person.full_name, eligible: !!q.candidate_eligible, replacement: qid }, { meeting: en.meeting_id, person: person.id });
  await reply(e, chatId, '🎉 Gata! De acum ' + roleDateP(en) + ' e însărcinarea ta. Mulțumim!');
  const orig = await personChat(e, q.original_person_id);
  await notify(e, 'done-orig:' + qid, 'done', orig?.chat || null, '🤝 ' + person.full_name + ' preia însărcinarea ta: ' + roleDate(en) + '. Nu mai trebuie să faci nimic.', null, { person: q.original_person_id, entry: en.id });
  await notifyAdmins(e, 'adm-done:' + qid, '🎉 Înlocuire confirmată: ' + roleDate(en) + '\n' + en.current_name + ' → ' + person.full_name);
  // În grup: cererea veche își pierde butonul și apare un mesaj nou, ca să vadă toți cine a preluat.
  const closed = '✅ S-a găsit înlocuitor!\n📌 ' + en.role + ' · 📅 ' + niceDate(en.meeting_date) + '\n' + en.current_name + ' → ' + person.full_name + '\nMulțumim! 🙏';
  if (q.group_message_id) await safeEdit(e, q.group_chat_id, q.group_message_id, groupHelpText(en, en.current_name) + '\n\n✅ Preluată de ' + person.full_name + '.');
  await postGroup(e, 'grp-done:' + qid, closed);
  for (const o of await all(e, "SELECT chat_id,message_id FROM assignment_replacement_offers WHERE replacement_id=? AND person_id<>?", qid, person.id)) await safeEdit(e, o.chat_id, o.message_id, '✅ ' + roleDateP(en) + ': deja preluată de ' + person.full_name + '. Mulțumim! 🙏');
}

async function withdrawCandidate(e, qid, person, chatId) {
  const x = await run(e, "UPDATE assignment_replacements SET status='open',candidate_person_id=NULL,candidate_eligible=NULL,accepted_at=NULL WHERE id=? AND status='candidate' AND candidate_person_id=?", qid, person.id);
  if (!x.meta?.changes) return reply(e, chatId, 'ℹ️ Această cerere nu mai așteaptă confirmarea ta.');
  const q = await one(e, 'SELECT * FROM assignment_replacements WHERE id=?', qid);
  await run(e, "UPDATE assignment_replacement_offers SET response='declined',responded_at=? WHERE replacement_id=? AND person_id=?", nowIso(), qid, person.id);
  await setEntryStatus(e, q.entry_id, q.uncovered ? 'uncovered' : 'request_sent');
  await logEvent(e, 'candidate_withdrew', { replacement: qid }, { person: person.id });
  await reply(e, chatId, '↩️ Am notat că renunți. Căutarea continuă.');
  const left = await one(e, "SELECT COUNT(*) n FROM assignment_replacement_offers WHERE replacement_id=? AND response='sent'", qid);
  if (!left.n) await markUncovered(e, qid);
}

export async function adminDecision(e, qid, approve, via) {
  const q = await one(e, 'SELECT * FROM assignment_replacements WHERE id=?', qid);
  if (!q || q.status !== 'admin') return [{ error: 'Cererea nu mai așteaptă aprobarea ta.' }, 409];
  const en = await entryFull(e, q.entry_id), cand = await one(e, 'SELECT id,full_name FROM assignment_people WHERE id=?', q.candidate_person_id), now = nowIso();
  if (approve) {
    const x = await run(e, "UPDATE assignment_replacements SET status='candidate',admin_decision='approved',admin_decided_at=? WHERE id=? AND status='admin'", now, qid);
    if (!x.meta?.changes) return [{ error: 'Cererea s-a schimbat între timp.' }, 409];
    await setEntryStatus(e, q.entry_id, 'awaiting_confirmation');
    await logEvent(e, 'admin_approved', { replacement: qid, role: en.role, date: en.meeting_date, via }, { meeting: en.meeting_id, person: cand.id });
    const priv = (await personChat(e, cand.id))?.chat;
    await notify(e, 'confirm-adm:' + qid, 'confirm', priv, '✅ Administratorul a aprobat cererea ta.\n\nConfirmi că preiei ' + roleDateP(en) + ' în locul lui ' + en.current_name + '?', kb([[{ text: '✅ Confirm preluarea', callback_data: 'k:' + qid }], [{ text: '↩️ Renunț', callback_data: 'q:' + qid }]]), { person: cand.id, entry: en.id });
  } else {
    const x = await run(e, "UPDATE assignment_replacements SET status='open',candidate_person_id=NULL,candidate_eligible=NULL,accepted_at=NULL,admin_decision='rejected',admin_decided_at=? WHERE id=? AND status='admin'", now, qid);
    if (!x.meta?.changes) return [{ error: 'Cererea s-a schimbat între timp.' }, 409];
    await setEntryStatus(e, q.entry_id, q.uncovered ? 'uncovered' : 'request_sent');
    await logEvent(e, 'admin_rejected', { replacement: qid, role: en.role, date: en.meeting_date, candidate: cand.full_name, via }, { meeting: en.meeting_id, person: cand.id });
    await notify(e, 'rej:' + qid + ':' + cand.id, 'rejected', (await personChat(e, cand.id))?.chat || null, '🙏 Mulțumim că te-ai oferit! De data aceasta administratorul a ales altă soluție pentru ' + roleDateP(en) + '.', null, { person: cand.id });
  }
  return [{ ok: true }];
}

async function identityDecision(e, rid, approve) {
  const q = await one(e, "SELECT * FROM assignment_identity_requests WHERE id=? AND status='pending'", rid);
  if (!q) return [{ error: 'Cererea nu mai așteaptă.' }, 409];
  const p = await one(e, 'SELECT id,full_name FROM assignment_people WHERE id=?', q.claimed_person_id);
  if (approve) {
    const taken = await one(e, 'SELECT person_id FROM assignment_monitor_telegram_accounts WHERE telegram_user_id=? AND person_id<>?', q.telegram_user_id, p.id);
    if (taken) return [{ error: 'Acest cont Telegram e deja legat de altă persoană.' }, 409];
    await e.DB.batch([
      e.DB.prepare('INSERT INTO assignment_monitor_telegram_accounts(person_id,telegram_user_id,private_chat_id,username,active) VALUES(?,?,?,?,1) ON CONFLICT(person_id) DO UPDATE SET telegram_user_id=excluded.telegram_user_id,private_chat_id=excluded.private_chat_id,username=excluded.username,active=1').bind(p.id, q.telegram_user_id, q.private_chat_id, q.username),
      e.DB.prepare("UPDATE assignment_identity_requests SET status='approved',decided_at=? WHERE id=?").bind(nowIso(), rid),
      e.DB.prepare("UPDATE assignment_identity_requests SET status='rejected',decided_at=? WHERE status='pending' AND id<>? AND (telegram_user_id=? OR claimed_person_id=?)").bind(nowIso(), rid, q.telegram_user_id, p.id)
    ]);
    await logEvent(e, 'telegram_linked', { via: 'admin_confirmed', username: q.username }, { person: p.id });
    await reply(e, q.private_chat_id, '✅ Administratorul a confirmat: ești ' + p.full_name + '. De acum primești aici însărcinările tale.');
  } else {
    await run(e, "UPDATE assignment_identity_requests SET status='rejected',decided_at=? WHERE id=?", nowIso(), rid);
    await logEvent(e, 'identity_rejected', { username: q.username }, { person: p.id });
    await reply(e, q.private_chat_id, 'ℹ️ Administratorul nu a putut confirma identitatea. Cere-i linkul personal.');
  }
  return [{ ok: true }];
}

// ---------------- webhook Telegram ----------------
export async function webhook(r, e) {
  if (!e.TELEGRAM_WEBHOOK_SECRET || r.headers.get('X-Telegram-Bot-Api-Secret-Token') !== e.TELEGRAM_WEBHOOK_SECRET) return json({ error: 'Unauthorized' }, 401);
  const up = await r.json().catch(() => null);
  if (!up) return json({ ok: true });
  try {
    if (up.callback_query) await onCallback(e, up.callback_query);
    else if (up.message) await onMessage(e, up.message);
  } catch (err) { console.error('webhook', err); }
  return json({ ok: true });
}

async function onMessage(e, m) {
  const text = String(m.text || '').trim(), from = m.from || {}, chat = m.chat || {};
  if (chat.type === 'group' || chat.type === 'supergroup') {
    if (/^\/leaga(@\w+)?$/i.test(text)) {
      if (!(await isAdminTg(e, from.id))) return reply(e, chat.id, '🔒 Doar administratorul poate lega grupul.');
      await setSetting(e, 'assign_group_chat_id', String(chat.id)); await setSetting(e, 'assign_group_title', String(chat.title || '').slice(0, 80));
      await logEvent(e, 'group_linked', { title: chat.title });
      return reply(e, chat.id, '✅ Grupul e legat. Aici apar cererile de înlocuire și raportul dinaintea întrunirii.');
    }
    return;
  }
  if (chat.type !== 'private') return;
  const [cmd, arg] = text.split(/\s+/);
  if (cmd === '/start' && arg?.startsWith('p_')) return linkPerson(e, arg.slice(2), from, chat);
  if (cmd === '/start' && arg?.startsWith('a_')) return linkAdmin(e, arg.slice(2), from, chat);
  if (cmd === '/start' && arg && !arg.startsWith('help')) return linkLegacy(e, arg, from, chat);
  const me = await personByTg(e, from.id), admin = await isAdminTg(e, from.id);
  if (cmd === '/raport' && admin) { const d = (await one(e, `SELECT m.meeting_date d FROM assignment_schedule_meetings m JOIN assignment_schedule_plans pl ON pl.id=m.plan_id WHERE ${ACTIVE} AND m.meeting_date>=? ORDER BY m.meeting_date LIMIT 1`, localDate(new Date())))?.d; if (!d || !(await adminReport(e, d, true))) await reply(e, chat.id, '📭 Nu există întruniri viitoare în graficul activ.'); return; }
  if (cmd === '/mine') {
    if (!me) return reply(e, chat.id, '🔗 Contul tău nu e încă legat. Scrie-mi numele tău complet sau cere administratorului linkul personal.');
    const rows = await all(e, `${ENTRY_SQL} WHERE ${ACTIVE} AND x.current_person_id=? AND m.meeting_date>=? ORDER BY m.meeting_date,r.sort_order LIMIT 20`, me.id, localDate(new Date()));
    return reply(e, chat.id, rows.length ? '📋 Însărcinările tale următoare:\n' + rows.map(x => '• 📅 ' + niceDate(x.meeting_date) + ' — 📌 ' + x.role).join('\n') : '🙌 Nu ai însărcinări viitoare în grafic.');
  }
  if (cmd === '/start' || cmd === '/help') {
    if (me) return reply(e, chat.id, '👋 Bună, ' + firstName(me.full_name) + '! Aici primești însărcinările tale în ziua întrunirii, la 08:00.\n\n📋 /mine — însărcinările tale următoare');
    if (admin) return reply(e, chat.id, '🛡️ Ești conectat ca administrator.\n\n📋 /raport — raportul următoarei întruniri\n🔗 /leaga — scris în grup, îl leagă de bot');
    return reply(e, chat.id, '👋 Bun venit! Ca să te recunosc, scrie-mi numele tău complet, așa cum apare în grafic. Administratorul va confirma.');
  }
  if (me || admin || !text || text.startsWith('/')) return;
  // Cineva necunoscut își scrie numele: căutăm în registru și cerem confirmarea adminului.
  const reg = await registry(e), n = norm(text);
  if (n.length < 3 || n.length > 60) return reply(e, chat.id, '✍️ Scrie-mi numele tău complet, de exemplu „Ion Popa”.');
  const words = n.split(' ');
  let hit = [...reg.people.values()].filter(p => p.norm === n || p.norm === words.slice().reverse().join(' '));
  if (!hit.length) { const al = reg.aliases.find(a => a.a === n); if (al) hit = [reg.people.get(al.p)].filter(Boolean); }
  if (hit.length !== 1) return reply(e, chat.id, '🤔 Nu am găsit exact acest nume în registru. Scrie-l cum apare în grafic sau cere administratorului linkul personal.');
  const p = hit[0];
  if (await one(e, 'SELECT 1 FROM assignment_monitor_telegram_accounts WHERE person_id=? AND active=1', p.id)) return reply(e, chat.id, 'ℹ️ Această persoană are deja un cont Telegram legat. Dacă e o greșeală, anunță administratorul.');
  if (await one(e, "SELECT 1 FROM assignment_identity_requests WHERE telegram_user_id=? AND status='pending'", String(from.id))) return reply(e, chat.id, '⏳ Cererea ta așteaptă deja confirmarea administratorului.');
  const rid = uid(), tname = [from.first_name, from.last_name].filter(Boolean).join(' ').slice(0, 80);
  await run(e, "INSERT INTO assignment_identity_requests(id,telegram_user_id,private_chat_id,username,telegram_name,claimed_person_id,status,created_at) VALUES(?,?,?,?,?,?,'pending',?)", rid, String(from.id), String(chat.id), from.username || null, tname, p.id, nowIso());
  await logEvent(e, 'identity_requested', { username: from.username || null, telegram_name: tname }, { person: p.id });
  await notifyAdmins(e, 'adm-id:' + rid, '🪪 Cerere de identificare: ' + (from.username ? '@' + from.username : tname || 'un cont fără nume') + ' spune că este ' + p.name + '.', kb([[{ text: '✅ Confirmă că e ' + p.name.slice(0, 28), callback_data: 'idok:' + rid }], [{ text: '❌ Respinge', callback_data: 'idno:' + rid }]]));
  return reply(e, chat.id, '📨 Mulțumesc! Am trimis cererea administratorului. Te anunț după ce confirmă.');
}

async function linkPerson(e, code, from, chat) {
  const now = nowIso(), row = await one(e, 'SELECT id,person_id FROM assignment_link_codes WHERE code_hash=? AND used_at IS NULL AND expires_at>?', await sha(code), now);
  if (!row) return reply(e, chat.id, '⌛ Linkul nu mai este valabil. Cere administratorului unul nou.');
  const other = await one(e, 'SELECT person_id FROM assignment_monitor_telegram_accounts WHERE telegram_user_id=? AND person_id<>?', String(from.id), row.person_id);
  if (other) return reply(e, chat.id, 'ℹ️ Acest cont Telegram e deja legat de altă persoană. Anunță administratorul.');
  const p = await one(e, 'SELECT full_name FROM assignment_people WHERE id=?', row.person_id);
  const res = await e.DB.batch([
    e.DB.prepare('UPDATE assignment_link_codes SET used_at=? WHERE id=? AND used_at IS NULL').bind(now, row.id),
    e.DB.prepare('INSERT INTO assignment_monitor_telegram_accounts(person_id,telegram_user_id,private_chat_id,username,active) VALUES(?,?,?,?,1) ON CONFLICT(person_id) DO UPDATE SET telegram_user_id=excluded.telegram_user_id,private_chat_id=excluded.private_chat_id,username=excluded.username,active=1').bind(row.person_id, String(from.id), String(chat.id), from.username || null)
  ]);
  if (!res[0].meta?.changes) return reply(e, chat.id, '⌛ Linkul a fost deja folosit.');
  await logEvent(e, 'telegram_linked', { via: 'personal_link', username: from.username || null }, { person: row.person_id });
  await notifyAdmins(e, 'adm-linked:' + row.id, '🔗 ' + p.full_name + ' și-a conectat Telegramul' + (from.username ? ' (@' + from.username + ')' : '') + '.');
  return reply(e, chat.id, '✅ Gata, ' + firstName(p.full_name) + ', contul tău e conectat! Primești aici însărcinările în ziua întrunirii, la 08:00.\n\n📋 /mine — însărcinările tale următoare');
}

async function linkAdmin(e, code, from, chat) {
  const now = nowIso(), row = await one(e, 'SELECT id,admin_user_id FROM telegram_admin_link_codes WHERE code_hash=? AND used_at IS NULL AND expires_at>?', await sha(code), now);
  if (!row) return reply(e, chat.id, '⌛ Linkul de administrator nu mai este valabil.');
  await e.DB.batch([
    e.DB.prepare('UPDATE telegram_admin_link_codes SET used_at=? WHERE id=? AND used_at IS NULL').bind(now, row.id),
    e.DB.prepare('INSERT INTO telegram_admin_accounts(id,admin_user_id,telegram_user_id,private_chat_id,username,active) VALUES(?,?,?,?,?,1) ON CONFLICT(admin_user_id) DO UPDATE SET telegram_user_id=excluded.telegram_user_id,private_chat_id=excluded.private_chat_id,username=excluded.username,active=1').bind(uid(), row.admin_user_id, String(from.id), String(chat.id), from.username || null)
  ]);
  await logEvent(e, 'admin_linked', { username: from.username || null });
  return reply(e, chat.id, '🛡️ Contul de administrator e conectat.\n\n📋 /raport — raportul următoarei întruniri');
}
// Linkuri de admin generate înainte de această versiune (fără prefix).
async function linkLegacy(e, code, from, chat) {
  const row = await one(e, 'SELECT id FROM telegram_admin_link_codes WHERE code_hash=? AND used_at IS NULL AND expires_at>?', await sha(code), nowIso());
  if (row) return linkAdmin(e, code, from, chat);
  return reply(e, chat.id, '⌛ Linkul nu mai este valabil. Cere administratorului unul nou.');
}

async function onCallback(e, c) {
  const data = String(c.data || ''), from = c.from || {}, msg = c.message || {}, chatId = msg.chat?.id, inGroup = msg.chat?.type === 'group' || msg.chat?.type === 'supergroup';
  const [act, id] = [data.slice(0, data.indexOf(':')), data.slice(data.indexOf(':') + 1)];
  const answer = (text, alert, url) => tg(e, 'answerCallbackQuery', { callback_query_id: c.id, text, show_alert: !!alert, url }).catch(() => { });
  if (act === 'ap' || act === 'rj' || act === 'idok' || act === 'idno') {
    if (!(await isAdminTg(e, from.id))) return answer('🔒 Doar administratorul poate decide.', true);
    const [res] = act === 'ap' || act === 'rj' ? await adminDecision(e, id, act === 'ap', 'telegram') : await identityDecision(e, id, act === 'idok');
    await answer(res.error || 'Gata.', !!res.error);
    if (!res.error) await safeEdit(e, chatId, msg.message_id, (msg.text || '') + '\n\n' + ({ ap: '✅ Aprobat', rj: '❌ Respins', idok: '✅ Confirmat', idno: '❌ Respins' })[act]);
    return;
  }
  let me = await personByTg(e, from.id);
  // Test în grup: butoanele de pe un mesaj redirecționat acționează pentru persoana căreia îi era destinat.
  // Merge doar cât modul de test e pornit și doar în grupul legat (unde sunt doar cei care testează).
  if (inGroup && (await testMode(e)) && String(chatId) === (await getSetting(e, 'assign_group_chat_id'))) {
    const n = await one(e, 'SELECT person_id FROM assignment_notifications WHERE chat_id=? AND telegram_message_id=? AND person_id IS NOT NULL', String(chatId), msg.message_id);
    const p = n && await one(e, 'SELECT id,full_name FROM assignment_people WHERE id=?', n.person_id);
    if (p) { me = { id: p.id, full_name: p.full_name, test_allowed: 1, chat: chatId }; await logEvent(e, 'test_press', { act, by: from.username || String(from.id) }, { person: p.id }); }
  }
  if (!me) {
    if (act === 'h') return answer('👋 Ca să te poți oferi, deschide botul și spune-i cine ești.', false, 'https://t.me/' + botName(e) + '?start=help');
    return answer('🔗 Contul tău Telegram nu e legat de nicio persoană din registru.', true);
  }
  // În modul de test, doar persoanele marcate de test pot folosi butoanele.
  if ((await testMode(e)) && !me.test_allowed) return answer('🧪 Botul e în test. Încă nu poți folosi aceste butoane.', true);
  if (act === 'c') {
    const en = await entryFull(e, id);
    if (!en || en.current_person_id !== me.id) return answer('ℹ️ Această însărcinare nu mai este a ta.', true);
    if (!['unconfirmed', 'replaced', 'confirmed'].includes(en.status)) return answer('ℹ️ Statusul s-a schimbat între timp: ' + (STATUS_LABELS[en.status] || en.status), true);
    await setEntryStatus(e, id, 'confirmed');
    await logEvent(e, 'confirmed', { role: en.role, date: en.meeting_date }, { meeting: en.meeting_id, person: me.id });
    await answer('✅ Mulțumim! Am notat că vei fi prezent.');
    await safeEdit(e, chatId, msg.message_id, dayMessage(en) + '\n\n✅ Ai confirmat. Mulțumim!');
    await notifyAdmins(e, 'adm-conf:' + id + ':' + me.id, '✅ ' + me.full_name + ' a confirmat: ' + roleDate(en) + '.');
    return;
  }
  if (act === 'x') {
    const en = await entryFull(e, id);
    if (!en || en.current_person_id !== me.id) return answer('ℹ️ Această însărcinare nu mai este a ta.', true);
    await answer('🔄 Am înțeles. Caut un înlocuitor.');
    await safeEdit(e, chatId, msg.message_id, dayMessage(en) + '\n\n🔄 Am notat că nu poți. Caut un înlocuitor și te anunț când cineva preia.');
    return startReplacement(e, id, me, me.chat);
  }
  if (act === 't' || act === 'h') return claim(e, id, me, me.chat, inGroup || act === 'h', c.id);
  if (act === 'n') { await answer('🙏 Mulțumim pentru răspuns.'); await safeEdit(e, chatId, msg.message_id, (msg.text || '') + '\n\n❌ Ai răspuns că nu poți. Mulțumim pentru răspuns!'); return declineOffer(e, id, me); }
  if (act === 'k') { await answer('⏳ Se înregistrează…'); await safeEdit(e, chatId, msg.message_id, (msg.text || '') + '\n\n✅ Ai confirmat.'); return confirmTakeover(e, id, me, me.chat); }
  if (act === 'q') { await answer('↩️ Am notat.'); await safeEdit(e, chatId, msg.message_id, (msg.text || '') + '\n\n↩️ Ai renunțat.'); return withdrawCandidate(e, id, me, me.chat); }
  return answer('⌛ Butonul nu mai este valabil.');
}
