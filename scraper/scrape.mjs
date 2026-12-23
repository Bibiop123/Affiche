// Récupère chaque nuit les concerts autour de Grenoble et les programmations des festivals.
// Résultat : data/concerts.json, lu par l'appli Affiche.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractCards, extractJsonLd, extractMuseesIsere, lineupLinks, norm, pageText } from './extract.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const debugDir = path.join(here, 'debug');
const UA = 'AfficheBot/1.0 (agenda perso; +https://github.com/Bibiop123/Affiche)';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchHtml(url, debugName) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'fr-FR,fr;q=0.9' },
    redirect: 'follow',
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  await fs.writeFile(path.join(debugDir, `${debugName}.html`), html).catch(() => {});
  return html;
}

const slug = (s) => norm(s).replace(/ /g, '-').slice(0, 50);

// Données structurées + texte des cartes : on garde le plus complet des deux.
function extractAll(html, url, today, src = {}) {
  if (src.lecteur === 'musees-isere') {
    const evs = extractMuseesIsere(html, url);
    return { evs, methode: 'lecteur musées Isère' };
  }
  const ld = extractJsonLd(html, url);
  let cards = extractCards(html, url, today, { lien: src.lien });
  // Une expo s'étale sur une période : une carte avec une seule date n'en est pas une
  if (src.type === 'expo') cards = cards.filter((e) => e.fin);
  if (cards.length <= ld.length) return { evs: ld, methode: ld.length ? 'données structurées' : 'rien trouvé' };
  const seen = new Set(ld.map((e) => norm(e.titre)));
  const merged = [...ld, ...cards.filter((e) => !seen.has(norm(e.titre)))];
  return { evs: merged, methode: ld.length ? 'données structurées + cartes' : 'texte des cartes' };
}

// Diagnostic : pour une source vide, on garde la page dans data/diagnostic/ pour adapter la lecture.
async function keepDiagnostic(name, html, info = '') {
  const dir = path.join(root, 'data', 'diagnostic');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, `${name}.html`), html ? html.slice(0, 400000) : `Pas de page : ${info}`);
}

// --- Culture : expositions et spectacles (pas filtrés par artiste) ---
async function collectCulture(cfg, today, min) {
  const file = path.join(root, 'data', 'culture.json');
  let prev = {};
  try {
    const old = JSON.parse(await fs.readFile(file, 'utf8'));
    for (const x of [...(old.expos || []), ...(old.spectacles || [])]) prev[x.cle] = x.vuLe;
  } catch (e) {
    prev = {};
  }
  const plus = (days) => {
    const d = new Date(today);
    d.setDate(d.getDate() + days);
    return ymd(d);
  };
  const maxExpo = plus(180);
  const maxSpec = plus(120);
  const items = new Map();
  const rapport = [];

  for (const src of cfg.culture || []) {
    let nb = 0;
    let methode = '';
    let lastHtml = '';
    const erreurs = [];
    for (const [i, url] of src.urls.entries()) {
      try {
        const html = await fetchHtml(url, `culture-${slug(src.nom)}-${i + 1}`);
        const { evs, methode: m } = extractAll(html, url, today, src);
        lastHtml = html;
        methode = methode || m;
        for (const e of evs) {
          if (src.type === 'expo') {
            const fin = e.fin || e.date;
            if (fin < min || e.date > maxExpo) continue;
          } else if (e.date < min || e.date > maxSpec) continue;
          const cle = src.type === 'expo' ? `expo|${norm(e.titre)}` : `spec|${e.date}|${norm(e.titre)}`;
          const ex = items.get(cle);
          if (ex) {
            // compléter ce qui manque (lieu, fin, image…)
            for (const k of ['lieu', 'ville', 'fin', 'heure', 'description', 'image']) if (!ex[k] && e[k]) ex[k] = e[k];
            continue;
          }
          items.set(cle, { ...e, type: src.type, source: src.nom, cle, vuLe: prev[cle] || min });
          nb += 1;
        }
      } catch (e) {
        erreurs.push(`${url} → ${e.message}`);
      }
      await wait(1500);
    }
    if (!nb) await keepDiagnostic(`culture-${slug(src.nom)}`, lastHtml, erreurs.join(' '));
    rapport.push({ nom: src.nom, type: src.type, nb, methode, erreurs });
    console.log(`[culture] ${src.nom} : ${nb} (${methode || 'aucune méthode'})`);
    erreurs.forEach((x) => console.log(`   ⚠ ${x}`));
  }

  // Même expo vue par deux sources (« Arcabas » / « Arcabas Rétrospective ») : on n'en garde qu'une
  const all = [];
  for (const x of items.values()) {
    const nx = norm(x.titre);
    const twin = all.find(
      (y) => y.type === 'expo' && x.type === 'expo' && (y.fin || '') === (x.fin || '') &&
        (norm(y.titre).startsWith(nx) || nx.startsWith(norm(y.titre)))
    );
    if (twin) {
      for (const k of ['lieu', 'description', 'image']) if (!twin[k] && x[k]) twin[k] = x[k];
      continue;
    }
    all.push(x);
  }
  const out = {
    majLe: new Date().toISOString(),
    rapport,
    expos: all.filter((x) => x.type === 'expo').sort((a, b) => a.date.localeCompare(b.date)),
    spectacles: all.filter((x) => x.type === 'spectacle').sort((a, b) => a.date.localeCompare(b.date)),
  };
  await fs.mkdir(path.join(root, 'data'), { recursive: true });
  await fs.writeFile(file, JSON.stringify(out));
  console.log(`Culture : ${out.expos.length} expos, ${out.spectacles.length} spectacles.`);
}

