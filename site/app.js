const nbtOption = document.querySelector('#sort option[value="nbt"]');
const isV2 = !!nbtOption;
const showFilters = document.getElementById("show-filters");
const yourFilters = document.getElementById("your-filters");
const SHOW_TABS = ["soon", "discoveries", "know", "rooms"];
const SHOW_KEY = "nbt.v2.shows.last";
const TAB_KEY = isV2 ? "nbt.v2.tab" : "nbt.tab";
const SORT_KEY = "nbt.sort";
const TIERS = ["next_big_thing", "would_like", "know"];
const TABS = isV2 ? ["discover", "saved", "following", "history", "settings", ...preferences.routes, ...SHOW_TABS] : ["soon", ...TIERS, "rooms"];
const FOLLOWED = "__followed"; // the default view: every room you follow
const EVERY = "__every"; // every room with upcoming shows, from the dropdown
const ROOM_LIMIT = 25; // shows on the Your rooms tab before "Show all"
const tabs = document.getElementById("tabs");

const GROWTH_DAYS = 28; // nbt/config.py velocity_min_weeks × 7

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

const fmtDate = (iso) => {
  const d = new Date(iso);
  return isNaN(d) ? iso : d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
};
const fmtNum = (n) => (n == null ? "—" : n.toLocaleString());
const fmtCompact = (n) => new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(n);
const keyOf = (name) => name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();

const EMPTY = {
  discoveries: "No upcoming discovery shows right now.",
  discover: "No discovery picks right now. Check Shows for bands you know.",
  next_big_thing: "No up-and-comers flagged right now. Check back after the next daily run.",
  would_like: "Nothing here yet.",
  know: "None of your artists are playing nearby in the next 90 days.",
  rooms: "No upcoming shows found here.",
  soon: isV2 ? "No picks in the next 7 days. Try Rooms for more shows." : "None of your picks are playing tonight or tomorrow.",
};


// Turn the pipeline's reason strings (nbt/scoring.py, nbt/taste.py) into structured
// pieces. Anything unrecognised is kept verbatim in `other`, so new reasons still show.
function parseReasons(reasons) {
  const out = { chips: [], why: [], other: [], venueCap: null, billShare: null, listeners: null };
  for (const r of reasons) {
    let m;
    if ((m = r.match(/^similar to (.+)$/))) {
      const pairs = [...m[1].matchAll(/(.+?) \((\d+\.\d+)\)(?:, |$)/g)].map((x) => ({ name: x[1], w: x[2] }));
      out.why.push(pairs.length ? { kind: "similar", pairs } : { kind: "text", text: r });
    } else if ((m = r.match(/^tags match your taste: (.+)$/))) {
      out.why.push({ kind: "tags", tags: m[1].split(/,\s*/) });
    } else if ((m = r.match(/^only ([\d,]+) listeners on Last\.fm$/))) {
      out.listeners = Number(m[1].replace(/,/g, ""));
    } else if (r === "no Last.fm footprint yet") {
      out.chips.push({ text: "Not on Last.fm yet", hot: true });
    } else if ((m = r.match(/^small venue \(~([\d,]+) cap\.\)$/))) {
      out.venueCap = Number(m[1].replace(/,/g, ""));
    } else if (/^you've never been to /.test(r)) {
      out.chips.push({ text: "New venue for you" });
    } else if ((m = r.match(/^played on (\d+) days since (\d{4}) \((\d+) plays\)$/))) {
      out.chips.push({ text: `${m[1]} days played · since ${m[2]} · ${Number(m[3]).toLocaleString()} plays` });
    } else if (r === "one of your favourites" || r === "one of your most-played artists") {
      out.chips.push({ text: "Favourite", hot: true });
    } else if (r === "you've seen them live") {
      out.chips.push({ text: "Seen live" });
    } else if ((m = r.match(/^you played them on (\d+) days? back in (\d{4})$/))) {
      out.chips.push({ text: `Played ${m[1]} day${m[1] === "1" ? "" : "s"}, in ${m[2]}` });
    } else if ((m = r.match(/^sharing the bill with (.+) \((\d+) days played\)$/))) {
      out.billShare = { name: m[1], days: m[2] };
    } else if ((m = r.match(/^played (.+) in SF$/))) {
      out.chips.push({ text: `Played ${m[1]} (SF)` });
    } else if ((m = r.match(/^\+(\d+) more dates? nearby$/))) {
      out.chips.push({ dates: true, text: `+${m[1]} more date${m[1] === "1" ? "" : "s"}` });
    } else if ((m = r.match(/^listeners growing ([+-][\d.]+%)\/week over (\d+) weeks$/))) {
      out.chips.push({ text: `Growing ${m[1]}/wk`, hot: true });
    } else {
      out.other.push(r);
    }
  }
  return out;
}

