/* Smoke-Test: lädt index.html in jsdom, stubbt Chart.js + fetch und prüft
   Zeitraum-Auswahl, Y-Achsen-Schritte (10k/10M + Fallback), X-Tick-Dichte,
   die Färbung der Wertentwicklung (Max: Lage zu „Investiert", Zoom: Lage zum Startwert),
   die Linienfärbung nach Lage zur Basis mit Farbwechsel am Schnittpunkt (signRuns/signStroke),
   den Linienstart der Wertentwicklung am ersten Kauf, die Stack-Kopfzeile (Summe ohne „+"),
   die Scrub-Mechanik (Einrasten, Grundzustand, Vor/Nach-Färbung), den Schalter für Käufe und
   Ø Kaufkurs im Kurs-Diagramm, das Formular und den Hinweis-Dialog.
   Danach startet ein zweites Fenster in iPhone-Breite: Werte, Erfassen, Umbenennen, Ausblenden, Zeiträume.
   Aufruf: node smoke-test.js [pfad/zu/index.html]   (benötigt: npm i jsdom) */
const { JSDOM } = require("jsdom");
const fs = require("fs");

const html = fs.readFileSync(process.argv[2] || "index.html", "utf8");
/* Die Desktop-Ansicht ist pausiert (data-desktop="off"); hier wird sie eingeschaltet geprüft, damit sie jederzeit zurückkommen kann */
const dom = new JSDOM(html.replace(/<script src=[^>]+><\/script>/g, "").replace(' data-desktop="off"', ""), {
  runScripts: "outside-only", url: "https://example.test/"
});
const w = dom.window;

/* ── Stubs ── */
w.matchMedia = () => ({ matches: false, addEventListener() {} });
const CSSVARS = { "--ch-after": "AFTER", "--pos": "POS", "--neg": "NEG", "--ch-gray": "GRAY" };
w.getComputedStyle = () => ({ getPropertyValue: n => CSSVARS[n] || "" });
w.requestAnimationFrame = cb => setTimeout(() => cb(w.performance.now()), 0);
w.cancelAnimationFrame = id => clearTimeout(id);

const today = Date.UTC(2026, 6, 18) / 1000;
const candles = [];
for (let i = 1150; i >= 0; i--) {
  candles.push([today - i * 86400, 0, 0, 0, 30000 + 60000 * Math.abs(Math.sin((i + 130) / 90)), 0]);
}
w.fetch = async url => ({
  ok: true, status: 200,
  json: async () => {
    /* vpi.json: Verbraucherpreisindex, hier gleichmäßig 0,2 % pro Monat */
    if (String(url).endsWith("vpi.json")) return { start: "2015-01", end: "2026-12", values: Array.from({ length: 144 }, (_, i) => +(90 * Math.pow(1.002, i)).toFixed(1)) };
    if (String(url).includes("candles")) {
      const u = new URL(url); // start/end filtern wie die echte API
      const s = Date.parse(u.searchParams.get("start")) / 1000;
      const e = Date.parse(u.searchParams.get("end")) / 1000;
      return candles.filter(c => c[0] >= s && c[0] <= e);
    }
    return { price: "58000", data: { amount: "58000" } };
  }
});

class ChartStub {
  constructor(canvas, config) {
    this.canvas = canvas; this.config = config; this.id = canvas && canvas.id;
    this.width = 350;
    ChartStub.instances.push(this);
  }
  destroy() {}
  update() {}
  draw() {}
  resize() {}
}
ChartStub.instances = [];
ChartStub.defaults = { font: {} };
ChartStub.getChart = () => null;
w.Chart = ChartStub;

/* Bewegungen: Käufe 2023–2025; „TV" kauft am Kurshoch und liegt danach unter „Investiert";
   „GL" hat einen Altbestand und kauft im 6-Monats-Fenster zweimal nach (geglättete Bezugslinie);
   „EIN" hat genau eine Bewegung am letzten Kurstag (Wertentwicklung mit nur einem Datenpunkt) */
const movs = [
  { id: "a", person: "AB", date: "2023-06-20", typ: "kauf", sats: 7000000, eur: 1750, mod: 1, del: 0 },
  { id: "b", person: "AB", date: "2024-03-01", typ: "kauf", sats: 14000000, eur: 5600, mod: 1, del: 0 },
  { id: "c", person: "AB", date: "2025-01-15", typ: "kauf", sats: 20300000, eur: 6300, mod: 1, del: 0 },
  { id: "v", person: "TV", date: "2026-02-01", typ: "kauf", sats: 1000000, eur: 2000, mod: 1, del: 0 },
  { id: "g1", person: "GL", date: "2025-06-01", typ: "kauf", sats: 1000000, eur: 500, mod: 1, del: 0 },
  { id: "g2", person: "GL", date: "2026-04-01", typ: "kauf", sats: 500000, eur: 300, mod: 1, del: 0 },
  { id: "g3", person: "GL", date: "2026-06-01", typ: "kauf", sats: 300000, eur: 200, mod: 1, del: 0 },
  { id: "e1", person: "EIN", date: "2026-07-18", typ: "kauf", sats: 100000, eur: 60, mod: 1, del: 0 }
];
w.localStorage.setItem("btc-dash-store-v3", JSON.stringify({ schema: 3, updatedAt: 1, movements: movs }));

/* Feste Uhr: mittags am letzten Tag der Testkurse, sonst gälten sie als veraltet. window.NOW verschiebt die Zeit (Tageswechsel) */
const CLOCK = "window.NOW=" + (today * 1000 + 432e5) + ";{const D=Date,o=D.now();Date=class extends D{constructor(...a){a.length?super(...a):super(Date.now())}static now(){return window.NOW+D.now()-o}}}";
const code = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const scripts = [CLOCK].concat(code);
w.eval(scripts.map(s => s.replace(/"use strict";/, "")).join("\n;\n"));

const sleep = ms => new Promise(r => setTimeout(r, ms));
const el = id => w.document.getElementById(id);
const click = node => node.dispatchEvent(new w.Event("click", { bubbles: true }));
let failed = 0;
const check = (name, cond, extra) => {
  console.log((cond ? "PASS " : "FAIL ") + name + (extra ? "  [" + extra + "]" : ""));
  if (!cond) failed = 1;
};

