// server.js - الباكند الصغير (اختياري) لرفع وتشغيل المواقع. ملف واحد، من غير ما تثبت اي حاجة.
// Tiny OPTIONAL backend for index.html (hosts websites). One file, no npm packages.
// تشغيل:  node server.js      (حط index.html جنب الملف ده. محتاج Node.js 18 او اعلى)
"use strict";
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");

// ============ اعدادات (غيّرها من هنا) ============
const PORT = 8080;            // <<< البورت اللي الاستضافة اديتهولك: غيّر الرقم ده. (لو الاستضافة بتبعت PORT تلقائي، بياخده هو)
const SITE_PORTS = true;      // true = كل موقع ياخد بورت خاص بيه. لو الاستضافة بتديك بورت واحد بس خليه false (المواقع هتفتح على /s/اسم/ )
const SITE_PORT_START = 9001; // اول بورت للمواقع (لو SITE_PORTS = true)
const HOST = "0.0.0.0";
// ================================================
const LISTEN_PORT = parseInt(process.env.PORT || process.env.PANEL_PORT || PORT, 10);
const DATA = path.resolve(process.env.PANEL_DATA || "./panel_data");
const HTML = path.resolve(process.env.PANEL_HTML || path.join(__dirname, "index.html"));
// الكلمة السرية الاولى متخزنة كهاش (مش نص). غيّرها من الاعدادات بعد اول دخول.
const DEFAULT_HASH = "a713619d258fcf071f4d791c8006a91e8693857786a87497a1ac02df5f2feb04";
const MAX_SITES_DEFAULT = 10;