const ICONS = {
  star: '<svg viewBox="0 0 16 16" aria-hidden="true"><path style="fill:none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" d="M8 1.6l1.9 4.1 4.5.5-3.4 3 1 4.4L8 11.4l-4 2.2 1-4.4-3.4-3 4.5-.5z"/></svg>',
  starOn: '<svg viewBox="0 0 16 16" aria-hidden="true"><path stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" d="M8 1.6l1.9 4.1 4.5.5-3.4 3 1 4.4L8 11.4l-4 2.2 1-4.4-3.4-3 4.5-.5z"/></svg>',
  hide: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" style="fill:none" stroke="currentColor" stroke-width="1.4"/><path stroke="currentColor" stroke-width="1.4" stroke-linecap="round" d="M3.8 12.2l8.4-8.4"/></svg>',
  music: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 2.5v7.8a2.5 2.5 0 1 0 1.5 2.3V5.2l5-1.1v4.7a2.5 2.5 0 1 0 1.5 2.3V1.6z"/></svg>',
  youtube: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M15.2 4.3a2 2 0 0 0-1.4-1.4C12.6 2.6 8 2.6 8 2.6s-4.6 0-5.8.3A2 2 0 0 0 .8 4.3 21 21 0 0 0 .5 8a21 21 0 0 0 .3 3.7 2 2 0 0 0 1.4 1.4c1.2.3 5.8.3 5.8.3s4.6 0 5.8-.3a2 2 0 0 0 1.4-1.4A21 21 0 0 0 15.5 8a21 21 0 0 0-.3-3.7zM6.5 10.3V5.7L10.4 8z"/></svg>',
};

let digest;
// Your rooms: shows at the rooms you follow, scored by rooms.js. Following filters; it never adds to a score.
const rooms = { byRoom: new Map(), full: true, ctx: null, followed: [], room: FOLLOWED, all: false, names: new Map() };
const titleCase = (s) => s.replace(/(^|\s)\w/g, (c) => c.toUpperCase()); // "lee's palace" -> "Lee's Palace"

async function getJSON(url, fallback) {
  try { const r = await fetch(url, { cache: "no-store" }); return r.ok ? await r.json() : fallback; } catch { return fallback; }
}