/* ── iPhone-Ansicht (unter 700 px) ── */
async function phoneTest() {
  const d = new JSDOM(html.replace(/<script src=[^>]+><\/script>/g, ""), { runScripts: "outside-only", url: "https://phone.test/" }), q = d.window;
  q.matchMedia = m => ({ matches: /max-width: 699/.test(m) || /reduced-motion/.test(m), addEventListener() {} });
  q.requestAnimationFrame = cb => setTimeout(() => cb(q.performance.now()), 0);
  q.cancelAnimationFrame = id => clearTimeout(id);
  q.HTMLCanvasElement.prototype.getContext = () => null;
  q.scrollTo = () => {};
  q.fetch = w.fetch; q.Chart = ChartStub;
  q.localStorage.setItem("btc-dash-store-v3", JSON.stringify({ schema: 3, updatedAt: 1, movements: movs }));
  q.eval(scripts.map(s => s.replace(/"use strict";/, "")).join("\n;\n"));
  await sleep(600);
  const e = id => q.document.getElementById(id), tap = n => n.dispatchEvent(new q.Event("click", { bubbles: true })), txt = id => e(id).textContent;
  const store = () => JSON.parse(q.localStorage.getItem("btc-dash-store-v3")).movements;
  check("iPhone: Ansicht sichtbar, immer dunkel", !e("phone").hidden && q.document.documentElement.dataset.theme === "dark");
  check("iPhone: Bestand und Wert", txt("h1n") === "41.300.000 Sats" && txt("h1s") === "23.954,00 €", txt("h1n") + " / " + txt("h1s"));
  check("iPhone: Live-Kurs", txt("c-p") === "58.000,00 €", txt("c-p"));
  check("iPhone: Investiert", /13\.650,00 €/.test(txt("tiles")));
  {
    const t = [...e("tiles").querySelectorAll(".tile")].map(x => [x.querySelector("small").textContent, x.querySelector("b").textContent]);
    const val = s => parseFloat(s.replace(/[^\d,−+-]/g, "").replace("−", "-").replace(",", "."));
    const nom = t.find(x => x[0] === "Gewinn/Verlust"), real = t.find(x => x[0] === "G/V inflationsbereinigt");
    check("iPhone: G/V inflationsbereinigt statt Allzeithoch", !!real && !t.some(x => /Allzeithoch/.test(x[0])) && /^[+−]/.test(real[1]), String(t));
    check("iPhone: vpi.json geladen und gemerkt", (JSON.parse(q.localStorage.getItem("btc-dash-vpi-v1") || "{}").values || []).length === 144);
    check("iPhone: inflationsbereinigt kleiner als nominal", real && val(real[1]) < val(nom[1]), real && real[1] + " / " + nom[1]);
    tap(q.document.querySelector('[data-open="wert"]'));
    check("iPhone: Allzeithoch in der Wertentwicklung", /Allzeithoch · \d{2}\/\d{2}/.test(txt("d-kv")) && /€/.test(txt("d-kv")), txt("d-kv"));
  }
  for (const k of ["preis", "wert", "stack"]) {
    tap(q.document.querySelector('[data-open="' + k + '"]'));
    for (const r of [...e("seg").querySelectorAll("button")].map(b => b.dataset.r)) {
      tap(e("seg").querySelector('[data-r="' + r + '"]'));
      await sleep(5);
      if (/NaN|undefined/.test(e("big").innerHTML)) check("iPhone: Diagramm " + k + " " + r, false);
    }
  }
  check("iPhone: alle Diagramme und Zeiträume ohne Rechenfehler", !failed);
  tap(e("add"));
  e("i-e").value = "100";
  tap(e("save"));
  check("iPhone: Sats aus Kurs, zweistufig", /Aus Kurs berechnet/.test(txt("fo-m")) && store().length === movs.length, txt("fo-m"));
  tap(e("save"));
  check("iPhone: Kauf gespeichert", store().length === movs.length + 1 && store().slice(-1)[0].eur === 100 && store().slice(-1)[0].person === "AB");
  tap(e("o-act"));
  check("iPhone: Liste mit neuester Bewegung oben", e("list").querySelectorAll(".mv").length === 4 && /100,00 €/.test(e("list").querySelector(".mv").textContent));
  const phoneCfg = () => JSON.parse(q.localStorage.getItem("btc-dash-phone-v1") || "{}");
  tap(e("me-fav"));
  check("iPhone: Stern legt Favorit fest", phoneCfg().fav === "AB" && e("me-fav").getAttribute("aria-pressed") === "true");
  e("me-n").value = "Test"; e("me-n").onblur();
  check("iPhone: Favorit folgt dem neuen Namen", phoneCfg().fav === "Test");
  check("iPhone: Umbenennen gilt für alle Bewegungen", store().filter(m => m.person === "Test").length === 4 && !store().some(m => m.person === "AB"));
  e("me-n").value = "tv"; e("me-n").onblur();
  check("iPhone: vorhandener Name wird abgelehnt", store().filter(m => m.person === "Test").length === 4 && e("me-n").value === "Test");
  tap(e("me-fav"));
  check("iPhone: erneutes Antippen hebt Favorit auf", !("fav" in phoneCfg()) && e("me-fav").getAttribute("aria-pressed") === "false");
  e("t-hide").onchange();
  check("iPhone: Beträge verdeckt", e("h1n").querySelectorAll(".cy i").length === 6 && !/Sats|41/.test(e("h1n").innerHTML.replace(/<i.*?<\/i>/g, "")) && !/€/.test(txt("tiles")) && !e("pil").hidden);
  {
    const vor = txt("h1n") + txt("tiles");
    q.Phone.tick();
    check("iPhone: Geheimzeichen bleiben beim Live-Takt gleich", txt("h1n") + txt("tiles") === vor, vor);
    e("t-hide").onchange();
    check("iPhone: wieder sichtbar, ohne Reste", /Sats$/.test(txt("h1n")) && !q.document.querySelector("#home .cy") && e("pil").hidden);
    e("t-hide").onchange();
  }
  /* Ab 1 ₿ steht der Bestand in Bitcoin mit acht Nachkommastellen, darunter in Sats */
  e("t-hide").onchange();
  const buy = n => { tap(e("add")); e("i-e").value = "1"; e("i-s").value = String(n); e("i-d").value = "2026-07-18"; tap(e("save")); };
  const sum = () => store().filter(m => m.person === "Test" && !m.del).reduce((x, m) => x + m.sats, 0);
  buy(99999999 - sum());
  check("iPhone: unter 1 ₿ normale Wholecoiner-Zeile", e("w-o").hidden && !e("w-l").hidden && /^Noch 1 Sats/.test(txt("w-b")), txt("w-b"));
  check("iPhone: unter 1 ₿ in Sats", txt("h1n") === "99.999.999 Sats" && txt("c-s") === "99.999.999 Sats", txt("h1n"));
  buy(1);
  check("iPhone: ab 1 ₿ in Bitcoin", txt("h1n") === "1,00000000 ₿" && txt("c-s") === "1,00000000 ₿", txt("h1n"));
  buy(234567);
  check("iPhone: ab 1 ₿ nur Schriftzug über dem vollen Balken", !e("w-o").hidden && e("w-l").hidden && [...e("w-o").querySelectorAll("b")].map(x => x.textContent).join("") === "WHOLECOINER" && e("w-p").style.width === "100%");
  {
    e("detail").classList.remove("on"); /* von den Diagramm-Prüfungen oben noch offen */
    const o = e("w-o"), end = () => o.onanimationend({ animationName: "spread" });
    tap(o);
    check("iPhone: Antippen während der Animation startet nicht neu", !o.classList.contains("done") && !e("detail").classList.contains("on"));
    end();
    check("iPhone: Schriftzug steht nach der Animation still", o.classList.contains("done"));
    tap(o.querySelector("b"));
    check("iPhone: Antippen des Schriftzugs startet neu, ohne den Stack zu öffnen", !o.classList.contains("done") && !e("detail").classList.contains("on"));
    end();
  }
  e("t-hide").onchange();
  check("iPhone: verdeckt verrät der Schriftzug nichts", e("w-o").hidden && !e("w-l").hidden && txt("w-b") === "");
  e("t-hide").onchange();
  tap(q.document.querySelector('[data-open="stack"]'));
  check("iPhone: alle Nachkommastellen", txt("h1n") === "1,00234567 ₿" && txt("c-s") === "1,00234567 ₿", txt("h1n"));
  buy(1000000); /* das Diagramm endet am letzten Kurstag und zählt den Kauf von heute noch nicht mit */
  check("iPhone: Stack-Diagramm ab 1 ₿ in Bitcoin", /^1,\d{8} ₿$/.test(txt("d-n")), txt("d-n"));
}

/* ── Token abgelaufen: Meldung, Vermerk, Erinnerung trotz Sync, Erholung nach dem Erneuern ── */
async function tokenTest() {
  const d = new JSDOM(html.replace(/<script src=[^>]+><\/script>/g, ""), { runScripts: "outside-only", url: "https://token.test/" }), q = d.window;
  q.matchMedia = m => ({ matches: /max-width: 699/.test(m) || /reduced-motion/.test(m), addEventListener() {} });
  q.requestAnimationFrame = cb => setTimeout(() => cb(q.performance.now()), 0);
  q.cancelAnimationFrame = id => clearTimeout(id);
  q.HTMLCanvasElement.prototype.getContext = () => null;
  q.scrollTo = () => {}; q.Chart = ChartStub;
  const real = q.setTimeout; q.setTimeout = (f, ms) => real(f, ms === 8000 ? 900 : ms);
  Object.defineProperty(q, "crypto", { value: require("crypto").webcrypto }); q.TextEncoder = TextEncoder; q.TextDecoder = TextDecoder;
  let good = false, pushed = 0;
  q.fetch = async (u, o) => !/api\.github\.com/.test(u) ? w.fetch(u) : good ? { ok: true, status: 200, json: async () => { if (o && o.method === "PATCH") pushed++; return { files: {} }; } } : { ok: false, status: 401, json: async () => ({}) };
  q.localStorage.setItem("btc-dash-store-v3", JSON.stringify({ schema: 3, updatedAt: 1, movements: movs }));
  q.localStorage.setItem("btc-dash-sync-v1", JSON.stringify({ token: "alt", gistId: "g", pass: "geheim1", lastSync: 0 }));
  q.eval(scripts.map(s => s.replace(/"use strict";/, "")).join("\n;\n"));
  const e = id => q.document.getElementById(id), tap = n => n.dispatchEvent(new q.Event("click", { bubbles: true })), cfg = () => JSON.parse(q.localStorage.getItem("btc-dash-sync-v1"));
  await sleep(600);
  check("Token: Meldung beim Öffnen", e("alert").classList.contains("open") && e("alert-title").textContent === "Token abgelaufen");
  check("Token: vermerkt, Zugang bleibt erhalten", cfg().bad === 1 && cfg().token === "alt" && cfg().pass === "geheim1");
  check("Token: Hinweis im Profil", !e("me-w").hidden && e("me-sync").textContent === "Token abgelaufen");
  tap(e("alert-ok")); await sleep(10);
  check("Anleitung: Token-Abschnitt ist aufgeklappt, übrige zu", e("h-tok").open && q.document.querySelectorAll("#help details[open]").length === 1);
  check("Token: „Erneuern“ öffnet die Anleitung", e("help").classList.contains("on") && !!e("h-tok"));
  await sleep(700);
  check("Backup-Erinnerung trotz eingerichtetem Sync", /Sync läuft seit Längerem nicht/.test(e("toast").textContent), e("toast").textContent);
  tap(q.document.querySelector("#help [data-close]")); tap(q.document.querySelector('[data-act="sync"]')); await sleep(50);
  check("Token: Meldung nur einmal am Tag", !e("alert").classList.contains("open"));
  good = true;
  tap(q.document.querySelector('#help [data-act="key"]'));
  check("Token: Zugangsdaten vorausgefüllt", e("s-gist").value === "g" && e("s-pass").value === "geheim1");
  e("s-token").value = "neu"; tap(e("s-connect")); await sleep(1500);
  check("Token erneuert: Hinweis weg, Stand hochgeladen", e("me-w").hidden && !("bad" in cfg()) && cfg().token === "neu" && pushed === 1, e("s-msg").textContent);
}

