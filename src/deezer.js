// Accès à l'API publique Deezer (gratuite, sans clé).
const BASE = 'https://api.deezer.com';

async function get(path) {
  const res = await fetch(BASE + path);
  if (!res.ok) throw new Error('Deezer ' + res.status);
  const json = await res.json();
  if (json.error) throw new Error(json.error.message || 'Erreur Deezer');
  return json;
}

// Recherche d'artistes par nom.
export async function searchArtists(query) {
  const j = await get(`/search/artist?q=${encodeURIComponent(query)}&limit=15`);
  return (j.data || []).map((a) => ({
    id: a.id,
    name: a.name,
    picture: a.picture_medium || a.picture || null,
    fans: a.nb_fan || 0,
  }));
}

// Discographie d'un artiste (albums, singles, EP, compilations).
export async function getReleases(artistId) {
  const j = await get(`/artist/${artistId}/albums?limit=200`);
  return (j.data || []).map((r) => ({
    id: r.id,
    title: r.title,
    cover: r.cover_medium || r.cover || null,
    date: r.release_date || '',
    type: r.record_type || 'album',
    link: r.link || `https://www.deezer.com/album/${r.id}`,
  }));
}
