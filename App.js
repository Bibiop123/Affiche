import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  SectionList,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { getReleases, searchArtists } from './src/deezer';
import {
  loadData,
  makeBackup,
  parseBackup,
  saveArtists,
  saveLastRefresh,
  saveReleases,
} from './src/storage';
import { daysFromToday, formatDate, isValidDate, timeAgo, todayStr } from './src/dates';
import { fetchConcerts, loadCachedConcerts, matchConcerts } from './src/concerts';
import { fetchCulture, loadCachedCulture, sousTitre } from './src/culture';
import { MUSEES } from './src/musees';

const C = {
  bg: '#15121c',
  card: '#211c2b',
  card2: '#2b2537',
  text: '#f4efe6',
  dim: '#9d94ad',
  accent: '#ff5a36',
  gold: '#ffc24b',
  green: '#4fd08a',
  line: '#352e43',
};

const TYPES = { album: 'Album', single: 'Single', ep: 'EP', compile: 'Compil' };
const TYPE_COLORS = { album: '#ff5a36', single: '#4fb3ff', ep: '#c27bff', compile: '#7d7690' };
const FILTERS = [
  { key: 'all', label: 'Tout' },
  { key: 'album', label: 'Albums' },
  { key: 'single', label: 'Singles' },
  { key: 'ep', label: 'EP' },
];
const AUTO_REFRESH_MS = 6 * 60 * 60 * 1000; // rafraîchit tout seul si > 6 h
const NEW_DAYS = 14; // badge « Nouveau » pendant 14 jours

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const topPad = Platform.OS === 'android' ? StatusBar.currentHeight || 24 : 44;

function formatFans(n) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace('.', ',')} M fans`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} k fans`;
  return `${n} fans`;
}

// ---------- Petits composants ----------

function Cover({ uri, size = 64, round = false }) {
  const st = { width: size, height: size, borderRadius: round ? size / 2 : 8 };
  if (!uri) return <View style={[st, { backgroundColor: C.card2 }]} />;
  return <Image source={{ uri }} style={[st, { backgroundColor: C.card2 }]} />;
}

function ReleaseRow({ r }) {
  const d = daysFromToday(r.date);
  const upcoming = d > 0;
  const isNew = !upcoming && d >= -NEW_DAYS;
  return (
    <Pressable
      style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}
      onPress={() => r.link && Linking.openURL(r.link)}
    >
      <Cover uri={r.cover} />
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={s.title} numberOfLines={2}>{r.title}</Text>
        {r.artists ? <Text style={s.sub} numberOfLines={1}>{r.artists.join(', ')}</Text> : null}
        <View style={s.metaRow}>
          <Text style={[s.typeBadge, { backgroundColor: TYPE_COLORS[r.type] || C.card2 }]}>
            {TYPES[r.type] || r.type}
          </Text>
          <Text style={s.date}>{formatDate(r.date)}</Text>
          {upcoming ? <Text style={[s.flag, { color: C.gold }]}>DANS {d} J</Text> : null}
          {isNew ? <Text style={[s.flag, { color: C.green }]}>NOUVEAU</Text> : null}
        </View>
      </View>
    </Pressable>
  );
}

function ConcertRow({ c }) {
  const [y, m, d] = c.date.split('-');
  const MO = ['JANV', 'FÉVR', 'MARS', 'AVR', 'MAI', 'JUIN', 'JUIL', 'AOÛT', 'SEPT', 'OCT', 'NOV', 'DÉC'];
  const place = [c.lieu, c.ville].filter(Boolean).join(' · ');
  return (
    <Pressable
      style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}
      onPress={() => c.url && Linking.openURL(c.url)}
    >
      <View style={s.dateBox}>
        <Text style={s.dateDay}>{Number(d)}</Text>
        <Text style={s.dateMonth}>{MO[Number(m) - 1]}</Text>
        <Text style={s.dateYear}>{y}</Text>
      </View>
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={s.title} numberOfLines={2}>{c.qui.join(', ')}</Text>
        <Text style={s.sub} numberOfLines={2}>{c.titre}</Text>
        <Text style={[s.sub, { color: C.gold }]} numberOfLines={1}>
          {[c.heure, place || c.source].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </Pressable>
  );
}