async function load() {
  let demo = false;
  const [real, research, caps, tracks] = await Promise.all([
    getJSON("data/digest.json", null),
    getJSON("data/venue_research.json", null),
    getJSON("data/toronto_capacity.json", {}),
    isV2 ? getJSON("v2/tracks.json", {}) : null,
  ]);
  if (isV2) listening.tracks = tracks;
  digest = real;
  if (!digest) {
    digest = await getJSON("data/demo.json", {});
    demo = true;
  }
  setCaps(caps);
  Object.assign(rooms, roomsByKey(digest), { ctx: showContext(digest, research), followed: Yours.rooms(store.get(ROOMS_KEY, DEFAULT_ROOMS)) });
  if (isV2) {
    const url = new URL(location.href);
    const requested = url.searchParams.get("room");
    if (requested && rooms.byRoom.has(requested) && currentTab() === "rooms") {
      rooms.room = requested;
      url.searchParams.delete("room");
      history.replaceState(null, "", url);
    }
  }
  // Rooms with no upcoming shows still need to be findable, or one unfollowed while it's quiet
  // can never be followed again: the starter rooms, every Toronto room with a known capacity,
  // and every room ever followed.
  // Names come lowercased from those lists, so take the real spelling ("RBC Amphitheatre")
  // from the research data where it has one.
  // Old names (Budweiser Stage) map to the current key, but never lend it their spelling.
  const spelled = new Map((research?.toronto_venues || []).filter((v) => baseKey(v.name) === roomKey(v.name))
    .map((v) => [roomKey(v.name), v.name.trim()]));
  for (const name of [...DEFAULT_ROOMS, ...Object.keys(caps || {}), ...store.get(ROOMS_KNOWN_KEY, []), ...rooms.followed]) {
    const k = roomKey(name);
    if (!rooms.names.has(k)) rooms.names.set(k, spelled.get(k) || titleCase(baseKey(name) === k ? name.trim() : k));
  }
  const s = digest.stats || {};
  // "Updated Mon 6:01 AM": the weekday says whether today's run has landed.
  const updated = new Date(digest.generated_at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
  // Listener growth needs 4 weeks of daily snapshots (velocity_min_weeks); count up to it, then drop the note.
  const growth = s.snapshot_days < GROWTH_DAYS ? ` · Growth tracking: day ${fmtNum(s.snapshot_days)} of ${GROWTH_DAYS}` : "";
  document.getElementById("meta").textContent =
    `Updated ${updated} · ${fmtNum(s.events)} upcoming shows checked against ${fmtNum(s.known_artists)} bands you know${growth}`;
  if (demo) {
    const b = document.getElementById("banner");
    b.innerHTML = "<div>Showing <strong>demo data</strong> with made-up bands. The real digest appears after the first pipeline run.</div>";
    b.hidden = false;
  }
  select(currentTab());
  // The shared copy may differ from this browser's last one (another device saved since).
  Yours.load().then(() => {
    rooms.followed = Yours.rooms(rooms.followed);
    select(currentTab());
    const url = new URL(location.href);
    const artist = url.searchParams.get("artist");
    if (isV2 && artist && currentTab() === "discover") {
      const name = [...document.querySelectorAll("#list .artist")].find(n => n.textContent === artist);
      if (name) name.scrollIntoView({block: "center"});
      else toast("This pick is no longer available.");
      url.searchParams.delete("artist");
      history.replaceState(null, "", url);
    }
  });
}

// The tab is in the address (#rooms), so a link can open one; otherwise the last tab used.
const currentTab = () => {
  const h = location.hash.slice(1);
  if (TABS.includes(h)) return h;
  const t = store.get(TAB_KEY, null);
  return TABS.includes(t) ? t : isV2 ? "discover" : TIERS[0];
};
window.addEventListener("hashchange", () => { if (TABS.includes(location.hash.slice(1)) && digest) select(location.hash.slice(1)); });

function sorted(picks) {
  const by = sortSel.value;
  const list = [...picks];
  const cmp = {
    date: (a, b) => a.event.starts_at.localeCompare(b.event.starts_at) || (a.showTier ? 0 : b.score - a.score),
    venue: (a, b) => a.event.venue.name.localeCompare(b.event.venue.name) || a.event.starts_at.localeCompare(b.event.starts_at),
    artist: (a, b) => a.artist.localeCompare(b.artist, undefined, { sensitivity: "base" }),
  }[by];
  return cmp ? list.sort(cmp) : list; // "score": the digest is already in best-match order
}

function sortKey(tier) {
  return isV2 ? `nbt.v2.${tier}.sort` : SORT_KEY;
}

function select(tier) {
  const settings = isV2 && (tier === "settings" || preferences.routes.includes(tier));
  const personal = settings || ["saved", "following", "history"].includes(tier);
  const showing = isV2 && SHOW_TABS.includes(tier);
  if (isV2) {
    for (const link of document.querySelectorAll(".foot-pages [data-page]")) {
      const page = link.dataset.page;
      if (page === (personal ? "saved" : showing ? "shows" : tier)) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
      if (page === "shows" && showing) link.hash = tier;
      if (page !== "explore") link.onclick = e => {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        tabs.querySelector(`[data-tier="${page}"]`).click();
        window.scrollTo(0, 0);
      };
    }
    yourFilters.hidden = !personal;
    const gear = yourFilters.querySelector("a");
    if (settings) gear.setAttribute("aria-current", "page");
    else gear.removeAttribute("aria-current");
    for (const b of yourFilters.querySelectorAll("button")) {
      b.setAttribute("aria-pressed", b.dataset.tier === tier);
    }
    showFilters.hidden = !showing;
    if (showing) store.set(SHOW_KEY, tier);
    for (const b of showFilters.querySelectorAll("button")) {
      b.setAttribute("aria-pressed", b.dataset.tier === tier);
    }
  }
  for (const b of tabs.querySelectorAll("button")) {
    const on = b.dataset.tier === (personal ? "saved" : showing ? "shows" : tier);
    b.setAttribute(isV2 ? "aria-pressed" : "aria-selected", on);
    if (on) b.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  store.set(TAB_KEY, tier);
  if (location.hash.slice(1) !== tier) history.replaceState(null, "", `${location.pathname}${location.search}#${tier}`);
  const list = document.getElementById("list");
  list.replaceChildren();
  document.getElementById("toolbar").hidden = personal;
  document.getElementById("roombar").hidden = tier !== "rooms";
  document.getElementById("follow").hidden = true;
  const notice = isV2 && shortlist.updateNotice(tier);
  if (personal) return shortlist.render(list, tier, notice);
  const discovering = tier === "discover";
  if (nbtOption) nbtOption.hidden = nbtOption.disabled = !discovering;
  const defaultSort = discovering ? "nbt" : showing && tier !== "rooms" ? "date" : "score";
  sortSel.value = store.get(sortKey(tier), defaultSort);
  if (tier === "rooms") return renderRooms(list);
  const picks = (discovering || tier === "discoveries" ? discoveryPicks() : tier === "soon" ? soonPicks() : digest.picks?.[tier] || []).filter(visible);
  const count = `${picks.length} pick${picks.length === 1 ? "" : "s"}`;
  document.getElementById("count").textContent = showing && tier === "soon" ? "Next 7 days" : count;
  if (showing && tier === "soon") return renderWeek(list, picks);
  if (!picks.length) return list.append(el("p", "empty", EMPTY[tier]));
  if (tier === "discover" && !picks.some(p => p.tier === "next_big_thing")) {
    list.append(el("p", "empty", "No Next big thing picks today. Showing You’d probably like."));
  }
  sorted(picks).forEach((p) => list.append(renderPick(p)));
}

// Compare the displayed scores because the two raw scales differ.
function discoveryPicks() {
  const picks = ["next_big_thing", "would_like"]
    .flatMap(tier => digest.picks?.[tier] || [])
    .map(p => ({ ...p, showTier: true }));
  // Keep the digest's ranked groups intact unless a combined sort is requested.
  if (sortSel.value === "nbt") return picks;
  return picks.sort((a, b) => scoreOf10(b.tier, b.score) - scoreOf10(a.tier, a.score));
}

function renderWeek(list, picks) {
  const first = localDay(0), last = localDay(6);
  const followed = shortlist.matches().filter(ev => ev.starts_at.slice(0, 10) <= last
    && !picks.some(p => p.event.id === ev.id));
  const extras = rooms.followed.flatMap(key => rooms.byRoom.get(key)?.rows || [])
    .filter(row => {
      const day = row.starts_at.slice(0, 10);
      return day >= first && day <= last && !pickFor(row) && !followed.some(ev => ev.id === row.id);
    })
    .map(showItem).filter(visible)
    .sort((a, b) => b.score - a.score);
  if (!extras.length && !picks.length && !followed.length) return list.append(el("p", "empty", EMPTY.soon));
  const section = (title, items) => {
    const heading = el("h2", "week-title", title);
    heading.append(el("span", "", items.length));
    list.append(heading);
    sorted(items).forEach(p => list.append(renderPick(p)));
  };
  if (picks.length) section("Your picks", picks);
  else if (!followed.length) list.append(el("p", "muted small", "No personal picks in the next 7 days."));
  if (followed.length) shortlist.showDates(list, followed, "Artists you follow");
  if (extras.length) section(picks.length ? "Also playing at your rooms" : "Playing at your rooms", extras);
}

// V2 includes today and the following six calendar days. V1 keeps its two-day window.
function soonPicks() {
  const days = Array.from({ length: isV2 ? 7 : 2 }, (_, i) => localDay(i));
  return TIERS.flatMap((tier) => digest.picks?.[tier] || [])
    .filter((p) => days.includes(p.event.starts_at.slice(0, 10)))
    .sort((a, b) => {
      const day = isV2 ? 0 : a.event.starts_at.slice(0, 10).localeCompare(b.event.starts_at.slice(0, 10));
      return day || scoreOf10(b.tier, b.score) - scoreOf10(a.tier, a.score);
    })
    .map((p) => ({ ...p, soon: true }));
}

// Follow / Hide, shared across devices through yours.js. Follow is a watchlist; Hide is for good.
function voteOf(p) {
  return Yours.band(p.artist);
}

// A band hidden in this visit stays as a one-line "Hidden · Undo" row until the page is
// reloaded, so a mis-tap can be undone; after that it's gone (undo on the Yours page).
const justHidden = new Set();
const visible = (p) => voteOf(p) !== "hide" || justHidden.has(keyOf(p.artist));

function setVote(p, v) {
  Yours.setBand(p.artist, v, p.tier === "rooms" ? undefined : p.tier);
  if (isV2) shortlist.updateNotice(currentTab());
  if (voteOf(p) === "hide") justHidden.add(keyOf(p.artist));
}

function renderPick(p) {
  return voteOf(p) === "hide" ? renderCollapsed(p) : p.show ? renderShowCard(p) : renderCard(p);
}

function replaceWith(node, p) {
  const next = renderPick(p);
  node.replaceWith(next);
  next.querySelector("button")?.focus();
}

function renderCollapsed(p) {
  const node = document.getElementById("collapsed").content.firstElementChild.cloneNode(true);
  node.querySelector(".c-date").textContent = fmtDate(p.event.starts_at);
  node.querySelector(".c-artist").textContent = p.artist;
  node.querySelector(".undo").addEventListener("click", () => { setVote(p, null); replaceWith(node, p); });
  return node;
}

function fillDate(node, iso) {
  const d = new Date(iso);
  if (isNaN(d)) return;
  node.querySelector(".dow").textContent = d.toLocaleDateString(undefined, { weekday: "short" });
  node.querySelector(".day").textContent = d.getDate();
  node.querySelector(".mon").textContent = d.toLocaleDateString(undefined, { month: "short" });
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - today) / 86400000);
  node.querySelector(".rel").textContent = days === 0 ? "Tonight" : days === 1 ? "Tmrw" : "";
}

