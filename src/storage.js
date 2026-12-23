// Données gardées sur le téléphone (aucun compte, aucun serveur).
import AsyncStorage from '@react-native-async-storage/async-storage';

const K = {
  artists: 'affiche.artists',
  releases: 'affiche.releases',
  last: 'affiche.lastRefresh',
};

function parse(text, fallback) {
  if (!text) return fallback;
  try {
    return JSON.parse(text);
  } catch (e) {
    return fallback;
  }
}

export async function loadData() {
  const [a, r, l] = await Promise.all([
    AsyncStorage.getItem(K.artists),
    AsyncStorage.getItem(K.releases),
    AsyncStorage.getItem(K.last),
  ]);
  return {
    artists: parse(a, []),
    releases: parse(r, {}),
    lastRefresh: l ? Number(l) : 0,
  };
}

export const saveArtists = (artists) => AsyncStorage.setItem(K.artists, JSON.stringify(artists));
export const saveReleases = (releases) => AsyncStorage.setItem(K.releases, JSON.stringify(releases));
export const saveLastRefresh = (ts) => AsyncStorage.setItem(K.last, String(ts));

// Sauvegarde : seule la liste d'artistes compte, les sorties se re-téléchargent.
export function makeBackup(artists) {
  return JSON.stringify({
    app: 'Affiche',
    version: 1,
    date: new Date().toISOString(),
    artists: artists.map(({ id, name, picture, addedAt, aliases }) => ({ id, name, picture, addedAt, aliases })),
  });
}

export function parseBackup(text) {
  const j = JSON.parse(text);
  if (!j || !Array.isArray(j.artists)) throw new Error('Format inconnu');
  return j.artists.filter((a) => a && a.id && a.name);
}