function FestivalRow({ f }) {
  return (
    <Pressable
      style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}
      onPress={() => f.url && Linking.openURL(f.url)}
    >
      <View style={[s.dateBox, { backgroundColor: C.gold }]}>
        <Text style={[s.dateDay, { color: C.bg, fontSize: 22 }]}>★</Text>
      </View>
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={s.title}>{f.nom}</Text>
        <Text style={s.sub}>{[f.ville, f.dates].filter(Boolean).join(' · ')}</Text>
        <Text style={[s.sub, { color: C.green }]} numberOfLines={2}>
          À l'affiche : {f.qui.join(', ')}
        </Text>
      </View>
    </Pressable>
  );
}

const MO_COURT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const court = (d) => {
  const [, m, j] = d.split('-').map(Number);
  return `${j} ${MO_COURT[m - 1]}`;
};
const isFresh = (x) => x.vuLe && daysFromToday(x.vuLe) >= -7;

function ExpoRow({ x }) {
  const started = daysFromToday(x.date) <= 0;
  const finIn = x.fin ? daysFromToday(x.fin) : null;
  let quand;
  if (!started) quand = `À partir du ${court(x.date)}`;
  else if (x.fin) quand = `Jusqu'au ${formatDate(x.fin)}`;
  else quand = `Depuis le ${court(x.date)}`;
  return (
    <Pressable
      style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}
      onPress={() => x.url && Linking.openURL(x.url)}
    >
      {x.image ? (
        <Cover uri={x.image} />
      ) : (
        <View style={[s.dateBox, { backgroundColor: '#6c5ce7' }]}>
          <Text style={[s.dateDay, { fontSize: 24 }]}>🖼</Text>
        </View>
      )}
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={s.title} numberOfLines={2}>{x.titre}</Text>
        <Text style={s.sub} numberOfLines={1}>{sousTitre(x)}</Text>
        <View style={s.metaRow}>
          <Text style={[s.date, { color: C.gold }]}>{quand}</Text>
          {finIn !== null && started && finIn <= 14 ? (
            <Text style={[s.flag, { color: C.accent }]}>DERNIERS JOURS</Text>
          ) : null}
          {isFresh(x) ? <Text style={[s.flag, { color: C.green }]}>NOUVEAU</Text> : null}
        </View>
      </View>
    </Pressable>
  );
}

function SpectacleRow({ x }) {
  const [y, m, d] = x.date.split('-');
  const MO = ['JANV', 'FÉVR', 'MARS', 'AVR', 'MAI', 'JUIN', 'JUIL', 'AOÛT', 'SEPT', 'OCT', 'NOV', 'DÉC'];
  return (
    <Pressable
      style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}
      onPress={() => x.url && Linking.openURL(x.url)}
    >
      <View style={[s.dateBox, { backgroundColor: '#2d9c8f' }]}>
        <Text style={s.dateDay}>{Number(d)}</Text>
        <Text style={s.dateMonth}>{MO[Number(m) - 1]}</Text>
        <Text style={s.dateYear}>{y}</Text>
      </View>
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={s.title} numberOfLines={2}>{x.titre}</Text>
        <Text style={s.sub} numberOfLines={1}>{sousTitre(x)}</Text>
        <View style={s.metaRow}>
          {x.heure ? <Text style={[s.date, { color: C.gold }]}>{x.heure}</Text> : null}
          {x.fin && x.fin !== x.date ? (
            <Text style={s.date}>jusqu'au {court(x.fin)}</Text>
          ) : null}
          {isFresh(x) ? <Text style={[s.flag, { color: C.green }]}>NOUVEAU</Text> : null}
        </View>
      </View>
    </Pressable>
  );
}

function MuseeRow({ m }) {
  return (
    <Pressable
      style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}
      onPress={() => Linking.openURL(m.url)}
    >
      <View style={{ flex: 1 }}>
        <Text style={s.title}>{m.nom}</Text>
        <Text style={s.sub}>{m.quoi}</Text>
        {m.info ? <Text style={[s.sub, { color: C.green }]}>{m.info}</Text> : null}
      </View>
      <Text style={s.chev}>›</Text>
    </Pressable>
  );
}