function renderCard(p) {
  const node = document.getElementById("card").content.firstElementChild.cloneNode(true);
  const info = parseReasons(p.reasons);
  const ev = p.event;
  fillDate(node, ev.starts_at);

  // Header: artist + strength (pips, label, raw score)
  node.querySelector(".artist").textContent = p.artist;
  const lvl = strengthOf(p.tier, p.score);
  node.classList.toggle("strong", lvl.pips === 3);
  node.querySelectorAll(".pips i").forEach((i, n) => i.classList.toggle("on", n < lvl.pips));
  node.querySelector(".label").textContent = lvl.label;
  node.querySelector(".score").textContent = lvl.n.toFixed(1);
  node.querySelector(".strength").title = `${lvl.n.toFixed(1)} out of 10 · raw score ${p.score.toFixed(3)}`;

  // Where: venue · capacity · region (if not Toronto) · lineup role
  const where = node.querySelector(".where");
  where.append(el("span", "venue", venueName(ev.venue.name)));
  const cap = info.venueCap ?? ev.venue.capacity;
  if (cap) where.append(` · ~${cap.toLocaleString()} cap`);
  if (ev.region && ev.region !== "Toronto") where.append(" · ", el("span", "region", ev.region));
  const others = ev.lineup.filter((a) => a !== p.artist);
  if (info.billShare) where.append(` · with ${info.billShare.name} (you've played them ${info.billShare.days} days)`);
  else if (others.length && ev.lineup[0] !== p.artist) where.append(` · opening for ${ev.lineup[0]}`);
  else if (others.length) where.append(` · with ${others.join(", ")}`);

  // Chips: the scannable facts, led by the tier on Soon
  const chips = node.querySelector(".chips");
  if (p.soon || p.showTier) chips.append(el("li", "hot", TIER_NAMES[p.tier]));
  const listeners = p.listeners ?? info.listeners;
  if (listeners != null && p.tier !== "know") chips.append(el("li", null, `${fmtCompact(listeners)} listeners`));
  for (const c of info.chips) {
    const chip = el("li", c.hot ? "hot" : null, c.text);
    chips.append(chip);
    if (isV2 && c.dates) shortlist.moreDates(node, p, chip);
  }

  // Why: similarity (with weights), tags, bill sharing, anything unparsed
  const why = node.querySelector(".why");
  for (const w of info.why) {
    const li = el("li");
    if (w.kind === "similar") {
      li.append(el("span", "k", "Similar to "));
      w.pairs.forEach((x, i) => {
        if (i) li.append(", ");
        li.append(x.name, el("span", "w", x.w));
      });
    } else if (w.kind === "tags") {
      li.append(el("span", "k", "Tags: "), w.tags.join(" · "));
    } else {
      li.textContent = w.text;
    }
    why.append(li);
  }
  for (const t of info.other) why.append(el("li", null, t));

  fillFoot(node, p);
  if (isV2 && currentTab() === "discover") listening.decorate(node, p);
  return node;
}

