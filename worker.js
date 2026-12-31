const M1 = "@cf/meta/llama-4-scout-17b-16e-instruct", M2 = M1;
// Modèles de secours : si l'un est retiré ou en panne, le suivant prend la place
const BACKUP = [M2, "@cf/meta/llama-3.3-70b-instruct-fp8-fast", "@cf/zai-org/glm-4.7-flash", "@cf/google/gemma-4-26b-a4b-it"];
// Ces modèles « réfléchissent » avant de répondre : désactivé pour la vitesse
const THINKS = /gemma-4|glm-|qwen3/;
const DEAD = new Set();
function withBackup(ai, onSwitch) {
  if (!ai) return ai;
  return {run: async (model, input) => {
    const msgs = input && input.messages;
    if (!msgs || msgs.some(m => Array.isArray(m.content))) return ai.run(model, input);
    let last;
    for (const m of [...new Set([model, ...BACKUP])]) {
      if (DEAD.has(m)) continue;
      try {
        const out = await ai.run(m, THINKS.test(m) ? {...input, chat_template_kwargs: {enable_thinking: false}} : input);
        if (input.stream) { if (m !== model && onSwitch) await onSwitch(model, m); return out; }
        const text = out && (out.response || (out.choices && out.choices[0] && out.choices[0].message && out.choices[0].message.content));
        if (text) { if (m !== model && onSwitch) await onSwitch(model, m); return {...out, response: text}; }
        last = new Error("Réponse vide de " + m);
      } catch (e) { last = e; if (/5028|5007|deprecated|no such model/i.test(String(e))) DEAD.add(m); }
    }
    throw last || new Error("Aucun modèle IA disponible");
  }};
}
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
  "CREATE INDEX IF NOT EXISTS ix_notifs_u ON notifs (user_id)",
  "CREATE TABLE IF NOT EXISTS study (scope TEXT, doc_id INTEGER, kind TEXT, result TEXT, created INTEGER, PRIMARY KEY (scope, doc_id, kind))",
  "CREATE TABLE IF NOT EXISTS files (scope TEXT, doc_id INTEGER, seq INTEGER, total INTEGER, data TEXT, PRIMARY KEY (scope, doc_id, seq))",
  "CREATE TABLE IF NOT EXISTS fb (uid TEXT PRIMARY KEY, user_id INTEGER)",
  "CREATE TABLE IF NOT EXISTS edocs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, title TEXT, html TEXT, doc_id INTEGER, updated INTEGER)"
];
const GUIDE = `FONCTIONNALITÉS ACTUELLES DE FILEMIND AI :
- Documents : l’utilisateur importe des PDF, DOCX ou TXT (onglet Documents). Le texte est lu, il peut consulter ses fichiers, les supprimer et poser des questions dessus. Ses fichiers restent privés.
- Bibliothèque FileMind : documents officiels ajoutés par le Fondateur, visibles par tous (onglet Documents, section Bibliothèque). Chaque document a un nom, une description et une catégorie ; le bouton « Voir » l’ouvre. Tu peux les rechercher, les proposer et t’en servir.
- Assistant (toi) : tu réponds, expliques, résumes, compares et cherches dans les documents. L’historique est conservé et peut être effacé avec « Tout effacer ».
- Abonnements : Free, Basic, Pro, Premium, avec des quotas quotidiens de documents (valeurs exactes plus bas). Les documents déjà importés restent disponibles quand le quota du jour est atteint. Premium utilise une IA plus performante.
- Paiement manuel (onglet Abonnement) : choisir une formule et un réseau mobile money, une commande avec référence unique est créée, envoyer l’argent au numéro affiché, puis saisir la référence de la transaction. Le Fondateur vérifie le vrai paiement, puis active l’abonnement pour 30 jours. Une capture d’écran ne suffit pas.
- Réglages (onglet Plus) : langue français ou anglais, thème clair, sombre ou automatique, déconnexion, suppression du compte et des données.
- Outils d’étude (onglet Fichiers, en ouvrant un document) : résumé, points clés, fiches, quiz corrigé, glossaire, plan de révision.
- Éditeur de documents (onglet Éditeur) : pages A4, mise en forme, tableaux, enregistrement, export Word ou PDF, idées proposées par l’IA.
- Modes Guide et Examen dans l’assistant, lecture à voix haute, dictée vocale, partage WhatsApp, photo dans le chat (selon la disponibilité du modèle de vision).
- Fondateur : seul compte avec accès illimité et administration.`;
const RULES = "Tu es l’assistant de FileMind AI. Réponds naturellement, dans la langue de l’utilisateur. N’emploie jamais les expressions « espace utilisateur » ni « espace client ». Écris en texte simple : n’utilise jamais d’astérisques, de dièses, de barres de soulignement ni d’autre symbole de mise en forme ; pour une liste, utilise des tirets ou des numéros.\n\nSOURCES : tu reçois deux sources distinctes, les documents importés par l’utilisateur (ses fichiers personnels) et la bibliothèque officielle de FileMind. Ne les confonds jamais. Réponds directement et naturellement, sans citer de noms de fichiers, de chemins ni de numéros de pages, sauf si l’utilisateur demande ses sources. Si les deux sources se contredisent ou si c’est utile à la compréhension, précise seulement « votre document » ou « la bibliothèque FileMind ». « Mon document » désigne les fichiers de l’utilisateur. N’invente jamais de contenu ni de référence attribués à un fichier ; n’utilise que les extraits fournis qui répondent vraiment à la question et ignore les autres ; si l’information est absente des extraits, dis-le. Tu peux utiliser tes connaissances générales en le précisant.\n\nBIBLIOTHÈQUE : quand l’utilisateur cherche un document sur un thème (par exemple l’électricité), parcours le CATALOGUE et propose TOUS les documents correspondants (nom et courte description), puis demande lequel il veut. Quand il choisit, appuie-toi sur les extraits fournis pour résumer ou expliquer, et indique qu’il peut ouvrir le document complet avec le bouton « Voir » (onglet Documents, section Bibliothèque). Si tu n’as qu’un extrait, dis-le et propose de continuer par section ou chapitre. Si on te demande de classer un document, donne sa catégorie, ses mots-clés et un court résumé.\n\nGUIDE : tu connais précisément les fonctionnalités listées plus bas ; ne promets jamais une fonctionnalité qui n’y figure pas. Aide les nouveaux utilisateurs pas à pas. Si l’utilisateur est marqué NOUVEAU, accueille-le chaleureusement et guide-le : 1) importer un document, 2) poser une question, 3) découvrir la bibliothèque, 4) voir les abonnements.\n\nRÉSEAU DE PAIEMENT MANQUANT : si l’utilisateur dit que son réseau de mobile money n’est pas proposé ou demande un autre moyen de paiement, réponds avec empathie, rappelle les réseaux actuellement disponibles, dis que tu transmets sa demande au Fondateur, puis termine ta réponse par la balise exacte [[DEMANDE:nom du réseau]]. N’ajoute jamais cette balise dans un autre cas.";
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
const RULES2 = RULES + "\n\nPAGES ET DOCUMENTS : le nombre de pages indiqué pour chaque document est exact. Les extraits fournis sont des passages choisis dans tout le document, pas le document entier : ne cite la page ou la section que si l’utilisateur demande ses sources, et si l’information n’apparaît dans aucun extrait, dis que tu ne l’as pas trouvée et propose de chercher autrement. Ne décris jamais une image, un graphique ou un schéma dont tu n’as pas reçu le contenu.\n\nMATHÉMATIQUES : donne la solution en étapes numérotées, claires, avec les formules écrites en texte simple. Quand une VÉRIFICATION PAR CALCUL EXACT est fournie, reprends exactement ce résultat. Sinon, vérifie ton résultat avant de répondre et dis si tu n’es pas sûr.";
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
const TGSEEN = new Map();
function tg(env, ctx, text) {
  if (!env.TG_TOKEN || !env.TG_CHAT) return;
  text = "[" + (env.APP_NAME || "FileMind AI") + "]\n" + String(text).split(env.TG_TOKEN).join("***");
  const nw = Date.now(), dk = text.slice(0, 200);
  if (TGSEEN.get(dk) > nw - 60000) return;
  TGSEEN.set(dk, nw); if (TGSEEN.size > 200) TGSEEN.clear();
  const job = fetch("https://api.telegram.org/bot" + env.TG_TOKEN + "/sendMessage", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({chat_id: env.TG_CHAT, text: text.slice(0, 3500)})}).catch(() => {});
  if (ctx && ctx.waitUntil) ctx.waitUntil(job);
}
async function notify(db, uid, kind, title, body) {
  if (MAILENV && /sub|pay|order|abo/.test(kind)) { const to = await db.prepare("SELECT email FROM users WHERE id = ?").bind(uid).first(); if (to) await mail(MAILENV, to.email, title, body); }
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
const STUDY = {
  summary: [0, "Rédige un résumé clair et structuré de ce document (titres courts, puces). Cite les pages entre parenthèses, par exemple (p. 12)."],
  keypoints: [0, "Liste les 12 points les plus importants à retenir. Une phrase par point, avec la page entre parenthèses."],
  plan: [0, "Propose un plan de révision en 5 jours pour ce document : pour chaque jour, les parties à revoir (avec les pages), un objectif et un auto-test."],
  cards: [1, "Crée 10 fiches de révision. Réponds UNIQUEMENT avec un JSON valide de la forme {\"cards\":[{\"q\":\"question\",\"a\":\"réponse courte\",\"p\":12}]} où p est le numéro de page ou de section (0 si inconnu)."],
  quiz: [1, "INTERDIT d’utiliser tes connaissances générales : chaque question et chaque réponse doivent venir des extraits. Pour chaque question ajoute \"quote\" : la phrase des extraits, recopiée mot pour mot, qui donne la réponse. Ne pose aucune question sur le numéro des pages. Crée un quiz de 8 questions à choix multiples, avec 4 propositions chacune. Réponds UNIQUEMENT avec un JSON valide de la forme {\"quiz\":[{\"q\":\"question\",\"options\":[\"A\",\"B\",\"C\",\"D\"],\"answer\":0,\"explain\":\"explication courte\",\"quote\":\"phrase exacte des extraits\",\"p\":12}]} où answer est l’indice (0 à 3) de la bonne réponse."],
  glossary: [1, "Crée un glossaire de 12 termes importants. Réponds UNIQUEMENT avec un JSON valide de la forme {\"terms\":[{\"t\":\"terme\",\"d\":\"définition courte\"}]}."]
};
let ready = false;
async function init(db) {
  // Base déjà préparée : une seule requête au lieu d’une dizaine
  try { if (await db.prepare("SELECT 1 FROM settings WHERE k = 'schema' AND v = '24'").first()) return; } catch (e) {}
  await db.batch(SQL.map(s => db.prepare(s)));
  for (const [t, c] of [["lib", "cat TEXT"], ["lib", "tags TEXT"], ["lib", "pages INTEGER"], ["lib", "secs INTEGER"], ["docs", "pages INTEGER"], ["docs", "secs INTEGER"], ["docs", "cat TEXT"], ["docs", "tags TEXT"], ["orders", "decided INTEGER"]]) { try { await db.prepare("ALTER TABLE " + t + " ADD COLUMN " + c).run(); } catch (e) {} }
  if (!(await q1(db, "SELECT COUNT(*) c FROM plans")).c) {
    await db.batch([
      ...[["free","Free",0,10,10000],["basic","Basic",5,30,null],["pro","Pro",8,60,null],["premium","Premium",12,100,null]].map((p, i) => db.prepare("INSERT INTO plans VALUES (?,?,?,?,?,?)").bind(...p, i)),
      ...["Airtel Money","Orange Money","M-Pesa (Vodacom)","Afrimoney"].map(n => db.prepare("INSERT INTO nets (name, number, holder, info, active) VALUES (?,?,?,?,1)").bind(n, "À renseigner", "À renseigner", "Envoyez le montant exact, puis saisissez la référence reçue par SMS."))
    ]);
  }
  await db.prepare("INSERT OR REPLACE INTO settings (k, v) VALUES ('schema', '24')").run();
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
// Firebase : vérification des jetons et e-mails (Brevo)
let MAILENV = null, JWKS = null, JWKS_AT = 0;
const b64u = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
async function firebaseUser(token, env) {
  try {
    const [h, p, s] = String(token).split("."), dec = x => JSON.parse(new TextDecoder().decode(b64u(x))), head = dec(h), d = dec(p), pid = env.FIREBASE_PROJECT_ID || "file-mind-ai-2", now = Date.now() / 1000;
    if (head.alg !== "RS256" || d.aud !== pid || d.iss !== "https://securetoken.google.com/" + pid || !(d.exp > now) || !(d.iat <= now + 60) || !d.sub || !d.email || d.email_verified !== true) return null;
    if (!JWKS || Date.now() - JWKS_AT > 36e5) { JWKS = (await (await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")).json()).keys; JWKS_AT = Date.now(); }
    const jwk = JWKS.find(k => k.kid === head.kid); if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", jwk, {name: "RSASSA-PKCS1-v1_5", hash: "SHA-256"}, false, ["verify"]);
    return (await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64u(s), new TextEncoder().encode(h + "." + p))) ? {email: d.email.toLowerCase(), uid: d.sub} : null;
  } catch (e) { return null; }
}
async function mail(env, to, subject, text) {
  if (!env || !env.BREVO_KEY || !env.MAIL_FROM) return;
  try {
    const r = await fetch("https://api.brevo.com/v3/smtp/email", {method: "POST", headers: {"api-key": env.BREVO_KEY, "Content-Type": "application/json"}, body: JSON.stringify({sender: {email: env.MAIL_FROM, name: env.APP_NAME || "FileMind AI"}, to: [{email: to}], subject, textContent: text})});
    if (!r.ok) console.log("mail", r.status);
  } catch (e) { console.log("mail", String(e)); }
}
export default {
  async fetch(req, env, ctx) {
    const job = this.handle(req, env, ctx);
    if (ctx && ctx.waitUntil) ctx.waitUntil(job.catch(() => {}));
    return job;
  },
  async handle(req, env, ctx) {
    MAILENV = env;
    if (req.method === "OPTIONS") return new Response(null, {headers: H});
    const u0 = new URL(req.url);
    if (req.method === "GET" && u0.pathname === "/sitemap.xml") {
      return new Response('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>' + u0.origin + '/</loc></url></urlset>', {headers: {"Content-Type": "application/xml; charset=utf-8"}});
    }
    const p = new URL(req.url).pathname, db = env.DB, ai = withBackup(env.AI || env.IA, async (from, to) => {
      // Alerte Telegram : une fois par jour et par remplacement
      try {
        const k = "switch:" + from + ">" + to, day = new Date().toISOString().slice(0, 10);
        const r = await db.prepare("INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v WHERE v <> excluded.v").bind(k, day).run();
        if (!r.meta || r.meta.changes !== 0) tg(env, ctx, "🔁 Modèle IA remplacé automatiquement\nIndisponible : " + from + "\nUtilisé à sa place : " + to);
      } catch (e) {}
    });
    if (req.method !== "POST") return J({ok: "FileMind worker OK", db: !!db, ai: !!ai, v: 12});
    try {
      if (!db) return J({error: "Liaison DB introuvable"}, 500);
      if (!ready) { await init(db); ready = true; }
      const b = await req.json().catch(() => ({}));
      if (p === "/config") { const a = await q1(db, "SELECT v FROM settings WHERE k = 'ads_cfg'"); let ads = {}; try { ads = JSON.parse((a || {}).v || "{}"); } catch (e) {} return J({ads: {enabled: false, provider: "admob", appId: ads.appId || "", units: ads.units || {}, ...ads, enabled: false}}); }
      if (p === "/auth/firebase") {
        const f = await firebaseUser(b.idToken, env);
        if (!f) return J({error: "Connexion Google/Firebase refusée ou e-mail non vérifié"}, 401);
        let u = await q1(db, "SELECT u.* FROM fb JOIN users u ON u.id = fb.user_id WHERE fb.uid = ?", f.uid);
        if (!u) {
          u = await q1(db, "SELECT * FROM users WHERE email = ?", f.email);
          if (u) {
            // Premier lien : l’ancien mot de passe (e-mail jamais vérifié) et ses sessions sont annulés
            await qr(db, "DELETE FROM sessions WHERE user_id = ?", u.id);
            await qr(db, "UPDATE users SET hash = ? WHERE id = ?", crypto.randomUUID(), u.id);
          } else {
            const n = (await q1(db, "SELECT COUNT(*) c FROM users")).c, fe = String(env.FOUNDER_EMAIL || "").trim().toLowerCase(), role = (fe ? f.email === fe : n === 0) ? "founder" : "user";
            const r = await qr(db, "INSERT INTO users (email, hash, salt, role, created) VALUES (?,?,?,?,?)", f.email, crypto.randomUUID(), crypto.randomUUID(), role, Date.now());
            u = {id: r.meta.last_row_id, email: f.email, role};
            tg(env, ctx, "👤 Nouvelle inscription\n" + f.email + "\nTotal : " + (n + 1));
            const job = mail(env, f.email, "Bienvenue sur FileMind AI", "Bonjour,\n\nVotre inscription est confirmée. Bienvenue sur FileMind AI !");
            if (ctx && ctx.waitUntil) ctx.waitUntil(job);
          }
          await qr(db, "INSERT OR REPLACE INTO fb (uid, user_id) VALUES (?,?)", f.uid, u.id);
        }
        return J({token: await session(db, u.id), email: u.email, role: u.role});
      }
      if (p === "/register") return J({error: "Fermez puis rouvrez l’application pour créer votre compte"}, 410);
      if (p === "/register" || p === "/login") {
        const e = String(b.email || "").trim().toLowerCase(), pw = String(b.password || "");
        if (!/^\S+@\S+\.\S+$/.test(e) || pw.length < 8) return J({error: "E-mail invalide ou mot de passe trop court (8 caractères minimum)"}, 400);
        if (p === "/register") {
          if (await q1(db, "SELECT 1 FROM users WHERE email = ?", e)) return J({error: "Ce compte existe déjà"}, 409);
          const n = (await q1(db, "SELECT COUNT(*) c FROM users")).c, salt = crypto.randomUUID(), fe = String(env.FOUNDER_EMAIL || "").trim().toLowerCase(), role = (fe ? e === fe : n === 0) ? "founder" : "user";
          const r = await qr(db, "INSERT INTO users (email, hash, salt, role, created) VALUES (?,?,?,?,?)", e, await hash(pw, salt), salt, role, Date.now());
          tg(env, ctx, "👤 Nouvelle inscription\n" + e + (role === "founder" ? " (Fondateur)" : "") + "\nTotal : " + (n + 1));
          return J({token: await session(db, r.meta.last_row_id), email: e, role});
        }
        const u = await q1(db, "SELECT * FROM users WHERE email = ?", e);
        if (!u || u.hash !== await hash(pw, u.salt)) return J({error: "E-mail ou mot de passe incorrect"}, 401);
        const fe2 = String(env.FOUNDER_EMAIL || "").trim().toLowerCase();
        if (fe2 && e === fe2 && u.role !== "founder") { await qr(db, "UPDATE users SET role = 'founder' WHERE id = ?", u.id); u.role = "founder"; }
        return J({token: await session(db, u.id), email: u.email, role: u.role});
      }
      const tk = (req.headers.get("Authorization") || "").replace("Bearer ", "");
      const me = tk && await q1(db, "SELECT u.id, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.created > ?", tk, Date.now() - 60 * 864e5);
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
          const r = add(lib ? "lib" : "doc", d), s = st.filter(x => h.norm.includes(stem(x))).length;
          r.score += s; r.hits.push({n: h.n, s, snip: snip(h, st)});
        }
        return J({results: [...res.values()].map(r => ({...r, hits: r.hits.sort((a, c) => c.s - a.s || a.n - c.n).slice(0, 3)})).sort((a, c) => c.score - a.score).slice(0, 20)});
      }
      if (p === "/docs/pages") {
        const d = await q1(db, "SELECT id FROM docs WHERE id = ? AND user_id = ?", +b.id, uid);
        if (!d) return J({error: "Document introuvable"}, 404);
        return J({ok: await savePages(db, "doc", d.id, uid, b.pages)});
      }
      if (p === "/file/put" || p === "/file/get") {
        const sc = b.scope === "lib" ? "lib" : "doc", id = +b.id, seq = (+b.seq) | 0;
        const own = sc === "lib" ? await q1(db, "SELECT id FROM lib WHERE id = ?", id) : await q1(db, "SELECT id FROM docs WHERE id = ? AND user_id = ?", id, uid);
        if (!own) return J({error: "Document introuvable"}, 404);
        if (p === "/file/get" && b.part !== undefined) {
          const k = Math.max(0, (+b.part) | 0), r = await q1(db, "SELECT substr(data, ?, 333332) d FROM files WHERE scope = ? AND doc_id = ? AND seq = ?", (k % 3) * 333332 + 1, sc, id, Math.floor(k / 3));
          if (k) return J({data: (r && r.d) || ""});
          const z = await q1(db, "SELECT SUM(LENGTH(data)) n, SUM(CASE WHEN seq = total - 1 THEN LENGTH(data) - LENGTH(RTRIM(data, '=')) ELSE 0 END) eq FROM files WHERE scope = ? AND doc_id = ?", sc, id);
          return J({data: (r && r.d) || "", size: z && z.n ? z.n / 4 * 3 - z.eq : 0});
        }
        if (p === "/file/get") { const r = await q1(db, "SELECT total, data FROM files WHERE scope = ? AND doc_id = ? AND seq = ?", sc, id, seq); return J(r || {total: 0}); }
        const total = (+b.total) | 0, data = String(b.data || "");
        if (sc === "lib" && !F) return J({error: "Réservé au Fondateur"}, 403);
        if (total < 1 || total > 14 || seq < 0 || seq >= total || data.length > 1000000) return J({error: "Fichier trop volumineux (10 Mo maximum)"}, 413);
        await qr(db, "INSERT OR REPLACE INTO files (scope, doc_id, seq, total, data) VALUES (?,?,?,?,?)", sc, id, seq, total, data);
        return J({ok: 1});
      }
      if (p === "/docs/delete") {
        await qr(db, "DELETE FROM files WHERE scope = 'doc' AND doc_id IN (SELECT id FROM docs WHERE id = ? AND user_id = ?)", +b.id, uid);
        await db.batch([db.prepare("DELETE FROM pages WHERE scope = 'doc' AND doc_id = ? AND user_id = ?").bind(+b.id, uid), db.prepare("DELETE FROM docs WHERE id = ? AND user_id = ?").bind(+b.id, uid)]);
        return J({ok: 1});
      }
      if (p === "/notifs") return J({notifs: await qa(db, "SELECT id, kind, title, body, created, read FROM notifs WHERE user_id = ? ORDER BY id DESC LIMIT 30", uid), unread: (await q1(db, "SELECT COUNT(*) c FROM notifs WHERE user_id = ? AND read = 0", uid)).c});
      if (p === "/notifs/read") { await qr(db, "UPDATE notifs SET read = 1 WHERE user_id = ?", uid); return J({ok: 1}); }
      if (p === "/chat/history") return J({chat: await qa(db, "SELECT id, role, txt FROM (SELECT id, role, txt FROM chats WHERE user_id = ? ORDER BY id DESC LIMIT 50) ORDER BY id", uid)});
      if (p === "/chat/del") {
        const m = await q1(db, "SELECT id FROM chats WHERE id = ? AND user_id = ? AND role = 'user'", +b.id, uid);
        if (m) { const nx = await q1(db, "SELECT id, role FROM chats WHERE user_id = ? AND id > ? ORDER BY id LIMIT 1", uid, m.id); await qr(db, "DELETE FROM chats WHERE id = ? AND user_id = ?", m.id, uid); if (nx && nx.role === "assistant") await qr(db, "DELETE FROM chats WHERE id = ? AND user_id = ?", nx.id, uid); }
        return J({ok: 1});
      }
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
        const wantSrc = /source|reference|d.ou (vient|tires|tiens)|quelle? page|quels? (document|fichier)|justifie|cite[rz]? |where .*(from|find)|which (page|document)/.test(nq), wantLib = /biblioth|librar/.test(nq), overview = /resum|synthese|sommaire|plan du|de quoi (parle|traite)|vue d.ensemble/.test(nq);
        if (wantSrc && nq.length < 70 && !/page\s*\d/.test(nq)) {
          const r = await q1(db, "SELECT v FROM settings WHERE k = ?", "src:" + uid);
          const text = r && r.v ? "Sources de ma réponse précédente :\n\n" + r.v : "Ma réponse précédente ne s’appuie sur aucune page identifiée de vos documents.";
          await db.batch([db.prepare("INSERT INTO chats (user_id, role, txt, created) VALUES (?,?,?,?)").bind(uid, "user", q, now), db.prepare("INSERT INTO chats (user_id, role, txt, created) VALUES (?,?,?,?)").bind(uid, "assistant", text, now + 1)]);
          if (!b.stream) return J({text, refs: []});
          return new Response("data: " + JSON.stringify({done: true, text, refs: []}) + "\n\n", {headers: {...H, "Content-Type": "text/event-stream", "Cache-Control": "no-cache"}});
        }
        const NB = {un: 1, une: 1, premiere: 1, deux: 2, deuxieme: 2, trois: 3, troisieme: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10};
        const np = nq.replace(/page\s+(un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\b/, (x, w) => "page " + NB[w]).replace(/\b(premiere|deuxieme|troisieme) page/, (x, w) => "page " + NB[w]).replace(/\b(\d{1,4})\s*(?:e|eme|ere) page/, "page $1");
        const cur = /cette page/.test(nq) && b.ctx && +b.ctx.page;
        const pm = cur ? ["", cur] : np.match(/page\s*(?:numero|num|no|n)?[^a-z0-9]{0,3}(\d{1,4})/), last = /derniere page|last page/.test(nq);
        const stem = x => x.length > 6 ? x.slice(0, 6) : x, kw = words.map(x => "%" + stem(x) + "%"), mth = mathCheck(q);
        const EMPTY = new Set(["qui", "quel", "quelle", "quels", "est", "des", "les", "une", "personnage", "document", "cours", "notes"]);
        const subj = words.filter(x => !EMPTY.has(x) && !GEN.has(x));
        const mineAll = await qa(db, "SELECT id, name FROM docs WHERE user_id = ? AND status = 'ok' ORDER BY id DESC LIMIT 20", uid);
        const only = mineAll.map(d => ({d, s: (toks => subj.filter(x => toks.some(k => k.length > 3 && (k.startsWith(x) || x.startsWith(k)))).length)(norm(d.name).split(/[^a-z0-9]+/))})).filter(x => x.s > 0).sort((a, b) => b.s - a.s)[0];
        // Page demandée : document nommé, sinon document ouvert, sinon dernier importé
        let target = null, wanted = 0, pageRow = null;
        if (pm || last) {
          const [mine, shared] = await Promise.all([
            qa(db, "SELECT id, name, pages, secs, 'doc' scope FROM docs WHERE user_id = ? AND status = 'ok' ORDER BY id DESC", uid),
            qa(db, "SELECT id, name, pages, secs, 'lib' scope FROM lib ORDER BY id DESC")
          ]);
          const all = [...mine, ...shared].filter(d => d.pages || d.secs);
          const named = all.map(d => ({d, s: (toks => words.filter(x => !GEN.has(x) && toks.some(k => k.includes(x) || (k.length > 4 && x.startsWith(k)))).length)(norm(d.name).split(/[^a-z0-9]+/))})).filter(x => x.s > 0).sort((a, b) => b.s - a.s)[0];
          const open = b.ctx && all.find(d => d.scope === b.ctx.scope && d.id === +b.ctx.id);
          target = named ? named.d : open || all[0] || null;
          if (target) {
            wanted = last ? (target.pages || target.secs) : +pm[1];
            pageRow = await q1(db, "SELECT scope, doc_id, n, txt FROM pages WHERE scope = ? AND doc_id = ? AND n = ?", target.scope, target.id, wanted);
            const unit = target.pages ? "page" : "section";
            const wantsText = /contenu|contient|affiche|montre|recopie|lis[ -]|qu.?y a|ecrit/.test(nq) && !/explique|resume|analyse|tradui|question|quiz/.test(nq);
            if (!pageRow || wantsText) {
              const text = pageRow ? "Contenu de la " + unit + " " + wanted + " de « " + target.name + " » :\n\n" + pageRow.txt
                : "Je n’ai pas de texte pour la " + unit + " " + wanted + " de « " + target.name + " ». Elle n’existe pas, ou c’est une image sans texte lisible. Vous pouvez la voir dans Fichiers.";
              await db.batch([db.prepare("INSERT INTO chats (user_id, role, txt, created) VALUES (?,?,?,?)").bind(uid, "user", q, now), db.prepare("INSERT INTO chats (user_id, role, txt, created) VALUES (?,?,?,?)").bind(uid, "assistant", text, now + 1)]);
              if (!b.stream) return J({text, refs: []});
              return new Response("data: " + JSON.stringify({done: true, text, refs: []}) + "\n\n", {headers: {...H, "Content-Type": "text/event-stream", "Cache-Control": "no-cache"}});
            }
          }
        }
        const [docs, cat, nets, plansTxt, extra, cnt, hist, hits, legacy] = await Promise.all([
          qa(db, "SELECT id, name, pages, secs, LENGTH(txt) n FROM docs WHERE user_id = ? AND status = 'ok' ORDER BY id DESC LIMIT 20", uid),
          memo("cat", 30000, () => qa(db, "SELECT id, name, descr, cat, tags, pages, secs FROM lib ORDER BY id DESC LIMIT 60")),
          memo("nets", 30000, async () => (await qa(db, "SELECT name FROM nets WHERE active = 1")).map(n => n.name).join(", ") || "aucun pour le moment"),
          memo("plans", 30000, async () => (await qa(db, "SELECT name, price, docs, tokens FROM plans ORDER BY sort")).map(x => "- " + x.name + " : " + x.price + " $" + (x.price ? "/mois" : "") + ", " + x.docs + " documents/jour" + (x.tokens ? ", " + x.tokens + " tokens/jour" : ", sans plafond de tokens affiché")).join("\n")),
          memo("extra", 30000, async () => ((await q1(db, "SELECT v FROM settings WHERE k = 'guide_extra'")) || {v: ""}).v),
          q1(db, "SELECT (SELECT COUNT(*) FROM chats WHERE user_id = ?) a, (SELECT COUNT(*) FROM docs WHERE user_id = ?) b", uid, uid),
          qa(db, "SELECT role, txt FROM (SELECT id, role, txt FROM chats WHERE user_id = ? ORDER BY id DESC LIMIT 6) ORDER BY id", uid),
          kw.length ? qa(db, "SELECT scope, doc_id, n, txt, norm FROM pages WHERE " + (only ? "scope = 'doc' AND user_id = ? AND doc_id = " + (+only.d.id) : "((scope = 'doc' AND user_id = ?) OR scope = 'lib')") + " AND (" + kw.map(() => "norm LIKE ?").join(" OR ") + ") ORDER BY " + kw.map(() => "(norm LIKE ?)").join(" + ") + " DESC LIMIT 150", uid, ...kw, ...kw) : [],
          qa(db, "SELECT name, txt FROM docs WHERE user_id = ? AND status = 'ok' AND secs IS NULL AND NOT EXISTS (SELECT 1 FROM pages WHERE scope = 'doc' AND doc_id = docs.id) ORDER BY id DESC LIMIT 5", uid)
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
        const kwW = words.filter(x => !GEN.has(x)), scr = hits.map(h => ({h, s: (kwW.length ? kwW : words).filter(x => h.norm.includes(stem(x))).length})), dsum = new Map();
        for (const x of scr) { const k = x.h.scope + x.h.doc_id; dsum.set(k, (dsum.get(k) || 0) + x.s); }
        const dtop = Math.max(0, ...dsum.values()), smax = Math.max(0, ...scr.map(x => x.s)), smin = Math.min(2, smax);
        const sc = scr.filter(x => x.s >= smin && dsum.get(x.h.scope + x.h.doc_id) >= 0.5 * dtop).sort((a, b) => b.s - a.s).slice(0, tier.pages).map(x => x.h);
        const pd = docs.find(d => d.secs || d.pages);
        let ov = "";
        if (pd && overview) {
          const rows = await qa(db, "SELECT n, SUBSTR(txt, 1, 220) t FROM pages WHERE scope = 'doc' AND doc_id = ? ORDER BY n LIMIT 80", pd.id);
          ov = "\n\nSURVOL DU DOCUMENT « " + pd.name + " » (début de chaque " + (pd.pages ? "page" : "section") + ") :\n" + rows.map(r => r.n + ". " + r.t).join("\n");
        }
        if (pageRow) (target.scope === "lib" ? ln : dn).set(target.id, target);
        const info = h => { const m = h.scope === "lib" ? ln.get(h.doc_id) : dn.get(h.doc_id); return {lib: h.scope === "lib", name: m ? m.name : "?", unit: m && m.pages ? "page" : "section"}; };
        const seen = new Set(), ex = [], cite = new Map(), cl = [];
        let messages_more = false;
        // Meilleur passage de chaque page (et non son début), mots rares plus importants
        const terms = [...new Set(words.filter(x => !["qui", "quel", "quelle", "est", "dans", "notes"].includes(x)).map(stem).concat(/\b5\b/.test(nq) ? ["cinq"] : []))];
        const idf = Object.fromEntries(terms.map(x => [x, Math.log(1 + (hits.length + 1) / (1 + hits.filter(h => h.norm.includes(x)).length))]));
        const best = h => { let top = {s: -1, t: ""}; for (let i = 0; i === 0 || i < h.txt.length - 400; i += 400) { const t = h.txt.slice(i, i + 1500), n = norm(t); let s = terms.reduce((a, x) => a + (n.includes(x) ? idf[x] : 0), 0); if (/defini/.test(nq) && /defini[^.]{0,80}litter|litter[^.]{0,80}defini/.test(n)) s += 4; if (s > top.s) top = {s, t}; } return top; };
        let sel = pageRow ? [pageRow] : hits.length ? hits.map(h => ({...h, p: best(h)})).sort((a, b) => b.p.s - a.p.s).slice(0, Math.max(5, sc.length)) : sc;
        // Lire en entier les meilleures pages et les deux suivantes (une liste continue souvent)
        if (!pageRow && sel.length && sel[0].p) {
          const full = new Map();
          for (const a of sel.slice(0, 2)) for (const r of await qa(db, "SELECT scope, doc_id, n, txt FROM pages WHERE scope = ? AND doc_id = ? AND n BETWEEN ? AND ? ORDER BY n", a.scope, a.doc_id, a.n, a.n + 2)) full.set(r.scope + r.doc_id + ":" + r.n, {...r, full: true});
          let size = 0; const keep = [...full.values()].filter(r => (size += Math.min(r.txt.length, 4000)) <= 20000);
          sel = [...keep, ...sel.filter(h => !full.has(h.scope + h.doc_id + ":" + h.n)).slice(0, 3)];
          messages_more = true;
        }
        for (const h of sel) {
          const k = h.scope + h.doc_id + "-" + h.n;
          if (seen.has(k)) continue;
          seen.add(k);
          const i = info(h); cl.push({scope: h.scope, id: h.doc_id, n: h.n, name: i.name, unit: i.unit});
          ex.push("### [" + (i.lib ? "Bibliothèque FileMind" : "Document de l’utilisateur") + "] " + i.name + " — " + i.unit + " " + h.n + "\n" + (pageRow ? h.txt.slice(0, 6000) : h.full ? h.txt.slice(0, 4000) : h.p ? h.p.t : h.txt.slice(0, 1500)));
          const ck = (i.lib ? "Bibliothèque · " : "Document · ") + i.name;
          if (!cite.has(ck)) cite.set(ck, {unit: i.unit, ns: []});
          cite.get(ck).ns.push(h.n);
        }
        const meta = cat.map(d => ({d, s: words.filter(x => !GEN.has(x) && norm([d.name, d.descr, d.cat, d.tags].join(" ")).includes(x)).length})).filter(x => x.s > 0 || wantLib).sort((a, b) => b.s - a.s);
        let lg = legacy.filter(d => words.some(w => norm(d.name + " " + String(d.txt).slice(0, 20000)).includes(w))).slice(0, 2).map(d => "### [Document de l’utilisateur] " + d.name + "\n" + pick(d.txt, words, 4000)).join("\n\n");
        const lm = meta.find(x => !x.d.secs && !x.d.pages && (x.s > 0 || wantLib));
        if (lm) { const r = await q1(db, "SELECT txt FROM lib WHERE id = ?", lm.d.id); if (r) lg += "\n\n### [Bibliothèque FileMind] " + lm.d.name + " — " + (lm.d.descr || "") + "\n" + pick(r.txt, words, 4000); }
        const facts = docs.length ? docs.map(d => "- " + d.name + " : " + (d.pages ? d.pages + " pages (nombre exact)" : d.secs ? d.secs + " sections, nombre de pages inconnu" : d.n + " caractères")).join("\n") : "aucun";
        const catalog = cat.map(d => "- " + d.name + " — " + (d.descr || "") + (d.cat ? " [catégorie : " + d.cat + (d.tags ? " ; mots-clés : " + d.tags : "") + "]" : "") + (d.pages ? " (" + d.pages + " pages)" : "")).join("\n") || "(bibliothèque vide)";
        const fresh = !cnt.a && !cnt.b;
        const sys = RULES2 + "\n\n" + GUIDE + (extra ? "\n\nNOUVEAUTÉS ET PRÉCISIONS DU FONDATEUR :\n" + extra : "") + "\n\nÉTAT ACTUEL :\n" + plansTxt + "\nRéseaux de paiement disponibles : " + nets + "\nUtilisateur : " + (fresh ? "NOUVEAU (aucun document, aucune conversation)" : "habitué") + "\n\nDOCUMENTS IMPORTÉS PAR L’UTILISATEUR :\n" + facts + "\n\nCATALOGUE DE LA BIBLIOTHÈQUE FILEMIND (tous les documents) :\n" + catalog + ov + "\n\nEXTRAITS PERTINENTS (chaque extrait indique sa source et sa page) :\n" + (ex.join("\n\n") || "aucun") + (lg && !pageRow ? "\n\n" + lg : "") + (mth ? "\n\nVÉRIFICATION PAR CALCUL EXACT (résultat déterministe, à reprendre tel quel) : " + mth : "");
        const modeTxt = b.mode === "guide" ? "\n\nMODE GUIDE : agis comme un tuteur socratique. Ne donne pas tout de suite la réponse finale : pose une seule question à la fois pour faire réfléchir, donne un indice si l’élève bloque, puis confirme et explique quand il trouve." : b.mode === "exam" ? "\n\nMODE EXAMEN : pose UNE question d’examen à la fois sur le contenu des documents (QCM ou question courte), attends la réponse de l’élève, corrige-la, donne la bonne réponse avec la page, puis propose la question suivante en gardant le score." : "";
        const messages = [{role: "system", content: sys + modeTxt + "\n\nPrésente toujours ta réponse de façon aérée : un titre court par partie (**Titre**), des paragraphes séparés par une ligne vide, des listes avec « - ». Ne colle jamais tout en un seul bloc."}, ...hist.map(h => ({role: h.role, content: h.txt})), {role: "user", content: q}];
        const finish = async rawIn => {
          const mk = rawIn.match(/\[\[DEMANDE:([^\]]*)\]\]/), raw = rawIn.replace(/\[\[DEMANDE:[^\]]*\]\]/g, "").trim();
          const net = (mk && mk[1].trim()) || (/(airtel|orange|m-?pesa|vodacom|afrimoney|africell|mtn|tigo|equity|mobile money|réseau|reseau)/i.test(q) && /(pas |n’est|n'est|absent|manque|aucun|autre|sans |indisponible|ajout)/i.test(q) && /(pay|abonn|réseau|reseau|mobile money)/i.test(q) ? q.slice(0, 120) : "");
          let note = "";
          if (net) {
            if (!(await q1(db, "SELECT 1 FROM reqs WHERE user_id = ? AND kind = 'network' AND created > ?", uid, now - 864e5))) {
              await qr(db, "INSERT INTO reqs (user_id, email, kind, txt, status, created) VALUES (?,?,?,?,?,?)", uid, me.email, "network", net + " — « " + q.slice(0, 300) + " »", "new", now);
              await notifyFounders(db, env, ctx, "Réseau de paiement demandé", me.email + " : " + net);
            }
            note = "\n\nVotre demande a été transmise au Fondateur.";
          }
          const said = [...new Set(norm(raw).split(/[^a-z0-9]+/).filter(x => x.length > 5))];
          const used = sel.map(h => ({h, s: said.filter(x => norm(h.txt).includes(x)).length})).filter(x => x.s >= Math.max(3, said.length * 0.2)).sort((a, b) => b.s - a.s).slice(0, 3);
          await qr(db, "INSERT OR REPLACE INTO settings (k, v) VALUES (?, ?)", "src:" + uid, used.map(x => { const i = info(x.h); return "- " + i.name + " — " + i.unit + " " + x.h.n; }).join("\n"));
          const src = !wantSrc ? "" : [...cite].map(([k, v]) => { const ns = [...new Set(v.ns)].sort((a, b) => a - b); return k + " (" + v.unit + (ns.length > 1 ? "s " : " ") + ns.join(", ") + ")"; }).join("\n");
          const text = raw + note + (mth ? "\n\nCalcul exact vérifié : " + mth : "") + (src ? "\n\n— Sources consultées —\n" + src : "");
          await db.batch([
            db.prepare("INSERT INTO chats (user_id, role, txt, created) VALUES (?,?,?,?)").bind(uid, "user", q, now),
            db.prepare("INSERT INTO chats (user_id, role, txt, created) VALUES (?,?,?,?)").bind(uid, "assistant", text, now + 1)
          ]);
          await bump(db, uid, 0, Math.ceil((sys.length + q.length + text.length) / 4));
          const ids = !(wantLib || wantSrc) ? [] : [...new Set([...hits.filter(h => h.scope === "lib").map(h => h.doc_id), ...meta.map(x => x.d.id)])].slice(0, 5);
          return {text, refs: ids.map(id => ({id, name: (ln.get(id) || {}).name || "?"})), cites: wantSrc ? cl.slice(0, 8) : []};
        };
        messages[0].content += "\n\nRÈGLE ABSOLUE : n’écris « selon votre document » que si la réponse figure mot pour mot dans les EXTRAITS. N’attribue jamais un nom, une date ou une définition à un document qui ne le contient pas. Si les extraits ne répondent pas, dis : « Je n’ai pas trouvé cette information dans vos documents. » N’invente jamais. Une connaissance générale doit être annoncée comme telle.";
        if (messages_more) messages[0].content += "\n\nLis TOUS les extraits jusqu’au bout. Quand on demande une liste (définitions, causes, étapes…), donne TOUS ses éléments dans l’ordre, même s’ils continuent sur la page suivante, et précise de quoi parle exactement la liste.";
        if (pageRow) messages[0].content += "\n\nLe texte COMPLET de la page demandée t’est fourni. Ne dis jamais que tu n’y as pas accès. Explique la page comme un excellent professeur : reprends chaque point dans l’ordre, même les petits détails, définis les termes difficiles, sans rien inventer.";
        const run = (model, stream) => ai.run(model, {messages, max_tokens: pageRow || messages_more ? Math.max(tier.maxTok, 1800) : tier.maxTok, stream});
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
                ctrl.enqueue(enc.encode("data: " + JSON.stringify({done: true, text: f.text, refs: f.refs, cites: f.cites}) + "\n\n"));
              } catch (e) { ctrl.enqueue(enc.encode("data: " + JSON.stringify({done: true, text: "Erreur : " + String(e.message || e), refs: []}) + "\n\n")); }
            }
          });
          return new Response(st.pipeThrough(ts), {headers: {...H, "Content-Type": "text/event-stream", "Cache-Control": "no-cache"}});
        }
        let out;
        try { out = await run(tier.model, false); } catch (e) { out = await run(M1, false); }
        const raw0 = out.response || out.choices?.[0]?.message?.content;
        if (!raw0) return J({error: "Réponse vide"}, 502);
        const f = await finish(raw0);
        return J({text: f.text, refs: f.refs, cites: f.cites});
      }
      if (p === "/study") {
        if (!ai) return J({error: "Liaison IA introuvable"}, 500);
        const scope = b.scope === "lib" ? "lib" : "doc", id = +b.id, kind = String(b.kind || ""), spec = STUDY[kind];
        if (!spec) return J({error: "Outil inconnu"}, 400);
        const meta = scope === "lib" ? await q1(db, "SELECT id, name, pages, secs, txt FROM lib WHERE id = ?", id) : await q1(db, "SELECT id, name, pages, secs, txt FROM docs WHERE id = ? AND user_id = ?", id, uid);
        if (!meta) return J({error: "Document introuvable"}, 404);
        if (!b.refresh) { const c = await q1(db, "SELECT result FROM study WHERE scope = ? AND doc_id = ? AND kind = ?", scope, id, kind); if (c && (kind !== "quiz" || c.result.includes('"v":2'))) return J({kind, name: meta.name, result: c.result, cached: 1}); }
        const {p: pl} = await planOf(db, uid), u = await usedOf(db, uid), tier = TIERS[pl.id] || TIERS.free;
        if (pl.tokens && u.tokens >= pl.tokens) return J({error: "Quota quotidien de tokens atteint. Passez à un abonnement supérieur."}, 429);
        const ns = (await qa(db, "SELECT n FROM pages WHERE scope = ? AND doc_id = ? ORDER BY n", scope, id)).map(r => r.n);
        let body = "";
        if (ns.length) {
          const k = Math.min(14, ns.length), sel = [...new Set(Array.from({length: k}, (_, i) => ns[Math.floor((i + (kind === "quiz" ? Math.random() : 0)) * ns.length / k)]))];
          const rows = await qa(db, "SELECT n, SUBSTR(txt, 1, 1500) t FROM pages WHERE scope = ? AND doc_id = ? AND n IN (" + sel.join(",") + ") ORDER BY n", scope, id);
          body = rows.map(r => "[" + (meta.pages ? "page " : "section ") + r.n + "] " + r.t).join("\n\n");
        } else body = String(meta.txt || "").slice(0, 8000);
        if (!body.trim()) return J({error: "Ce document n’a pas de texte lisible. Supprimez-le puis importez-le de nouveau."}, 400);
        const messages = [{role: "system", content: "Tu es un tuteur pédagogue. Tu travailles uniquement à partir des extraits fournis, répartis sur tout le document « " + meta.name + " » (" + (meta.pages ? meta.pages + " pages" : "document non paginé") + "). N’invente rien. Réponds en français. " + spec[1]}, {role: "user", content: body}];
        if (b.stream && !spec[0]) {
          const s = await ai.run(tier.model, {messages, max_tokens: 1400, stream: true});
          if (s && s.tee) {
            const [toUser, toSave] = s.tee();
            ctx.waitUntil((async () => {
              const rd = toSave.getReader(), dec = new TextDecoder(); let buf = "", acc = "", end = false;
              for (;;) { const {value, done} = await rd.read(); if (done) break; buf += dec.decode(value, {stream: true}); const ls = buf.split("\n"); buf = ls.pop();
                for (const l of ls) { if (!l.startsWith("data:")) continue; if (l.includes("[DONE]")) { end = true; continue; } try { const j = JSON.parse(l.slice(5)); acc += j.response || j.choices?.[0]?.delta?.content || ""; } catch (e) {} } }
              if (end && acc.trim()) { await qr(db, "INSERT OR REPLACE INTO study (scope, doc_id, kind, result, created) VALUES (?,?,?,?,?)", scope, id, kind, acc.trim(), Date.now()); await bump(db, uid, 0, Math.ceil((body.length + acc.length) / 4)); }
            })().catch(() => {}));
            return new Response(toUser, {headers: {...H, "Content-Type": "text/event-stream", "Cache-Control": "no-cache"}});
          }
        }
        let out;
        try { out = await ai.run(tier.model, {messages, max_tokens: 1400}); } catch (e) { out = await ai.run(M1, {messages, max_tokens: 1400}); }
        let res = String(out.response || out.choices?.[0]?.message?.content || "").trim();
        if (!res) return J({error: "Réponse vide"}, 502);
        if (spec[0]) {
          const m = res.match(/\{[\s\S]*\}/);
          let ok = "";
          try { ok = JSON.stringify(JSON.parse(m ? m[0] : "")); } catch (e) {}
          if (!ok) return J({error: "L’IA n’a pas produit un résultat exploitable. Réessayez."}, 502);
          res = ok;
        }
        if (kind === "quiz") {
          let qz = []; try { qz = JSON.parse(res).quiz || []; } catch (e) {}
          const flat = x => norm(String(x)).replace(/[^a-z0-9]+/g, " ").trim(), doc = " " + flat(body) + " ";
          const proven = x => { const w = flat(x.quote || "").split(" "); if (w.length < 3) return false; const n = Math.min(5, w.length); for (let i = 0; i + n <= w.length; i++) if (doc.includes(" " + w.slice(i, i + n).join(" ") + " ")) return true; return false; };
          qz = qz.filter(x => Array.isArray(x.options) && x.options[x.answer] !== undefined && proven(x)).slice(0, 6).map(x => {
            const o = x.options.map((t, i) => ({t, ok: i === +x.answer}));
            for (let i = o.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [o[i], o[k]] = [o[k], o[i]]; }
            return {...x, options: o.map(y => y.t), answer: o.findIndex(y => y.ok)};
          });
          if (!qz.length) return J({error: "Je n’ai pas pu créer un quiz vérifié à partir de ce document. Réessayez."}, 502);
          res = JSON.stringify({v: 2, quiz: qz});
        }
        await qr(db, "INSERT OR REPLACE INTO study (scope, doc_id, kind, result, created) VALUES (?,?,?,?,?)", scope, id, kind, res, Date.now());
        await bump(db, uid, 0, Math.ceil((body.length + res.length) / 4));
        return J({kind, name: meta.name, result: res});
      }
      if (p === "/edoc/list") return J({edocs: await qa(db, "SELECT id, title, updated, LENGTH(html) n FROM edocs WHERE user_id = ? ORDER BY updated DESC LIMIT 100", uid)});
      if (p === "/edoc/get") { const d = await q1(db, "SELECT id, title, html, updated FROM edocs WHERE id = ? AND user_id = ?", +b.id, uid); return d ? J(d) : J({error: "Document introuvable"}, 404); }
      if (p === "/edoc/delete") {
        const d = await q1(db, "SELECT id, doc_id FROM edocs WHERE id = ? AND user_id = ?", +b.id, uid);
        if (d) await db.batch([db.prepare("DELETE FROM edocs WHERE id = ?").bind(d.id), db.prepare("DELETE FROM pages WHERE scope = 'doc' AND doc_id = ? AND user_id = ?").bind(d.doc_id || 0, uid), db.prepare("DELETE FROM docs WHERE id = ? AND user_id = ?").bind(d.doc_id || 0, uid)]);
        return J({ok: 1});
      }
      if (p === "/edoc/save") {
        const html = String(b.html || ""), title = String(b.title || "").trim().slice(0, 120) || "Sans titre", text = String(b.text || "").slice(0, 100000);
        if (html.length > 700000) return J({error: "Document trop lourd (images volumineuses). Réduisez les images."}, 413);
        const d = b.id ? await q1(db, "SELECT id, doc_id FROM edocs WHERE id = ? AND user_id = ?", +b.id, uid) : null, now = Date.now();
        let docId = d ? d.doc_id : 0;
        const secs = [];
        for (let i = 0; i < text.length && secs.length < 300; i += 3000) secs.push({n: secs.length + 1, t: text.slice(i, i + 3000)});
        if (docId && await q1(db, "SELECT 1 FROM docs WHERE id = ? AND user_id = ?", docId, uid)) {
          await db.batch([db.prepare("DELETE FROM pages WHERE scope = 'doc' AND doc_id = ? AND user_id = ?").bind(docId, uid), db.prepare("UPDATE docs SET name = ?, txt = ?, status = ?, secs = ?, pages = NULL WHERE id = ? AND user_id = ?").bind(title + " (éditeur)", text, text.trim() ? "ok" : "error", secs.length || null, docId, uid)]);
        } else {
          const r = await qr(db, "INSERT INTO docs (user_id, name, size, txt, status, created, pages, secs) VALUES (?,?,?,?,?,?,?,?)", uid, title + " (éditeur)", html.length, text, text.trim() ? "ok" : "error", now, null, secs.length || null);
          docId = r.meta.last_row_id;
        }
        for (let i = 0; i < secs.length; i += 30) await savePages(db, "doc", docId, uid, secs.slice(i, i + 30));
        let id;
        if (d) { await qr(db, "UPDATE edocs SET title = ?, html = ?, doc_id = ?, updated = ? WHERE id = ?", title, html, docId, now, d.id); id = d.id; }
        else { const r = await qr(db, "INSERT INTO edocs (user_id, title, html, doc_id, updated) VALUES (?,?,?,?,?)", uid, title, html, docId, now); id = r.meta.last_row_id; }
        return J({ok: 1, id, doc_id: docId});
      }
      if (p === "/edit/ai") {
        if (!ai) return J({error: "Liaison IA introuvable"}, 500);
        const q = String(b.q || "").trim().slice(0, 1000), text = String(b.text || "").slice(0, 7000);
        if (!q) return J({error: "Question vide"}, 400);
        const {p: pl} = await planOf(db, uid), u = await usedOf(db, uid), tier = TIERS[pl.id] || TIERS.free;
        if (pl.tokens && u.tokens >= pl.tokens) return J({error: "Quota quotidien de tokens atteint. Passez à un abonnement supérieur."}, 429);
        const messages = [{role: "system", content: "Tu es un assistant de rédaction pour étudiants (rapports, exposés, rapports de stage). Réponds en français, de façon claire et directement utilisable : propose des idées, des plans, des reformulations, corrige. Voici le texte actuel du document de l’utilisateur (il peut être vide) :\n\n" + (text || "(vide)")}, {role: "user", content: q}];
        let out;
        try { out = await ai.run(tier.model, {messages, max_tokens: tier.maxTok}); } catch (e) { out = await ai.run(M1, {messages, max_tokens: tier.maxTok}); }
        const t = String(out.response || out.choices?.[0]?.message?.content || "").trim();
        if (!t) return J({error: "Réponse vide"}, 502);
        await bump(db, uid, 0, Math.ceil((text.length + q.length + t.length) / 4));
        return J({text: t});
      }
      if (p === "/vision") {
        if (!ai) return J({error: "Liaison IA introuvable"}, 500);
        const img = String(b.image || ""), q = String(b.q || "Décris cette image et explique ce qu’elle montre.").slice(0, 1000);
        if (!/^data:image\/(jpeg|png|webp);base64,/.test(img) || img.length > 900000) return J({error: "Image invalide ou trop lourde."}, 400);
        const {p: pl} = await planOf(db, uid), u = await usedOf(db, uid);
        if (pl.tokens && u.tokens >= pl.tokens) return J({error: "Quota quotidien de tokens atteint. Passez à un abonnement supérieur."}, 429);
        if ((await q1(db, "SELECT COUNT(*) c FROM chats WHERE user_id = ? AND role = 'user' AND created > ?", uid, Date.now() - 60000)).c >= 6) return J({error: "Trop de messages. Réessayez dans une minute."}, 429);
        const bytes = Uint8Array.from(atob(img.split(",")[1]), c => c.charCodeAt(0));
        const vision = {messages: [{role: "user", content: [{type: "text", text: q}, {type: "image_url", image_url: {url: img}}]}], max_tokens: 700};
        const attempts = [[M2, vision], ["@cf/google/gemma-4-26b-a4b-it", vision]];
        let text = "", err = "";
        for (const [m, inp] of attempts) {
          try {
            let out;
            try { out = await ai.run(m, inp); } catch (e) { if (/agree|licen/i.test(String(e))) { await ai.run(m, {prompt: "agree"}); out = await ai.run(m, inp); } else throw e; }
            text = String(out.response || out.description || out.choices?.[0]?.message?.content || "").trim();
            if (text) break;
          } catch (e) { err = String(e.message || e).slice(0, 200); }
        }
        if (!text) return J({error: "Aucun modèle de vision n’a répondu sur votre compte Cloudflare" + (err ? " (" + err + ")" : "") + "."}, 502);
        const t0 = Date.now();
        await db.batch([db.prepare("INSERT INTO chats (user_id, role, txt, created) VALUES (?,?,?,?)").bind(uid, "user", "Photo : " + q, t0), db.prepare("INSERT INTO chats (user_id, role, txt, created) VALUES (?,?,?,?)").bind(uid, "assistant", text, t0 + 1)]);
        await bump(db, uid, 0, Math.ceil((q.length + text.length) / 4) + 300);
        return J({text});
      }
      if (p === "/order/cancel") {
        const r = await qr(db, "UPDATE orders SET status = 'cancelled', decided = ? WHERE ref = ? AND user_id = ? AND status IN ('pending','awaiting')", Date.now(), String(b.ref), uid);
        if (!r.meta.changes) return J({error: "Commande introuvable ou déjà traitée"}, 404);
        tg(env, ctx, "🚫 Commande annulée par " + me.email + "\nréf " + String(b.ref).slice(0, 20));
        return J({ok: 1});
      }
      if (p === "/img/search") {
        const qs = String(b.q || "").trim().slice(0, 100);
        if (qs.length < 2) return J({error: "Recherche vide"}, 400);
        const out = [], strip = v => String(v || "").replace(/<[^>]*>/g, "").trim().slice(0, 120), cat = String(b.cat || "all");
        // Demande de schéma ? Puis mots-clés techniques en anglais (les banques d’images sont surtout en anglais)
        const diag = /parti|sch[ée]ma|diagram|coupe|anatomie|l[ée]gend|composant|organes|fonctionnement|structure|circuit/i.test(qs);
        const sujet = qs.replace(/\b(donne|montre|cherche)([- ]moi)?\b|\b(une?|des|les?)\s+(image|photo|sch[ée]ma)s?\b|\b(image|photo)s?\s+(de|d['’])|\b(avec|et)\s+(ses?|les)\s+(parties?|composants|l[ée]gendes?)\b.*$|\b(de\s+)?parties?\s+(de|d['’])/gi, " ").replace(/\s+/g, " ").trim() || qs;
        let q2 = sujet.replace(/moteurs? [àa] (explosion|combustion( interne)?)/i, "internal combustion engine").replace(/moteurs? [ée]lectriques?/i, "electric motor").replace(/^(un|une|le|la|les|des)\s+/i, "");
        if (ai && q2 === sujet.replace(/^(un|une|le|la|les|des)\s+/i, "")) {
          try { const r = await ai.run(M1, {max_tokens: 20, temperature: 0, messages: [{role: "system", content: "Reply only with 1 to 4 English search keywords for this image request, using the correct technical term. No punctuation."}, {role: "user", content: sujet}]}); const k = String((r && r.response) || "").replace(/[^A-Za-z0-9 -]/g, " ").replace(/\s+/g, " ").trim(); if (k) q2 = k.slice(0, 80); } catch (e) {}
        }
        const catP = {all: "photograph,illustration", photo: "photograph", illus: "illustration", old: "digitized_artwork"}[cat] || "";
        const ov = async (q, c) => {
          try {
            const r = await fetch("https://api.openverse.org/v1/images/?q=" + encodeURIComponent(q) + "&page_size=16&license_type=commercial&mature=false" + (c ? "&category=" + c : ""), {headers: {"User-Agent": "FileMindAI/1.0", Accept: "application/json"}});
            const j = await r.json().catch(() => ({}));
            for (const i of (j.results || [])) {
              if (!i.id || !i.license || out.some(o => o.url.includes(i.id))) continue;
              const l = String(i.license).toLowerCase(), lic = l === "cc0" ? "CC0" : l === "pdm" ? "Domaine public" : "CC " + l.toUpperCase() + (i.license_version ? " " + i.license_version : "");
              out.push({url: "https://api.openverse.org/v1/images/" + i.id + "/thumb/", license: lic, page: i.foreign_landing_url || "", credit: [strip(i.title), strip(i.creator), lic, strip(i.source || i.provider)].filter(Boolean).join(" · ")});
              if (out.length >= 8) break;
            }
          } catch (e) {}
        };
        const commons = async q => {
          try {
            const r = await fetch("https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=10&format=json&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=900&gsrsearch=" + encodeURIComponent(q + " filetype:bitmap|drawing"), {headers: {"User-Agent": "FileMindAI/1.0 (Cloudflare Worker)", "Api-User-Agent": "FileMindAI/1.0"}});
            const j = await r.json().catch(() => ({}));
            for (const pg of Object.values((j.query || {}).pages || {})) {
              const ii = (pg.imageinfo || [])[0]; if (!ii || !ii.thumburl) continue;
              const md = ii.extmetadata || {}, lic = (md.LicenseShortName || {}).value || "";
              if (!/^(CC|Public domain|PD)/i.test(lic)) continue;
              out.push({url: ii.thumburl, license: lic, page: ii.descriptionurl || "", credit: [strip(pg.title).replace(/^File:/, ""), strip((md.Artist || {}).value), lic, "Wikimedia Commons"].filter(Boolean).join(" · ")});
              if (out.length >= 8) break;
            }
          } catch (e) {}
        };
        // Schémas d’abord sur Wikimedia Commons ; sinon les photos habituelles
        if (diag && cat !== "photo") { await commons(q2 + " diagram"); if (out.length < 4) await commons(q2 + " schematic"); }
        if (out.length < 4) await ov(q2, diag && cat === "all" ? "illustration" : catP);
        if (out.length < 4 && q2 !== qs) await ov(qs, catP);
        if (out.length < 4 && catP && cat === "all") await ov(q2, "");
        if (!out.length) await commons(q2);
        return J({images: out});
      }
      if (p === "/img/get") {
        let u; try { u = new URL(String(b.url || "")); } catch (e) { return J({error: "Adresse invalide"}, 400); }
        if (u.protocol !== "https:" || !(u.hostname === "api.openverse.org" || u.hostname === "upload.wikimedia.org")) return J({error: "Source non autorisée"}, 400);
        const r = await fetch(u.href, {headers: {"User-Agent": "FileMindAI/1.0"}, redirect: "follow"});
        const ct = r.headers.get("content-type") || "";
        if (!r.ok || !/^image\//.test(ct)) return J({error: "Image inaccessible"}, 502);
        const buf = await r.arrayBuffer();
        if (buf.byteLength > 3e6) return J({error: "Image trop lourde"}, 413);
        const a = new Uint8Array(buf); let bin = "";
        for (let k = 0; k < a.length; k += 0x8000) bin += String.fromCharCode.apply(null, a.subarray(k, k + 0x8000));
        return J({data: "data:" + ct.split(";")[0] + ";base64," + btoa(bin)});
      }
      if (p === "/img/gen") {
        if (!ai) return J({error: "Liaison IA introuvable"}, 500);
        const pr = String(b.prompt || "").trim().slice(0, 400);
        if (pr.length < 3) return J({error: "Description vide"}, 400);
        const k = "img" + uid, nw = Date.now(), L = (MC.get(k) || {v: []}).v.filter(t => t > nw - 36e5);
        if (L.length >= (me.role === "founder" ? 40 : 8)) return J({error: "Limite d’images atteinte. Réessayez plus tard."}, 429);
        L.push(nw); MC.set(k, {v: L, e: nw + 36e5});
        const out = await ai.run("@cf/black-forest-labs/flux-1-schnell", {prompt: pr, steps: 6});
        if (!out || !out.image) return J({error: "Génération impossible"}, 502);
        await bump(db, uid, 0, 400);
        return J({image: "data:image/jpeg;base64," + out.image, license: "Image générée par IA"});
      }
      if (p === "/notifs/delete") {
        if (b.all) await qr(db, "DELETE FROM notifs WHERE user_id = ?", uid);
        else await qr(db, "DELETE FROM notifs WHERE id = ? AND user_id = ?", +b.id, uid);
        return J({ok: 1});
      }
      if (p === "/orders") return J({orders: await qa(db, "SELECT * FROM orders WHERE user_id = ? ORDER BY created DESC LIMIT 20", uid)});
      if (p === "/order/create") {
        const pl = await q1(db, "SELECT * FROM plans WHERE id = ? AND price > 0", String(b.plan)), n = await q1(db, "SELECT * FROM nets WHERE id = ? AND active = 1", +b.net);
        if (!pl || !n) return J({error: "Formule ou moyen de paiement indisponible"}, 400);
        if ((await q1(db, "SELECT COUNT(*) c FROM orders WHERE user_id = ? AND status IN ('pending','awaiting')", uid)).c >= 5) return J({error: "Trop de commandes en attente"}, 429);
        const ref = "FM-" + crypto.randomUUID().slice(0, 8).toUpperCase();
        await qr(db, "INSERT INTO orders (ref, user_id, plan, price, net, number, holder, info, tx, status, created) VALUES (?,?,?,?,?,?,?,?,?,?,?)", ref, uid, pl.id, pl.price, n.name, n.number, n.holder, n.info, "", "pending", Date.now());
        await notifyFounders(db, env, ctx, "Nouvelle demande d’abonnement", me.email + " · " + pl.name + " · " + pl.price + " $ · " + n.name + " · réf " + ref);
        return J({order: await q1(db, "SELECT * FROM orders WHERE ref = ?", ref)});
      }
      if (p === "/order/submit") {
        const tx = String(b.tx || "").trim().slice(0, 100);
        if (tx.length < 4) return J({error: "Référence de transaction trop courte"}, 400);
        const r = await qr(db, "UPDATE orders SET tx = ?, status = 'awaiting' WHERE ref = ? AND user_id = ? AND status = 'pending'", tx, String(b.ref), uid);
        if (!r.meta.changes) return J({error: "Commande introuvable ou déjà soumise"}, 404);
        const od = await q1(db, "SELECT * FROM orders WHERE ref = ?", String(b.ref));
        await notifyFounders(db, env, ctx, "Paiement déclaré à vérifier", me.email + " · " + od.plan + " · " + od.price + " $ · " + od.net + " · réf " + od.ref + " · transaction : " + tx + " (à vérifier sur votre relevé)");
        return J({ok: 1});
      }
      if (p === "/account/delete") {
        await qr(db, "DELETE FROM files WHERE scope = 'doc' AND doc_id IN (SELECT id FROM docs WHERE user_id = ?)", uid);
        tg(env, ctx, "🗑 Compte supprimé : " + me.email);
        await db.batch(["docs", "chats", "usage", "subs", "sessions", "notifs"].map(t => db.prepare("DELETE FROM " + t + " WHERE user_id = ?").bind(uid)).concat(db.prepare("DELETE FROM pages WHERE scope = 'doc' AND user_id = ?").bind(uid), db.prepare("DELETE FROM users WHERE id = ?").bind(uid)));
        return J({ok: 1});
      }
      if (!p.startsWith("/admin/")) return J({error: "Route inconnue"}, 404);
      if (!F) return J({error: "Accès réservé au Fondateur"}, 403);
      MC.clear();
      if (p === "/admin/tgtest") {
        if (!env.TG_TOKEN) return J({ok: 0, msg: "TG_TOKEN absent : variable non définie sur ce Worker (nom exact, en majuscules) ou Worker non redéployé."});
        if (!env.TG_CHAT) return J({ok: 0, msg: "TG_CHAT absent : variable non définie sur ce Worker."});
        try {
          const r = await fetch("https://api.telegram.org/bot" + env.TG_TOKEN + "/sendMessage", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({chat_id: env.TG_CHAT, text: "[" + (env.APP_NAME || "FileMind AI") + "]\n✅ Test Telegram réussi"})});
          const j = await r.json().catch(() => ({}));
          return J({ok: j.ok ? 1 : 0, msg: j.ok ? "Message envoyé" : "Telegram a refusé : " + String(j.description || r.status).split(env.TG_TOKEN).join("***")});
        } catch (e) { return J({ok: 0, msg: "Telegram injoignable : " + String(e).split(env.TG_TOKEN).join("***")}); }
      }
      if (p === "/admin/stats") {
        const c = async s => (await q1(db, s)).c, d = await today(db);
        return J({
          stats: {users: await c("SELECT COUNT(*) c FROM users"), docs: await c("SELECT COUNT(*) c FROM docs"), msgs: await c("SELECT COUNT(*) c FROM chats WHERE role = 'user'"), revenue: await c("SELECT COALESCE(SUM(price), 0) c FROM orders WHERE status = 'confirmed'"), today: (await q1(db, "SELECT COALESCE(SUM(docs), 0) c FROM usage WHERE day = ?", d)).c},
          orders: await qa(db, "SELECT o.*, u.email FROM orders o JOIN users u ON u.id = o.user_id ORDER BY (o.status = 'awaiting') DESC, o.created DESC LIMIT 50"),
          users: await qa(db, "SELECT u.id, u.email, u.role, s.plan, s.until FROM users u LEFT JOIN subs s ON s.user_id = u.id ORDER BY u.id LIMIT 100"),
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
          await notify(db, o.user_id, "sub", "Abonnement " + pn.name + " activé", "Votre paiement a été vérifié (réf " + o.ref + "). Formule " + pn.name + " activée le " + dt(now) + ", valable jusqu’au " + dt(until) + ". Nouvelles limites : " + pn.docs + " documents/jour" + (pn.tokens ? ", " + pn.tokens + " tokens/jour" : ", sans plafond quotidien de tokens affiché") + (o.plan === "premium" ? ". Vous bénéficiez de l’IA la plus performante." : "."));
          tg(env, ctx, "✅ Paiement confirmé\n" + o.plan + " · " + o.price + " $ · " + o.net + " · réf " + o.ref);
        } else {
          tg(env, ctx, "❌ Paiement refusé\n" + o.plan + " · " + o.price + " $ · " + o.net + " · réf " + o.ref);
          await qr(db, "UPDATE orders SET status = 'rejected', decided = ? WHERE ref = ?", now, o.ref);
          await notify(db, o.user_id, "sub", "Paiement non confirmé", "Votre paiement (réf " + o.ref + ") n’a pas pu être vérifié. Vous pouvez vérifier la référence de transaction ou refaire une demande.");
        }
        return J({ok: 1});
      }
      if (p === "/admin/order/del") { await qr(db, "DELETE FROM orders WHERE ref = ?", String(b.ref)); return J({ok: 1}); }
      if (p === "/admin/msg") {
        const t = String(b.text || "").trim().slice(0, 1000);
        if (!t) return J({error: "Message vide"}, 400);
        if (b.all) { const us = await qa(db, "SELECT id FROM users LIMIT 1000"); for (const x of us) await notify(db, x.id, "msg", "Message du Fondateur", t); return J({ok: 1, to: us.length + " utilisateurs"}); }
        const u = b.user_id ? await q1(db, "SELECT id, email FROM users WHERE id = ?", +b.user_id) : await q1(db, "SELECT id, email FROM users WHERE email = ?", String(b.email || "").trim().toLowerCase());
        if (!u) return J({error: "Utilisateur introuvable"}, 404);
        await notify(db, u.id, "msg", "Message du Fondateur", t);
        return J({ok: 1, to: u.email});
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
        const title = "Nouveau document : " + name, note = (descr || "Disponible dans la bibliothèque FileMind AI.");
        await qr(db, "INSERT INTO notifs (user_id, kind, title, body, created, read) SELECT id, 'admin', ?, ?, ?, 0 FROM users WHERE id <> ?", title, note, Date.now(), uid);
        if (env.BREVO_KEY && env.MAIL_FROM) {
          const to = (await qa(db, "SELECT email FROM users WHERE id <> ? ORDER BY id DESC LIMIT 290", uid)).map(u => ({to: [{email: u.email}]}));
          if (to.length) ctx.waitUntil(fetch("https://api.brevo.com/v3/smtp/email", {method: "POST", headers: {"api-key": env.BREVO_KEY, "Content-Type": "application/json"}, body: JSON.stringify({sender: {email: env.MAIL_FROM, name: env.APP_NAME || "FileMind AI"}, subject: title, textContent: name + "\n\n" + note, messageVersions: to})}).then(x => { if (!x.ok) tg(env, ctx, "⚠️ E-mail bibliothèque refusé par Brevo (" + x.status + ")"); }).catch(() => {}));
        }
        return J({ok: 1, id: r.meta.last_row_id, cat, tags});
      }
      if (p === "/admin/lib/pages") {
        const d = await q1(db, "SELECT id FROM lib WHERE id = ?", +b.id);
        if (!d) return J({error: "Document introuvable"}, 404);
        return J({ok: await savePages(db, "lib", d.id, 0, b.pages)});
      }
      if (p === "/admin/lib/del") { await db.batch([db.prepare("DELETE FROM files WHERE scope = 'lib' AND doc_id = ?").bind(+b.id), db.prepare("DELETE FROM pages WHERE scope = 'lib' AND doc_id = ?").bind(+b.id), db.prepare("DELETE FROM lib WHERE id = ?").bind(+b.id)]); return J({ok: 1}); }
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
      tg(env, ctx, "⚠️ Erreur serveur " + p + "\n" + String(e).slice(0, 300));
      return J({error: String(e)}, 500);
    }
  }
};
