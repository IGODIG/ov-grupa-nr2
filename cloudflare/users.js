// Conturile cu logare: listă, adăugare, rol, parolă, oprire. Doar adminii.
// Reguli: nimeni nu-și schimbă singur rolul și nu-și oprește contul; ultimul admin activ rămâne;
// după o schimbare de rol, parolă sau oprire, contul iese de pe toate telefoanele.
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const ROLE = r => (r === "admin" ? "admin" : "member");

async function audit(DB, actor, target, action, detail = "") {
  await DB.prepare("INSERT INTO user_audit(id,at,actor_id,target_id,action,detail) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(), new Date().toISOString(), actor, target, action, detail).run();
}

export async function api(r, env, u, p, { hash, sessionHash }) {
  if (!u || u.role !== "admin") return json({ error: "Interzis" }, 403);
  const DB = env.DB;

  if (p === "/api/users" && r.method === "GET") {
    const users = (await DB.prepare("SELECT u.id,u.display_name,u.email,u.role,u.active,(SELECT MAX(created_at) FROM sessions s WHERE s.user_id=u.id) last_login,(SELECT COUNT(*) FROM push_devices d WHERE d.user_id=u.id AND d.endpoint IS NOT NULL) phones FROM users u ORDER BY u.active DESC,u.role,u.display_name").all()).results;
    const log = (await DB.prepare("SELECT a.at,a.action,a.detail,COALESCE(x.display_name,'') actor,COALESCE(t.display_name,'') target FROM user_audit a LEFT JOIN users x ON x.id=a.actor_id LEFT JOIN users t ON t.id=a.target_id ORDER BY a.at DESC LIMIT 15").all()).results;
    return json({ me: u.id, users, log });
  }

  if (p === "/api/users" && r.method === "POST") {
    const b = await r.json(), email = String(b.email || "").trim().toLowerCase(), name = String(b.name || "").trim(), pw = String(b.password || ""), role = ROLE(b.role);
    if (name.length < 2 || name.length > 80) return json({ error: "Scrie numele (2–80 de caractere)." }, 400);
    if (!EMAIL.test(email) || email.length > 254) return json({ error: "Emailul nu pare corect." }, 400);
    if (pw.length < 12 || pw.length > 200) return json({ error: "Parola trebuie să aibă cel puțin 12 caractere." }, 400);
    if (pw.toLowerCase().includes(email.split("@")[0]) && email.split("@")[0].length >= 4) return json({ error: "Parola nu poate conține emailul." }, 400);
    if (await DB.prepare("SELECT id FROM users WHERE email=?").bind(email).first()) return json({ error: "Există deja un cont cu acest email." }, 409);
    const id = crypto.randomUUID();
    await DB.prepare("INSERT INTO users(id,email,display_name,password_hash,role) VALUES(?,?,?,?,?)").bind(id, email, name, await hash(pw), role).run();
    await audit(DB, u.id, id, "add", role);
    return json({ ok: true, id }, 201);
  }

  const m = p.match(/^\/api\/users\/([A-Za-z0-9-]{8,64})$/);
  if (m && r.method === "PUT") {
    const t = await DB.prepare("SELECT id,role,active,email FROM users WHERE id=?").bind(m[1]).first();
    if (!t) return json({ error: "Contul nu există." }, 404);
    const b = await r.json(), self = t.id === u.id;
    const role = b.role === undefined ? t.role : ROLE(b.role);
    const active = b.active === undefined ? +t.active : (b.active ? 1 : 0);
    const pw = b.password ? String(b.password) : "";
    if (self && (role !== t.role || active !== +t.active)) return json({ error: "Nu-ți poți schimba singur rolul și nu-ți poți opri contul." }, 400);
    if (pw && (pw.length < 12 || pw.length > 200)) return json({ error: "Parola trebuie să aibă cel puțin 12 caractere." }, 400);
    // Ultimul administrator activ nu poate fi scos sau oprit.
    if (t.role === "admin" && +t.active === 1 && (role !== "admin" || active !== 1)) {
      const n = await DB.prepare("SELECT COUNT(*) n FROM users WHERE role='admin' AND active=1 AND id<>?").bind(t.id).first();
      if (!+n.n) return json({ error: "Acesta e ultimul administrator. Fă întâi pe altcineva administrator." }, 400);
    }
    const changes = [];
    if (role !== t.role) changes.push(["role", role]);
    if (active !== +t.active) changes.push([active ? "start" : "stop", ""]);
    if (pw) changes.push(["password", ""]);
    if (!changes.length) return json({ ok: true, changed: 0 });
    await DB.prepare("UPDATE users SET role=?,active=?" + (pw ? ",password_hash=?" : "") + " WHERE id=?").bind(...(pw ? [role, active, await hash(pw), t.id] : [role, active, t.id])).run();
    // Contul iese de pe toate telefoanele (la tine rămâne doar telefonul de pe care lucrezi acum).
    await DB.prepare("DELETE FROM sessions WHERE user_id=? AND token_hash<>?").bind(t.id, self ? sessionHash : "").run();
    if (role !== "admin" || !active) await DB.prepare("UPDATE push_devices SET user_id=NULL WHERE user_id=?").bind(t.id).run();
    for (const [a, d] of changes) await audit(DB, u.id, t.id, a, d);
    return json({ ok: true, changed: changes.length });
  }
  return json({ error: "Rută inexistentă" }, 404);
}