// ---------- Recherche d'artiste ----------

function SearchModal({ visible, onClose, onAdd, followedIds }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState(null);

  useEffect(() => {
    if (!visible) {
      setQ('');
      setRes([]);
      setErr(null);
    }
  }, [visible]);

  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) {
      setRes([]);
      setLoading(false);
      return undefined;
    }
    let cancel = false;
    setLoading(true);
    const h = setTimeout(async () => {
      try {
        const r = await searchArtists(t);
        if (!cancel) {
          setRes(r);
          setErr(null);
        }
      } catch (e) {
        if (!cancel) setErr('Recherche impossible. Vérifie ta connexion.');
      } finally {
        if (!cancel) setLoading(false);
      }
    }, 400);
    return () => {
      cancel = true;
      clearTimeout(h);
    };
  }, [q]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[s.screen, { paddingTop: topPad + 8 }]}>
        <View style={s.modalHead}>
          <Text style={s.h2}>Ajouter un artiste</Text>
          <Pressable onPress={onClose} hitSlop={12}>
            <Text style={s.close}>Fermer</Text>
          </Pressable>
        </View>
        <TextInput
          style={s.input}
          placeholder="Nom de l'artiste…"
          placeholderTextColor={C.dim}
          value={q}
          onChangeText={setQ}
          autoFocus
          autoCorrect={false}
          returnKeyType="search"
        />
        {loading ? <ActivityIndicator color={C.accent} style={{ marginTop: 16 }} /> : null}
        {err ? <Text style={s.error}>{err}</Text> : null}
        <FlatList
          data={res}
          keyExtractor={(a) => String(a.id)}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => {
            const followed = followedIds.has(item.id);
            return (
              <Pressable
                style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}
                onPress={() => !followed && onAdd(item)}
              >
                <Cover uri={item.picture} size={52} round />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={s.title}>{item.name}</Text>
                  <Text style={s.sub}>{formatFans(item.fans)}</Text>
                </View>
                <Text style={[s.addBtn, followed && { color: C.green }]}>
                  {followed ? 'Suivi ✓' : '+ Suivre'}
                </Text>
              </Pressable>
            );
          }}
          ListEmptyComponent={
            !loading && q.trim().length >= 2 && !err ? (
              <Text style={s.empty}>Aucun artiste trouvé.</Text>
            ) : null
          }
        />
      </View>
    </Modal>
  );
}

// ---------- Fiche artiste ----------

function ArtistModal({ artist, releases, onClose, onRemove, onSaveAliases }) {
  const [aliases, setAliases] = useState((artist && artist.aliases ? artist.aliases : []).join(', '));
  const list = useMemo(
    () => [...(releases || [])].sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    [releases]
  );
  if (!artist) return null;
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <View style={[s.screen, { paddingTop: topPad + 8 }]}>
        <View style={s.modalHead}>
          <Pressable onPress={onClose} hitSlop={12}>
            <Text style={s.close}>‹ Retour</Text>
          </Pressable>
          <Pressable onPress={() => onRemove(artist)} hitSlop={12}>
            <Text style={[s.close, { color: C.accent }]}>Ne plus suivre</Text>
          </Pressable>
        </View>
        <View style={s.artistHead}>
          <Cover uri={artist.picture} size={96} round />
          <Text style={[s.h1, { marginTop: 10 }]}>{artist.name}</Text>
          <Text style={s.sub}>{list.length} sorties</Text>
        </View>
        <Text style={s.label}>Autres façons d'écrire son nom (pour les concerts)</Text>
        <TextInput
          style={[s.input, { marginTop: 6 }]}
          value={aliases}
          onChangeText={setAliases}
          onEndEditing={() => onSaveAliases(artist, aliases)}
          placeholder="ex. : Orel San, Orelsan & guests"
          placeholderTextColor={C.dim}
        />
        <FlatList
          data={list}
          keyExtractor={(r) => String(r.id)}
          renderItem={({ item }) => <ReleaseRow r={item} />}
          ListEmptyComponent={<Text style={s.empty}>Chargement de la discographie…</Text>}
        />
      </View>
    </Modal>
  );
}