async function main() {
  const cfg = JSON.parse(await fs.readFile(path.join(here, 'sources.json'), 'utf8'));
  await fs.mkdir(debugDir, { recursive: true });
  await fs.rm(path.join(root, 'data', 'diagnostic'), { recursive: true, force: true });
  const today = new Date();
  const min = ymd(today);
  const maxD = new Date(today);
  maxD.setFullYear(maxD.getFullYear() + 1);
  const max = ymd(maxD);

  const rapport = [];
  const evenements = new Map();

  // --- Agendas de concerts ---
  for (const src of cfg.agendas || []) {
    let nb = 0;
    let methode = '';
    let lastHtml = '';
    const erreurs = [];
    for (const [i, url] of src.urls.entries()) {
      try {
        const html = await fetchHtml(url, `${slug(src.nom)}-${i + 1}`);
        const { evs, methode: m } = extractAll(html, url, today, src);
        lastHtml = html;
        methode = methode || m;
        for (const e of evs) {
          if (e.date < min || e.date > max) continue;
          const key = `${e.date}|${norm(e.titre)}`;
          if (!evenements.has(key)) {
            evenements.set(key, { ...e, lieu: e.lieu || src.lieu || '', ville: e.ville || src.ville || '', source: src.nom });
            nb += 1;
          }
        }
      } catch (e) {
        erreurs.push(`${url} → ${e.message}`);
      }
      await wait(1500);
    }
    if (!nb) await keepDiagnostic(slug(src.nom), lastHtml, erreurs.join(' '));
    rapport.push({ nom: src.nom, nb, methode, erreurs });
    console.log(`[agenda] ${src.nom} : ${nb} évènements (${methode || 'aucune méthode'})`);
    erreurs.forEach((x) => console.log(`   ⚠ ${x}`));
  }

  // --- Festivals : texte de la page + éventuelles pages « programmation » ---
  const festivals = [];
  for (const f of cfg.festivals || []) {
    const erreurs = [];
    let texte = '';
    let firstHtml = '';
    const urls = [f.url];
    try {
      const html = await fetchHtml(f.url, `festival-${slug(f.nom)}`);
      firstHtml = html;
      texte += pageText(html);
      urls.push(...lineupLinks(html, f.url));
      for (const e of extractJsonLd(html, f.url)) {
        if (e.date >= min && e.date <= max) {
          const key = `${e.date}|${norm(e.titre)}`;
          if (!evenements.has(key)) evenements.set(key, { ...e, source: f.nom, festival: f.nom });
        }
      }
    } catch (e) {
      erreurs.push(`${f.url} → ${e.message}`);
    }
    for (const [i, u] of urls.slice(1).entries()) {
      await wait(1500);
      try {
        const html = await fetchHtml(u, `festival-${slug(f.nom)}-prog-${i + 1}`);
        texte += ` ${pageText(html)}`;
      } catch (e) {
        erreurs.push(`${u} → ${e.message}`);
      }
    }
    if (texte.length < 5000) await keepDiagnostic(`festival-${slug(f.nom)}`, firstHtml, erreurs.join(' '));
    festivals.push({ nom: f.nom, ville: f.ville, dates: f.dates, url: f.url, texte: texte.slice(0, 120000) });
    rapport.push({ nom: `Festival ${f.nom}`, nb: texte ? 1 : 0, methode: `${urls.length} page(s) lue(s)`, erreurs });
    console.log(`[festival] ${f.nom} : ${urls.length} page(s), ${texte.length} caractères`);
    erreurs.forEach((x) => console.log(`   ⚠ ${x}`));
    await wait(1500);
  }

  await collectCulture(cfg, today, min);

  const out = {
    majLe: new Date().toISOString(),
    rapport,
    evenements: [...evenements.values()].sort((a, b) => a.date.localeCompare(b.date)),
    festivals,
  };
  await fs.mkdir(path.join(root, 'data'), { recursive: true });
  await fs.writeFile(path.join(root, 'data', 'concerts.json'), JSON.stringify(out));
  console.log(`\nTotal : ${out.evenements.length} évènements, ${festivals.length} festivals.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