// Listen links. The artist's own page when MusicBrainz knows it (pick.listen, nbt/links.py):
// Bandcamp, then SoundCloud, then a SoundCloud search; a page opens straight in the SoundCloud
// app, a search bounces through Safari. YouTube: the channel, else a search. Never Spotify:
// it scrobbles, and sampling a band would make it "known".
function listenTargets(artist, listen) {
  const L = listen || {};
  const enc = encodeURIComponent(artist);
  const music = L.bandcamp ? [L.bandcamp, "Bandcamp"]
    : L.soundcloud ? [L.soundcloud, "SoundCloud"]
    : [`https://soundcloud.com/search/sounds?q=${enc}`, "SoundCloud"]; // /search/sounds: the app hands it to the browser, which searches
  return [
    [music[0], ICONS.music, music[1]],
    [L.youtube || `https://www.youtube.com/results?search_query=${enc}`, ICONS.youtube, "YouTube"],
  ];
}

// Footer: listen links, tickets, votes
function fillFoot(node, p) {
  const ev = p.event;
  const listen = node.querySelector(".listen");
  for (const [href, icon, label] of listenTargets(p.artist, p.listen || (p.pick && norm(p.pick.artist) === norm(p.artist) ? p.pick.listen : null))) {
    const a = el("a");
    Object.assign(a, { href, target: "_blank", rel: "noopener", title: `${p.artist} on ${label}` });
    a.innerHTML = icon;
    a.append(el("span", "txt", label));
    listen.append(a);
  }
  const tickets = node.querySelector(".tickets");
  if (ev.url) tickets.href = ev.url; else tickets.remove();

  // Icons, with the word beside them on wider screens (as the listen links do). A short
  // message says what Follow did; Hide's "Hidden · Undo" row says what it did.
  const label = (b) => {
    const following = voteOf(p) === "follow";
    const [icon, text] = b.dataset.v === "follow"
      ? [following ? ICONS.starOn : ICONS.star, following ? "Following" : "Follow"]
      : [ICONS.hide, "Hide"];
    b.innerHTML = icon;
    b.append(el("span", "txt", text));
    b.setAttribute("aria-label", `${text} ${p.artist}`);
    b.title = b.dataset.v === "follow" ? (following ? `Following ${p.artist}` : `Follow ${p.artist}`) : `Hide ${p.artist}`;
    b.setAttribute("aria-pressed", voteOf(p) === b.dataset.v);
  };
  node.querySelectorAll("button[data-v]").forEach((b) => {
    label(b);
    b.addEventListener("click", () => {
      setVote(p, b.dataset.v);
      if (voteOf(p) === "hide") return replaceWith(node, p);
      node.querySelectorAll("button[data-v]").forEach(label);
      if (b.dataset.v === "follow") toast(voteOf(p) === "follow" ? `★ Following ${p.artist} · see Yours` : `No longer following ${p.artist}`);
    });
  });
  if (isV2 && ev.id) shortlist.attach(node, ev, p.artist);
}

