// Récupère les matchs Call of Duty (plan gratuit PandaScore) et les range dans data/pandascore.json.
// Lancé automatiquement par .github/workflows/pandascore.yml (le jeton reste dans les secrets GitHub).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const TOKEN = process.env.PANDASCORE_TOKEN;
if (!TOKEN) { console.error("PANDASCORE_TOKEN manquant (Settings > Secrets and variables > Actions)."); process.exit(1); }

const BASE = "https://api.pandascore.co/codmw";
// LEAGUE_SLUGS (facultatif) : liste exacte de ligues à garder, séparées par des virgules.
// Sans cette variable, on garde toutes les compétitions Call of Duty "cod-mw-*" (ligue, Majors, Launch Invitational…) sauf Challengers.
const SLUGS = (process.env.LEAGUE_SLUGS || "").split(",").map(s => s.trim()).filter(Boolean);
const keep = m => {
  const s = (m.league && m.league.slug) || "";
  return SLUGS.length ? SLUGS.includes(s) : s.startsWith("cod-mw-") && !/challenger|academy|amateur/.test(s);
};
const DAYS_BACK = Number(process.env.DAYS_BACK || 120);
const DAYS_AHEAD = Number(process.env.DAYS_AHEAD || 300);
const OUT = "data/pandascore.json";

async function get(path) {
  const r = await fetch(BASE + path, { headers: { Authorization: "Bearer " + TOKEN, Accept: "application/json" } });
  if (!r.ok) throw new Error(r.status + " " + path + " " + (await r.text()).slice(0, 200));
  return r.json();
}

const day = 864e5, now = Date.now();
const from = new Date(now - DAYS_BACK * day).toISOString(), to = new Date(now + DAYS_AHEAD * day).toISOString();
const raw = [];
for (let page = 1; page <= 10; page++) {
  const q = "/matches?sort=scheduled_at&per_page=100&page=" + page + "&range[scheduled_at]=" + encodeURIComponent(from + "," + to);
  const list = await get(q);
  if (!Array.isArray(list)) throw new Error("Réponse inattendue de PandaScore");
  raw.push(...list);
  if (list.length < 100) break;
}

const leagues = {};
raw.forEach(m => { const s = m.league && m.league.slug || "?"; leagues[s] = (leagues[s] || 0) + 1; });

function norm(m) {
  const o = m.opponents || [], A = o[0] && o[0].opponent, B = o[1] && o[1].opponent, sc = {};
  (m.results || []).forEach(r => { sc[r.team_id] = r.score; });
  return {
    id: m.id,
    ev: (m.serie && (m.serie.full_name || m.serie.name)) || (m.league && m.league.name) || "",
    tn: (m.tournament && m.tournament.name) || "",
    bo: m.number_of_games ? "BO" + m.number_of_games : "",
    a: A ? A.name : "À déterminer", b: B ? B.name : "À déterminer",
    sa: A && sc[A.id] != null ? String(sc[A.id]) : "", sb: B && sc[B.id] != null ? String(sc[B.id]) : "",
    status: m.status || "", winner: (m.winner && m.winner.name) || "",
    at: m.scheduled_at || m.begin_at || "", league: (m.league && m.league.slug) || ""
  };
}

const matches = raw.filter(keep).map(norm)
  .sort((x, y) => String(x.at).localeCompare(String(y.at)));

let updated = new Date().toISOString();
try {
  const old = JSON.parse(readFileSync(OUT, "utf8"));
  if (JSON.stringify(old.matches) === JSON.stringify(matches)) updated = old.updated || updated; // évite un commit inutile
} catch {}

mkdirSync("data", { recursive: true });
writeFileSync(OUT, JSON.stringify({ updated, source: "PandaScore", leagues, matches }, null, 1) + "\n");
console.log(matches.length + " matchs enregistrés (" + raw.length + " reçus). Ligues vues :", JSON.stringify(leagues));
