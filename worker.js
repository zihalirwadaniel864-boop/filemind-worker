const M1 = "@cf/meta/llama-3.2-3b-instruct", M2 = "@cf/meta/llama-3.1-8b-instruct";
const H = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET,POST,OPTIONS","Access-Control-Allow-Headers":"Content-Type,Authorization","Content-Type":"application/json"};
const J = (o, s = 200) => new Response(JSON.stringify(o), {status: s, headers: H});
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
async function hash(pw, salt) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({name:"PBKDF2", hash:"SHA-256", salt:new TextEncoder().encode(salt), iterations:100000}, k, 256));
}
const q1 = (db, s, ...a) => db.prepare(s).bind(...a).first();
const qa = async (db, s, ...a) => (await db.prepare(s).bind(...a).all()).results;
const qr = (db, s, ...a) => db.prepare(s).bind(...a).run();
const SQL = [
  "CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE, hash TEXT, salt TEXT, role TEXT DEFAULT 'user', created INTEGER)",
  "CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER, created INTEGER)",
  "CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY, name TEXT, price REAL, docs INTEGER, tokens INTEGER, sort INTEGER)",
  "CREATE TABLE IF NOT EXISTS nets (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, number TEXT, holder TEXT, info TEXT, active INTEGER DEFAULT 1)",
  "CREATE TABLE IF NOT EXISTS orders (ref TEXT PRIMARY KEY, user_id INTEGER, plan TEXT, price REAL, net TEXT, number TEXT, holder TEXT, info TEXT, tx TEXT, status TEXT, created INTEGER)",
  "CREATE TABLE IF NOT EXISTS subs (user_id INTEGER PRIMARY KEY, plan TEXT, until INTEGER)",
  "CREATE TABLE IF NOT EXISTS usage (user_id INTEGER, day TEXT, docs INTEGER DEFAULT 0, tokens INTEGER DEFAULT 0, PRIMARY KEY (user_id, day))",
  "CREATE TABLE IF NOT EXISTS docs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, name TEXT, size INTEGER, txt TEXT, status TEXT, created INTEGER)",
  "CREATE TABLE IF NOT EXISTS chats (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, role TEXT, txt TEXT, created INTEGER)",
  "CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT)",
  "CREATE TABLE IF NOT EXISTS lib (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, descr TEXT, txt TEXT, size INTEGER, created INTEGER)",
  "CREATE TABLE IF NOT EXISTS reqs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, email TEXT, kind TEXT, txt TEXT, status TEXT, created INTEGER)",
  "CREATE TABLE IF NOT EXISTS pages (scope TEXT, doc_id INTEGER, user_id INTEGER, n INTEGER, txt TEXT, norm TEXT, PRIMARY KEY (scope, doc_id, n))",
  "CREATE INDEX IF NOT EXISTS ix_pages_u ON pages (user_id)",
  "CREATE TABLE IF NOT EXISTS notifs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, kind TEXT, title TEXT, body TEXT, created INTEGER, read INTEGER DEFAULT 0)",
  "CREATE INDEX IF NOT EXISTS ix_notifs_u ON notifs (user_id)"
];
const GUIDE = `FONCTIONNALITÉS ACTUELLES DE FILEMIND AI :
- Documents : l’utilisateur importe des PDF, DOCX ou TXT (onglet Documents). Le texte est lu, il peut consulter ses fichiers, les supprimer et poser des questions dessus. Ses fichiers restent privés.
- Bibliothèque FileMind : documents officiels ajoutés par le Fondateur, visibles par tous (onglet Documents, section Bibliothèque). Chaque document a un nom, une description et une catégorie ; le bouton « Voir » l’ouvre. Tu peux les rechercher, les proposer et t’en servir.
- Assistant (toi) : tu réponds, expliques, résumes, compares et cherches dans les documents. L’historique est conservé et peut être effacé avec « Tout effacer ».
- Abonnements : Free, Basic, Pro, Premium, avec des quotas quotidiens de documents (valeurs exactes plus bas). Les documents déjà importés restent disponibles quand le quota du jour est atteint. Premium utilise une IA plus performante.
- Paiement manuel (onglet Abonnement) : choisir une formule et un réseau mobile money, une commande avec référence unique est créée, envoyer l’argent au numéro affiché, puis saisir la référence de la transaction. Le Fondateur vérifie le vrai paiement, puis active l’abonnement pour 30 jours. Une capture d’écran ne suffit pas.
- Réglages (onglet Plus) : langue français ou anglais, thème clair, sombre ou automatique, déconnexion, suppression du compte et des données.
- Fondateur : seul compte avec accès illimité et administration.`;
const RULES = "Tu es l’assistant de FileMind AI. Réponds naturellement, dans la langue de l’utilisateur. N’emploie jamais les expressions « espace utilisateur » ni « espace client ».\n\nSOURCES : tu reçois deux sources distinctes, les documents importés par l’utilisateur (ses fichiers personnels) et la bibliothèque officielle de FileMind. Ne les confonds jamais et dis toujours de laquelle tu t’inspires (« dans votre document … » ou « dans la bibliothèque FileMind, … »). Si elles se contredisent, signale-le. « Mon document » désigne les fichiers de l’utilisateur. N’invente jamais de contenu attribué à un fichier ; si l’information est absente des extraits, dis-le. Tu peux utiliser tes connaissances générales en le précisant.\n\nBIBLIOTHÈQUE : quand l’utilisateur cherche un document sur un thème (par exemple l’électricité), parcours le CATALOGUE et propose TOUS les documents correspondants (nom et courte description), puis demande lequel il veut. Quand il choisit, appuie-toi sur les extraits fournis pour résumer ou expliquer, et indique qu’il peut ouvrir le document complet avec le bouton « Voir » (onglet Documents, section Bibliothèque). Si tu n’as qu’un extrait, dis-le et propose de continuer par section ou chapitre. Si on te demande de classer un document, donne sa catégorie, ses mots-clés et un court résumé.\n\nGUIDE : tu connais précisément les fonctionnalités listées plus bas ; ne promets jamais une fonctionnalité qui n’y figure pas. Aide les nouveaux utilisateurs pas à pas. Si l’utilisateur est marqué NOUVEAU, accueille-le chaleureusement et guide-le : 1) importer un document, 2) poser une question, 3) découvrir la bibliothèque, 4) voir les abonnements.\n\nRÉSEAU DE PAIEMENT MANQUANT : si l’utilisateur dit que son réseau de mobile money n’est pas proposé ou demande un autre moyen de paiement, réponds avec empathie, rappelle les réseaux actuellement disponibles, dis que tu transmets sa demande au Fondateur, puis termine ta réponse par la balise exacte [[DEMANDE:nom du réseau]]. N’ajoute jamais cette balise dans un autre cas.";
function pick(txt, words, max) {
  if (txt.length <= max) return txt;
  const ch = [];
  for (let i = 0; i < txt.length; i += 1500) ch.push(txt.slice(i, i + 1500));
  const sc = ch.map((c, i) => ({i, s: words.filter(w => c.toLowerCase().includes(w)).length}));
  const n = Math.max(1, Math.floor(max / 1500));
  const top = [0, ...sc.slice(1).sort((a, b) => b.s - a.s).slice(0, n - 1).map(x => x.i)];
  return [...new Set(top)].sort((a, b) => a - b).map(i => ch[i]).join("\n[…]\n");
}
const TIERS = {
  free: {model: M1, maxTok: 600, pages: 4, rpm: 10, day: 300},
  basic: {model: M1, maxTok: 800, pages: 6, rpm: 10, day: 300},
  pro: {model: M1, maxTok: 1000, pages: 8, rpm: 15, day: 300},
  premium: {model: M2, maxTok: 1200, pages: 10, rpm: 20, day: 300},
  founder: {model: M2, maxTok: 1400, pages: 12, rpm: 40, day: 2000}
};
const RULES2 = RULES + "\n\nPAGES ET DOCUMENTS : le nombre de pages indiqué pour chaque document est exact. Les extraits fournis sont des passages choisis dans tout le document, pas le document entier : cite toujours le numéro de page ou de section de l’extrait utilisé, et si l’information n’apparaît dans aucun extrait, dis que tu ne l’as pas trouvée et propose de chercher autrement. Ne décris jamais une image, un graphique ou un schéma dont tu n’as pas reçu le contenu.\n\nMATHÉMATIQUES : donne la solution en étapes numérotées, claires, avec les formules écrites en texte simple. Quand une VÉRIFICATION PAR CALCUL EXACT est fournie, reprends exactement ce résultat. Sinon, vérifie ton résultat avant de répondre et dis si tu n’es pas sûr.";
const STOP = new Set("les des une que qui est dans pour par sur avec pas mon ton son ses mes tes nos vos leur plus mais aussi comme cette ces cet donc ainsi quoi dont quel quelle quels quelles fait faire the and for with biblioth bibliotheque explique expliquer parle parler dit dire document documents fichier fichiers page pages cherche chercher donne donner peux peut veux voudrais sais svp merci bonjour salut".split(" "));
const MC = new Map();
async function memo(k, ttl, fn) { const h = MC.get(k); if (h && h.e > Date.now()) return h.v; const v = await fn(); MC.set(k, {v, e: Date.now() + ttl}); return v; }
function snip(h, st) {
  const l = h.norm || "", i = Math.min(...st.map(x => l.indexOf(x)).filter(x => x >= 0)), k = isFinite(i) ? i : 0;
  return (k > 60 ? "…" : "") + String(h.txt).slice(Math.max(0, k - 60), k + 140).replace(/\s+/g, " ").trim() + "…";
}
const GEN = new Set("document documents fichier fichiers page pages cours livre contenu question parle parlent dit donne donner explique expliquer cherche trouve montre".split(" "));
const norm = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const dt = ms => new Date(ms).toLocaleDateString("fr-FR", {day: "2-digit", month: "long", year: "numeric"});
async function savePages(db, scope, id, uid, pages) {
  const rows = (Array.isArray(pages) ? pages : []).slice(0, 30).map(x => ({n: (+x.n) | 0, t: String(x.t || "").slice(0, 6000)})).filter(x => x.n > 0 && x.t.trim());
  if (rows.length) await db.batch(rows.map(r => db.prepare("INSERT OR REPLACE INTO pages (scope, doc_id, user_id, n, txt, norm) VALUES (?,?,?,?,?,?)").bind(scope, id, uid, r.n, r.t, norm(r.t))));
  return rows.length;
}
function tg(env, ctx, text) {
  if (!env.TG_TOKEN || !env.TG_CHAT) return;
  const job = fetch("https://api.telegram.org/bot" + env.TG_TOKEN + "/sendMessage", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({chat_id: env.TG_CHAT, text: text.slice(0, 3500)})}).catch(() => {});
  if (ctx && ctx.waitUntil) ctx.waitUntil(job);
}
async function notify(db, uid, kind, title, body) {
  await qr(db, "INSERT INTO notifs (user_id, kind, title, body, created, read) VALUES (?,?,?,?,?,0)", uid, kind, title, body, Date.now());
}
async function notifyFounders(db, env, ctx, title, body) {
  for (const f of await qa(db, "SELECT id FROM users WHERE role = 'founder'")) await notify(db, f.id, "admin", title, body);
  tg(env, ctx, title + "\n" + body);
}
// ---- exact math (rationals)
const gcd = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };
const R = (n, d = 1n) => { if (d === 0n) throw new Error("div0"); if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d) || 1n; return {n: n / g, d: d / g}; };
const add = (a, b) => R(a.n * b.d + b.n * a.d, a.d * b.d), sub = (a, b) => R(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a, b) => R(a.n * b.n, a.d * b.d), div = (a, b) => R(a.n * b.d, a.d * b.n), neg = a => R(-a.n, a.d);
function pw(a, e) {
  if (e.d !== 1n) throw new Error("exp");
  let k = e.n; if (k > 64n || k < -64n) throw new Error("big");
  const ng = k < 0n; if (ng) k = -k;
  let r = R(1n); for (let i = 0n; i < k; i++) r = mul(r, a);
  return ng ? div(R(1n), r) : r;
}
const parseNum = s => { const [i, f = ""] = s.split("."); return R(BigInt(i + f), 10n ** BigInt(f.length)); };
const isqrt = n => { if (n < 2n) return n; let x = BigInt(Math.floor(Math.sqrt(Number(n)))); while (x * x > n) x--; while ((x + 1n) * (x + 1n) <= n) x++; return x; };
const fr = r => r.d === 1n ? String(r.n) : r.n + "/" + r.d + " (≈ " + String(+(Number(r.n) / Number(r.d)).toPrecision(8)) + ")";
function evalMath(src, xv) {
  const raw = src.replace(/\s+/g, "");
  const t = raw.match(/\d+(?:\.\d+)?|[a-z]|[-+*/^()]/gi);
  if (!t || t.join("") !== raw) throw new Error("syntaxe");
  const k = [];
  for (const c of t) {
    const p = k[k.length - 1];
    if (/[a-z]/i.test(c) && c.toLowerCase() !== "x") throw new Error("variable");
    if (p !== undefined && /^(\d|x|\))/.test(p) && /^(\d|x|\()/i.test(c)) k.push("*");
    k.push(c.toLowerCase());
  }
  let i = 0;
  const peek = () => k[i], eat = () => k[i++];
  const atom = () => {
    const c = eat();
    if (c === undefined) throw new Error("fin");
    if (c === "(") { const v = expr(); if (eat() !== ")") throw new Error("parenthese"); return v; }
    if (c === "x") { if (xv === undefined) throw new Error("x"); return xv; }
    if (/^\d/.test(c)) return parseNum(c);
    throw new Error("syntaxe");
  };
  const power = () => { const a = atom(); if (peek() === "^") { eat(); return pw(a, unary()); } return a; };
  const unary = () => { if (peek() === "-") { eat(); return neg(unary()); } if (peek() === "+") { eat(); return unary(); } return power(); };
  const term = () => { let a = unary(); while (peek() === "*" || peek() === "/") { const o = eat(), b = unary(); a = o === "*" ? mul(a, b) : div(a, b); } return a; };
  const expr = () => { let a = term(); while (peek() === "+" || peek() === "-") { const o = eat(), b = term(); a = o === "+" ? add(a, b) : sub(a, b); } return a; };
  const v = expr();
  if (i !== k.length) throw new Error("reste");
  return v;
}
function mathCheck(q) {
  const s = q.replace(/×/g, "*").replace(/÷/g, "/").replace(/²/g, "^2").replace(/³/g, "^3").replace(/(\d),(\d)/g, "$1.$2");
  let best = "";
  for (const c of s.match(/[0-9xX()+\-*/^.=\s]{3,}/g) || []) {
    const z = c.trim().replace(/^[+*/^=.\s)]+|[-+*/^=.\s(]+$/g, "");
    if (/\d/.test(z) && /[-+*/^=]/.test(z) && z.length > best.length) best = z;
  }
  if (!best) return "";
  const kw = /calcul|combien (fait|font|vaut|valent)|r[ée]sou|[ée]quation/i.test(q);
  if (!kw && best.replace(/\s/g, "").length < 0.45 * q.replace(/\s/g, "").length) return "";
  try {
    const parts = best.split("=");
    if (parts.length === 1) return /x/i.test(best) ? "" : best + " = " + fr(evalMath(best));
    if (parts.length !== 2) return "";
    const f = x => sub(evalMath(parts[0], x), evalMath(parts[1], x));
    const [f0, f1, fm, f2] = [0n, 1n, -1n, 2n].map(v => f(R(v)));
    const c = f0, a = div(sub(add(f1, fm), mul(R(2n), c)), R(2n)), b = div(sub(f1, fm), R(2n));
    const chk = add(add(mul(R(4n), a), mul(R(2n), b)), c);
    if (chk.n !== f2.n || chk.d !== f2.d) return "";
    const eq = best.replace(/\s+/g, " ");
    if (a.n === 0n) {
      if (b.n === 0n) return eq + " → " + (c.n === 0n ? "vraie pour tout x" : "aucune solution");
      return eq + " → x = " + fr(div(neg(c), b));
    }
    const D = sub(mul(b, b), mul(R(4n), mul(a, c)));
    if (D.n < 0n) return eq + " → aucune solution réelle (discriminant " + fr(D) + ")";
    const sn = isqrt(D.n), sd = isqrt(D.d);
    if (sn * sn === D.n && sd * sd === D.d) {
      const sq = R(sn, sd), ta = mul(R(2n), a), x1 = div(add(neg(b), sq), ta), x2 = div(sub(neg(b), sq), ta);
      return eq + " → discriminant " + fr(D) + ", x = " + fr(x1) + (x1.n === x2.n && x1.d === x2.d ? "" : " ou x = " + fr(x2));
    }
    const dd = Number(D.n) / Number(D.d), A = Number(a.n) / Number(a.d), B = Number(b.n) / Number(b.d);
    return eq + " → discriminant " + fr(D) + " (pas un carré parfait), x ≈ " + (+((-B + Math.sqrt(dd)) / (2 * A)).toPrecision(8)) + " ou x ≈ " + (+((-B - Math.sqrt(dd)) / (2 * A)).toPrecision(8));
  } catch (e) { return ""; }
}
let ready = false;
async function init(db) {
  await db.batch(SQL.map(s => db.prepare(s)));
  for (const [t, c] of [["lib", "cat TEXT"], ["lib", "tags TEXT"], ["lib", "pages INTEGER"], ["lib", "secs INTEGER"], ["docs", "pages INTEGER"], ["docs", "secs INTEGER"], ["docs", "cat TEXT"], ["docs", "tags TEXT"], ["orders", "decided INTEGER"]]) { try { await db.prepare("ALTER TABLE " + t + " ADD COLUMN " + c).run(); } catch (e) {} }
  if (!(await q1(db, "SELECT COUNT(*) c FROM plans")).c) {
    await db.batch([
      ...[["free","Free",0,10,10000],["basic","Basic",5,30,null],["pro","Pro",8,60,null],["premium","Premium",12,100,null]].map((p, i) => db.prepare("INSERT INTO plans VALUES (?,?,?,?,?,?)").bind(...p, i)),
      ...["Airtel Money","Orange Money","M-Pesa (Vodacom)","Afrimoney"].map(n => db.prepare("INSERT INTO nets (name, number, holder, info, active) VALUES (?,?,?,?,1)").bind(n, "À renseigner", "À renseigner", "Envoyez le montant exact, puis saisissez la référence reçue par SMS."))
    ]);
  }
}
async function today(db) {
  const r = await q1(db, "SELECT v FROM settings WHERE k = 'tz'");
  return new Date(Date.now() + (r ? +r.v : 0) * 36e5).toISOString().slice(0, 10);
}
async function planOf(db, uid) {
  const r = await q1(db, "SELECT role FROM users WHERE id = ?", uid);
  if (r && r.role === "founder") return {p: {id: "founder", name: "Founder", price: 0, docs: 1e9, tokens: null}, until: null};
  const s = await q1(db, "SELECT plan, until FROM subs WHERE user_id = ?", uid);
  const id = s && s.until > Date.now() ? s.plan : "free";
  const p = (await q1(db, "SELECT * FROM plans WHERE id = ?", id)) || (await q1(db, "SELECT * FROM plans WHERE id = 'free'"));
  return {p, until: s ? s.until : null};
}
async function usedOf(db, uid) {
  return (await q1(db, "SELECT docs, tokens FROM usage WHERE user_id = ? AND day = ?", uid, await today(db))) || {docs: 0, tokens: 0};
}
async function bump(db, uid, d, t) {
  await qr(db, "INSERT INTO usage (user_id, day, docs, tokens) VALUES (?,?,?,?) ON CONFLICT(user_id, day) DO UPDATE SET docs = docs + ?, tokens = tokens + ?", uid, await today(db), d, t, d, t);
}
async function session(db, uid) {
  const t = crypto.randomUUID() + crypto.randomUUID();
  await qr(db, "INSERT INTO sessions VALUES (?,?,?)", t, uid, Date.now());
  return t;
}
export default {
  async fetch(req, env, ctx) {
    if (req.method === "OPTIONS") return new Response(null, {headers: H});
    const p = new URL(req.url).pathname, ai = env.AI || env.IA, db = env.DB;
    if (req.method !== "POST") return J({ok: "FileMind worker OK", db: !!db, ai: !!ai, v: 4});
    try {
      if (!db) return J({error: "Liaison DB introuvable"}, 500);
      if (!ready) { await init(db); ready = true; }
      const b = await req.json().catch(() => ({}));
      if (p === "/register" || p === "/login") {
        const e = String(b.email || "").trim().toLowerCase(), pw = String(b.password || "");
        if (!/^\S+@\S+\.\S+$/.test(e) || pw.length < 8) return J({error: "E-mail invalide ou mot de passe trop court (8 caractères minimum)"}, 400);
        if (p === "/register") {
          if (await q1(db, "SELECT 1 FROM users WHERE email = ?", e)) return J({error: "Ce compte existe déjà"}, 409);
          const n = (await q1(db, "SELECT COUNT(*) c FROM users")).c, salt = crypto.randomUUID(), role = n === 0 ? "founder" : "user";
          const r = await qr(db, "INSERT INTO users (email, hash, salt, role, created) VALUES (?,?,?,?,?)", e, await hash(pw, salt), salt, role, Date.now());
          return J({token: await session(db, r.meta.last_row_id), email: e, role});
        }
        const u = await q1(db, "SELECT * FROM users WHERE email = ?", e);
        if (!u || u.hash !== await hash(pw, u.salt)) return J({error: "E-mail ou mot de passe incorrect"}, 401);
        return J({token: await session(db, u.id), email: u.email, role: u.role});
      }
      const tk = (req.headers.get("Authorization") || "").replace("Bearer ", "");
      const me = tk && await q1(db, "SELECT u.id, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?", tk);
      if (!me) return J({error: "Non connecté"}, 401);
      const F = me.role === "founder", uid = me.id;
      if (p === "/me") return J(me);
      if (p === "/logout") { await qr(db, "DELETE FROM sessions WHERE token = ?", tk); return J({ok: 1}); }
      if (p === "/plans") return J({plans: await qa(db, "SELECT * FROM plans ORDER BY sort"), nets: await qa(db, "SELECT id, name, number, holder, info FROM nets WHERE active = 1")});
      if (p === "/sub") {
        const {p: pl, until} = await planOf(db, uid), u = await usedOf(db, uid);
        return J({plan: pl.id, until, limits: {docs: pl.docs, tokens: pl.tokens}, used: u});
      }
      if (p === "/lib/list") return J({lib: await qa(db, "SELECT id, name, descr, cat, tags, pages, secs, size, LENGTH(txt) n, created FROM lib ORDER BY id DESC")});
      if (p === "/lib/get") { const d = await q1(db, "SELECT name, descr, txt FROM lib WHERE id = ?", +b.id); return d ? J({name: d.name, descr: d.descr, text: d.txt}) : J({error: "Document introuvable"}, 404); }
      if (p === "/docs/list") return J({docs: await qa(db, "SELECT id, name, size, status, pages, secs, cat, tags, LENGTH(txt) n, created FROM docs WHERE user_id = ? ORDER BY id DESC", uid)});
      if (p === "/docs/add") {
        const {p: pl} = await planOf(db, uid), u = await usedOf(db, uid);
        if (u.docs >= pl.docs) return J({error: "Quota quotidien de documents atteint. Passez à un abonnement supérieur."}, 429);
        const txt = String(b.text || "").slice(0, 100000), pg = Math.min(+b.pages || 0, 5000) || null, sc = Math.min(+b.secs || 0, 5000) || null;
        const r = await qr(db, "INSERT INTO docs (user_id, name, size, txt, status, created, pages, secs) VALUES (?,?,?,?,?,?,?,?)", uid, String(b.name || "document").slice(0, 200), +b.size || 0, txt, txt.trim() ? "ok" : "error", Date.now(), pg, sc);
        await bump(db, uid, 1, 0);
        return J({ok: 1, id: r.meta.last_row_id});
      }
      if (p === "/docs/classify") {
        const d = await q1(db, "SELECT id, name, txt FROM docs WHERE id = ? AND user_id = ?", +b.id, uid);
        if (!d) return J({error: "Document introuvable"}, 404);
        const sample = ((await qa(db, "SELECT txt FROM pages WHERE scope = 'doc' AND doc_id = ? ORDER BY n LIMIT 3", d.id)).map(x => x.txt).join("\n") || d.txt || "").slice(0, 3000);
        let cat = "", tags = "";
        if (ai && sample.trim()) {
          try {
            const o = await ai.run(M1, {messages: [{role: "system", content: "Tu classes des documents. Réponds uniquement avec un JSON de la forme {\"categorie\":\"une catégorie courte\",\"mots_cles\":[\"5 à 8 mots-clés\"]}"}, {role: "user", content: "Titre : " + d.name + "\nExtrait :\n" + sample}], max_tokens: 200});
            const m = String(o.response || "").match(/\{[\s\S]*\}/);
            if (m) { const j = JSON.parse(m[0]); cat = String(j.categorie || "").slice(0, 60); tags = [].concat(j.mots_cles || []).join(", ").slice(0, 200); }
          } catch (e) {}
        }
        await qr(db, "UPDATE docs SET cat = ?, tags = ? WHERE id = ?", cat, tags, d.id);
        return J({ok: 1, cat, tags});
      }
      if (p === "/doc/read") {
        const lib = b.scope === "lib", id = +b.id;
        const m = lib ? await q1(db, "SELECT id, name, descr, cat, tags, pages, secs, txt FROM lib WHERE id = ?", id) : await q1(db, "SELECT id, name, cat, tags, pages, secs, txt FROM docs WHERE id = ? AND user_id = ?", id, uid);
        if (!m) return J({error: "Document introuvable"}, 404);
        const from = Math.max(1, +b.from || 1), to = from + 19;
        const rows = await qa(db, "SELECT n, txt FROM pages WHERE scope = ? AND doc_id = ? AND n BETWEEN ? AND ? ORDER BY n", lib ? "lib" : "doc", id, from, to);
        return J({meta: {name: m.name, descr: m.descr || "", cat: m.cat || "", tags: m.tags || "", pages: m.pages, secs: m.secs}, total: m.pages || m.secs || 1, pages: rows.length ? rows : (from === 1 ? [{n: 1, txt: m.txt || ""}] : [])});
      }
      if (p === "/files/search") {
        const ws = [...new Set(norm(b.q).split(/[^a-z0-9]+/).filter(x => x.length > 2 && !STOP.has(x) && !GEN.has(x)))].slice(0, 6), st = ws.map(w0 => w0.length >= 8 ? w0.slice(0, 7) : w0);
        if (!st.length) return J({results: [], hits: []});
        const like = st.map(x => "%" + x + "%"), cond = st.map(() => "norm LIKE ?").join(" OR ");
        if (b.id) {
          const lib = b.scope === "lib", rows = await qa(db, "SELECT n, txt, norm FROM pages WHERE scope = ? AND doc_id = ? AND (scope = 'lib' OR user_id = ?) AND (" + cond + ") ORDER BY n LIMIT 200", lib ? "lib" : "doc", +b.id, uid, ...like);
          return J({hits: rows.map(r => ({n: r.n, s: st.filter(x => r.norm.includes(x)).length, snip: snip(r, st)})).sort((a, c) => c.s - a.s || a.n - c.n).slice(0, 60)});
        }
        const [dl, ll, hit] = await Promise.all([
          qa(db, "SELECT id, name, pages, secs, cat, tags FROM docs WHERE user_id = ? AND status = 'ok'", uid),
          qa(db, "SELECT id, name, descr, pages, secs, cat, tags FROM lib"),
          qa(db, "SELECT scope, doc_id, n, txt, norm FROM pages WHERE ((scope = 'doc' AND user_id = ?) OR scope = 'lib') AND (" + cond + ") LIMIT 600", uid, ...like)
        ]);
        const res = new Map(), add = (scope, d) => { const k = scope + d.id; if (!res.has(k)) res.set(k, {scope, id: d.id, name: d.name, pages: d.pages, secs: d.secs, cat: d.cat || "", score: 0, hits: []}); return res.get(k); };
        for (const d of dl) { const s = st.filter(x => norm([d.name, d.cat, d.tags].join(" ")).includes(x)).length; if (s) add("doc", d).score += s * 5; }
        for (const d of ll) { const s = st.filter(x => norm([d.name, d.descr, d.cat, d.tags].join(" ")).includes(x)).length; if (s) add("lib", d).score += s * 5; }
        const dm = new Map(dl.map(d => [d.id, d])), lm = new Map(ll.map(d => [d.id, d]));
        for (const h of hit) {
          const lib = h.scope === "lib", d = (lib ? lm : dm).get(h.doc_id);
          if (!d) continue;
          const r = add(lib ? "lib" : "doc", d), s = st.filter(x => h.norm.includes(x)).length;
          r.score += s; r.hits.push({n: h.n, s, snip: snip(h, st)});
        }
        return J({results: [...res.values()].map(r => ({...r, hits: r.hits.sort((a, c) => c.s - a.s || a.n - c.n).slice(0, 3)})).sort((a, c) => c.score - a.score).slice(0, 20)});
      }
      if (p === "/docs/pages") {
        const d = await q1(db, "SELECT id FROM docs WHERE id = ? AND user_id = ?", +b.id, uid);
        if (!d) return J({error: "Document introuvable"}, 404);
        return J({ok: await savePages(db, "doc", d.id, uid, b.pages)});
      }
      if (p === "/docs/delete") {
        await db.batch([db.prepare("DELETE FROM pages WHERE scope = 'doc' AND doc_id = ? AND user_id = ?").bind(+b.id, uid), db.prepare("DELETE FROM docs WHERE id = ? AND user_id = ?").bind(+b.id, uid)]);
        return J({ok: 1});
      }
      if (p === "/notifs") return J({notifs: await qa(db, "SELECT id, kind, title, body, created, read FROM notifs WHERE user_id = ? ORDER BY id DESC LIMIT 30", uid), unread: (await q1(db, "SELECT COUNT(*) c FROM notifs WHERE user_id = ? AND read = 0", uid)).c});
      if (p === "/notifs/read") { await qr(db, "UPDATE notifs SET read = 1 WHERE user_id = ?", uid); return J({ok: 1}); }
      if (p === "/chat/history") return J({chat: await qa(db, "SELECT role, txt FROM (SELECT id, role, txt FROM chats WHERE user_id = ? ORDER BY id DESC LIMIT 50) ORDER BY id", uid)});
      if (p === "/chat/clear") { await qr(db, "DELETE FROM chats WHERE user_id = ?", uid); return J({ok: 1}); }
      if (p === "/chat") {
        if (!ai) return J({error: "Liaison IA introuvable"}, 500);
        const q = String(b.q || "").trim().slice(0, 2000);
        if (!q) return J({error: "Question vide"}, 400);
        const now = Date.now(), {p: pl} = await planOf(db, uid), tier = TIERS[pl.id] || TIERS.free;
        const [c1, c2, u] = await Promise.all([
          q1(db, "SELECT COUNT(*) c FROM chats WHERE user_id = ? AND role = 'user' AND created > ?", uid, now - 60000),
          q1(db, "SELECT COUNT(*) c FROM chats WHERE user_id = ? AND role = 'user' AND created > ?", uid, now - 864e5),
          usedOf(db, uid)
        ]);
        if (c1.c >= tier.rpm) return J({error: "Trop de messages. Réessayez dans une minute."}, 429);
        if (c2.c >= tier.day) return J({error: "Limite de protection quotidienne atteinte."}, 429);
        if (pl.tokens && u.tokens >= pl.tokens) return J({error: "Quota quotidien de tokens atteint. Passez à un abonnement supérieur."}, 429);
        const nq = norm(q), words = [...new Set(nq.split(/[^a-z0-9]+/).filter(x => x.length > 2 && !STOP.has(x)))].slice(0, 8);
        const wantLib = /biblioth|librar/.test(nq), overview = /resum|synthese|sommaire|plan du|de quoi (parle|traite)|vue d.ensemble/.test(nq);
        const pm = nq.match(/page\s*(?:n\s*)?(\d{1,4})/), last = /derniere page|last page/.test(nq);
        const kw = words.map(x => "%" + x + "%"), mth = mathCheck(q);
        const [docs, cat, nets, plansTxt, extra, cnt, hist, hits, legacy] = await Promise.all([
          qa(db, "SELECT id, name, pages, secs, LENGTH(txt) n FROM docs WHERE user_id = ? AND status = 'ok' ORDER BY id DESC LIMIT 20", uid),
          memo("cat", 30000, () => qa(db, "SELECT id, name, descr, cat, tags, pages, secs FROM lib ORDER BY id DESC LIMIT 60")),
          memo("nets", 30000, async () => (await qa(db, "SELECT name FROM nets WHERE active = 1")).map(n => n.name).join(", ") || "aucun pour le moment"),
          memo("plans", 30000, async () => (await qa(db, "SELECT name, price, docs, tokens FROM plans ORDER BY sort")).map(x => "- " + x.name + " : " + x.price + " $" + (x.price ? "/mois" : "") + ", " + x.docs + " documents/jour" + (x.tokens ? ", " + x.tokens + " tokens/jour" : ", sans plafond de tokens affiché")).join("\n")),
          memo("extra", 30000, async () => ((await q1(db, "SELECT v FROM settings WHERE k = 'guide_extra'")) || {v: ""}).v),
          q1(db, "SELECT (SELECT COUNT(*) FROM chats WHERE user_id = ?) a, (SELECT COUNT(*) FROM docs WHERE user_id = ?) b", uid, uid),
          qa(db, "SELECT role, txt FROM (SELECT id, role, txt FROM chats WHERE user_id = ? ORDER BY id DESC LIMIT 6) ORDER BY id", uid),
          kw.length ? qa(db, "SELECT scope, doc_id, n, txt, norm FROM pages WHERE ((scope = 'doc' AND user_id = ?) OR scope = 'lib') AND (" + kw.map(() => "norm LIKE ?").join(" OR ") + ") LIMIT 150", uid, ...kw) : [],
          qa(db, "SELECT name, txt FROM docs WHERE user_id = ? AND status = 'ok' AND secs IS NULL ORDER BY id DESC LIMIT 2", uid)
        ]);
        const dn = new Map(docs.map(d => [d.id, d])), ln = new Map(cat.map(d => [d.id, d]));
        if (/combien de pages?|nombre de pages?|how many pages/.test(nq)) {
          const skip = new Set(["combien", "pages", "page", "nombre", "document", "fichier", "livre", "cours", "dans", "contient", "compte", "ce", "mon", "de", "du", "la", "le", "les", "un", "une", "cet", "cette", "il", "au", "aux", "en", "et", "est", "que", "cela"]);
          const toks = nq.split(/[^a-z0-9]+/).filter(x => x.length > 1 && !STOP.has(x) && !skip.has(x));
          const cands = [...docs.map(d => ({d, lib: 0})), ...cat.map(d => ({d, lib: 1}))].map(c => ({c, s: toks.filter(x => norm(c.d.name).includes(x)).length}));
          const best = cands.filter(x => x.s > 0).sort((a, b) => b.s - a.s || a.c.lib - b.c.lib)[0], tgt = best ? best.c : (!toks.length && docs[0] ? {d: docs[0], lib: 0} : null);
          if (tgt) {
            const d = tgt.d, txt = d.pages ? "Le document « " + d.name + " » compte exactement " + d.pages + " pages (" + (tgt.lib ? "bibliothèque FileMind" : "votre document") + ")." : d.secs ? "Le document « " + d.name + " » n’a pas de pages numérotées (format non paginé) : il a été découpé en " + d.secs + " sections pour l’analyse." : "Le document « " + d.name + " » a été importé avant la mise à jour : son nombre de pages n’est pas enregistré. Supprimez-le puis importez-le de nouveau pour l’obtenir.";
            await db.batch([db.prepare("INSERT INTO chats (user_id, role, txt, created) VALUES (?,?,?,?)").bind(uid, "user", q, now), db.prepare("INSERT INTO chats (user_id, role, txt, created) VALUES (?,?,?,?)").bind(uid, "assistant", txt, now + 1)]);
            if (!b.stream) return J({text: txt, refs: []});
            return new Response("data: " + JSON.stringify({t: txt}) + "\n\ndata: " + JSON.stringify({done: true, text: txt, refs: []}) + "\n\n", {headers: {...H, "Content-Type": "text/event-stream", "Cache-Control": "no-cache"}});
          }
        }
        const sc = hits.map(h => ({h, s: words.filter(x => h.norm.includes(x)).length})).sort((a, b) => b.s - a.s).slice(0, tier.pages).map(x => x.h);
        const pd = docs.find(d => d.secs || d.pages), forced = [];
        if (pd && (pm || last)) {
          const r = await q1(db, "SELECT scope, doc_id, n, txt FROM pages WHERE scope = 'doc' AND doc_id = ? AND n = ?", pd.id, last ? (pd.pages || pd.secs) : +pm[1]);
          if (r) forced.push(r);
        }
        let ov = "";
        if (pd && overview) {
          const rows = await qa(db, "SELECT n, SUBSTR(txt, 1, 220) t FROM pages WHERE scope = 'doc' AND doc_id = ? ORDER BY n LIMIT 80", pd.id);
          ov = "\n\nSURVOL DU DOCUMENT « " + pd.name + " » (début de chaque " + (pd.pages ? "page" : "section") + ") :\n" + rows.map(r => r.n + ". " + r.t).join("\n");
        }
        const info = h => { const m = h.scope === "lib" ? ln.get(h.doc_id) : dn.get(h.doc_id); return {lib: h.scope === "lib", name: m ? m.name : "?", unit: m && m.pages ? "page" : "section"}; };
        const seen = new Set(), ex = [], cite = new Map();
        for (const h of [...forced, ...sc]) {
          const k = h.scope + h.doc_id + "-" + h.n;
          if (seen.has(k)) continue;
          seen.add(k);
          const i = info(h);
          ex.push("### [" + (i.lib ? "Bibliothèque FileMind" : "Document de l’utilisateur") + "] " + i.name + " — " + i.unit + " " + h.n + "\n" + h.txt.slice(0, 1500));
          const ck = (i.lib ? "📚 " : "📄 ") + i.name;
          if (!cite.has(ck)) cite.set(ck, {unit: i.unit, ns: []});
          cite.get(ck).ns.push(h.n);
        }
        const meta = cat.map(d => ({d, s: words.filter(x => !GEN.has(x) && norm([d.name, d.descr, d.cat, d.tags].join(" ")).includes(x)).length})).filter(x => x.s > 0 || wantLib).sort((a, b) => b.s - a.s);
        let lg = legacy.map(d => "### [Document de l’utilisateur] " + d.name + "\n" + pick(d.txt, words, 4000)).join("\n\n");
        const lm = meta.find(x => !x.d.secs);
        if (lm) { const r = await q1(db, "SELECT txt FROM lib WHERE id = ?", lm.d.id); if (r) lg += "\n\n### [Bibliothèque FileMind] " + lm.d.name + " — " + (lm.d.descr || "") + "\n" + pick(r.txt, words, 4000); }
        const facts = docs.length ? docs.map(d => "- " + d.name + " : " + (d.pages ? d.pages + " pages (nombre exact)" : d.secs ? d.secs + " sections, nombre de pages inconnu" : d.n + " caractères")).join("\n") : "aucun";
        const catalog = cat.map(d => "- " + d.name + " — " + (d.descr || "") + (d.cat ? " [catégorie : " + d.cat + (d.tags ? " ; mots-clés : " + d.tags : "") + "]" : "") + (d.pages ? " (" + d.pages + " pages)" : "")).join("\n") || "(bibliothèque vide)";
        const fresh = !cnt.a && !cnt.b;
        const sys = RULES2 + "\n\n" + GUIDE + (extra ? "\n\nNOUVEAUTÉS ET PRÉCISIONS DU FONDATEUR :\n" + extra : "") + "\n\nÉTAT ACTUEL :\n" + plansTxt + "\nRéseaux de paiement disponibles : " + nets + "\nUtilisateur : " + (fresh ? "NOUVEAU (aucun document, aucune conversation)" : "habitué") + "\n\nDOCUMENTS IMPORTÉS PAR L’UTILISATEUR :\n" + facts + "\n\nCATALOGUE DE LA BIBLIOTHÈQUE FILEMIND (tous les documents) :\n" + catalog + ov + "\n\nEXTRAITS PERTINENTS (chaque extrait indique sa source et sa page) :\n" + (ex.join("\n\n") || "aucun") + (lg ? "\n\n" + lg : "") + (mth ? "\n\nVÉRIFICATION PAR CALCUL EXACT (résultat déterministe, à reprendre tel quel) : " + mth : "");
        const messages = [{role: "system", content: sys}, ...hist.map(h => ({role: h.role, content: h.txt})), {role: "user", content: q}];
        const finish = async rawIn => {
          const mk = rawIn.match(/\[\[DEMANDE:([^\]]*)\]\]/), raw = rawIn.replace(/\[\[DEMANDE:[^\]]*\]\]/g, "").trim();
          const net = (mk && mk[1].trim()) || (/(airtel|orange|m-?pesa|vodacom|afrimoney|africell|mtn|tigo|equity|mobile money|réseau|reseau)/i.test(q) && /(pas |n’est|n'est|absent|manque|aucun|autre|sans |indisponible|ajout)/i.test(q) && /(pay|abonn|réseau|reseau|mobile money)/i.test(q) ? q.slice(0, 120) : "");
          let note = "";
          if (net) {
            if (!(await q1(db, "SELECT 1 FROM reqs WHERE user_id = ? AND kind = 'network' AND created > ?", uid, now - 864e5))) {
              await qr(db, "INSERT INTO reqs (user_id, email, kind, txt, status, created) VALUES (?,?,?,?,?,?)", uid, me.email, "network", net + " — « " + q.slice(0, 300) + " »", "new", now);
              await notifyFounders(db, env, ctx, "📨 Réseau de paiement demandé", me.email + " : " + net);
            }
            note = "\n\n📨 Votre demande a été transmise au Fondateur.";
          }
          const src = [...cite].map(([k, v]) => { const ns = [...new Set(v.ns)].sort((a, b) => a - b); return k + " (" + v.unit + (ns.length > 1 ? "s " : " ") + ns.join(", ") + ")"; }).join("\n");
          const text = raw + note + (mth ? "\n\n🧮 Calcul exact vérifié : " + mth : "") + (src ? "\n\n— Sources consultées —\n" + src : "");
          await db.batch([
            db.prepare("INSERT INTO chats (user_id, role, txt, created) VALUES (?,?,?,?)").bind(uid, "user", q, now),
            db.prepare("INSERT INTO chats (user_id, role, txt, created) VALUES (?,?,?,?)").bind(uid, "assistant", text, now + 1)
          ]);
          await bump(db, uid, 0, Math.ceil((sys.length + q.length + text.length) / 4));
          const ids = [...new Set([...hits.filter(h => h.scope === "lib").map(h => h.doc_id), ...meta.map(x => x.d.id)])].slice(0, 5);
          return {text, refs: ids.map(id => ({id, name: (ln.get(id) || {}).name || "?"}))};
        };
        const run = (model, stream) => ai.run(model, {messages, max_tokens: tier.maxTok, stream});
        if (b.stream === true) {
          let st;
          try { st = await run(tier.model, true); } catch (e) { st = await run(M1, true); }
          const enc = new TextEncoder(), dec = new TextDecoder();
          let buf = "", full = "";
          const ts = new TransformStream({
            transform(chunk, ctrl) {
              buf += dec.decode(chunk, {stream: true});
              const ls = buf.split("\n"); buf = ls.pop();
              for (const l of ls) {
                if (!l.startsWith("data:")) continue;
                const d = l.slice(5).trim();
                if (!d || d === "[DONE]") continue;
                try {
                  const j = JSON.parse(d), t = j.response ?? j.choices?.[0]?.delta?.content ?? "";
                  if (t) { full += t; ctrl.enqueue(enc.encode("data: " + JSON.stringify({t}) + "\n\n")); }
                } catch (e) {}
              }
            },
            async flush(ctrl) {
              try {
                if (!full.trim()) throw new Error("Réponse vide");
                const f = await finish(full);
                ctrl.enqueue(enc.encode("data: " + JSON.stringify({done: true, text: f.text, refs: f.refs}) + "\n\n"));
              } catch (e) { ctrl.enqueue(enc.encode("data: " + JSON.stringify({done: true, text: "⚠ " + String(e.message || e), refs: []}) + "\n\n")); }
            }
          });
          return new Response(st.pipeThrough(ts), {headers: {...H, "Content-Type": "text/event-stream", "Cache-Control": "no-cache"}});
        }
        let out;
        try { out = await run(tier.model, false); } catch (e) { out = await run(M1, false); }
        const raw0 = out.response || out.choices?.[0]?.message?.content;
        if (!raw0) return J({error: "Réponse vide"}, 502);
        const f = await finish(raw0);
        return J({text: f.text, refs: f.refs});
      }
      if (p === "/orders") return J({orders: await qa(db, "SELECT * FROM orders WHERE user_id = ? ORDER BY created DESC LIMIT 20", uid)});
      if (p === "/order/create") {
        const pl = await q1(db, "SELECT * FROM plans WHERE id = ? AND price > 0", String(b.plan)), n = await q1(db, "SELECT * FROM nets WHERE id = ? AND active = 1", +b.net);
        if (!pl || !n) return J({error: "Formule ou moyen de paiement indisponible"}, 400);
        if ((await q1(db, "SELECT COUNT(*) c FROM orders WHERE user_id = ? AND status IN ('pending','awaiting')", uid)).c >= 5) return J({error: "Trop de commandes en attente"}, 429);
        const ref = "FM-" + crypto.randomUUID().slice(0, 8).toUpperCase();
        await qr(db, "INSERT INTO orders (ref, user_id, plan, price, net, number, holder, info, tx, status, created) VALUES (?,?,?,?,?,?,?,?,?,?,?)", ref, uid, pl.id, pl.price, n.name, n.number, n.holder, n.info, "", "pending", Date.now());
        await notifyFounders(db, env, ctx, "🆕 Nouvelle demande d’abonnement", me.email + " · " + pl.name + " · " + pl.price + " $ · " + n.name + " · réf " + ref);
        return J({order: await q1(db, "SELECT * FROM orders WHERE ref = ?", ref)});
      }
      if (p === "/order/submit") {
        const tx = String(b.tx || "").trim().slice(0, 100);
        if (tx.length < 4) return J({error: "Référence de transaction trop courte"}, 400);
        const r = await qr(db, "UPDATE orders SET tx = ?, status = 'awaiting' WHERE ref = ? AND user_id = ? AND status = 'pending'", tx, String(b.ref), uid);
        if (!r.meta.changes) return J({error: "Commande introuvable ou déjà soumise"}, 404);
        const od = await q1(db, "SELECT * FROM orders WHERE ref = ?", String(b.ref));
        await notifyFounders(db, env, ctx, "💰 Paiement déclaré à vérifier", me.email + " · " + od.plan + " · " + od.price + " $ · " + od.net + " · réf " + od.ref + " · transaction : " + tx + " (à vérifier sur votre relevé)");
        return J({ok: 1});
      }
      if (p === "/account/delete") {
        await db.batch(["docs", "chats", "usage", "subs", "sessions", "notifs"].map(t => db.prepare("DELETE FROM " + t + " WHERE user_id = ?").bind(uid)).concat(db.prepare("DELETE FROM pages WHERE scope = 'doc' AND user_id = ?").bind(uid), db.prepare("DELETE FROM users WHERE id = ?").bind(uid)));
        return J({ok: 1});
      }
      if (!p.startsWith("/admin/")) return J({error: "Route inconnue"}, 404);
      if (!F) return J({error: "Accès réservé au Fondateur"}, 403);
      MC.clear();
      if (p === "/admin/stats") {
        const c = async s => (await q1(db, s)).c, d = await today(db);
        return J({
          stats: {users: await c("SELECT COUNT(*) c FROM users"), docs: await c("SELECT COUNT(*) c FROM docs"), msgs: await c("SELECT COUNT(*) c FROM chats WHERE role = 'user'"), revenue: await c("SELECT COALESCE(SUM(price), 0) c FROM orders WHERE status = 'confirmed'"), today: (await q1(db, "SELECT COALESCE(SUM(docs), 0) c FROM usage WHERE day = ?", d)).c},
          orders: await qa(db, "SELECT o.*, u.email FROM orders o JOIN users u ON u.id = o.user_id ORDER BY (o.status = 'awaiting') DESC, o.created DESC LIMIT 50"),
          users: await qa(db, "SELECT u.email, u.role, s.plan, s.until FROM users u LEFT JOIN subs s ON s.user_id = u.id ORDER BY u.id LIMIT 100"),
          plans: await qa(db, "SELECT * FROM plans ORDER BY sort"), nets: await qa(db, "SELECT * FROM nets"),
          tz: +((await q1(db, "SELECT v FROM settings WHERE k = 'tz'")) || {v: 0}).v,
          reqs: await qa(db, "SELECT * FROM reqs ORDER BY (status = 'new') DESC, id DESC LIMIT 50"),
          guide: ((await q1(db, "SELECT v FROM settings WHERE k = 'guide_extra'")) || {v: ""}).v
        });
      }
      if (p === "/admin/order") {
        const o = await q1(db, "SELECT * FROM orders WHERE ref = ? AND status = 'awaiting'", String(b.ref));
        if (!o) return J({error: "Commande introuvable ou déjà traitée"}, 404);
        const now = Date.now();
        if (b.action === "confirm") {
          const until = now + 30 * 864e5, pn = await q1(db, "SELECT * FROM plans WHERE id = ?", o.plan);
          await db.batch([
            db.prepare("UPDATE orders SET status = 'confirmed', decided = ? WHERE ref = ?").bind(now, o.ref),
            db.prepare("INSERT INTO subs (user_id, plan, until) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET plan = ?, until = ?").bind(o.user_id, o.plan, until, o.plan, until)
          ]);
          await notify(db, o.user_id, "sub", "Abonnement " + pn.name + " activé ✅", "Votre paiement a été vérifié (réf " + o.ref + "). Formule " + pn.name + " activée le " + dt(now) + ", valable jusqu’au " + dt(until) + ". Nouvelles limites : " + pn.docs + " documents/jour" + (pn.tokens ? ", " + pn.tokens + " tokens/jour" : ", sans plafond quotidien de tokens affiché") + (o.plan === "premium" ? ". Vous bénéficiez de l’IA la plus performante." : "."));
        } else {
          await qr(db, "UPDATE orders SET status = 'rejected', decided = ? WHERE ref = ?", now, o.ref);
          await notify(db, o.user_id, "sub", "Paiement non confirmé", "Votre paiement (réf " + o.ref + ") n’a pas pu être vérifié. Vous pouvez vérifier la référence de transaction ou refaire une demande.");
        }
        return J({ok: 1});
      }
      if (p === "/admin/plan") {
        await qr(db, "UPDATE plans SET price = ?, docs = ?, tokens = ? WHERE id = ?", +b.price || 0, +b.docs || 0, b.tokens === null || b.tokens === "" ? null : +b.tokens, String(b.id));
        return J({ok: 1});
      }
      if (p === "/admin/net") {
        const v = [String(b.name || "").slice(0, 60), String(b.number || "").slice(0, 60), String(b.holder || "").slice(0, 80), String(b.info || "").slice(0, 400), b.active ? 1 : 0];
        if (b.id) await qr(db, "UPDATE nets SET name = ?, number = ?, holder = ?, info = ?, active = ? WHERE id = ?", ...v, +b.id);
        else await qr(db, "INSERT INTO nets (name, number, holder, info, active) VALUES (?,?,?,?,?)", ...v);
        return J({ok: 1});
      }
      if (p === "/admin/net/del") { await qr(db, "DELETE FROM nets WHERE id = ?", +b.id); return J({ok: 1}); }
      if (p === "/admin/lib/add") {
        const txt = String(b.text || "").slice(0, 100000), name = String(b.name || "").trim().slice(0, 120), descr = String(b.descr || "").slice(0, 1000);
        if (!name || !txt.trim()) return J({error: "Nom obligatoire et fichier lisible (un PDF scanné n’est pas lisible)."}, 400);
        let cat = "", tags = "";
        if (ai) {
          try {
            const o = await ai.run(M1, {messages: [{role: "system", content: "Tu classes des documents. Réponds uniquement avec un JSON de la forme {\"categorie\":\"une catégorie courte\",\"mots_cles\":[\"5 à 8 mots-clés\"]}"}, {role: "user", content: "Titre : " + name + "\nDescription : " + descr + "\nExtrait :\n" + txt.slice(0, 3000)}], max_tokens: 200});
            const m = String(o.response || "").match(/\{[\s\S]*\}/);
            if (m) { const j = JSON.parse(m[0]); cat = String(j.categorie || "").slice(0, 60); tags = [].concat(j.mots_cles || []).join(", ").slice(0, 200); }
          } catch (e) {}
        }
        const r = await qr(db, "INSERT INTO lib (name, descr, txt, size, created, cat, tags, pages, secs) VALUES (?,?,?,?,?,?,?,?,?)", name, descr, txt, +b.size || 0, Date.now(), cat, tags, Math.min(+b.pages || 0, 5000) || null, Math.min(+b.secs || 0, 5000) || null);
        return J({ok: 1, id: r.meta.last_row_id, cat, tags});
      }
      if (p === "/admin/lib/pages") {
        const d = await q1(db, "SELECT id FROM lib WHERE id = ?", +b.id);
        if (!d) return J({error: "Document introuvable"}, 404);
        return J({ok: await savePages(db, "lib", d.id, 0, b.pages)});
      }
      if (p === "/admin/lib/del") { await db.batch([db.prepare("DELETE FROM pages WHERE scope = 'lib' AND doc_id = ?").bind(+b.id), db.prepare("DELETE FROM lib WHERE id = ?").bind(+b.id)]); return J({ok: 1}); }
      if (p === "/admin/req") {
        if (b.action === "done") await qr(db, "UPDATE reqs SET status = 'done' WHERE id = ?", +b.id);
        else await qr(db, "DELETE FROM reqs WHERE id = ?", +b.id);
        return J({ok: 1});
      }
      if (p === "/admin/guide") {
        await qr(db, "INSERT INTO settings VALUES ('guide_extra', ?) ON CONFLICT(k) DO UPDATE SET v = ?", String(b.text || "").slice(0, 3000), String(b.text || "").slice(0, 3000));
        return J({ok: 1});
      }
      if (p === "/admin/tz") {
        await qr(db, "INSERT INTO settings VALUES ('tz', ?) ON CONFLICT(k) DO UPDATE SET v = ?", String(+b.hours || 0), String(+b.hours || 0));
        return J({ok: 1});
      }
      return J({error: "Route inconnue"}, 404);
    } catch (e) {
      return J({error: String(e)}, 500);
    }
  }
};