// ---------- Import de sauvegarde ----------

function ImportModal({ visible, onClose, onImport }) {
  const [text, setText] = useState('');
  useEffect(() => {
    if (!visible) setText('');
  }, [visible]);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[s.screen, { paddingTop: topPad + 8 }]}>
        <View style={s.modalHead}>
          <Text style={s.h2}>Importer une sauvegarde</Text>
          <Pressable onPress={onClose} hitSlop={12}>
            <Text style={s.close}>Fermer</Text>
          </Pressable>
        </View>
        <Text style={s.sub}>Colle ici le texte de la sauvegarde exportée.</Text>
        <TextInput
          style={[s.input, { height: 220, textAlignVertical: 'top' }]}
          multiline
          value={text}
          onChangeText={setText}
          placeholder='{"app":"Affiche", …}'
          placeholderTextColor={C.dim}
        />
        <Pressable style={s.bigBtn} onPress={() => onImport(text)}>
          <Text style={s.bigBtnText}>Importer</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

// ---------- Appli ----------

export default function App() {
  const [ready, setReady] = useState(false);
  const [artists, setArtists] = useState([]);
  const [releases, setReleases] = useState({});
  const [lastRefresh, setLastRefresh] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [banner, setBanner] = useState(null);
  const [tab, setTab] = useState('sorties');
  const [filter, setFilter] = useState('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const [concertsData, setConcertsData] = useState(null);
  const [concertsErr, setConcertsErr] = useState(false);
  const [zone, setZone] = useState('grenoble');
  const [cultureData, setCultureData] = useState(null);
  const [cultureView, setCultureView] = useState('expos');
  const busy = useRef(false);

  const refreshConcerts = useCallback(async () => {
    try {
      const d = await fetchConcerts();
      setConcertsData(d);
      setConcertsErr(false);
    } catch (e) {
      setConcertsErr(true);
    }
    try {
      setCultureData(await fetchCulture());
    } catch (e) {
      // on garde la version en cache
    }
  }, []);

  const refreshAll = useCallback(async (list, prev) => {
    if (busy.current) return;
    busy.current = true;
    setRefreshing(true);
    await refreshConcerts();
    const next = { ...prev };
    let added = 0;
    let errors = 0;
    for (const a of list) {
      try {
        const rel = await getReleases(a.id);
        if (prev[a.id]) {
          const old = new Set(prev[a.id].map((r) => r.id));
          added += rel.filter((r) => !old.has(r.id)).length;
        }
        next[a.id] = rel;
      } catch (e) {
        errors += 1;
      }
      await wait(150); // Deezer limite à ~50 requêtes / 5 s
    }
    setReleases(next);
    await saveReleases(next);
    const now = Date.now();
    setLastRefresh(now);
    await saveLastRefresh(now);
    setRefreshing(false);
    busy.current = false;
    if (errors) setBanner(`${errors} artiste(s) n'ont pas pu être mis à jour.`);
    else if (added) setBanner(`${added} nouvelle(s) sortie(s) depuis la dernière fois !`);
    else setBanner(null);
  }, [refreshConcerts]);

  useEffect(() => {
    loadCachedConcerts().then((c) => c && setConcertsData(c));
    loadCachedCulture().then((c) => c && setCultureData(c));
    loadData().then((d) => {
      setArtists(d.artists);
      setReleases(d.releases);
      setLastRefresh(d.lastRefresh);
      setReady(true);
      if (Date.now() - d.lastRefresh > AUTO_REFRESH_MS) refreshAll(d.artists, d.releases);
    });
  }, [refreshAll]);

  const followedIds = useMemo(() => new Set(artists.map((a) => a.id)), [artists]);

  const fetchOne = useCallback(async (artist) => {
    try {
      const rel = await getReleases(artist.id);
      setReleases((prev) => {
        const n = { ...prev, [artist.id]: rel };
        saveReleases(n);
        return n;
      });
    } catch (e) {
      setBanner(`Impossible de charger les sorties de ${artist.name} pour l'instant.`);
    }
  }, []);

  const addArtist = useCallback(
    (a) => {
      const entry = { id: a.id, name: a.name, picture: a.picture, addedAt: Date.now() };
      setArtists((prev) => {
        if (prev.some((x) => x.id === a.id)) return prev;
        const n = [...prev, entry].sort((x, y) => x.name.localeCompare(y.name, 'fr'));
        saveArtists(n);
        return n;
      });
      fetchOne(entry);
    },
    [fetchOne]
  );

  const removeArtist = useCallback((a) => {
    Alert.alert('Ne plus suivre', `Retirer ${a.name} de tes artistes ?`, [
      { text: 'Annuler', style: 'cancel' },
      {
        text: 'Retirer',
        style: 'destructive',
        onPress: () => {
          setDetail(null);
          setArtists((prev) => {
            const n = prev.filter((x) => x.id !== a.id);
            saveArtists(n);
            return n;
          });
          setReleases((prev) => {
            const n = { ...prev };
            delete n[a.id];
            saveReleases(n);
            return n;
          });
        },
      },
    ]);
  }, []);

  const saveAliases = useCallback((a, text) => {
    const list = text
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    setArtists((prev) => {
      const n = prev.map((x) => (x.id === a.id ? { ...x, aliases: list } : x));
      saveArtists(n);
      return n;
    });
  }, []);

  const matched = useMemo(
    () => matchConcerts(concertsData, artists, todayStr()),
    [concertsData, artists]
  );

  const cultureSections = useMemo(() => {
    if (cultureView === 'musees') return [{ title: 'Musées de Grenoble et autour', key: 'm', data: MUSEES }];
    if (!cultureData) return [];
    const today = todayStr();
    if (cultureView === 'expos') {
      const ex = cultureData.expos || [];
      const now = ex
        .filter((x) => x.date <= today && (x.fin || x.date) >= today)
        .sort((a, b) => (a.fin || '9999').localeCompare(b.fin || '9999'));
      const soon = ex.filter((x) => x.date > today).sort((a, b) => a.date.localeCompare(b.date));
      return [
        { title: 'En ce moment', key: 'e', data: now },
        { title: 'Bientôt', key: 'e2', data: soon },
      ].filter((x) => x.data.length);
    }
    const sp = (cultureData.spectacles || []).filter((x) => x.date >= today);
    const week = sp.filter((x) => daysFromToday(x.date) <= 7);
    const month = sp.filter((x) => daysFromToday(x.date) > 7 && daysFromToday(x.date) <= 31);
    const later = sp.filter((x) => daysFromToday(x.date) > 31);
    return [
      { title: 'Cette semaine', key: 's', data: week },
      { title: 'Dans le mois', key: 's2', data: month },
      { title: 'Plus tard', key: 's3', data: later },
    ].filter((x) => x.data.length);
  }, [cultureData, cultureView]);

  const exportData = useCallback(() => {
    if (!artists.length) {
      Alert.alert('Rien à sauvegarder', "Ajoute d'abord des artistes.");
      return;
    }
    Share.share({ title: 'Sauvegarde Affiche', message: makeBackup(artists) });
  }, [artists]);

  const importData = useCallback(
    (text) => {
      let list;
      try {
        list = parseBackup(text.trim());
      } catch (e) {
        Alert.alert('Sauvegarde illisible', "Le texte collé n'est pas une sauvegarde Affiche.");
        return;
      }
      const fresh = list.filter((a) => !followedIds.has(a.id));
      const merged = [...artists, ...fresh].sort((x, y) => x.name.localeCompare(y.name, 'fr'));
      setArtists(merged);
      saveArtists(merged);
      setImportOpen(false);
      Alert.alert('Import terminé', `${fresh.length} artiste(s) ajouté(s).`);
      if (fresh.length) refreshAll(fresh, releases);
    },
    [artists, followedIds, releases, refreshAll]
  );

  // Toutes les sorties à plat, sans doublons (featurings entre artistes suivis).
  const sections = useMemo(() => {
    const byId = new Map();
    for (const a of artists) {
      for (const r of releases[a.id] || []) {
        if (filter !== 'all' && r.type !== filter) continue;
        const ex = byId.get(r.id);
        if (ex) {
          if (!ex.artists.includes(a.name)) ex.artists.push(a.name);
        } else {
          byId.set(r.id, { ...r, artists: [a.name] });
        }
      }
    }
    const all = [...byId.values()].filter((r) => isValidDate(r.date));
    const today = todayStr();
    const upcoming = all.filter((r) => r.date > today).sort((a, b) => a.date.localeCompare(b.date));
    const past = all.filter((r) => r.date <= today).sort((a, b) => b.date.localeCompare(a.date));
    const recent = past.filter((r) => daysFromToday(r.date) >= -30);
    const older = past.filter((r) => daysFromToday(r.date) < -30).slice(0, 150);
    return [
      { title: 'À venir', data: upcoming },
      { title: 'Ces 30 derniers jours', data: recent },
      { title: 'Plus ancien', data: older },
    ].filter((sec) => sec.data.length);
  }, [artists, releases, filter]);

  const onPullRefresh = () => refreshAll(artists, releases);

  if (!ready) {
    return (
      <View style={[s.screen, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator color={C.accent} size="large" />
      </View>
    );
  }

  return (
    <View style={[s.screen, { paddingTop: topPad + 8 }]}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      <View style={s.header}>
        <View>
          <Text style={s.logo}>AFFICHE</Text>
          <Text style={s.sub}>
            {refreshing ? 'Mise à jour…' : `Mis à jour ${timeAgo(lastRefresh)}`}
          </Text>
        </View>
        <Pressable style={s.plus} onPress={() => setSearchOpen(true)}>
          <Text style={s.plusText}>+</Text>
        </Pressable>
      </View>

      <View style={s.tabs}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {[
            ['sorties', 'Sorties'],
            ['artistes', `Artistes (${artists.length})`],
            ['concerts', 'Concerts'],
            ['culture', 'Culture'],
          ].map(([k, label]) => (
            <Pressable key={k} onPress={() => setTab(k)} style={[s.tab, tab === k && s.tabOn]}>
              <Text style={[s.tabText, tab === k && s.tabTextOn]}>{label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      {banner ? (
        <Pressable onPress={() => setBanner(null)} style={s.banner}>
          <Text style={s.bannerText}>{banner}</Text>
        </Pressable>
      ) : null}

      {tab === 'sorties' ? (
        <>
          <View style={s.filters}>
            {FILTERS.map((f) => (
              <Pressable
                key={f.key}
                onPress={() => setFilter(f.key)}
                style={[s.chip, filter === f.key && s.chipOn]}
              >
                <Text style={[s.chipText, filter === f.key && { color: C.bg }]}>{f.label}</Text>
              </Pressable>
            ))}
          </View>
          <SectionList
            sections={sections}
            keyExtractor={(r) => String(r.id)}
            renderItem={({ item }) => <ReleaseRow r={item} />}
            renderSectionHeader={({ section }) => <Text style={s.section}>{section.title}</Text>}
            stickySectionHeadersEnabled={false}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onPullRefresh} colors={[C.accent]} />
            }
            contentContainerStyle={{ paddingBottom: 40 }}
            ListEmptyComponent={
              <Text style={s.empty}>
                {artists.length
                  ? 'Aucune sortie pour ce filtre.'
                  : 'Appuie sur + pour suivre ton premier artiste.'}
              </Text>
            }
          />
        </>
      ) : null}

      {tab === 'artistes' ? (
        <FlatList
          data={artists}
          keyExtractor={(a) => String(a.id)}
          contentContainerStyle={{ paddingBottom: 40 }}
          renderItem={({ item }) => (
            <Pressable
              style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}
              onPress={() => setDetail(item)}
              onLongPress={() => removeArtist(item)}
            >
              <Cover uri={item.picture} size={52} round />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={s.title}>{item.name}</Text>
                <Text style={s.sub}>{(releases[item.id] || []).length} sorties</Text>
              </View>
              <Text style={s.chev}>›</Text>
            </Pressable>
          )}
          ListEmptyComponent={<Text style={s.empty}>Aucun artiste suivi pour l'instant.</Text>}
          ListFooterComponent={
            <View style={s.backup}>
              <Text style={s.section}>Sauvegarde</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Pressable style={[s.smallBtn, { flex: 1 }]} onPress={exportData}>
                  <Text style={s.smallBtnText}>Exporter</Text>
                </Pressable>
                <Pressable style={[s.smallBtn, { flex: 1 }]} onPress={() => setImportOpen(true)}>
                  <Text style={s.smallBtnText}>Importer</Text>
                </Pressable>
              </View>
            </View>
          }
        />
      ) : null}

      {tab === 'concerts' ? (
        <>
        <View style={s.filters}>
          {[
            ['grenoble', 'Grenoble'],
            ['alentours', 'Lyon · Chambéry · alentours'],
          ].map(([k, label]) => {
            const n = matched.concerts.filter((c) => c.zone === k).length;
            return (
              <Pressable key={k} onPress={() => setZone(k)} style={[s.chip, zone === k && s.chipOn]}>
                <Text style={[s.chipText, zone === k && { color: C.bg }]}>
                  {label}{n ? ` (${n})` : ''}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <SectionList
          sections={[
            { title: 'Festivals proches', key: 'f', data: zone === 'grenoble' ? matched.festivals : [] },
            {
              title: zone === 'grenoble' ? 'Concerts à Grenoble et autour' : 'Concerts plus loin',
              key: 'c',
              data: matched.concerts.filter((c) => c.zone === zone),
            },
          ].filter((sec) => sec.data.length)}
          keyExtractor={(item, i) => `${item.url || item.nom}-${item.date || ''}-${i}`}
          renderItem={({ item, section }) =>
            section.key === 'f' ? <FestivalRow f={item} /> : <ConcertRow c={item} />
          }
          renderSectionHeader={({ section }) => <Text style={s.section}>{section.title}</Text>}
          stickySectionHeadersEnabled={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onPullRefresh} colors={[C.accent]} />
          }
          contentContainerStyle={{ paddingBottom: 40 }}
          ListEmptyComponent={
            <Text style={s.empty}>
              {concertsErr && !concertsData
                ? "Impossible de lire l'agenda des concerts pour l'instant."
                : artists.length
                ? zone === 'grenoble'
                  ? 'Aucun concert ni festival trouvé pour tes artistes autour de Grenoble.'
                  : 'Aucun concert trouvé pour tes artistes à Lyon, Chambéry et alentours.'
                : 'Suis des artistes pour voir leurs concerts ici.'}
            </Text>
          }
          ListFooterComponent={
            concertsData ? (
              <Text style={[s.sub, { textAlign: 'center', marginTop: 20 }]}>
                Agenda collecté {timeAgo(Date.parse(concertsData.majLe))} ·{' '}
                {(concertsData.evenements || []).length} dates dans{' '}
                {(concertsData.rapport || []).filter((r) => r.nb > 0).length} sources
              </Text>
            ) : null
          }
        />
        </>
      ) : null}

      {tab === 'culture' ? (
        <>
          <View style={s.filters}>
            {[
              ['expos', 'Expos'],
              ['spectacles', 'Spectacles'],
              ['musees', 'Musées'],
            ].map(([k, label]) => (
              <Pressable
                key={k}
                onPress={() => setCultureView(k)}
                style={[s.chip, cultureView === k && s.chipOn]}
              >
                <Text style={[s.chipText, cultureView === k && { color: C.bg }]}>{label}</Text>
              </Pressable>
            ))}
          </View>
          <SectionList
            sections={cultureSections}
            keyExtractor={(item, i) => `${item.cle || item.nom}-${i}`}
            renderItem={({ item, section }) =>
              section.key === 'm' ? (
                <MuseeRow m={item} />
              ) : section.key.startsWith('e') ? (
                <ExpoRow x={item} />
              ) : (
                <SpectacleRow x={item} />
              )
            }
            renderSectionHeader={({ section }) => <Text style={s.section}>{section.title}</Text>}
            stickySectionHeadersEnabled={false}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={onPullRefresh} colors={[C.accent]} />
            }
            contentContainerStyle={{ paddingBottom: 40 }}
            ListEmptyComponent={
              <Text style={s.empty}>
                {cultureData
                  ? 'Rien pour le moment dans cette rubrique.'
                  : "L'agenda culturel n'est pas encore disponible. Tire vers le bas pour réessayer."}
              </Text>
            }
            ListFooterComponent={
              cultureData && cultureView !== 'musees' ? (
                <Text style={[s.sub, { textAlign: 'center', marginTop: 20 }]}>
                  Agenda collecté {timeAgo(Date.parse(cultureData.majLe))}
                </Text>
              ) : null
            }
          />
        </>
      ) : null}

      <SearchModal
        visible={searchOpen}
        onClose={() => setSearchOpen(false)}
        onAdd={addArtist}
        followedIds={followedIds}
      />
      <ImportModal visible={importOpen} onClose={() => setImportOpen(false)} onImport={importData} />
      {detail ? (
        <ArtistModal
          artist={detail}
          releases={releases[detail.id]}
          onClose={() => setDetail(null)}
          onRemove={removeArtist}
          onSaveAliases={saveAliases}
        />
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg, paddingHorizontal: 16 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  logo: { color: C.accent, fontSize: 30, fontWeight: '900', letterSpacing: 4 },
  plus: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: C.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plusText: { color: C.bg, fontSize: 30, fontWeight: '800', marginTop: -2 },
  tabs: { flexDirection: 'row', marginTop: 16, borderBottomWidth: 1, borderBottomColor: C.line },
  tab: { paddingVertical: 10, marginRight: 20, borderBottomWidth: 3, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: C.accent },
  tabText: { color: C.dim, fontSize: 15, fontWeight: '700' },
  tabTextOn: { color: C.text },
  filters: { flexDirection: 'row', gap: 8, marginVertical: 12 },
  chip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, backgroundColor: C.card },
  chipOn: { backgroundColor: C.gold },
  chipText: { color: C.text, fontWeight: '600' },
  section: {
    color: C.gold,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    marginTop: 18,
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.card,
    borderRadius: 12,
    padding: 10,
    marginBottom: 8,
  },
  title: { color: C.text, fontSize: 16, fontWeight: '700' },
  sub: { color: C.dim, fontSize: 13, marginTop: 2 },
  metaRow: { flexDirection: 'row', alignItems: 'center', marginTop: 6, flexWrap: 'wrap', gap: 8 },
  typeBadge: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },
  date: { color: C.dim, fontSize: 12 },
  flag: { fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  empty: { color: C.dim, textAlign: 'center', marginTop: 40, fontSize: 15 },
  modalHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  h1: { color: C.text, fontSize: 24, fontWeight: '900' },
  h2: { color: C.text, fontSize: 20, fontWeight: '800' },
  close: { color: C.dim, fontSize: 15, fontWeight: '700' },
  input: {
    backgroundColor: C.card,
    color: C.text,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    marginVertical: 12,
  },
  error: { color: C.accent, marginTop: 12 },
  addBtn: { color: C.accent, fontWeight: '800', fontSize: 14 },
  artistHead: { alignItems: 'center', marginBottom: 16 },
  chev: { color: C.dim, fontSize: 26 },
  banner: { backgroundColor: C.card2, borderRadius: 10, padding: 10, marginTop: 10 },
  bannerText: { color: C.text, fontSize: 13 },
  backup: { marginTop: 20 },
  smallBtn: { backgroundColor: C.card2, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  smallBtnText: { color: C.text, fontWeight: '700' },
  bigBtn: { backgroundColor: C.accent, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  bigBtnText: { color: C.bg, fontWeight: '900', fontSize: 16 },
  label: { color: C.dim, fontSize: 13, fontWeight: '700' },
  dateBox: {
    width: 64,
    height: 64,
    borderRadius: 8,
    backgroundColor: C.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateDay: { color: '#fff', fontSize: 22, fontWeight: '900', lineHeight: 24 },
  dateMonth: { color: '#fff', fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  dateYear: { color: '#ffe3da', fontSize: 10 },
  soon: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
});
