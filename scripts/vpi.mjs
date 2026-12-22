/* Verbraucherpreisindex für Deutschland (Destatis, 2020 = 100, Monatswerte ab 1991) holen und als vpi.json ablegen.
   Abruf über die SDMX-Schnittstelle der Deutschen Bundesbank (ohne Konto oder Schlüssel), Zeitreihe BBDP1.M.DE.N.VPI.C.A00000.I20.A;
   Ursprungsquelle der Werte ist das Statistische Bundesamt. Läuft täglich als GitHub Action; schreibt nur, wenn sich etwas geändert hat.
   Bricht bei unplausiblen Daten ab, damit nie eine kaputte Datei die bisherige ersetzt. Aufruf: node scripts/vpi.mjs [datei.csv] */
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const SERIES = "BBDP1.M.DE.N.VPI.C.A00000.I20.A";
const URL = "https://api.statistiken.bundesbank.de/rest/data/BBDP1/M.DE.N.VPI.C.A00000.I20.A?format=csv&detail=dataonly";
const OUT = "vpi.json";

const text = process.argv[2] ? readFileSync(process.argv[2], "utf8")
  : await (async () => {
      const r = await fetch(URL, { headers: { Accept: "text/csv" } });
      if (!r.ok) throw new Error("Bundesbank: HTTP " + r.status);
      return r.text();
    })();

/* Bundesbank-CSV: Zeilen „JJJJ-MM;Wert;Kennzeichen“ mit Dezimalkomma (dazu Kopf- und Fußzeilen ohne Datum).
   Ersatzweise SDMX-CSV mit den Spalten TIME_PERIOD und OBS_VALUE. */
const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(l => l.trim());
const head = lines.findIndex(l => /TIME_PERIOD/.test(l) && /OBS_VALUE/.test(l));
const sepOf = l => ((l.match(/;/g) || []).length >= (l.match(/,/g) || []).length ? ";" : ",");
const sep = sepOf(lines[head] || lines.find(l => /^\d{4}-\d{2}[;,]/.test(l)) || ";");
const cells = l => l.split(sep).map(c => c.trim().replace(/^"|"$/g, ""));
const cols = head >= 0 ? cells(lines[head]) : ["TIME_PERIOD", "OBS_VALUE"], ti = cols.indexOf("TIME_PERIOD"), vi = cols.indexOf("OBS_VALUE");
const obs = new Map();
for (const l of lines.slice(head + 1)) {
  const c = cells(l), t = c[ti], v = parseFloat(String(c[vi] || "").replace(",", "."));
  if (/^\d{4}-\d{2}$/.test(t || "") && isFinite(v)) obs.set(t, v);
}
if (!obs.size) throw new Error("Keine Monatswerte erkannt:\n" + lines.slice(0, 5).join("\n"));
const stand = (lines.find(l => /^Stand vom/.test(l)) || "").split(sep)[1] || "";

/* Prüfen: lückenlose Monate, plausible Werte, Bezugsjahr 2020 = 100 */
const keys = [...obs.keys()].sort();
if (keys.length < 120) throw new Error("Zu wenige Monatswerte: " + keys.length);
const mi = k => +k.slice(0, 4) * 12 + +k.slice(5, 7) - 1;
const values = [];
for (let m = mi(keys[0]); m <= mi(keys.at(-1)); m++) {
  const k = Math.floor(m / 12) + "-" + String(m % 12 + 1).padStart(2, "0");
  if (!obs.has(k)) throw new Error("Monat fehlt: " + k);
  values.push(obs.get(k));
}
if (values.some(v => v < 40 || v > 400)) throw new Error("Unplausible Indexwerte");
const y2020 = keys.filter(k => k.startsWith("2020-")).map(k => obs.get(k));
const avg = y2020.reduce((a, b) => a + b, 0) / y2020.length;
if (y2020.length !== 12 || Math.abs(avg - 100) > 0.5) throw new Error("Bezugsjahr nicht 2020 = 100 (Ø 2020: " + avg + ")");

/* Nie rückwärts: der neue Stand muss mindestens so weit reichen wie der bisherige */
const old = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : null;
const end = keys.at(-1);
if (old && old.end > end) throw new Error("Neuer Stand (" + end + ") älter als bisheriger (" + old.end + ")");
const data = { quelle: "Statistisches Bundesamt (Destatis), Verbraucherpreisindex für Deutschland, 2020 = 100; abgerufen über die Deutsche Bundesbank",
  reihe: SERIES, stand, start: keys[0], end, values };
if (old && JSON.stringify({ ...old, abgerufen: 0 }) === JSON.stringify({ ...data, abgerufen: 0 })) { console.log("Unverändert, Stand " + end); process.exit(0); }
writeFileSync(OUT, JSON.stringify({ ...data, abgerufen: new Date().toISOString().slice(0, 10) }) + "\n");
console.log("Geschrieben: " + keys[0] + " bis " + end + " (" + values.length + " Monate), zuletzt " + values.at(-1));