// A short message at the bottom of the screen.
let toastTimer;
function toast(text) {
  let t = document.getElementById("toast");
  if (!t) {
    t = el("div", "toast");
    t.id = "toast";
    t.setAttribute("role", "status");
    document.body.append(t);
  }
  t.textContent = text;
  t.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("on"), 2600);
}

// ---------- Your rooms ----------
// Every upcoming show at the rooms you follow, as the same cards as the tiers. A show is
// scored by rooms.js (best act's taste + bonuses); when it is also one of today's picks,
// the card says which tier, and a Strong pick keeps its pink edge.

const TIER_NAMES = { next_big_thing: "Next big thing", would_like: "You'd probably like", know: "Bands you know" };
let showPicks; // today's picks by event id + artist, best tier first

function pickFor(row) {
  if (!showPicks) {
    showPicks = new Map();
    for (const tier of TIERS) for (const p of digest.picks?.[tier] || []) {
      const k = `${p.event.id}|${norm(p.artist)}`;
      if (!showPicks.has(k)) showPicks.set(k, p);
    }
  }
  const found = row.acts.map((a) => showPicks.get(`${row.id}|${norm(a.artist)}`)).filter(Boolean);
  return found.sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier))[0];
}

// A calendar row as a pick-shaped object, so sorting, votes and the card footer work as on the tiers.
function showItem(row) {
  const head = row.acts[0];
  return {
    show: scoreShow(row, rooms.ctx), row, pick: pickFor(row),
    artist: head.artist, listeners: head.listeners, tier: "rooms",
    event: { id: row.id, starts_at: row.starts_at, url: row.url, venue: row.venue, region: row.region, lineup: row.acts.map((a) => a.artist) },
    get score() { return this.show.score; },
  };
}

function renderRooms(list) {
  renderRoomChips();
  const all = rooms.room === FOLLOWED;
  const keys = all ? rooms.followed : rooms.room === EVERY ? [...rooms.byRoom.keys()] : [rooms.room];
  const items = keys.flatMap((k) => rooms.byRoom.get(k)?.rows || []).map(showItem).filter(visible)
    .sort((a, b) => b.score - a.score || a.event.starts_at.localeCompare(b.event.starts_at));
  const count = document.getElementById("count");
  count.textContent = `${items.length} show${items.length === 1 ? "" : "s"}`;
  if (!all && rooms.room !== EVERY) {
    const following = rooms.followed.includes(rooms.room);
    const btn = document.getElementById("follow");
    btn.hidden = false;
    btn.textContent = following ? "★ Following" : "☆ Follow";
    btn.setAttribute("aria-pressed", following);
  }
  if (!rooms.full) list.append(el("p", "muted small", "Showing only shows that made your picks. Every show at each room appears after the next daily update."));
  if (!items.length) return list.append(el("p", "empty", all && !rooms.followed.length ? "You don't follow any rooms yet. Pick one under “Another room…” and follow it." : EMPTY.rooms));
  const shown = sorted(items).slice(0, rooms.all ? Infinity : ROOM_LIMIT);
  shown.forEach((p) => list.append(renderPick(p)));
  if (items.length > shown.length) {
    const more = el("button", "more", `Show all ${items.length} shows`);
    more.type = "button";
    more.addEventListener("click", () => { rooms.all = true; select("rooms"); });
    list.append(more);
  }
}

