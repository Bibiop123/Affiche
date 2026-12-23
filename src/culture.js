// Expos et spectacles : lecture du fichier publié chaque nuit.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CULTURE_URL } from './config';

const KEY = 'affiche.culture';

export async function loadCachedCulture() {
  try {
    const t = await AsyncStorage.getItem(KEY);
    return t ? JSON.parse(t) : null;
  } catch (e) {
    return null;
  }
}

export async function fetchCulture() {
  const res = await fetch(`${CULTURE_URL}?t=${Date.now()}`);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  await AsyncStorage.setItem(KEY, JSON.stringify(data));
  return data;
}

// Texte secondaire d'une carte quand le lieu n'est pas connu : on retire titre et dates.
export function sousTitre(x) {
  const place = [x.lieu, x.ville].filter(Boolean).join(' · ');
  if (place) return place;
  let t = (x.texte || '').replace(x.titre || '', '');
  t = t.replace(/(du|au|le)?\s*\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}/gi, ' ').replace(/[→\-–|]+/g, ' ');
  t = t.replace(/\s+/g, ' ').trim();
  return t.slice(0, 80) || x.source || '';
}
