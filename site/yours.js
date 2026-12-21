// Yours: the bands you follow or hide and the rooms you follow, shared by every page.
//
// Changes persist in this browser until synced to data/yours/<profile>.json.
// Clearing browser data discards unsynced edits. Reading needs no key: the
// file is public. Saving needs a GitHub fine-grained token for this one repo (Contents: read
// and write), pasted once per device on the Yours page and kept in that browser only.
//
// Follow is a watchlist: it never changes a score (CLAUDE.md, Product). Hide removes the band
// from every list for good; it doesn't affect any other band.

const Yours = (() => {
  const REPO = "quepol/next-big-thing";
  const PROFILE = "quepol";
  const PATH = `data/yours/${PROFILE}.json`;
  const LOCAL = "nbt.yours"; // last copy seen, so pages render before the network answers
  const TOKEN = "nbt.ghToken";
  const OLD_VOTES = "nbt.votes", OLD_ROOMS = "nbt.rooms"; // before 2026-11-10: this browser only

  const ls = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };
  const keyOf = (name) => name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
  const empty = () => ({ version: 1, bands: {}, rooms: null });

  let state = ls.get(LOCAL, null) || empty();
  let status = "local"; // local | synced | saving | error | nokey | badkey
  const listeners = new Set();
  const emit = () => listeners.forEach((f) => f(state, status));

  // Votes and rooms saved in this browser before the shared file existed carry over once:
  // 👍 becomes Follow, 👎 becomes Hide.
  function migrate(s) {
    const votes = ls.get(OLD_VOTES, null);
    let changed = false;
    if (votes) {
      for (const [k, v] of Object.entries(votes)) {
        if (!s.bands[k] && v?.v) {
          s.bands[k] = { artist: v.artist || k, state: v.v === "down" ? "hide" : "follow", at: v.at || new Date().toISOString(), tier: v.tier };
          changed = true;
        }
      }
    }
    const oldRooms = ls.get(OLD_ROOMS, null);
    if (!s.rooms && oldRooms) { s.rooms = oldRooms; changed = true; }
    return changed;
  }

  const token = () => ls.get(TOKEN, "");
  const api = (path, init = {}) => fetch(`https://api.github.com/repos/${REPO}/contents/${path}`, {
    ...init,
    cache: "no-store",
    headers: { Accept: "application/vnd.github+json", ...(token() ? { Authorization: `Bearer ${token()}` } : {}), ...(init.headers || {}) },
  });
  const decode = (b64) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, "")), (c) => c.charCodeAt(0))));
  const encode = (obj) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(obj, null, 2) + "\n")));

  // The file as it is on GitHub now: { data, sha }, or { data: null } when it doesn't exist yet.
  async function fetchRemote() {
    if (token()) {
      const r = await api(PATH);
      if (r.status === 404) return { data: null, sha: null };
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error("bad key"), { badKey: true });
      if (!r.ok) throw new Error(`GitHub said ${r.status}`);
      const j = await r.json();
      return { data: decode(j.content), sha: j.sha };
    }
    // No key: the public raw file. It can lag a few minutes behind a save.
    const r = await fetch(`https://raw.githubusercontent.com/${REPO}/main/${PATH}?t=${Date.now()}`, { cache: "no-store" });
    if (r.status === 404) return { data: null, sha: null };
    if (!r.ok) throw new Error(`GitHub said ${r.status}`);
    return { data: await r.json(), sha: null };
  }

  // Store desired values, not toggles. Replaying a write is safe even if the
  // previous page closed after GitHub accepted it but before we got the reply.
  const QUEUE = "nbt.yours.pending";
  let pending = ls.get(QUEUE, []);
  let timer;
  let running = Promise.resolve();
  let roomDefaults = [];
  function apply(s, op) {
    if (op.kind === "rooms") {
      const rooms = new Set(s.rooms ?? op.fallback);
      for (const k of op.remove) rooms.delete(k);
      s.rooms = [...rooms];
      for (const [k, index] of op.add) {
        if (!s.rooms.includes(k)) s.rooms.splice(index, 0, k);
      }
    } else {
      const entries = s[op.kind] ||= {};
      for (const [key, value] of Object.entries(op.entries)) {
        if (value == null) delete entries[key];
        else entries[key] = value;
      }
    }
  }
  function replay() {
    pending = ls.get(QUEUE, pending);
    for (const op of pending) apply(state, op);
  }
  replay();

  function change(op) {
    op.id = Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
    pending = [...ls.get(QUEUE, pending), op];
    ls.set(QUEUE, pending);
    apply(state, op);
    ls.set(LOCAL, state);
    status = token() ? "saving" : "nokey";
    emit();
    clearTimeout(timer);
    if (token()) timer = setTimeout(load, 600);
  }

  // Serialize refreshes and writes. Read before retrying so a remote edit to
  // another band, bookmark or room survives a conflict or an offline session.
  function load() {
    clearTimeout(timer);
    running = running.then(sync, sync);
    return running;
  }

  async function sync() {
    const key = token();
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const { data, sha } = await fetchRemote();
        if (token() !== key) return;
        if (data) state = { ...empty(), ...data };
        else if (key) {
          // A new remote profile must never inherit a cancelled bookmark upload.
          state = { ...state };
          delete state.saved;
        }
        const migrated = migrate(state);
        replay();
        ls.set(LOCAL, state);
        if (!key || (data && !migrated && !pending.length)) {
          status = key ? "synced" : "nokey";
          break;
        }
        const sent = new Set(pending.map(op => op.id));
        status = "saving";
        emit();
        const body = { message: `Yours: update ${PROFILE}'s preferences`, content: encode(state), ...(sha ? { sha } : {}) };
        const r = await api(PATH, { method: "PUT", body: JSON.stringify(body) });
        if (token() !== key) return;
        if ((r.status === 409 || r.status === 422) && attempt < 3) continue;
        if (!r.ok) throw Object.assign(new Error("GitHub save failed"), {badKey: [401,403].includes(r.status)});
        // Keep edits made while this request was in flight.
        pending = ls.get(QUEUE, pending).filter(op => !sent.has(op.id));
        ls.set(QUEUE, pending);
        status = pending.length ? "saving" : "synced";
        break;
      }
    } catch (e) {
      status = e.badKey ? "badkey" : "error";
    }
    emit();
  }

  window.addEventListener("online", () => {
    if (token() && ls.get(QUEUE, pending).length) load();
  });

  return {
    keyOf,
    load,
    // Backstage reads the profile without running migrations or publishing changes.
    async readBands() {
      const cached = ls.get(LOCAL, null);
      if (cached) return cached.bands || {};
      try { return (await fetchRemote()).data?.bands || {}; }
      catch { return {}; }
    },
    onChange(f) { listeners.add(f); },
    get status() { return status; },
    get hasKey() { return !!token(); },
    setKey(t) {
      if (t) ls.set(TOKEN, t.trim()); else ls.del(TOKEN);
      return load();
    },
    band(artist) { return state.bands[keyOf(artist)]?.state || null; },
    bands(which) {
      return Object.values(state.bands).filter((b) => b.state === which)
        .sort((a, b) => a.artist.localeCompare(b.artist, undefined, { sensitivity: "base" }));
    },
    // which: "follow" | "hide" | null (clear). tier is kept for the ledger (#12).
    // Tapping the current state again clears it. The target is fixed here, so re-applying
    // the change after a save conflict can't flip it back.
    setBand(artist, which, tier) {
      const k = keyOf(artist);
      const target = which && state.bands[k]?.state !== which ? which : null;
      const entry = target && { artist, state: target, at: new Date().toISOString(), ...(tier ? { tier } : {}) };
      change({ kind: "bands", entries: { [k]: entry } });
    },
    // Undo restores the original date and tier without toggling a newer preference.
    restoreBand(entry) {
      const key = keyOf(entry.artist);
      if (!state.bands[key]) change({ kind: "bands", entries: { [key]: entry } });
    },
    saved() { return state.saved || {}; },
    updateSaved(entries) { change({ kind: "saved", entries }); },
    stopSavedSync() {
      pending = ls.get(QUEUE, pending).filter(op => op.kind !== "saved");
      ls.set(QUEUE, pending);
    },
    rooms(fallback) {
      if (!state.rooms) roomDefaults = [...fallback];
      return state.rooms || fallback;
    },
    setRooms(list) {
      const before = state.rooms || roomDefaults;
      const add = list.flatMap((k, i) => before.includes(k) ? [] : [[k, i]]);
      const remove = before.filter(k => !list.includes(k));
      change({ kind: "rooms", fallback: roomDefaults, add, remove });
    },
  };
})();