// A venue as billed, unless that name is an alias for a room ("Sneaky Dee's Concert Venue").
const venueName = (name) => { const k = roomKey(name); return (k !== baseKey(name) && rooms.names.get(k)) || name; };

// A room's display name: as Ticketmaster bills it, unless that name is an alias for the room
// ("Sneaky Dee's Concert Venue"), in which case the room's own name.
function roomName(k) {
  const r = rooms.byRoom.get(k);
  if (r && baseKey(r.name) === k) return r.name.trim();
  return rooms.names.get(k) || (r ? r.name.trim() : titleCase(k));
}

function renderRoomChips() {
  const box = document.getElementById("roomchips");
  box.replaceChildren();
  const chip = (key, label, n) => {
    const b = el("button", "roomchip", label);
    b.type = "button";
    b.setAttribute("aria-pressed", rooms.room === key);
    b.append(el("span", "n", ` ${n}`));
    b.addEventListener("click", () => pickRoom(key));
    box.append(b);
  };
  const size = (k) => rooms.byRoom.get(k)?.rows.length || 0;
  chip(FOLLOWED, "Followed rooms", rooms.followed.reduce((n, k) => n + size(k), 0));
  for (const k of rooms.followed) {
    const r = rooms.byRoom.get(k);
    // Short names keep the chips to fewer lines on a phone: "Phoenix Concert Theatre" → "Phoenix".
    chip(k, roomName(k).replace(/^The /, "").replace(/ (Concert Theatre|Tavern)$/, ""), size(k));
  }
  // Every other room, with "All rooms" first. A room picked here shows as the select's value.
  const sel = el("select", "roomadd");
  sel.setAttribute("aria-label", "Another room");
  sel.append(new Option("Another room…", ""));
  sel.append(new Option(`All rooms (${[...rooms.byRoom.keys()].reduce((n, k) => n + size(k), 0)})`, EVERY));
  // "Venue TBA" is Ticketmaster's placeholder, not a room: its shows still count in All rooms.
  [...rooms.byRoom.entries()].filter(([k]) => !rooms.followed.includes(k) && !/^venue tba\b/.test(k))
    .sort((a, b) => a[1].name.localeCompare(b[1].name))
    .forEach(([k, r]) => sel.append(new Option(`${roomName(k)} (${r.rows.length})`, k)));
  const quiet = [...rooms.names].filter(([k]) => !rooms.byRoom.has(k) && !rooms.followed.includes(k))
    .sort((a, b) => a[1].replace(/^The /, "").localeCompare(b[1].replace(/^The /, "")));
  if (quiet.length) {
    const group = el("optgroup");
    group.label = "No shows right now";
    quiet.forEach(([k, name]) => group.append(new Option(name, k)));
    sel.append(group);
  }
  sel.addEventListener("change", () => { if (sel.value) pickRoom(sel.value); });
  if (rooms.room !== FOLLOWED && !rooms.followed.includes(rooms.room)) sel.value = rooms.room;
  box.append(sel);
}

function pickRoom(key) {
  rooms.room = key;
  rooms.all = false;
  select("rooms");
}

