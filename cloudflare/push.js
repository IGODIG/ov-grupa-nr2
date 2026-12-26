// Notificări push pentru evenimente. Telefoanele se abonează fără nume și fără logare.
// Pe ecranul blocat apare doar titlul și ora evenimentului (titlul se vede oricum public în aplicație).
const E = new TextEncoder();
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const ub64 = s => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - String(s).length % 4) % 4)), c => c.charCodeAt(0));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length } return o };
const now = () => new Date().toISOString();
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const rid = () => { const a = new Uint8Array(12); crypto.getRandomValues(a); return b64u(a) };

// Doar serviciile de push ale browserelor: astfel serverul nu trimite cereri oriunde.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9.-]*\.push\.apple\.com$/, /^web\.push\.apple\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/, /^android\.googleapis\.com$/];
const okEndpoint = u => { try { const x = new URL(u); return x.protocol === "https:" && PUSH_HOSTS.some(r => r.test(x.hostname)) && u.length < 1000 } catch { return false } };
const okDevice = s => /^[A-Za-z0-9_-]{16,40}$/.test(String(s || ""));

// ---------- Criptare (RFC 8291, aes128gcm) și VAPID (RFC 8292) ----------
async function hkdf(salt, ikm, info, len) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, len * 8));
}
export async function encrypt(p256dh, auth, payload) {
  const ua = ub64(p256dh), secret = ub64(auth);
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const as = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, pair.privateKey, 256));
  const ikm = await hkdf(secret, shared, cat(E.encode("WebPush: info\0"), ua, as), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, E.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, E.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, cat(E.encode(payload), new Uint8Array([2]))));
  const head = new Uint8Array(21); head.set(salt); new DataView(head.buffer).setUint32(16, 4096); head[20] = 65;
  return cat(head, as, ct);
}
let vapidKey = null;
async function vapid(env, endpoint) {
  if (!vapidKey) vapidKey = await crypto.subtle.importKey("jwk", JSON.parse(env.VAPID_PRIVATE_JWK), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const aud = new URL(endpoint).origin;
  const h = b64u(E.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const c = b64u(E.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 43200, sub: "https://igodig.github.io/ov-grupa-nr2/" })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, vapidKey, E.encode(h + "." + c));
  return "vapid t=" + h + "." + c + "." + b64u(sig) + ", k=" + env.VAPID_PUBLIC_KEY;
}
async function pushOne(env, dev, payload, ttl) {
  const body = await encrypt(dev.p256dh, dev.auth, payload);
  const r = await fetch(dev.endpoint, { method: "POST", headers: { Authorization: await vapid(env, dev.endpoint), TTL: String(Math.max(60, ttl | 0)), Urgency: "high", "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream" }, body });
  return r.status;
}
// Verifică fără să arate cheile că cheia privată se potrivește cu cea publică.
async function vapidOk(env) {
  try { const j = JSON.parse(env.VAPID_PRIVATE_JWK || "{}"), pub = ub64(env.VAPID_PUBLIC_KEY || ""); return pub.length === 65 && pub[0] === 4 && b64u(pub.slice(1, 33)) === j.x && b64u(pub.slice(33)) === j.y && !!j.d } catch { return false }
}

// ---------- Ora Chișinăului și apariția evenimentelor ----------
function local(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Chisinau", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map(x => [x.type, x.value]));
  return { date: p.year + "-" + p.month + "-" + p.day, min: +p.hour * 60 + +p.minute };
}
const D = s => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)) };
const isoD = d => d.toISOString().slice(0, 10);
const dim = d => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
// Aceleași reguli ca în calendarul aplicației.
export function occursOn(ev, day) {
  if (!ev.event_date || day < ev.event_date) return false;
  if (ev.event_date === day) return true;
  const b = D(ev.event_date), t = D(day);
  switch (ev.recurrence) {
    case "weekly": return Math.round((t - b) / 864e5) % 7 === 0;
    case "monthly_date": return t.getUTCDate() === Math.min(b.getUTCDate(), dim(t));
    case "monthly_nth": return t.getUTCDay() === b.getUTCDay() && Math.ceil(t.getUTCDate() / 7) === Math.min(Math.ceil(b.getUTCDate() / 7), 4);
    case "monthly_last": return t.getUTCDay() === b.getUTCDay() && t.getUTCDate() + 7 > dim(t);
    case "monthly": return b.getUTCDay() === 1 && b.getUTCDate() <= 7 ? t.getUTCDay() === 1 && t.getUTCDate() <= 7 : t.getUTCDate() === Math.min(b.getUTCDate(), dim(t));
    default: return false;
  }
}
async function occurrences(env, from, days, onlyPush = false) {
  const ev = (await env.DB.prepare("SELECT id,title,event_date,event_time,recurrence,event_type FROM events WHERE event_date<=?" + (onlyPush ? " AND COALESCE(push_enabled,1)=1" : "")).bind(isoD(new Date(D(from).getTime() + days * 864e5))).all()).results;
  const out = [];
  for (let i = 0; i <= days; i++) { const d = isoD(new Date(D(from).getTime() + i * 864e5)); for (const e of ev) if (occursOn(e, d)) out.push({ ...e, occ_date: d, event_time: e.event_time ? String(e.event_time).slice(0, 5) : "" }) }
  return out.sort((a, b) => (a.occ_date + a.event_time).localeCompare(b.occ_date + b.event_time));
}
const toMin = t => { const [h, m] = t.split(":").map(Number); return h * 60 + m };

