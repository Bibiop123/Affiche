// Concerts et festivals : lecture du fichier publié + correspondance avec les artistes suivis.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CONCERTS_URL } from './config';

const KEY = 'affiche.concerts';

export function norm(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export async function loadCachedConcerts() {
  try {
    const t = await AsyncStorage.getItem(KEY);
    return t ? JSON.parse(t) : null;
  } catch (e) {
    return null;
  }
}

export async function fetchConcerts() {
  // le paramètre évite un vieux cache côté GitHub
  const res = await fetch(`${CONCERTS_URL}?t=${Date.now()}`);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  await AsyncStorage.setItem(KEY, JSON.stringify(data));
  return data;
}

// Noms à chercher pour un artiste : son nom + les variantes ajoutées à la main.
function patterns(artist) {
  return [artist.name, ...(artist.aliases || [])].map(norm).filter((n) => n.length >= 2);
}

const has = (hay, needle) => ` ${hay} `.includes(` ${needle} `);

// Renvoie { concerts: [...], festivals: [...] } pour les artistes suivis.
export function matchConcerts(data, artists, today) {
  if (!data) return { concerts: [], festivals: [] };
  const pats = artists.map((a) => ({ name: a.name, p: patterns(a) }));

  const concerts = [];
  for (const e of data.evenements || []) {
    if (e.date < today) continue;
    const main = norm(`${e.titre} ${(e.artistes || []).join(' ')}`);
    const extra = norm(e.texte || '');
    const who = pats
      .filter(({ p }) => p.some((n) => has(main, n) || (n.length >= 4 && has(extra, n))))
      .map((x) => x.name);
    if (who.length) concerts.push({ ...e, zone: e.zone || 'grenoble', qui: who });
  }

  // Un même concert vu par deux sources : on garde le premier (même jour, même lieu ou même artiste)
  const seen = new Set();
  const uniq = concerts.filter((c) => {
    const k = `${c.date}|${c.qui.join(',')}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  const festivals = [];
  for (const f of data.festivals || []) {
    const t = f.texte || '';
    if (!t) continue;
    const who = pats.filter(({ p }) => p.some((n) => n.length >= 3 && has(t, n))).map((x) => x.name);
    if (who.length) festivals.push({ ...f, qui: who });
  }
  return { concerts: uniq, festivals };
}