fs.mkdirSync(path.join(DATA, "sites"), { recursive: true });
const SF = path.join(DATA, "state.json"), CF = path.join(DATA, "settings.json");
const rj = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (x) { return d; } };
const wj = (f, o) => { fs.writeFileSync(f + ".tmp", JSON.stringify(o)); fs.renameSync(f + ".tmp", f); };
const state = () => rj(SF, {}), save = (s) => wj(SF, s), conf = () => rj(CF, {});
const setConf = (k, v) => { const c = conf(); c[k] = v; wj(CF, c); };
const maxSites = () => Number.isInteger(conf().max_sites) ? conf().max_sites : MAX_SITES_DEFAULT;
const dir = (n) => path.join(DATA, "sites", n);
const NAME = /^[A-Za-z0-9_-]{1,40}$/, GIT = /^https:\/\/[A-Za-z0-9._~:\/?#@!$&'()*+,;=%-]+$/;

// ---- كلمة السر ----
const SRC = Array.from("ᴅᴏɴ⁷⁸ᴀʙᴄᴇꜰɢʜɪᴊᴋʟᴍǫʀsᴛᴜᴠᴡʏᴢ⁰¹²³⁴⁵⁶⁹"), DST = Array.from("don78abcefghijklmqrstuvwyz01234569");
const FM = new Map(SRC.map((c, i) => [c, DST[i]]));
const fold = (w) => Array.from(String(w || "").trim().toLowerCase()).map((c) => FM.get(c) || c).join("");
const sha = (s) => crypto.createHash("sha256").update(s, "utf8").digest("hex");
const eq = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const secretOk = (w) => eq(sha(fold(w)), conf().secret_hash || DEFAULT_HASH);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tokens = new Map(), fails = new Map(), ups = new Map();
const UPLOADS_PER_HOUR = 10;                 // اقصى رفع من نفس الجهاز في الساعة (للمستخدمين العاديين)
const PUBLIC_MAX_BYTES = 20 * 1024 * 1024;   // اقصى حجم رفع للمستخدمين العاديين

// ---- المواقع ----
const MIME = { ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8", ".webp": "image/webp", ".mp3": "audio/mpeg", ".mp4": "video/mp4", ".woff2": "font/woff2" };
function sendSite(n, url, res) {
  const root = path.resolve(dir(n)); let rel; try { rel = decodeURIComponent(url.split("?")[0]); } catch (x) { rel = "/"; }
  if (rel.endsWith("/")) rel += "index.html";
  const f = path.resolve(root, "." + rel);
  if (!f.startsWith(root + path.sep) || f.split(path.sep).includes(".git")) { res.writeHead(404); return res.end("404"); }
  fs.readFile(f, (er, d) => { if (er) { res.writeHead(404); return res.end("404"); } res.writeHead(200, { "Content-Type": MIME[path.extname(f).toLowerCase()] || "application/octet-stream", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox allow-scripts allow-forms allow-popups allow-modals" }); res.end(d); });
}
const servers = new Map();
const stopSite = (n) => { const s = servers.get(n); if (s) { try { s.close(); s.closeAllConnections && s.closeAllConnections(); } catch (x) { /* closed */ } servers.delete(n); } };
const listen = (s, p) => new Promise((r) => { s.once("error", () => r(false)); s.listen(p, HOST, () => r(true)); });
async function startSite(n) {
  const st = state(), b = st[n]; if (!b) return false;
  stopSite(n);
  if (!SITE_PORTS) { b.port = 0; b.disabled = false; save(st); return true; }
  const used = new Set(Object.values(st).filter((x) => x.port).map((x) => x.port));
  const order = b.port ? [b.port] : [];
  for (let p = SITE_PORT_START; p < SITE_PORT_START + 500; p++) if (!used.has(p) && p !== LISTEN_PORT) order.push(p);
  for (const p of order) {
    const s = http.createServer((q, r) => sendSite(n, q.url, r));
    if (await listen(s, p)) { servers.set(n, s); const s2 = state(); s2[n].port = p; s2[n].disabled = false; save(s2); return true; }
  }
  return false;
}
function writeFiles(n, files, maxBytes) {
  const root = path.resolve(dir(n)); let total = 0;
  for (const f of files || []) {
    const rel = String(f.path || "").replace(/\\/g, "/").replace(/^\/+/, "");
    const t = path.resolve(root, rel);
    if (!rel || !t.startsWith(root + path.sep) || rel.split("/").some((x) => x === ".." || x === ".git")) continue;
    const buf = Buffer.from(String(f.b64 || ""), "base64"); total += buf.length;
    if (total > (maxBytes || 50 * 1024 * 1024)) throw new Error("too big");
    fs.mkdirSync(path.dirname(t), { recursive: true }); fs.writeFileSync(t, buf);
  }
}
function listFiles(d, base) {
  base = base || d; let out = []; let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (x) { return out; }
  for (const e of ents) { if (e.name === ".git") continue; const f = path.join(d, e.name); if (e.isDirectory()) out = out.concat(listFiles(f, base)); else out.push(path.relative(base, f).split(path.sep).join("/")); if (out.length > 300) break; }
  return out.sort();
}
const view = (n, b) => ({ name: n, port: b.port || 0, disabled: !!b.disabled, git: !!b.git });
const gitClone = (n, url) => new Promise((res) => {
  fs.rmSync(dir(n), { recursive: true, force: true });
  const c = require("child_process").spawn("git", ["clone", "--depth", "1", url, dir(n)], { stdio: "ignore", env: Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: "0" }) });
  c.on("error", () => res(false)); c.on("close", (code) => res(code === 0));
});

// ---- API (JSON) ----
const H = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const out = (res, code, o) => { res.writeHead(code, Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, H)); res.end(JSON.stringify(o)); };
const readBody = (req, lim) => new Promise((ok, no) => { const c = []; let n = 0; lim = lim || 80 * 1024 * 1024; req.on("data", (d) => { n += d.length; if (n > lim) { no(new Error("too big")); req.destroy(); } else c.push(d); }); req.on("end", () => { try { ok(c.length ? JSON.parse(Buffer.concat(c).toString("utf8")) : {}); } catch (x) { no(new Error("bad json")); } }); req.on("error", no); });

async function api(req, res, p) {
  if (req.method === "OPTIONS") { res.writeHead(204, H); return res.end(); }
  if (p === "/api/ping") return out(res, 200, { ok: true });
  if (p === "/api/public") return out(res, 200, { instructions: conf().instructions || null, base_host: conf().base_host || "" });
  if (p === "/api/public-upload" && req.method === "POST") {      // رفع موقع من اي مستخدم (من غير تسجيل دخول): مواقع ثابتة بس
    const ip = req.socket.remoteAddress || "?", now = Date.now();
    const hits = (ups.get(ip) || []).filter((x) => now - x < 3600000);
    if (hits.length >= UPLOADS_PER_HOUR) return out(res, 429, { error: "too many uploads, try later" });
    const b = await readBody(req, PUBLIC_MAX_BYTES), n = b.name, st = state();
    if (!NAME.test(n || "")) return out(res, 400, { error: "bad name" });
    if (st[n]) return out(res, 400, { error: "name used" });
    if (Object.keys(st).length >= maxSites()) return out(res, 400, { error: "limit: max sites " + maxSites() });
    if (!Array.isArray(b.files) || b.files.length > 300) return out(res, 400, { error: "bad files" });
    hits.push(now); ups.set(ip, hits);
    try {
      fs.mkdirSync(dir(n), { recursive: true }); writeFiles(n, b.files, PUBLIC_MAX_BYTES);
      if (!fs.existsSync(path.join(dir(n), "index.html"))) throw new Error("index.html required");
      st[n] = { git: "", disabled: false }; save(st);
      if (!(await startSite(n))) throw new Error("no free port");
    } catch (x) { const s3 = state(); delete s3[n]; save(s3); fs.rmSync(dir(n), { recursive: true, force: true }); return out(res, 400, { error: x.message }); }
    return out(res, 200, { ok: true, name: n, port: state()[n].port || 0 });
  }
  if (p === "/api/login" && req.method === "POST") {
    const b = await readBody(req), ip = req.socket.remoteAddress || "?";
    let [n, last] = fails.get(ip) || [0, 0]; if (Date.now() - last > 600000) n = 0;
    if (b.secret && secretOk(b.secret)) { fails.delete(ip); const t = crypto.randomBytes(32).toString("hex"); tokens.set(t, Date.now() + 30 * 86400000); return out(res, 200, { token: t }); }
    n++; fails.set(ip, [n, Date.now()]); await sleep(Math.min(2 ** (n - 1), 8) * 1000);   // تأخير بيزيد مع كل تخمينة غلط
    return out(res, 401, { error: "no" });
  }
  const tk = (req.headers.authorization || "").replace(/^Bearer /, "");
  if (!tokens.has(tk) || tokens.get(tk) < Date.now()) return out(res, 401, { error: "login" });
  const m = req.method, body = m === "POST" ? await readBody(req) : {};
  let a;
  if (p === "/api/settings") {
    if (m === "GET") return out(res, 200, { max_sites: maxSites(), base_host: conf().base_host || "" });
    if (body.max_sites !== undefined) { if (!Number.isInteger(body.max_sites) || body.max_sites < 1 || body.max_sites > 1000) return out(res, 400, { error: "bad limit" }); setConf("max_sites", body.max_sites); }
    if (typeof body.base_host === "string" && /^[A-Za-z0-9.-]*$/.test(body.base_host.trim())) setConf("base_host", body.base_host.trim());
    if (body.instructions && typeof body.instructions === "object") setConf("instructions", { ar: String(body.instructions.ar || "").slice(0, 20000), en: String(body.instructions.en || "").slice(0, 20000) });
    if (typeof body.secret === "string" && body.secret.trim().length >= 4 && body.secret.trim().length <= 100) setConf("secret_hash", sha(fold(body.secret)));
    return out(res, 200, { ok: true });
  }
  if (p === "/api/sites") {
    if (m === "GET") return out(res, 200, Object.entries(state()).map(([n, b]) => view(n, b)));
    const n = body.name; const st = state();
    if (!NAME.test(n || "")) return out(res, 400, { error: "bad name" });
    if (st[n]) return out(res, 400, { error: "name used" });
    if (Object.keys(st).length >= maxSites()) return out(res, 400, { error: "limit: max sites " + maxSites() });
    try {
      fs.mkdirSync(dir(n), { recursive: true }); writeFiles(n, body.files);
      if (!fs.existsSync(path.join(dir(n), "index.html"))) throw new Error("index.html required");
      st[n] = { git: "", disabled: false }; save(st);
      if (!(await startSite(n))) throw new Error("no free port");
    } catch (x) { delete st[n]; save(st); fs.rmSync(dir(n), { recursive: true, force: true }); return out(res, 400, { error: x.message }); }
    return out(res, 200, { ok: true });
  }
  if ((a = /^\/api\/sites\/([A-Za-z0-9_-]+)(?:\/([a-z]+))?$/.exec(p))) {
    const n = a[1], act = a[2], st = state(), b = st[n];
    if (!b) return out(res, 404, { error: "not found" });
    if (!act && m === "GET") { let idx = ""; try { idx = fs.readFileSync(path.join(dir(n), "index.html"), "utf8"); } catch (x) { /* none */ } return out(res, 200, Object.assign(view(n, b), { files: listFiles(dir(n)), index: idx })); }
    if (m !== "POST") return out(res, 405, { error: "method" });
    try {
      if (act === "start") return (await startSite(n)) ? out(res, 200, { ok: true }) : out(res, 400, { error: "no free port" });
      if (act === "stop") { stopSite(n); b.disabled = true; save(st); return out(res, 200, { ok: true }); }
      if (act === "delete") { stopSite(n); delete st[n]; save(st); fs.rmSync(dir(n), { recursive: true, force: true }); return out(res, 200, { ok: true }); }
      if (act === "files") { writeFiles(n, body.files); return out(res, 200, { ok: true }); }
      if (act === "git") { if (!GIT.test(String(body.url || ""))) return out(res, 400, { error: "bad url" }); gitClone(n, body.url).then((ok) => { if (ok) { const s2 = state(); if (s2[n]) { s2[n].git = body.url; save(s2); } } }); return out(res, 200, { ok: true }); }
      if (act === "pull" && b.git) { gitClone(n, b.git); return out(res, 200, { ok: true }); }
    } catch (x) { return out(res, 400, { error: x.message }); }
  }
  return out(res, 404, { error: "not found" });
}

http.createServer((req, res) => {
  const p = new URL(req.url, "http://x").pathname;
  let a;
  if (p.startsWith("/api/")) return api(req, res, p).catch((er) => { if (!res.headersSent) out(res, 400, { error: er.message }); else res.end(); });
  if ((a = /^\/s\/([A-Za-z0-9_-]{1,40})(\/.*)?$/.exec(p))) {      // رابط تاني للمواقع على بورت اللوحة
    const b = state()[a[1]]; if (!b || b.disabled) { res.writeHead(404); return res.end("404"); }
    if (!a[2]) { res.writeHead(302, { Location: p + "/" }); return res.end(); }
    return sendSite(a[1], a[2], res);
  }
  fs.readFile(HTML, (er, d) => {   // اي مسار تاني = index.html نفسه
    if (er) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("index.html not found next to server.js"); }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "X-Frame-Options": "DENY" }); res.end(d);
  });
}).listen(LISTEN_PORT, HOST, () => console.log("Server + index.html on http://localhost:" + LISTEN_PORT));

const st0 = state();
for (const n of Object.keys(st0)) if (!st0[n].disabled) startSite(n);
process.on("SIGTERM", () => process.exit(0)); process.on("SIGINT", () => process.exit(0));
