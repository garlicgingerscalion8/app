/* Prüfsummen der Inline-Skripte in die Content-Security-Policy von index.html eintragen.
   Nach jeder Änderung an index.html ausführen: node scripts/csp.mjs   (nur prüfen: node scripts/csp.mjs --check) */
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const FILE = "index.html", html = readFileSync(FILE, "utf8");
if (html.includes("\r")) throw new Error("Zeilenenden müssen LF sein, sonst stimmen die Prüfsummen nicht");
const sums = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => "'sha256-" + createHash("sha256").update(m[1]).digest("base64") + "'");
const re = /script-src 'self'(?: 'sha256-[^']*')*;/;
if (!sums.length || !re.test(html)) throw new Error("Skripte oder script-src nicht gefunden");
const out = html.replace(re, () => "script-src 'self' " + sums.join(" ") + ";");
if (process.argv.includes("--check")) {
  if (out !== html) { console.error("CSP veraltet: node scripts/csp.mjs ausführen"); process.exit(1); }
  console.log("CSP aktuell (" + sums.length + " Skripte)");
} else { writeFileSync(FILE, out); console.log("CSP eingetragen (" + sums.length + " Skripte)"); }