// ---------- Setări, coadă și trimitere ----------
async function testMode(env) { const r = await env.DB.prepare("SELECT value FROM push_settings WHERE key='test_mode'").first(); return !r || r.value !== "0" }
const ADMIN_DEV = "user_id IN (SELECT id FROM users WHERE role='admin' AND active=1)";
async function queue(env, { kind, event_id = null, occ_date = null, title, body, url, ttl, by = null, only = null }) {
  const id = rid();
  let aud = only ? "me" : (await testMode(env)) ? "admins" : "all";
  const ins = await env.DB.prepare("INSERT OR IGNORE INTO push_sends(id,kind,event_id,occ_date,title,body,url,ttl,created_by,audience) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(id, kind, event_id, occ_date, title, body, url, ttl, by, aud).run();
  if (!ins.meta.changes) return null;
  const where = aud === "me" ? "user_id=?" : aud === "admins" ? ADMIN_DEV : "1=1";
  const st = env.DB.prepare("INSERT INTO push_queue(send_id,device_id) SELECT ?,id FROM push_devices WHERE endpoint IS NOT NULL AND " + where);
  await (aud === "me" ? st.bind(id, only) : st.bind(id)).run();
  const n = await env.DB.prepare("SELECT COUNT(*) n FROM push_queue WHERE send_id=?").bind(id).first();
  await env.DB.prepare("UPDATE push_sends SET total=?,done_at=CASE WHEN ?=0 THEN ? END WHERE id=?").bind(+n.n, +n.n, now(), id).run();
  return { id, total: +n.n, audience: aud };
}
// Emoji în titlu după tipul evenimentului; tipul alege și imaginea mare din notificare.
const EMOJI = { vizita: "🤝", destindere: "🍕", broadcasting: "📺", curatenie: "🧹", predicare: "🚶", vcp: "👥", cuvantare: "🎤", tv: "👥" };

// Pe planul gratuit un rulaj are voie la puține cereri externe, așa că trimitem câte o tranșă.
export async function drain(env, max = 40) {
  const rows = (await env.DB.prepare("SELECT q.send_id,q.device_id,d.endpoint,d.p256dh,d.auth,s.title,s.body,s.url,s.ttl,s.kind,s.event_id,s.occ_date,ev.event_type FROM push_queue q JOIN push_sends s ON s.id=q.send_id LEFT JOIN push_devices d ON d.id=q.device_id LEFT JOIN events ev ON ev.id=s.event_id ORDER BY s.created_at LIMIT ?").bind(max).all()).results;
  const touched = new Set();
  for (const x of rows) {
    touched.add(x.send_id);
    let ok = false;
    if (x.endpoint) {
      try {
        const em = EMOJI[x.event_type] || "";
        const payload = JSON.stringify({ title: (em ? em + " " : "") + x.title, body: x.body, url: x.url || "./", type: EMOJI[x.event_type] ? x.event_type : "", tag: x.kind + ":" + (x.event_id || x.send_id) + ":" + (x.occ_date || "") });
        const s = await pushOne(env, x, payload, x.ttl);
        ok = s >= 200 && s < 300;
        // Abonamentul nu mai există pe telefon: îl ștergem.
        if (s === 404 || s === 410) await env.DB.prepare("UPDATE push_devices SET endpoint=NULL,p256dh=NULL,auth=NULL WHERE id=?").bind(x.device_id).run();
        if (!ok) console.log("push", s);
      } catch (err) { console.error("push", err) }
    }
    await env.DB.prepare("DELETE FROM push_queue WHERE send_id=? AND device_id=?").bind(x.send_id, x.device_id).run();
    await env.DB.prepare("UPDATE push_sends SET " + (ok ? "ok=ok+1" : "failed=failed+1") + " WHERE id=?").bind(x.send_id).run();
  }
  for (const id of touched) await env.DB.prepare("UPDATE push_sends SET done_at=? WHERE id=? AND done_at IS NULL AND NOT EXISTS(SELECT 1 FROM push_queue WHERE send_id=?)").bind(now(), id, id).run();
  return rows.length;
}
const urlFor = (date) => "./?go=calendar&d=" + date;

// Rulează în fiecare minut: la 08:00 în ziua evenimentului și cu o oră înainte.
export async function cron(env) {
  if (!env.VAPID_PRIVATE_JWK) return;
  const L = local();
  // Doar evenimentele cu bifa „Trimite notificare push”.
  const today = await occurrences(env, L.date, 0, true);
  for (const o of today) {
    if (L.min >= 480 && L.min < 510) {
      const ttl = Math.max(3600, (22 * 60 - L.min) * 60);
      await queue(env, { kind: "day", event_id: o.id, occ_date: o.occ_date, title: o.title, body: o.event_time ? "Azi la " + o.event_time + "." : "Azi.", url: urlFor(o.occ_date), ttl });
    }
    if (o.event_time) {
      const t = toMin(o.event_time);
      if (L.min >= t - 60 && L.min < t - 30) await queue(env, { kind: "hour", event_id: o.id, occ_date: o.occ_date, title: o.title, body: "Peste o oră, la " + o.event_time + ".", url: urlFor(o.occ_date), ttl: 3600 });
    }
  }
  await drain(env, 25);
}

// ---------- Rute ----------
async function counts(env) {
  const since = new Date(Date.now() - 60 * 864e5).toISOString(), week = new Date(Date.now() - 7 * 864e5).toISOString();
  return await env.DB.prepare("SELECT SUM(endpoint IS NOT NULL) push, SUM(endpoint IS NOT NULL AND standalone=1) push_app, SUM(endpoint IS NOT NULL AND push_on_at>?) push_new, SUM(standalone=1) app, SUM(standalone=0) browser, COUNT(*) total FROM push_devices WHERE last_seen>? OR endpoint IS NOT NULL").bind(week, since).first();
}
export async function api(r, env, u, p) {
  const admin = u && u.role === "admin";
  if (p === "/api/push/key" && r.method === "GET") return json({ key: env.VAPID_PUBLIC_KEY || null });
  // Telefonul spune doar dacă aplicația e pe ecran și dacă are notificări pornite. Fără nume.
  if (p === "/api/push/hello" && r.method === "POST") {
    const b = await r.json(); if (!okDevice(b.device)) return json({ error: "Telefon necunoscut." }, 400);
    const sa = b.standalone ? 1 : 0, plat = ["ios", "android", "desktop"].includes(b.platform) ? b.platform : null;
    const ex = await env.DB.prepare("SELECT id,endpoint FROM push_devices WHERE id=?").bind(b.device).first();
    if (!ex) {
      const n = await env.DB.prepare("SELECT COUNT(*) n FROM push_devices").first(); if (+n.n > 3000) return json({ ok: true });
      await env.DB.prepare("INSERT INTO push_devices(id,standalone,platform,user_id) VALUES(?,?,?,?)").bind(b.device, sa, plat, u ? u.id : null).run();
    } else await env.DB.prepare("UPDATE push_devices SET standalone=?,platform=COALESCE(?,platform),user_id=COALESCE(?,user_id),last_seen=? WHERE id=?").bind(sa, plat, u ? u.id : null, now(), b.device).run();
    // Dacă telefonul a pierdut abonamentul, îl uităm și aici.
    if (ex && ex.endpoint && b.endpoint === null) await env.DB.prepare("UPDATE push_devices SET endpoint=NULL,p256dh=NULL,auth=NULL WHERE id=?").bind(b.device).run();
    return json({ ok: true, push: !!(ex && ex.endpoint && (b.endpoint === undefined || b.endpoint === ex.endpoint)) });
  }
  if (p === "/api/push/subscribe" && r.method === "POST") {
    const b = await r.json(); if (!okDevice(b.device)) return json({ error: "Telefon necunoscut." }, 400);
    const sa = b.standalone ? 1 : 0, plat = ["ios", "android", "desktop"].includes(b.platform) ? b.platform : null;
    if (b.off) { await env.DB.prepare("UPDATE push_devices SET endpoint=NULL,p256dh=NULL,auth=NULL,last_seen=? WHERE id=?").bind(now(), b.device).run(); return json({ ok: true }) }
    const s = b.subscription || {}, k = s.keys || {};
    if (!okEndpoint(s.endpoint) || !/^[A-Za-z0-9_-]{80,100}$/.test(k.p256dh || "") || !/^[A-Za-z0-9_-]{16,30}$/.test(k.auth || "")) return json({ error: "Abonament invalid." }, 400);
    await env.DB.prepare("UPDATE push_devices SET endpoint=NULL,p256dh=NULL,auth=NULL WHERE endpoint=? AND id<>?").bind(s.endpoint, b.device).run();
    await env.DB.prepare("INSERT INTO push_devices(id,standalone,platform,endpoint,p256dh,auth,user_id,push_on_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET standalone=excluded.standalone,platform=COALESCE(excluded.platform,platform),endpoint=excluded.endpoint,p256dh=excluded.p256dh,auth=excluded.auth,user_id=COALESCE(excluded.user_id,user_id),push_on_at=COALESCE(push_on_at,excluded.push_on_at),last_seen=excluded.push_on_at").bind(b.device, sa, plat, s.endpoint, k.p256dh, k.auth, u ? u.id : null, now()).run();
    return json({ ok: true });
  }
  if (!u) return json({ error: "Autentificare necesară" }, 401);
  if (!admin) return json({ error: "Interzis" }, 403);
  if (p === "/api/push/admin" && r.method === "GET") {
    const L = local(), c = await counts(env);
    const sends = (await env.DB.prepare("SELECT s.kind,s.title,s.body,s.created_at,s.audience,s.total,s.ok,s.failed,s.done_at,COALESCE(u.display_name,'') by_name FROM push_sends s LEFT JOIN users u ON u.id=s.created_by ORDER BY s.created_at DESC LIMIT 10").all()).results;
    const mine = await env.DB.prepare("SELECT COUNT(*) n FROM push_devices WHERE user_id=? AND endpoint IS NOT NULL").bind(u.id).first();
    const admins = await env.DB.prepare("SELECT COUNT(*) n FROM push_devices WHERE endpoint IS NOT NULL AND " + ADMIN_DEV).first();
    const upcoming = (await occurrences(env, L.date, 45)).slice(0, 30).map(o => ({ id: o.id, date: o.occ_date, time: o.event_time, title: o.title, type: o.event_type }));
    return json({ counts: c, sends, mine: +mine.n, admins: +admins.n, testMode: await testMode(env), ready: await vapidOk(env), upcoming });
  }
  if (p === "/api/push/send" && r.method === "POST") {
    const b = await r.json(), title = String(b.title || "").trim(), body = String(b.body || "").trim();
    if (!title || title.length > 60) return json({ error: "Titlul trebuie să aibă între 1 și 60 de caractere." }, 400);
    if (!body || body.length > 160) return json({ error: "Textul trebuie să aibă între 1 și 160 de caractere." }, 400);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || "") ? b.date : null;
    const q = await queue(env, { kind: b.only_me ? "test" : "manual", event_id: b.event_id ? String(b.event_id).slice(0, 60) : null, occ_date: date, title, body, url: date ? urlFor(date) : "./", ttl: 43200, by: u.id, only: b.only_me ? u.id : null });
    if (q && q.total) await drain(env, 40);
    const s = q ? await env.DB.prepare("SELECT total,ok,failed FROM push_sends WHERE id=?").bind(q.id).first() : null;
    return json({ ok: true, audience: q && q.audience, ...(s || { total: 0, ok: 0, failed: 0 }) });
  }
  if (p === "/api/push/users" && r.method === "GET") {
    const users = (await env.DB.prepare("SELECT u.display_name,u.role,(SELECT MAX(created_at) FROM sessions s WHERE s.user_id=u.id) last_login,(SELECT COUNT(*) FROM push_devices d WHERE d.user_id=u.id AND d.endpoint IS NOT NULL) phones FROM users u WHERE u.active=1 ORDER BY u.role,u.display_name").all()).results;
    return json({ users, counts: await counts(env) });
  }
  return json({ error: "Nu există" }, 404);
}
