// Fonctions d'extraction, sans accès réseau (testables seules).
import * as cheerio from 'cheerio';

const MOIS = {
  janvier: 1, janv: 1, fevrier: 2, fevr: 2, fev: 2, mars: 3, avril: 4, avr: 4, mai: 5, juin: 6,
  juillet: 7, juil: 7, aout: 8, septembre: 9, sept: 9, octobre: 10, oct: 10, novembre: 11, nov: 11,
  decembre: 12, dec: 12,
};

export function norm(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const pad = (n) => String(n).padStart(2, '0');
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// Ajoute des espaces autour de chaque élément pour que les textes ne se collent pas.
function spaced($) {
  $('body *').each((_, el) => {
    $(el).prepend(' ').append(' ');
  });
}

// ---------- 1) Données structurées schema.org (JSON-LD) ----------

function walk(node, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((n) => walk(n, out));
    return;
  }
  const t = node['@type'];
  const types = Array.isArray(t) ? t : [t];
  if (types.some((x) => typeof x === 'string' && /Event|Festival/i.test(x))) out.push(node);
  if (node['@graph']) walk(node['@graph'], out);
  if (node.itemListElement) walk(node.itemListElement, out);
  if (node.item) walk(node.item, out);
  if (node.subEvent) walk(node.subEvent, out);
}

function names(x) {
  if (!x) return [];
  if (Array.isArray(x)) return x.flatMap(names);
  if (typeof x === 'string') return [clean(x)];
  if (x.name) return [clean(x.name)];
  return [];
}

export function extractJsonLd(html, pageUrl) {
  const $ = cheerio.load(html);
  const found = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).contents().text();
    try {
      walk(JSON.parse(raw), found);
    } catch (e) {
      // JSON mal formé : on ignore ce bloc
    }
  });
  return found
    .map((e) => {
      const start = String(e.startDate || '');
      const end = String(e.endDate || '');
      const loc = Array.isArray(e.location) ? e.location[0] : e.location || {};
      const addr = loc && typeof loc.address === 'object' ? loc.address : {};
      let url = e.url || pageUrl;
      try {
        url = new URL(url, pageUrl).href;
      } catch (err) {
        url = pageUrl;
      }
      return {
        titre: clean(e.name),
        date: /^\d{4}-\d{2}-\d{2}/.test(start) ? start.slice(0, 10) : '',
        heure: /T\d{2}:\d{2}/.test(start) ? start.slice(11, 16) : '',
        fin: /^\d{4}-\d{2}-\d{2}/.test(end) ? end.slice(0, 10) : '',
        description: clean(e.description).slice(0, 300),
        image: typeof e.image === 'string' ? e.image : Array.isArray(e.image) ? String(e.image[0] || '') : (e.image && e.image.url) || '',
        lieu: clean(loc && loc.name),
        ville: clean(addr.addressLocality || (typeof loc.address === 'string' ? loc.address : '')),
        url,
        artistes: names(e.performer),
        texte: '',
      };
    })
    .filter((e) => e.titre && e.date);
}

// ---------- 2) Repli : lecture du texte des cartes d'évènement ----------

// Trouve une date dans un texte : 11/03/2027, 11.03.27, « 11 mars 2027 », « jeu. 11 mars »…
export function findDate(text, today = new Date()) {
  let m = text.match(/(?<!\d)(\d{1,2})[\/.](\d{1,2})[\/.](\d{4}|\d{2})(?!\d)/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return `${y}-${pad(m[2])}-${pad(m[1])}`;
  }
  const n = norm(text);
  m = n.match(/\b(\d{1,2}) (janvier|janv|fevrier|fevr|fev|mars|avril|avr|mai|juin|juillet|juil|aout|septembre|sept|octobre|oct|novembre|nov|decembre|dec)\b(?: (\d{4}))?/);
  if (m) {
    const mo = MOIS[m[2]];
    let y = m[3] ? Number(m[3]) : today.getFullYear();
    if (!m[3]) {
      // Sans année : si la date est déjà passée de plus d'un mois, c'est l'an prochain
      const d = new Date(y, mo - 1, Number(m[1]));
      if (d < new Date(today.getFullYear(), today.getMonth() - 1, today.getDate())) y += 1;
    }
    return `${y}-${pad(mo)}-${pad(m[1])}`;
  }
  return '';
}

// Dernière date numérique d'un texte (fin d'une période « du … au … »).
export function lastDate(text) {
  const all = [...text.matchAll(/(?<!\d)(\d{1,2})[\/.](\d{1,2})[\/.](\d{4}|\d{2})(?!\d)/g)];
  if (all.length < 2) return '';
  const m = all[all.length - 1];
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return `${y}-${pad(m[2])}-${pad(m[1])}`;
}

export function extractCards(html, pageUrl, today = new Date()) {
  const $ = cheerio.load(html);
  $('script, style, noscript, svg, header, footer, nav').remove();
  spaced($);
  const out = new Map();
  $('a[href]').each((_, a) => {
    const href = $(a).attr('href') || '';
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
    const titre = clean($(a).text());
    if (titre.length < 3 || titre.length > 140) return;
    let node = $(a);
    for (let i = 0; i < 5; i += 1) {
      const txt = clean(node.text());
      if (txt.length > 900) return;
      // Le bloc contient plusieurs évènements : on est monté trop haut
      const hrefs = new Set(node.find('a[href]').map((_, x) => $(x).attr('href')).get());
      if (hrefs.size > 3) return;
      const date = findDate(txt, today);
      if (date) {
        let url;
        try {
          url = new URL(href, pageUrl).href;
        } catch (e) {
          return;
        }
        const fin = lastDate(txt);
        if (!out.has(url)) {
          out.set(url, {
            titre, date, heure: '', fin: fin > date ? fin : '', lieu: '', ville: '', url,
            artistes: [], texte: txt.slice(0, 400), description: '', image: '',
          });
        }
        return;
      }
      node = node.parent();
      if (!node.length) return;
    }
  });
  return [...out.values()];
}

// ---------- 3) Texte complet d'une page (pour les programmations de festival) ----------

export function pageText(html) {
  const $ = cheerio.load(html);
  $('script, style, noscript, svg').remove();
  spaced($);
  const alts = $('img[alt]').map((_, el) => $(el).attr('alt')).get().join(' ');
  return norm(`${$('body').text()} ${alts}`).slice(0, 60000);
}

// Liens internes qui ressemblent à une page de programmation.
export function lineupLinks(html, pageUrl) {
  const $ = cheerio.load(html);
  const base = new URL(pageUrl);
  const links = new Set();
  $('a[href]').each((_, a) => {
    const label = norm(`${$(a).text()} ${$(a).attr('href')}`);
    if (!/programm|line ?up|artistes|lineup|affiche/.test(label)) return;
    try {
      const u = new URL($(a).attr('href'), pageUrl);
      if (u.hostname === base.hostname) links.add(u.href.split('#')[0]);
    } catch (e) {
      // lien invalide
    }
  });
  return [...links].slice(0, 3);
}