/* ── Wertentwicklung: von Hand nachgerechnete Beispiele (erfundene Zahlen). Tage zählen rückwärts, 0 = heute ── */
async function mathTest() {
  const D = 864e5, T0 = today * 1000, day = n => new Date(T0 - n * D).toISOString().slice(0, 10), M = 1e6; /* M Sats = 0,01 BTC */
  let n = 0;
  const mv = (ago, typ, sats, eur = 0) => ({ id: "h" + n++, person: "AB", date: day(ago), typ, sats, eur, mod: 1, del: 0 });
  const step = (...l) => ago => { let r = l[0][1]; for (const [x, y] of l) if (ago <= x) r = y; return r; };
  const open = async (ms, price, shift = 0, idx = null) => {
    const d = new JSDOM(html.replace(/<script src=[^>]+><\/script>/g, ""), { runScripts: "outside-only", url: "https://math.test/" }), q = d.window;
    q.matchMedia = m => ({ matches: /max-width: 699/.test(m) || /reduced-motion/.test(m), addEventListener() {} });
    q.requestAnimationFrame = cb => setTimeout(() => cb(q.performance.now()), 0);
    q.cancelAnimationFrame = id => clearTimeout(id);
    q.HTMLCanvasElement.prototype.getContext = () => null;
    q.scrollTo = () => {}; q.Chart = ChartStub;
    const ago = t => Math.floor((T0 - Math.floor(t / D) * D) / D);
    q.fetch = async url => ({ ok: true, status: 200, json: async () => {
      const u = new URL(url, "https://math.test/");
      if (/vpi/.test(u.pathname)) return idx;
      if (!/candles/.test(u.pathname)) return { price: String(price(ago(q.NOW))) };
      const g = +u.searchParams.get("granularity") * 1000, a = Date.parse(u.searchParams.get("start")), e = Math.min(q.NOW, Date.parse(u.searchParams.get("end"))), o = [];
      for (let t = Math.max(Math.ceil(a / g) * g, T0 - 1200 * D); t <= e; t += g) o.push([t / 1000, 0, 0, 0, price(ago(t))]);
      return o;
    } });
    q.localStorage.setItem("btc-dash-store-v3", JSON.stringify({ schema: 3, updatedAt: 1, movements: ms }));
    q.eval(scripts.map(s => s.replace(/"use strict";/, "")).join("\n;\n").replace(/window\.NOW=(\d+)/, (_, x) => "window.NOW=" + (+x + shift)) +
      "\n;window.__t = { upsertMov, refreshAfterDataChange, refreshSpot };");
    await sleep(300);
    const e = id => q.document.getElementById(id), tap = x => x.dispatchEvent(new q.Event("click", { bubbles: true }));
    tap(q.document.querySelector('[data-open="wert"]'));
    const val = async r => { tap(e("seg").querySelector('[data-r="' + r + '"]')); await sleep(20); tap(e("seg").querySelector('[data-r="' + r + '"]')); return e("d-p").textContent + " " + e("d-n").textContent; };
    return { q, e, val };
  };
  const is = async (name, x, r, want) => { const got = await x.val(r); check("Rechnung " + name + " (" + r + ")", got === want, got); };
  let x = await open([mv(400, "kauf", 2 * M, 1000)], step([1200, 50000], [200, 60000], [90, 70000], [20, 75000], [4, 80000], [0, 82000]));
  for (const [r, want] of [["1t", "+2,50 % +40,00 €"], ["1w", "+9,33 % +140,00 €"], ["1m", "+17,14 % +240,00 €"], ["6m", "+36,67 % +440,00 €"], ["1j", "+64,00 % +640,00 €"], ["max", "+64,00 % +640,00 €"]]) await is("ein Kauf", x, r, want);
  x = await open([mv(100, "kauf", 3 * M, 3000), mv(3, "transfer", -M)], step([1200, 100000]));
  for (const r of ["1w", "1m", "max"]) await is("Transfer Ausgang ist kein Verlust", x, r, "+0,00 % +0,00 €");
  check("Rechnung Kopfzeile wie Diagramm", x.e("h2s").textContent === "+0,00 % +0,00 €", x.e("h2s").textContent);
  x = await open([mv(100, "kauf", 3 * M, 3000), mv(10, "transfer", M)], step([1200, 100000]));
  await is("Transfer Eingang ist kein Gewinn", x, "1m", "+0,00 % +0,00 €");
  x = await open([mv(100, "kauf", 3 * M, 3000), mv(10, "geschenk", M)], step([1200, 100000], [5, 110000]));
  for (const r of ["1m", "max"]) await is("Geschenk zählt erst ab dem Tageskurs", x, r, "+10,00 % +400,00 €");
  x = await open([mv(100, "kauf", 3 * M, 3000), mv(10, "gebuehr", -M / 100)], step([1200, 100000]));
  await is("Gebühr ist ein Verlust", x, "max", "−0,33 % −10,00 €");
  x = await open([mv(100, "kauf", 2 * M, 1000), mv(50, "verkauf", -.6 * M, -900)], step([1200, 50000], [60, 150000]));
  await is("Verkauf: Prozent auf den höchsten Einsatz", x, "max", "+200,00 % +2.000,00 €");
  x = await open([mv(100, "kauf", 2 * M, 1000), mv(50, "verkauf", -M, -1500)], step([1200, 50000], [60, 150000]));
  await is("Verkauf: Investiert negativ", x, "max", "+200,00 % +2.000,00 €");
  x = await open([mv(100, "kauf", M, 1000), mv(20, "kauf", M, 1000), mv(10, "verkauf", -M, -1100)], step([1200, 100000], [12, 110000]));
  await is("Kauf und Verkauf im Zeitraum", x, "1m", "+10,00 % +200,00 €");
  x = await open([mv(30, "kauf", 2 * M, 1000)], step([1200, 50000], [30, 52000], [29, 60000]));
  await is("Kauf am Starttag gehört zum Startwert", x, "1m", "+15,38 % +160,00 €");
  /* App seit gestern offen, heute gekauft */
  x = await open([mv(100, "kauf", M, 1000)], step([1200, 100000], [0, 115000]), -16 * 36e5);
  x.q.NOW += 16 * 36e5;
  await x.q.__t.refreshSpot(); await sleep(200);
  x.q.__t.upsertMov(mv(0, "kauf", M, 1100)); x.q.__t.refreshAfterDataChange();
  for (const r of ["1t", "1w", "1m", "max"]) await is("Tageswechsel ohne Neustart", x, r, "+9,52 % +200,00 €");
  /* Inflationsbereinigt, von Hand: Index bis 05/2026 = 100, ab 06/2026 = 110. Kauf 1.000 € vor 100 Tagen (Index 100), heute 1.500 € wert:
     1.500 − 1.000 × 1,10 = 400 € auf 1.100 € = 36,36 %. Zeitraum 6M beginnt vor dem Kauf, rechnet also gleich */
  const idx = { start: "2015-01", values: Array.from({ length: 144 }, (_, i) => (i < 137 ? 100 : 110)) };
  x = await open([mv(100, "kauf", M, 1000)], step([1200, 100000], [50, 150000]), 0, idx);
  await is("ohne Inflation", x, "max", "+50,00 % +500,00 €");
  const sw = on => { const i = x.e("op-l").querySelector('[data-sw="infl"]'); i.checked = on; i.dispatchEvent(new x.q.Event("change", { bubbles: true })); };
  sw(true);
  for (const r of ["6m", "max"]) await is("inflationsbereinigt", x, r, "+36,36 % inflationsbereinigt +400,00 €");
  check("Inflation: gleicher Wert wie die Kachel und die Karte", /G\/V inflationsbereinigt\+400,00 €/.test(x.e("tiles").textContent) && x.e("c-w").textContent === "+400,00 €", x.e("tiles").textContent);
  check("Inflation: Gesamtwert und Investiert in heutiger Kaufkraft", /Gesamtwert1\.500,00 €Investiert in heutiger Kaufkraft1\.100,00 €/.test(x.e("d-kv").textContent), x.e("d-kv").textContent);
  check("Inflation: Kopf der Portfolio-Seite bleibt nominal", x.e("h2s").textContent === "+50,00 % +500,00 €", x.e("h2s").textContent);
  /* 1M: Startwert 1.500 € am 18.06. (Index 110), seither keine Teuerung und kein Kursgewinn */
  await is("inflationsbereinigt", x, "1m", "+0,00 % inflationsbereinigt +0,00 €");
  check("Inflation: Schalter gespeichert", JSON.parse(x.q.localStorage.getItem("btc-dash-phone-v1")).infl === true);
  sw(false);
  await is("Inflation wieder aus", x, "max", "+50,00 % +500,00 €");
  check("Farbe: Gewinn grün, innen und außen", /\bup\b/.test(x.e("d-n").className) && x.e("c-w").className === "up" && !!x.e("c-ws").querySelector(".up"));
  /* Allzeithoch, von Hand: 0,01 BTC. Im Mai 1.500 € (Index 100), im Juni 1.600 € (Index 110 = heute).
     Nominal ist der Juni das Hoch; in heutiger Kaufkraft zählt der Mai 1.500 × 1,10 = 1.650 € und liegt vorn */
  x = await open([mv(100, "kauf", M, 1000)], step([1200, 100000], [60, 150000], [45, 160000], [30, 120000]), 0, idx);
  check("Allzeithoch nominal", /Allzeithoch · 06\/261\.600,00 €/.test(x.e("d-kv").textContent), x.e("d-kv").textContent);
  sw(true);
  check("Allzeithoch inflationsbereinigt, anderer Monat", /Allzeithoch · 05\/261\.650,00 €/.test(x.e("d-kv").textContent), x.e("d-kv").textContent);
  sw(false);
  check("Allzeithoch nach dem Ausschalten wieder nominal", /Allzeithoch · 06\/261\.600,00 €/.test(x.e("d-kv").textContent));
  check("Schalter in Bitcoin-Orange", /--btc:#f7931a;--sw:var\(--btc\)/.test(html));
  x = await open([mv(100, "kauf", M, 1000)], step([1200, 100000], [50, 80000]));
  await is("Verlust", x, "max", "−20,00 % −200,00 €");
  check("Farbe: Verlust rot, innen und außen", /\bdown\b/.test(x.e("d-n").className) && x.e("c-w").className === "down" && !!x.e("c-ws").querySelector(".down"));
  check("Wertentwicklung: Rot/Grün ohne Nulllinie in allen Zeiträumen", await (async () => {
    for (const r of ["1t", "1w", "1m", "6m", "1j", "max"]) { await x.val(r); if (x.e("big").querySelector(".ref") || !x.e("big").querySelector("#gbigs")) return false; }
    return !x.e("m-wert").querySelector(".ref") && !!x.e("m-wert").querySelector("#gm-werts");
  })());
  /* 6M: vor 183 Tagen 100.000, zwischendurch 120.000, heute 80.000: erst grün, dann rot */
  x = await open([mv(300, "kauf", M, 1000)], step([1200, 100000], [150, 120000], [60, 80000]));
  await is("Plus und Minus im Zeitraum", x, "6m", "−20,00 % −200,00 €");
  { const c = x.e("big").querySelector("#gbigs").outerHTML; check("Farbe wechselt auch in kurzen Zeiträumen", /#1fbf4b/.test(c) && /#ff4a2e/.test(c)); }
  /* Fläche: je Ausschlag ein eigener Verlauf, der genau an der Null (y2 = 0, verschoben auf die Höhe der Null) bei Deckkraft 0 endet */
  { const g = [...x.e("big").querySelectorAll('[id^="gbigl"]')], y = g.map(k => +k.getAttribute("y1")), t = g.map(k => k.getAttribute("gradientTransform"));
    check("Fläche läuft an der Null ohne Kante aus", g.length === 2 && y[0] < 0 && y[1] > 0 && t[0] === t[1] && g.every(k => k.getAttribute("y2") === "0" && k.lastElementChild.getAttribute("stop-opacity") === "0"), t.join(" ")); }
  /* Ausdünnen: einzelne Spitzentage bleiben, egal auf welchen Tag sie fallen. 1.000 Tage, 0,01 BTC für 1.000 € */
  for (const [h, l] of [[701, 402], [702, 401], [703, 400], [704, 399], [700, 403]]) {
    x = await open([mv(1000, "kauf", M, 1000)], a => (a === h ? 200000 : a === l ? 30000 : 100000));
    await x.val("max");
    const b = x.e("big"), seen = new Set();
    b.getBoundingClientRect = () => ({ left: 0, width: 400 });
    for (let i = 0; i <= 400; i++) { (i ? b.onpointermove : b.onpointerdown)({ clientX: i, pointerId: 1 }); seen.add(x.e("d-n").textContent); }
    check("Spitzen bleiben beim Ausdünnen (" + h + "/" + l + ")", seen.has("+1.000,00 €") && seen.has("−700,00 €"), [...seen].join(" "));
  }
  x = await open([mv(100, "kauf", M, 1000)], step([1200, 100000], [50, 80000]));
  x.e("t-hide").onchange();
  check("Verdeckt: keine Farbe und kein Betrag in der großen Zahl", x.e("d-n").className === "num" && !!x.e("d-n").querySelector(".cy") && x.e("d-p").textContent === "" && x.e("c-w").className === "");
  /* Investiert-Linie exakt: 1.000 € vor 100 Tagen, 9.000 € vor 10 Tagen, dazwischen immer im Plus: kein Rot */
  x = await open([mv(100, "kauf", M, 1000), mv(10, "kauf", Math.round(9000 / 1.1 * 1000), 9000)], step([1200, 100000], [99, 110000], [5, 112000]));
  await x.val("max");
  check("Farbe folgt dem echten Gewinn", !!x.e("big").querySelector("#gbigs") && !/<stop[^>]*offset[^>]*#ff4a2e/.test(x.e("big").querySelector("#gbigs").outerHTML));
}

/* ── Desktop-Ansicht pausiert ── */
async function offTest() {
  const d = new JSDOM(html.replace(/<script src=[^>]+><\/script>/g, ""), { runScripts: "outside-only", url: "https://off.test/" }), q = d.window;
  q.matchMedia = () => ({ matches: false, addEventListener() {} });
  q.HTMLCanvasElement.prototype.getContext = () => null;
  q.fetch = w.fetch; let charts = 0; q.Chart = class { constructor() { charts++; } }; q.Chart.getChart = () => null; q.Chart.defaults = { font: {} };
  const raw = JSON.stringify({ schema: 3, updatedAt: 1, movements: movs });
  q.localStorage.setItem("btc-dash-store-v3", raw);
  q.eval(scripts.map(s => s.replace(/"use strict";/, "")).join("\n;\n"));
  await sleep(500);
  check("Desktop pausiert: Hinweis vorhanden, nichts gezeichnet", !!q.document.getElementById("off") && charts === 0 && q.document.getElementById("phone").hidden);
  check("Desktop pausiert: Daten unberührt", q.localStorage.getItem("btc-dash-store-v3") === raw);
}

/* ── Erster Start ohne Daten: Installation im Browser, Name in der installierten App ── */
async function startTest() {
  for (const app of [false, true]) {
    const d = new JSDOM(html.replace(/<script src=[^>]+><\/script>/g, ""), { runScripts: "outside-only", url: "https://start.test/app/" }), q = d.window;
    q.matchMedia = m => ({ matches: /max-width: 699/.test(m) || /reduced-motion/.test(m) || (app && /standalone/.test(m)), addEventListener() {} });
    q.requestAnimationFrame = cb => setTimeout(() => cb(q.performance.now()), 0);
    q.cancelAnimationFrame = id => clearTimeout(id);
    q.HTMLCanvasElement.prototype.getContext = () => null;
    q.scrollTo = () => {}; q.fetch = w.fetch; q.Chart = ChartStub;
    let shared = null;
    q.navigator.share = async x => { shared = x; }; q.navigator.canShare = () => true;
    q.eval(scripts.map(s => s.replace(/"use strict";/, "")).join("\n;\n"));
    const e = id => q.document.getElementById(id), act = a => q.document.querySelector('[data-act="' + a + '"]').dispatchEvent(new q.Event("click", { bubbles: true }));
    check("Start: Seite sofort offen (" + (app ? "App" : "Browser") + ")", e("start").classList.contains("on") && !e("phone").hidden);
    if (!app) { check("Start im Browser: Installationsschritte, kein Name", /Home-Bildschirm/.test(e("start").textContent) && !e("st-n")); act("skip"); }
    e("st-n").value = "Neu"; act("go");
    await sleep(600);
    check("Start: Name übernommen, Seite zu", !e("start").classList.contains("on") && e("me-n").value === "Neu", e("me-n").value);
    check("Start: leere Ansicht ohne Rechenfehler", !/NaN|undefined|Infinity/.test(e("home").innerHTML));
    check("Ohne Sync: Sync-Zeilen verborgen", q.document.querySelector('#me-l [data-act="copy"]').hidden && !q.document.querySelector('#me-l [data-act="paste"]').hidden);
    e("me-n").value = "Neu2"; e("me-n").onblur();
    check("Name vor der ersten Bewegung änderbar", e("me-n").value === "Neu2");
    e("add").onclick(); e("i-e").value = "50"; e("i-s").value = "1000"; e("save").onclick();
    const st = JSON.parse(q.localStorage.getItem("btc-dash-store-v3")).movements;
    check("Erste Bewegung unter dem eingegebenen Namen", st.length === 1 && st[0].person === "Neu2", st[0] && st[0].person);
    act("share"); await sleep(5);
    check("Weitergeben: nur die Adresse", shared && shared.url === "https://start.test/app/" && !shared.files);
    act("backup"); await sleep(5);
    check("Backup über das Teilen-Menü, Zeitpunkt gemerkt", shared.files && shared.files.length === 1 && +q.localStorage.getItem("btc-dash-lastbackup") > 0 && /alles gesichert/.test(e("me-b").textContent), e("me-b").textContent);
    q.navigator.share = async () => { const x = new Error("x"); x.name = "AbortError"; throw x; };
    q.localStorage.removeItem("btc-dash-lastbackup"); act("backup"); await sleep(5);
    check("Abgebrochenes Backup zählt nicht", !q.localStorage.getItem("btc-dash-lastbackup"));
  }
}

/* ── Sicherheit: Skript-Prüfsummen, manipulierte Daten, Verschlüsselung, Einträge während des Hochladens, Tageskurs ── */
async function secTest() {
  const nodeCrypto = require("crypto");
  const csp = (html.match(/Content-Security-Policy" content="([^"]+)"/) || [])[1] || "", rule = (csp.match(/script-src ([^;]*);/) || [])[1] || "";
  check("CSP: keine beliebigen Inline-Skripte erlaubt", !!rule && !/unsafe/.test(rule), rule.slice(0, 40));
  check("CSP: Prüfsummen passen zu allen Skripten (sonst: node scripts/csp.mjs)", code.length === 2 &&
    code.every(x => rule.includes("'sha256-" + nodeCrypto.createHash("sha256").update(x).digest("base64") + "'")));
  check("Keine Skripte in HTML-Attributen", !/<[^>]+\son(click|error|load|change|input)="/.test(html));

  const start = (movs, gh) => {
    const d = new JSDOM(html.replace(/<script src=[^>]+><\/script>/g, ""), { runScripts: "outside-only", url: "https://sec" + Math.random().toString(36).slice(2) + ".test/" }), q = d.window;
    q.matchMedia = m => ({ matches: /max-width: 699/.test(m) || /reduced-motion/.test(m), addEventListener() {} });
    q.requestAnimationFrame = cb => setTimeout(() => cb(q.performance.now()), 0);
    q.cancelAnimationFrame = id => clearTimeout(id);
    q.HTMLCanvasElement.prototype.getContext = () => null;
    q.scrollTo = () => {}; q.Chart = ChartStub;
    Object.defineProperty(q, "crypto", { value: nodeCrypto.webcrypto }); q.TextEncoder = TextEncoder; q.TextDecoder = TextDecoder;
    q.fetch = async (u, o) => (/api\.github\.com/.test(u) ? gh(u, o) : w.fetch(u));
    q.localStorage.setItem("btc-dash-store-v3", JSON.stringify({ schema: 3, updatedAt: 1, movements: movs }));
    if (gh) q.localStorage.setItem("btc-dash-sync-v1", JSON.stringify({ token: "x", gistId: "g", pass: "geheim1" }));
    q.eval(scripts.map(s => s.replace(/"use strict";/, "")).join("\n;\n") + "\n;window.__t = { cleanMov, closeAtDate, personOptions, decryptJson, upsertMov, deleteMov, doSync };");
    return q;
  };
  const mv = (id, x) => ({ id, person: "AB", date: "2025-06-01", typ: "kauf", sats: 1000000, eur: 600, who: "", label: "", mod: 1, del: 0, ...x });
  const böse = '<img src=x onerror="alert(1)">';

  /* Manipulierte und kaputte Einträge: beim Import und schon beim Laden vom Gerät */
  let q = start([mv("a"), mv("k", { sats: böse })]);
  await sleep(500);
  const e = id => q.document.getElementById(id), store = () => JSON.parse(q.localStorage.getItem("btc-dash-store-v3")).movements;
  check("Gerätespeicher: kaputter Eintrag zählt nicht, Original bleibt als Kopie", e("h1n").textContent === "1.000.000 Sats" &&
    JSON.parse(q.localStorage.getItem("btc-dash-store-v3-alt")).movements.length === 2, e("h1n").textContent);
  const imp = [mv("b", { sats: böse }), mv("c", { eur: "x" }), mv("d", { date: "morgen" }), mv("f", { person: "" }), null, 5,
    mv("g", { typ: "unbekannt", sats: "2000000", mod: 2 }), mv('h"x', { person: 'Z"' + böse, label: böse, mod: 2, extra: 1 })];
  Object.defineProperty(e("import-input"), "files", { value: [{ text: async () => JSON.stringify({ movements: imp }) }] });
  e("import-input").dispatchEvent(new q.Event("change"));
  await sleep(100);
  check("Import: nur gültige Einträge, Rest gemeldet", store().length === 3 && /2 Bewegungen importiert, 6 fehlerhafte übersprungen/.test(e("toast").textContent), e("toast").textContent);
  check("Import: unbekannter Typ und Zahl als Text werden bereinigt", (g => g && g.typ === "kauf" && g.sats === 2000000)(store().find(m => m.id === "g")));
  check("Import: unbekannte Felder entfallen", !("extra" in store().find(m => m.id === 'h"x')));
  e("o-act").dispatchEvent(new q.Event("click", { bubbles: true }));
  q.document.querySelectorAll("[data-open]").forEach(b => b.dispatchEvent(new q.Event("click", { bubbles: true })));
  e("add").onclick();
  check("Kein eingeschleustes Element in der Seite", !q.document.querySelector("img[onerror], [onclick]") && !q.document.querySelector('img[src="x"]'));
  check("Name mit Anführungszeichen bleibt vollständig wählbar", [...e("i-p").options].some(o => o.value === 'Z"' + böse));

  /* Tageskurs: Schluss des gewählten Tags, nicht des nächsten */
  const day = "2026-07-01", soll = candles.find(c => c[0] * 1000 === Date.parse(day + "T00:00:00Z"))[4];
  check("Tageskurs: Schlusskurs des gewählten Tags", q.__t.closeAtDate(day) === soll, q.__t.closeAtDate(day) + " / " + soll);

  /* Sync: alter Stand (Format 1) wird gelesen und stärker verschlüsselt; ein Eintrag während des Hochladens geht mit */
  const FILE = "bitcoin-dashboard.json.enc", wc = nodeCrypto.webcrypto, b = x => Buffer.from(x).toString("base64");
  const alt = async obj => {
    const salt = wc.getRandomValues(new Uint8Array(16)), iv = wc.getRandomValues(new Uint8Array(12));
    const base = await wc.subtle.importKey("raw", new TextEncoder().encode("geheim1"), "PBKDF2", false, ["deriveKey"]);
    const key = await wc.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 250000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
    return JSON.stringify({ v: 1, alg: "AES-GCM/PBKDF2-250k", salt: b(salt), iv: b(iv), data: b(await wc.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(obj)))) });
  };
  let gist = await alt({ schema: 3, updatedAt: 1, movements: [mv("a"), mv("fern", { mod: 3 })] }), n = 0, langsam = 3500;
  const gh = async (u, o) => {
    if (o && o.method === "PATCH") { n++; const c = JSON.parse(o.body).files[FILE].content; await sleep(langsam); gist = c; return { ok: true, status: 200, json: async () => ({}) }; }
    return { ok: true, status: 200, json: async () => ({ files: { [FILE]: { content: gist } } }) };
  };
  q = start([mv("a")], gh);
  for (let i = 0; i < 200 && !n; i++) await sleep(20);
  await sleep(100);
  q.__t.upsertMov(mv("neu", { mod: 5 }));
  await sleep(1500);
  langsam = 0;
  await sleep(6000);
  const oben = await q.__t.decryptJson(gist, "geheim1");
  check("Sync: Stand vom anderen Gerät übernommen", JSON.parse(q.localStorage.getItem("btc-dash-store-v3")).movements.some(m => m.id === "fern"));
  check("Sync: Eintrag während des Hochladens landet im Gist", oben.movements.map(m => m.id).sort().join() === "a,fern,neu", oben.movements.map(m => m.id).join());
  check("Verschlüsselung: Format 2 mit 600.000 Durchläufen", JSON.parse(gist).v === 2 && JSON.parse(gist).iter === 600000);
  const vor = n;
  await q.__t.doSync(); await q.__t.doSync();
  check("Sync ohne Änderung lädt nichts hoch", n === vor && /Synchron/.test(q.document.getElementById("sync-text").textContent), "uploads=" + n);
  let falsch = "";
  try { await q.__t.decryptJson(gist, "falsch"); falsch = "gelesen"; } catch (_) {}
  check("Falsches Passwort öffnet nichts", !falsch);
  const kaputt = JSON.parse(gist), bytes = Buffer.from(kaputt.data, "base64"); bytes[5] ^= 1; kaputt.data = bytes.toString("base64");
  let verändert = "";
  try { await q.__t.decryptJson(JSON.stringify(kaputt), "geheim1"); verändert = "gelesen"; } catch (_) {}
  check("Veränderte Daten im Gist werden erkannt", !verändert);

  /* Gelöscht heißt gelöscht: nur die Kennung bleibt, auf dem Gerät und im Gist */
  q.__t.upsertMov(mv("weg", { label: "Notiz", who: "X", mod: 9 }));
  q.__t.deleteMov("weg");
  await q.__t.doSync();
  const rest = [JSON.parse(q.localStorage.getItem("btc-dash-store-v3")).movements, (await q.__t.decryptJson(gist, "geheim1")).movements].map(a => a.find(m => m.id === "weg"));
  check("Gelöschte Bewegung: Betrag, Notiz und Datum sind weg, die Löschung bleibt", rest.every(m => m && m.del > 0 && m.sats === 0 && m.eur === 0 && !m.label && !m.who && m.date === "2000-01-01"), JSON.stringify(rest[1]));

  /* Fremder Einrichtungs-Code: ohne Zustimmung wird nichts verbunden und nichts hochgeladen */
  {
    let hoch = 0;
    const r = start([mv("a")], null);
    r.fetch = async (u, o) => (/api\.github/.test(u) ? (o && o.method === "PATCH" && hoch++, { ok: true, status: 200, json: async () => ({ files: {} }) }) : w.fetch(u));
    Object.defineProperty(r.navigator, "clipboard", { value: { readText: async () => "BTCDASH1." + Buffer.from(JSON.stringify({ t: "fremd", g: "x", p: "y" })).toString("base64"), writeText: async () => {} } });
    await sleep(500);
    const el2 = id => r.document.getElementById(id), tippe = id => el2(id).dispatchEvent(new r.Event("click", { bubbles: true }));
    tippe("s-paste"); await sleep(100);
    check("Einrichtungs-Code: Rückfrage vor dem Verbinden", el2("alert").classList.contains("open") && /1 Bewegung/.test(el2("alert-text").textContent) && !hoch && !r.localStorage.getItem("btc-dash-sync-v1"));
    tippe("alert-cancel"); await sleep(400);
    check("Einrichtungs-Code: Abbruch verbindet nichts", !hoch && !r.localStorage.getItem("btc-dash-sync-v1") && /Abgebrochen/.test(el2("s-msg").textContent));
    tippe("s-paste"); await sleep(100); tippe("alert-ok"); await sleep(2500);
    check("Einrichtungs-Code: nach Zustimmung verbunden", hoch === 1 && JSON.parse(r.localStorage.getItem("btc-dash-sync-v1")).gistId === "x", el2("s-msg").textContent);
  }

  /* Neuer Gist nur mit langem Passwort; scheitert das Anlegen, bleibt die bisherige Verbindung */
  const f = id => q.document.getElementById(id), go = async () => { f("s-connect").dispatchEvent(new q.Event("click")); await sleep(300); };
  f("s-token").value = "x"; f("s-gist").value = ""; f("s-pass").value = "kurz123"; await go();
  check("Neuer Gist: kurzes Passwort abgelehnt", /mindestens 14 Zeichen/.test(f("s-msg").textContent));
  const alteFetch = q.fetch;
  q.fetch = async (u, o) => (/api\.github/.test(u) ? { ok: false, status: 500 } : alteFetch(u, o));
  f("s-pass").value = "vier lange zufallswoerter"; await go(); await sleep(700);
  check("Neuer Gist scheitert: alte Verbindung bleibt", JSON.parse(q.localStorage.getItem("btc-dash-sync-v1")).gistId === "g", f("s-msg").textContent);
}

(async () => {
  await sleep(600); /* Start-IIFE (loadHistory etc.) durchlaufen lassen */

  check("Content sichtbar", !el("content").hidden && el("skeleton").hidden);
  check("3 Charts gebaut", ChartStub.instances.length === 3, "n=" + ChartStub.instances.length);

  const by = id => ChartStub.instances.filter(c => c.id === id).pop();
  const wert = by("chartWert"), sats = by("chartSats"), preis = by("chartPreis");

  /* Kennzahlen */
  check("Portfoliowert = 0,413 BTC × 58.000 €", el("k-wert").textContent === "23.954,00 €", el("k-wert").textContent);
  check("Kompakter Leisten-Titel trägt den Wert", el("nav-value").textContent === "23.954,00 €", el("nav-value").textContent);
  check("Investiert-Summe", el("k-inv").textContent === "13.650,00 €", el("k-inv").textContent);
  check("G/V mit Vorzeichen und Farbe", /^\+/.test(el("k-pnl").textContent) && el("k-pnl").className === "pos", el("k-pnl").textContent);
  check("Allzeithoch gefüllt", /€/.test(el("k-ath").textContent) && el("k-ath-date").textContent.length > 0);
  check("Avatar mit Initialen", el("person-avatar").textContent === "AB");

  /* Y-Achse: Grenzen auf Schritt-Vielfache gerundet */
  for (const [name, ch, step] of [["Wert", wert, 10000], ["Sats", sats, 1e7], ["Preis", preis, 10000]]) {
    const y = ch.config.options.scales.y, s = y.ticks.stepSize, n = (y.max - y.min) / s;
    check(name + ": Y-Step = fester Schritt (Max)", s === step, "step=" + s);
    check(name + ": Y-Grenzen sind Vielfache", y.min % s === 0 && y.max % s === 0, y.min + ".." + y.max);
    check(name + ": 2–7 Ticks", n >= 2 && n <= 7, "ticks=" + n);
  }

  /* X-Achse: Anzahl sichtbarer Labels bei 350px Breite */
  const visibleTicks = ch => {
    const cb = ch.config.options.scales.x.ticks.callback;
    const out = [];
    for (let i = 0; i < ch.config.data.labels.length; i++) {
      const t = cb.call({ chart: { width: 350 } }, i, i);
      if (t) out.push(t);
    }
    return out;
  };
  for (const [name, ch] of [["Wert", wert], ["Sats", sats], ["Preis", preis]]) {
    const t = visibleTicks(ch);
    check(name + ": max. 4 X-Labels bei 350px", t.length >= 2 && t.length <= 4, t.join(" | "));
  }

  /* Linienfärbung nach Lage zur Basis (zentrale Logik): Abschnitte in Pixeln, Wechsel genau am Schnittpunkt */
  const runs = (vals, ref) => w.signRuns(vals.map((_, i) => i * 10), vals, ref, "POS", "NEG").map(r => [r.x0, r.x1, r.col]);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  check("Basis: grün über der Basis, auch bei fallender Kurve", same(runs([5, 3, 4, 1], [0, 0, 0, 0]), [[0, 30, "POS"]]));
  check("Basis: mehrfaches Kreuzen – Wechsel exakt bei t = d1/(d1−d2)",
    same(runs([2, -2, 6, -2], [0, 0, 0, 0]), [[0, 5, "POS"], [5, 12.5, "NEG"], [12.5, 27.5, "POS"], [27.5, 30, "NEG"]]),
    JSON.stringify(runs([2, -2, 6, -2], [0, 0, 0, 0])));
  check("Basis: Start unterhalb der Basis", same(runs([-3, -1, 1], [0, 0, 0]), [[0, 15, "NEG"], [15, 20, "POS"]]));
  const rv = runs([10, 10], [8, 14]); /* d1 = 2, d2 = −4 → t = 1/3 */
  check("Basis: veränderliche Basis (d je x-Position)", rv.length === 2 && rv[0][2] === "POS" && rv[1][2] === "NEG" &&
    Math.abs(rv[0][1] - 10 / 3) < 1e-9 && rv[0][1] === rv[1][0], JSON.stringify(rv));
  check("Basis: Punkt exakt auf der Basis – Segment nimmt die Seite des anderen Endpunkts",
    same(runs([-2, 0, 3], [0, 0, 0]), [[0, 10, "NEG"], [10, 20, "POS"]]) && same(runs([2, 0, -3], [0, 0, 0]), [[0, 10, "POS"], [10, 20, "NEG"]]));
  check("Basis: beide Endpunkte auf der Basis → grün", same(runs([0, 0, -1], [0, 0, 0]), [[0, 10, "POS"], [10, 20, "NEG"]]));
  /* Verdrahtung: das Segment bekommt einen waagrechten Verlauf mit harten Stopps an den Schnittpunkten */
  const fakeChart = (xs) => {
    const stops = [];
    return { stops, chartArea: { left: 0, right: 100, top: 0, bottom: 100 },
      getDatasetMeta: () => (fakeChart.meta = fakeChart.meta || { data: xs.map(x => ({ x })) }),
      ctx: { createLinearGradient: () => ({ addColorStop: (o, c) => stops.push([o, c]) }) } };
  };
  const preisSeg = preis.config.data.datasets[0].segment.borderColor, kDat = preis.config.data.datasets[0].data;
  fakeChart.meta = null;
  const fc = fakeChart(kDat.map((_, i) => i / (kDat.length - 1) * 100));
  const g1 = preisSeg({ chart: fc, datasetIndex: 0, p0DataIndex: 0, p1DataIndex: 1 });
  const g2 = preisSeg({ chart: fc, datasetIndex: 0, p0DataIndex: 5, p1DataIndex: 6 });
  const offs = fc.stops.map(s => s[0]);
  check("Kurs: Segmentfarbe ist ein gemeinsamer Verlauf (einmal berechnet) mit harten Stopps",
    g1 && g1 === g2 && offs.every((o, i) => i === 0 || o >= offs[i - 1]) && new Set(fc.stops.map(s => s[1])).size === 2 &&
    fc.stops.some((s, i) => i > 0 && s[0] === fc.stops[i - 1][0] && s[1] !== fc.stops[i - 1][1]), "stopps=" + fc.stops.length);
  check("Kurs: Datenpunkte bleiben unverändert (keine eingefügten Schnittpunkte)",
    kDat.length === preis.config.data.labels.length && kDat.every((x, i) => x === preis.config.data.datasets[0].data[i]));

  /* Schalter im Kurs-Diagramm: Käufe und Ø Kaufkurs ein-/ausblenden (Zeitraum Max) */
  const tog = el("buys-toggle");
  const kaufPunkte = ch => ch.config.data.datasets[2].data.filter(x => x != null).length;
  const avgPunkte = ch => ch.config.data.datasets[1].data.filter(x => x != null).length;
  check("Schalter: in der Kopfzeile des Kurs-Diagramms, als Switch mit Beschreibung",
    tog.parentElement === el("scrub-preis").parentElement && tog.getAttribute("role") === "switch" && !!tog.getAttribute("aria-label"));
  check("Schalter: standardmäßig aus – keine Kaufpunkte, kein Ø Kaufkurs, kein Einrasten", tog.getAttribute("aria-checked") === "false" &&
    kaufPunkte(preis) === 0 && avgPunkte(preis) === 0 && preis.$scrub.cfg.snap.length === 0);
  check("Schalter aus: Legende nennt Kurs und Startkurs statt der Käufe", el("legend-buys").hidden && el("legend-avg").hidden &&
    !el("legend-kurs").hidden && !el("legend-start").hidden);
  check("Schalter aus: Kopfzeile zweizeilig", el("scrub-preis").children.length === 2 && /Gesamt/.test(el("scrub-preis").textContent));
  click(tog);
  await sleep(50);
  const preisAn = by("chartPreis");
  check("Schalter an: Käufe und Ø Kaufkurs sichtbar, Scrub rastet ein", tog.getAttribute("aria-checked") === "true" &&
    kaufPunkte(preisAn) === 3 && avgPunkte(preisAn) > 0 && preisAn.$scrub.cfg.snap.length === 3 &&
    !el("legend-buys").hidden && !el("legend-avg").hidden && el("legend-start").hidden);
  const avgAn = preisAn.config.data.datasets[1].data.filter(x => x != null);
  check("Schalter an: Ø Kaufkurs durchgehend und geglättet (keine Striche, keine Stufen)", !preisAn.config.data.datasets[1].borderDash &&
    new Set(avgAn.map(x => Math.round(x))).size > 10, "werte=" + new Set(avgAn.map(x => Math.round(x))).size);
  check("Schalter an: Kurslinie und Zeitraum bleiben", preisAn.config.data.datasets[0].data.length === preis.config.data.datasets[0].data.length);
  check("Schalter an: Wahl gespeichert", w.localStorage.getItem("btc-dash-buys-v1") === "1");
  check("Schalter an: andere Diagramme unberührt", by("chartWert").config.data.datasets.length === 2 && by("chartSats").config.data.datasets.length === 1);
  click(tog);
  await sleep(50);
  check("Schalter wieder aus: Käufe und Ø Kaufkurs weg", tog.getAttribute("aria-checked") === "false" && kaufPunkte(by("chartPreis")) === 0 &&
    avgPunkte(by("chartPreis")) === 0 && el("legend-buys").hidden && w.localStorage.getItem("btc-dash-buys-v1") === "0");

  /* Kurs-Diagramm: Live-Kurs in der Kopfzeile, Änderung dezent daneben; Farbe und Fläche wie bei der Wertentwicklung */
  const headK = el("scrub-preis");
  check("Kurs: Kopfzeile nennt den Live-Kurs", headK.querySelector(".scrub-value").textContent === "58.000,00 €" &&
    /Live-Kurs/.test(headK.querySelector(".scrub-cap").textContent), headK.textContent);
  check("Kurs: Änderung im Zeitraum als Nebenangabe mit Vorzeichen", /^[+-][\d.,]+ %$/.test(headK.querySelector(".scrub-delta").textContent) &&
    !/pos|neg/.test(headK.querySelector(".scrub-value").className), headK.querySelector(".scrub-delta").textContent);
  const kD = preis.config.data.datasets[0].data, kB = preis.$scrub.cfg.between;
  check("Kurs: Fläche zwischen Kurs und Startkurs statt Füllung bis unten", (preis.config.plugins || []).some(p => p.id === "between") &&
    !preis.config.data.datasets[0].fill && kB.stepped === false && kB.ref.every(x => x === kD[0]) && preis.$scrub.cfg.base === kD[0]);
  check("Kurs: Linienfarbe folgt der Lage zum Startkurs (grün darüber, rot darunter)", kD.every((x, i) =>
    preis.$scrub.cfg.colorAt(i) === (x >= kD[0] ? "POS" : "NEG")) && new Set(kD.map((_, i) => preis.$scrub.cfg.colorAt(i))).size === 2);

  /* Ausdünnen auf dem iPhone: höchstens 210 Punkte (Kauf-Tage und der letzte Punkt kommen dazu); Desktop bleibt bei 700 */
  const segM = w.document.querySelector('.seg[data-chart="preis"]');
  w.innerWidth = 390;
  click(segM.querySelector('button[data-range="1y"]'));
  click(segM.querySelector('button[data-range="max"]'));
  await sleep(50);
  const nSchmal = by("chartPreis").config.data.labels.length;
  check("iPhone-Breite: Max-Ansicht mit höchstens ~210 Punkten", nSchmal > 150 && nSchmal <= 215, "punkte=" + nSchmal);
  w.innerWidth = 1024;
  click(segM.querySelector('button[data-range="1y"]'));
  click(segM.querySelector('button[data-range="max"]'));
  await sleep(50);
  check("Desktop-Breite: weiterhin bis zu 700 Punkte", by("chartPreis").config.data.labels.length > 500, "punkte=" + by("chartPreis").config.data.labels.length);

  /* Zeitraum-Auswahl (Segmented Control) */
  const seg = w.document.querySelector('.seg[data-chart="preis"]');
  check("Zeitraum: 5 Segmente, Max aktiv", seg.querySelectorAll("button").length === 5 && seg.querySelector(".sel").dataset.range === "max");
  click(seg.querySelector('button[data-range="1m"]'));
  await sleep(50);
  const preis1m = by("chartPreis");
  const lb = preis1m.config.data.labels;
  check("Preis 1M: ~30 Tage Daten", lb.length >= 28 && lb.length <= 33, "punkte=" + lb.length);
  const y1m = preis1m.config.options.scales.y, n1m = (y1m.max - y1m.min) / y1m.ticks.stepSize;
  check("Preis 1M: feinerer Y-Step greift", y1m.ticks.stepSize <= 10000 && n1m >= 2 && n1m <= 7,
    "step=" + y1m.ticks.stepSize + " min=" + y1m.min + " max=" + y1m.max);
  const t1m = visibleTicks(preis1m);
  check("Preis 1M: Tages-Labels (z. B. „19. Juni“)", /\d{1,2}\./.test(t1m[0] || ""), t1m.join(" | "));
  check("Preis 1M: Segment markiert", seg.querySelector(".sel").dataset.range === "1m");
  check("Preis 1M: Kopfzeile nennt Zeitraum", /30 Tage/.test(el("scrub-preis").textContent), el("scrub-preis").textContent);
  check("Andere Charts unverändert auf Max", by("chartWert").config.data.labels.length > 100);

  /* Wertentwicklung: Linie, Marker und Fläche folgen der Lage zur Bezugslinie (grün darüber, rot darunter) –
     bei Max ist das „Investiert", im Zoom der Startwert; die Kopfzeile nennt das Ergebnis des Zeitraums */
  const lageOk = ch => {
    const b = ch.$scrub.cfg.between, d = ch.config.data.datasets[0].data;
    return d.every((x, i) => {
      const j = i === 0 && !x && !b.ref[0] ? 1 : i; /* Nullpunkt vor dem ersten Kauf: Farbe des ersten echten Punkts */
      return ch.$scrub.cfg.colorAt(i) === (d[j] >= b.ref[j] ? "POS" : "NEG");
    });
  };
  const farben = ch => new Set(ch.config.data.labels.map((_, i) => ch.$scrub.cfg.colorAt(i)));
  check("Wert Max: Fläche zwischen den Linien statt Füllung bis unten",
    (wert.config.plugins || []).some(p => p.id === "between") && !wert.config.data.datasets[0].fill);
  const rMax = wert.$scrub.cfg.between.ref;
  check("Wert Max: Bezugslinie = Investiert, geglättet statt in Stufen, deckt alle Punkte ab", wert.$scrub.cfg.between.stepped === false &&
    wert.$scrub.cfg.between.full === true && rMax.length === wert.config.data.labels.length && rMax.slice(-1)[0] === 13650 &&
    rMax.some(x => x > 1750 && x < 7350 && x % 350 !== 0) && rMax.every((x, i) => i === 0 || x >= rMax[i - 1] - 1e-9));
  check("Wert Max: Investiert-Linie zeichnet die geglätteten Werte, durchgehend", wert.config.data.datasets[1].data === rMax &&
    !wert.config.data.datasets[1].stepped && !wert.config.data.datasets[1].borderDash);
  check("Wert Max: Investiert-Linie und Legende vorhanden", wert.config.data.datasets.length === 2 && !el("legend-inv-wrap").hidden && el("legend-base").hidden);
  check("Wert Max: Linienfarbe folgt der Lage zu Investiert", lageOk(wert));
  check("Wert Max: grüne und rote Abschnitte (Testkurs endet unter Investiert)", farben(wert).has("POS") && farben(wert).has("NEG"));
  check("Wert Max: keine Startwert-Linie", wert.$scrub.cfg.base == null && wert.$scrub.cfg.baseLine == null);
  check("Wert Max: beginnt am ersten Kauf mit dessen Wert, ohne Nullpunkt – Y-Achse ab 0", wert.config.data.labels[0] === Date.UTC(2023, 5, 20) &&
    wert.config.data.datasets[0].data[0] > 0 && wert.$scrub.cfg.between.ref[0] === 1750 && wert.config.options.scales.y.min === 0 &&
    !wert.config.data.datasets[0].data.includes(0), new Date(wert.config.data.labels[0]).toISOString().slice(0, 10));
  const gMax = wert.config.data.datasets[0].data.slice(-1)[0] - 13650;
  check("Wert Max: Kopfzeile = Wert minus Investiert (unverändert)", el("scrub-wert").querySelector(".scrub-value").textContent ===
    (gMax >= 0 ? "+" : "") + gMax.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €", el("scrub-wert").textContent);
  check("Wert Max: Linie nach Lage zu Investiert gefärbt (Basis = gezeichnete Investiert-Linie)",
    wert.config.data.datasets[0].segment.borderColor({ p0DataIndex: 0, p1DataIndex: 1 }) === "POS" &&
    wert.config.data.datasets[1].segment.borderColor({ p0DataIndex: 0, p1DataIndex: 1 }) === "GRAY");
  check("Stack: Füllung bis unten bleibt", sats.config.data.datasets[0].fill === "start" && !(sats.config.plugins || []).some(p => p.id === "between"));
  check("Stack: Kopfzeile zeigt die Summe ohne „+“", el("scrub-sats").querySelector(".scrub-value").textContent === "41.300.000 Sats" &&
    !/\+/.test(el("scrub-sats").textContent), el("scrub-sats").textContent);
  const segW = w.document.querySelector('.seg[data-chart="wert"]');
  click(segW.querySelector('button[data-range="1m"]'));
  await sleep(50);
  const wert1m = by("chartWert"), d1m = wert1m.config.data.datasets[0].data;
  const headW = el("scrub-wert").querySelector(".scrub-value");
  check("Wert 1M: Verlust in der Kopfzeile", /^-/.test(headW.textContent) && headW.classList.contains("neg"), el("scrub-wert").textContent);
  check("Wert 1M: Kopfzeile mit Prozent", /-[\d.,]+ %/.test(el("scrub-wert").textContent), el("scrub-wert").textContent);
  check("Wert 1M: Investiert-Linie entfällt", wert1m.config.data.datasets.length === 1 && el("legend-inv-wrap").hidden);
  check("Wert 1M: Bezugslinie = Startwert, gerade", wert1m.$scrub.cfg.between.stepped === false &&
    wert1m.$scrub.cfg.between.ref.every(x => x === d1m[0]) && wert1m.$scrub.cfg.base === d1m[0]);
  check("Wert 1M: Legende nennt den Startwert", !el("legend-base").hidden && /€/.test(el("legend-base-val").textContent), el("legend-base-val").textContent);
  check("Wert 1M: Farbe wechselt beim Kreuzen des Startwerts", lageOk(wert1m) && wert1m.$scrub.cfg.colorAt(0) === "POS" &&
    wert1m.$scrub.cfg.colorAt(d1m.length - 1) === "NEG");
  check("Wert 1M: Legenden-Punkt folgt dem letzten Punkt (rot)", /--neg/.test(el("legend-wert-dot").getAttribute("style")), el("legend-wert-dot").getAttribute("style"));
  const yW1 = wert1m.config.options.scales.y;
  const tickW = yW1.ticks, lblW = [];
  for (let x = yW1.min; x <= yW1.max; x += tickW.stepSize) lblW.push(tickW.callback(x));
  check("Wert 1M: Y-Beschriftungen wiederholen sich nicht", new Set(lblW).size === lblW.length, lblW.join(" | "));
  check("Wert 1M ohne Käufe: Legende „Startwert“ gepunktet, keine ansteigende Linie", el("legend-base-name").textContent === "Startwert" &&
    wert1m.$scrub.cfg.baseLine == null && el("legend-base-icon").className === "dots");

  /* Zoom mit Kauf im Zeitraum (6M, Person TV kauft am 01.02.26 – erster Kauf liegt im Zeitraum): die Linie beginnt am Kauf,
     die Bezugslinie bleibt „Startwert 0 + Käufe" = 2.000 €; Kopfzeile, Linienfarbe und Fläche messen dasselbe */
  const pselZ = el("person-select");
  pselZ.value = "TV";
  pselZ.dispatchEvent(new w.Event("change", { bubbles: true }));
  click(segW.querySelector('button[data-range="6m"]'));
  await sleep(50);
  const wertZ = by("chartWert"), bZ = wertZ.$scrub.cfg.between, dZ = wertZ.config.data.datasets[0].data, nZ = dZ.length;
  check("Wert Zoom mit Kauf: Linie beginnt am Kauf, Bezugslinie = 0 + Käufe, durchgehend", bZ.stepped === false && bZ.full === true &&
    wertZ.config.data.labels[0] === Date.UTC(2026, 1, 1) && dZ[0] > 0 && bZ.ref[0] === 2000 &&
    bZ.ref[nZ - 1] === 2000 && wertZ.$scrub.cfg.baseLine === bZ.ref && wertZ.$scrub.cfg.base == null && wertZ.config.options.scales.y.min === 0,
    bZ.ref[0] + " → " + bZ.ref[nZ - 1]);
  check("Wert Zoom mit Kauf: Legende „Startwert + Käufe“ mit aktuellem Stand, als Linie", el("legend-base-name").textContent === "Startwert + Käufe" &&
    el("legend-base-val").textContent === "2.000,00 €" && el("legend-base-icon").className === "dash", el("legend-base").textContent);
  check("Wert Zoom mit Kauf: Vorzeichen der Kopfzeile passt zur Farbe am Ende", lageOk(wertZ) &&
    /^-/.test(el("scrub-wert").textContent) === (wertZ.$scrub.cfg.colorAt(nZ - 1) === "NEG"), el("scrub-wert").textContent);
  check("Wert Zoom mit Kauf: Achse umfasst die Bezugslinie", wertZ.config.options.scales.y.max >= bZ.ref[nZ - 1]);

  /* Zoom mit Altbestand und zwei Käufen (GL, 6M): geglättet – steigt zwischen den Käufen gleichmäßig an, ohne Sprünge */
  pselZ.value = "GL";
  pselZ.dispatchEvent(new w.Event("change", { bubbles: true }));
  await sleep(50);
  const wertG = by("chartWert"), rG = wertG.$scrub.cfg.between.ref, dG = wertG.config.data.datasets[0].data, nG = rG.length;
  const sprungG = Math.max(...rG.slice(1).map((x, i) => x - rG[i]));
  check("Wert Zoom, zwei Käufe: Bezugslinie beginnt beim Startwert und endet bei Startwert + 500 €", rG[0] === dG[0] && dG[0] > 0 &&
    Math.abs(rG[nG - 1] - (dG[0] + 500)) < 1e-6, rG[0] + " → " + rG[nG - 1]);
  check("Wert Zoom, zwei Käufe: geglättet – nie fallend, kein Sprung in Kaufhöhe", rG.every((x, i) => i === 0 || x >= rG[i - 1] - 1e-9) &&
    sprungG < 50 && rG.some(x => x > rG[0] + 1 && x < rG[0] + 299), "größter Schritt=" + sprungG.toFixed(2));
  check("Wert Zoom, zwei Käufe: Linienfarbe folgt der geglätteten Linie", lageOk(wertG) && wertG.$scrub.cfg.baseLine === rG);
  check("Wert Zoom, zwei Käufe: Legende nennt den exakten Stand", el("legend-base-val").textContent ===
    (dG[0] + 500).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €", el("legend-base-val").textContent);
  click(segW.querySelector('button[data-range="max"]'));

  /* Nur ein Datenpunkt (EIN: eine Bewegung am letzten Kurstag): ein Punkt statt Linie, Y-Achse ab 0 */
  pselZ.value = "EIN";
  pselZ.dispatchEvent(new w.Event("change", { bubbles: true }));
  await sleep(50);
  const wertE = by("chartWert"), dE = wertE.config.data.datasets[0];
  check("Wert, ein Datenpunkt: genau ein Punkt am Kauftag, sichtbar, Y-Achse ab 0", dE.data.length === 1 && dE.data[0] > 0 &&
    wertE.config.data.labels[0] === Date.UTC(2026, 6, 18) && dE.pointRadius === 3 && wertE.config.options.scales.y.min === 0 &&
    /Sats|€/.test(el("scrub-wert").textContent), dE.data.join(","));
  pselZ.value = "AB";
  pselZ.dispatchEvent(new w.Event("change", { bubbles: true }));
  await sleep(50);

  /* Person mit Wert unter „Investiert": rot, Legende und Marker ziehen mit */
  const psel = el("person-select");
  psel.value = "TV";
  psel.dispatchEvent(new w.Event("change", { bubbles: true }));
  await sleep(50);
  const wertTV = by("chartWert"), fTV = farben(wertTV), nTV = wertTV.config.data.labels.length;
  check("Wert durchgehend unter Investiert: Linie nur rot", lageOk(wertTV) && fTV.has("NEG") && fTV.size === 1, [...fTV].join(","));
  check("Wert unter Investiert: Marker am letzten Punkt rot", wertTV.$scrub.cfg.colorAt(nTV - 1) === "NEG");
  check("Wert unter Investiert: Legenden-Punkt rot", /--neg/.test(el("legend-wert-dot").getAttribute("style")), el("legend-wert-dot").getAttribute("style"));
  psel.value = "AB";
  psel.dispatchEvent(new w.Event("change", { bubbles: true }));
  await sleep(50);

  /* Stack: eigene Legende, damit Kurs- und Stack-Karte gleich aufgebaut sind */
  check("Stack: Legende vorhanden", !!el("chartSats").closest(".chart").querySelector(".legend"));
  check("Stack: „1 BTC“ in der Legende nur bei sichtbarer Linie", el("legend-1btc").hidden === !(sats.config.options.scales.y.max >= 1e8));

  /* Sats-Chart 1W: Fallback-Schritte */
  click(w.document.querySelector('.seg[data-chart="sats"] button[data-range="1w"]'));
  await sleep(50);
  const yS = by("chartSats").config.options.scales.y, nS = (yS.max - yS.min) / yS.ticks.stepSize;
  check("Sats 1W: sinnvolle Tick-Anzahl", nS >= 2 && nS <= 7, "step=" + yS.ticks.stepSize + " n=" + nS);
  check("Stack 1W: Kopfzeile zeigt weiterhin die Summe, ohne „+“", el("scrub-sats").querySelector(".scrub-value").textContent === "41.300.000 Sats" &&
    /Bestand · 7 Tage/.test(el("scrub-sats").textContent), el("scrub-sats").textContent);

  /* Scrubbing */
  const wertC = by("chartWert");
  for (const id of ["scrub-wert", "scrub-preis", "scrub-sats"]) {
    check("Kopfzeile " + id + " im Grundzustand gefüllt", /scrub-value/.test(el(id).innerHTML), el(id).textContent);
    check("Kopfzeile " + id + ": zwei feste Zeilen (kein Springen)", el(id).children.length === 2 &&
      el(id).children[0].className === "scrub-top" && el(id).children[1].className === "scrub-cap");
  }
  check("Chart hat Beschreibung für VoiceOver", /Wertentwicklung: /.test(el("chartWert").getAttribute("aria-label") || ""));
  check("Scrub-State am Chart, inaktiv", wertC.$scrub && wertC.$scrub.i === -1);
  check("Scrub-Plugins registriert", ["scrub", "baseline"].every(id => (wertC.config.plugins || []).some(p => p.id === id)));
  check("Startwert-Linie im Kurs-Chart konfiguriert", isFinite(by("chartPreis").$scrub.cfg.base));

  /* Maus-Scrub in die Chartmitte simulieren */
  const nW = wertC.config.data.labels.length;
  wertC.chartArea = { left: 0, right: 350, top: 0, bottom: 300 };
  wertC.scales = { x: { getValueForPixel: px => px / 350 * (nW - 1) } };
  const cv = el("chartWert");
  cv.getBoundingClientRect = () => ({ left: 0, top: 0 });
  const defaultHtml = el("scrub-wert").innerHTML;
  const mv = new w.Event("pointermove"); mv.pointerType = "mouse"; mv.clientX = 175;
  cv.dispatchEvent(mv);
  check("Scrub rastet auf mittleren Datenpunkt ein",
    Math.abs(wertC.$scrub.i - Math.round((nW - 1) / 2)) <= 1, "i=" + wertC.$scrub.i + "/" + (nW - 1));
  check("Kopfzeile zeigt aktiven Punkt", el("scrub-wert").innerHTML !== defaultHtml, el("scrub-wert").textContent);
  check("Kopfzeile bleibt beim Scrubben zweizeilig", el("scrub-wert").children.length === 2);

  /* Vor/Nach-Färbung relativ zum Marker */
  const segCb = wertC.config.data.datasets[0].segment.borderColor;
  const mid = wertC.$scrub.i;
  check("Segment nach Marker blass", segCb({ p0DataIndex: mid + 1, p1DataIndex: mid + 2 }) === "AFTER");
  check("Segment vor Marker farbig", ["POS", "NEG"].includes(segCb({ p0DataIndex: 0, p1DataIndex: 1 })));

  const lv = new w.Event("pointerleave"); lv.pointerType = "mouse";
  cv.dispatchEvent(lv);
  check("Loslassen → Grundzustand", wertC.$scrub.i === -1 && el("scrub-wert").innerHTML === defaultHtml);

  /* Aufbau */
  check("Hero (Portfoliowert) vorhanden", !!w.document.querySelector(".hero .hero-value"));
  check("Kopf zeigt den Bestand statt des Titels „Bitcoin“", /₿ 0,41300000$/.test(w.document.querySelector(".hero h1").textContent.trim()),
    w.document.querySelector(".hero h1").textContent);
  check("Plus-Button in der Leiste, mit SVG", !!w.document.querySelector("header #fab svg path"));
  check("Theme-Button in der Toolbar", !!w.document.querySelector("header #theme-toggle svg"));
  check("Sync-Status in der Leiste", !!w.document.querySelector("header #sync-dot") && el("sync-text").textContent === "Lokal");
  check("Theme gesetzt", ["light", "dark"].includes(w.document.documentElement.dataset.theme));

  /* Desktop zeigt alle Abschnitte untereinander, die iPhone-Ansicht bleibt verborgen */
  check("Desktop: 5 Abschnitte, alte Symbolleiste entfernt", w.document.querySelectorAll(".block").length === 5 && !el("tabbar"));
  check("Desktop: iPhone-Ansicht verborgen", el("phone").hidden);

  /* „Daten" liegt im Menü */
  check("Daten: kein eigener Abschnitt mehr", !el("backup-btn") && !/Daten/.test([...w.document.querySelectorAll(".sec")].map(s => s.textContent).join("|")));
  check("Daten: Backup und Import im Einstellungen-Sheet", !!el("set-sheet").querySelector("#s-backup") &&
    !!el("set-sheet").querySelector("#import-btn") && !!el("set-sheet").querySelector("#import-input"));

  /* Formular: öffnen, Typ wechseln, Kauf speichern (Sats aus Kurs, zweistufig) */
  click(el("fab"));
  check("Formular-Sheet offen", el("form-sheet").classList.contains("open"));
  check("Speichern sitzt im Sheet-Kopf", !!el("form-sheet").querySelector(".sheet-head #f-save"));
  click(w.document.querySelector('#typ-seg [data-typ="transfer"]'));
  check("Transfer: Richtung sichtbar, Euro-Zeile versteckt", !el("dir-seg").hidden && el("f-eur").parentElement.hidden);
  click(w.document.querySelector('#typ-seg [data-typ="kauf"]'));
  check("Kauf: Euro-Zeile sichtbar", !el("f-eur").parentElement.hidden && el("dir-seg").hidden);
  el("f-date").value = "2026-07-01";
  el("f-eur").value = "100";
  click(el("f-save"));
  check("Kauf: Sats aus Kurs vorgeschlagen", Number(el("f-sats").value) > 0 && el("form-sheet").classList.contains("open"), el("f-msg").textContent);
  click(el("f-save"));
  await sleep(50);
  check("Kauf gespeichert, Sheet zu", !el("form-sheet").classList.contains("open") && el("k-inv").textContent === "13.750,00 €", el("k-inv").textContent);
  check("Liste zeigt 4 Bewegungen", el("tx-body").querySelectorAll("tr").length === 4 && el("tx-count").textContent === "4");
  check("Neueste Bewegung oben, mit Vorzeichen", /^Kauf01\.07\.26/.test(el("tx-body").querySelector("tr").textContent) &&
    /\+[\d.]+ Sats100,00 €/.test(el("tx-body").querySelector("tr").textContent), el("tx-body").querySelector("tr").textContent);
  check("„Alle anzeigen“ bei ≤ 5 Bewegungen versteckt", el("tx-more").hidden);

  /* Bearbeiten + Hinweis-Dialog (Löschen abbrechen, dann bestätigen) */
  click(el("tx-body").querySelector("tr"));
  check("Bearbeiten: Löschen-Zeile sichtbar", el("form-sheet").classList.contains("open") && !el("f-delete-group").hidden);
  click(el("f-delete"));
  check("Löschen fragt per Hinweis-Dialog nach", el("alert").classList.contains("open") && el("alert-ok").classList.contains("danger"));
  const esc = () => { const e = new w.Event("keydown"); e.key = "Escape"; w.document.dispatchEvent(e); };
  esc();
  await sleep(20);
  check("Escape schließt nur den Dialog", !el("alert").classList.contains("open") && el("form-sheet").classList.contains("open") &&
    el("tx-count").textContent === "4");
  click(el("f-delete"));
  click(el("alert-ok"));
  await sleep(20);
  check("Bestätigt: Bewegung gelöscht, Sheet zu", !el("form-sheet").classList.contains("open") && el("tx-count").textContent === "3" &&
    el("k-inv").textContent === "13.650,00 €", el("tx-count").textContent);

  /* Einstellungen + Escape */
  click(el("settings-btn"));
  check("Einstellungen offen", el("set-sheet").classList.contains("open"));
  esc();
  check("Escape schließt Sheets", !el("set-sheet").classList.contains("open"));

  await phoneTest();
  await mathTest();
  await offTest();
  await startTest();
  await tokenTest();
  await secTest();
  process.exit(failed);
})().catch(e => { console.error("FEHLER:", e); process.exit(1); });