function renderShowCard(p) {
  const node = document.getElementById("card").content.firstElementChild.cloneNode(true);
  const { show, pick, event: ev } = p;
  fillDate(node, ev.starts_at);
  node.querySelector(".artist").textContent = p.artist;

  // Strength: the show score on its own scale (SCALES.rooms in ladder.js); weak matches get the number
  // only. The pink edge stays a Strong *pick*'s, so pink keeps meaning the same thing.
  const lvl = strengthOf("rooms", show.score);
  if (lvl.n >= 1) {
    node.querySelectorAll(".pips i").forEach((i, n) => i.classList.toggle("on", n < lvl.pips));
    node.querySelector(".label").textContent = lvl.label;
  } else {
    node.querySelector(".pips").remove();
    node.querySelector(".label").remove();
  }
  node.classList.toggle("strong", !!pick && strengthOf(pick.tier, pick.score).pips === 3);
  const score = node.querySelector(".score");
  score.textContent = lvl.n.toFixed(1);
  node.querySelector(".strength").title = `${lvl.n.toFixed(1)} out of 10 · taste ${show.taste.toFixed(2)} + bonuses ${show.bonus.toFixed(2)}`;

  // Where: venue · capacity · region (if not Toronto) · the rest of the bill
  const where = node.querySelector(".where");
  where.append(el("span", "venue", venueName(ev.venue.name)));
  if (ev.venue.capacity) where.append(` · ~${ev.venue.capacity.toLocaleString()} cap`);
  if (ev.region && ev.region !== "Toronto") where.append(" · ", el("span", "region", ev.region));
  // When an opener drives the score, name it in bold: that's who to get there early for.
  if (ev.lineup.length > 1) {
    where.append(" · with ");
    ev.lineup.slice(1).forEach((a, i) => {
      if (i) where.append(", ");
      where.append(a === show.best?.artist ? el("span", "lead", a) : a);
    });
  }

  // Chips: which tier picked it (if any), then listeners
  const chips = node.querySelector(".chips");
  if (pick) chips.append(el("li", "hot", pick.artist === p.artist ? TIER_NAMES[pick.tier] : `${pick.artist}: ${TIER_NAMES[pick.tier]}`));
  if (p.listeners != null) chips.append(el("li", null, `${fmtCompact(p.listeners)} listeners`));

  // Why: the taste behind the score (with weights), then each bonus and its weight
  const why = node.querySelector(".why");
  const best = show.best;
  if (best?.why) {
    const li = el("li");
    const lead = best.artist === p.artist ? "" : `${best.artist}: `;
    const w = parseReasons([best.why]).why[0];
    if (w?.kind === "similar") {
      li.append(el("span", "k", `${lead}Similar to `));
      w.pairs.forEach((x, i) => { if (i) li.append(", "); li.append(x.name, el("span", "w", x.w)); });
    } else if (w?.kind === "tags") {
      li.append(el("span", "k", `${lead}Tags: `), w.tags.join(" · "));
    } else {
      li.append(lead + best.why);
    }
    why.append(li);
  }
  if (show.bonuses.length) {
    const li = el("li");
    li.append(el("span", "k", "Bonus: "));
    show.bonuses.forEach((b, i) => { if (i) li.append(", "); li.append(b.text, el("span", "w", `+${b.w.toFixed(2)}`)); });
    why.append(li);
  }

  fillFoot(node, p);
  return node;
}

const sortSel = document.getElementById("sort");
sortSel.addEventListener("change", () => {
  store.set(sortKey(currentTab()), sortSel.value);
  select(currentTab());
});

function navigate(e) {
  let tier = e.target.closest("button")?.dataset.tier;
  if (!tier || !digest) return;
  if (tier === "shows") {
    const last = store.get(SHOW_KEY, "soon");
    tier = SHOW_TABS.includes(last) ? last : "soon";
  }
  const stuck = tabbar.getBoundingClientRect().top <= 0;
  select(tier);
  // If the tab bar is frozen at the top, start the new tab's list just under it, not mid-way.
  if (stuck) window.scrollTo({ top: tabbarMark.getBoundingClientRect().top + window.scrollY });
}
tabs.addEventListener("click", navigate);
showFilters?.addEventListener("click", navigate);
yourFilters?.addEventListener("click", navigate);

// Where the tab bar rests before it sticks: an empty marker just above it never moves.
const tabbar = document.getElementById("tabbar");
const tabbarMark = document.getElementById("tabbar-mark");

document.getElementById("follow").addEventListener("click", () => {
  const k = rooms.room;
  rooms.followed = rooms.followed.includes(k) ? rooms.followed.filter((x) => x !== k) : [...rooms.followed, k];
  Yours.setRooms(rooms.followed);
  const known = store.get(ROOMS_KNOWN_KEY, []);
  if (!known.includes(k)) store.set(ROOMS_KNOWN_KEY, [...known, k]);
  select("rooms");
});

// Fade + chevron on whichever side of the tab row has more tabs scrolled out of view.
function updateTabEdges() {
  const max = tabs.scrollWidth - tabs.clientWidth;
  tabs.parentElement.classList.toggle("more-left", tabs.scrollLeft > 2);
  tabs.parentElement.classList.toggle("more-right", tabs.scrollLeft < max - 2);
}
tabs.addEventListener("scroll", updateTabEdges, { passive: true });
window.addEventListener("resize", updateTabEdges);
document.fonts?.ready.then(updateTabEdges);
updateTabEdges();
load();
