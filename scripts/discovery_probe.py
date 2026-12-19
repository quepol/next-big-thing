"""Do Bandcamp artist recommendations connect the user's top bands to upcoming small-room acts?

For the user's top seeds with a Bandcamp page (from MusicBrainz), read the "<artist> recommends"
block on a release page, then intersect those recommended artists with (a) Wavelength's upcoming
acts and (b) every act on the current Toronto calendar. Also reads the reverse edge: whom the
Wavelength acts recommend. Polite (1 request/second, artist pages only, never /api/). Commits
nothing. Run by .github/workflows/discovery-probe.yml.
"""

import html
import json
import re
import time
from datetime import date, datetime
from urllib.parse import urljoin, urlparse

import requests

from nbt import exclusions
from nbt import history as hist
from nbt.config import CONFIG
from nbt.lastfm import LastFM
from nbt.links import MusicBrainz
from nbt.models import normalize_name
from nbt.pipeline import DIGEST_PATH
from nbt.sources.setlistfm import SetlistFM
from nbt.taste import Taste

W = "https://www.wavelengthmusic.ca"
UA = "next-big-thing/0.1 (https://github.com/quepol/next-big-thing)"
S = requests.Session()
S.headers["User-Agent"] = UA
N_SEEDS = 80
DATE_RE = re.compile(r"([A-Z][a-z]+ \d{1,2}, \d{4}) @")


def get(url):
    time.sleep(1.0)
    try:
        r = S.get(url, timeout=30)
        return r.text if r.ok else ""
    except requests.RequestException:
        return ""


def recs_on(page):
    out = []
    for tag in re.findall(r"<li[^>]*recommended-album[^>]*>", page):
        m = re.search(r'data-artist="([^"]*)"', tag)
        t = re.search(r'data-albumtitle="([^"]*)"', tag)
        if m:
            out.append((html.unescape(m.group(1)), html.unescape(t.group(1)) if t else ""))
    return out


def recommends(bc_url, max_pages=2):
    """Artists this Bandcamp artist recommends, read from up to two of their release pages."""
    base = urlparse(bc_url)
    root = f"{base.scheme}://{base.netloc}"
    path = base.path.strip("/")
    pages = [bc_url] if path.startswith(("album/", "track/")) else []
    if not pages:
        home = get(root + "/music") or get(root)
        links = list(dict.fromkeys(re.findall(r'href="(/(?:album|track)/[^"#?]+)"', home)))
        pages = [urljoin(root, l) for l in links[:max_pages]]
    seen, out = set(), []
    for p in pages[:max_pages]:
        for name, title in recs_on(get(p)):
            if name.lower() not in seen:
                seen.add(name.lower())
                out.append((name, title))
    return out, len(pages)


def text_of(h):
    h = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", h, flags=re.S)
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", h))).strip()


def wavelength_acts(today):
    items = S.get(f"{W}/wp-json/wp/v2/event", params={"per_page": 100, "orderby": "date", "order": "desc",
                                                       "_fields": "link,title"}, timeout=30).json()
    acts = []
    for it in items:
        m = DATE_RE.search(text_of(get(it["link"])))
        if not m or datetime.strptime(m.group(1), "%B %d, %Y").date() < today:
            continue
        t = re.sub(r"[:\-–]\s*Wavelength.*$", "", html.unescape(it["title"]["rendered"]), flags=re.I)
        acts += [a.strip() for a in re.split(r"\s+\+\s+", t) if a.strip()]
    return acts


def main():
    today = date.today()
    lastfm = LastFM()
    history = hist.load()
    excluded, _ = exclusions.effective(history, lastfm, CONFIG.known_min_days)
    loves = exclusions.load_loves()
    attended = {}
    if CONFIG.setlistfm_api_key:
        slm = SetlistFM()
        known = hist.known(history, excluded=excluded)
        attended = {k: v for k, v in slm.attended_artists().items() if k in known or k in loves}
        seen = slm.attended_seen()
    else:
        seen = {}
    print("building taste graph", flush=True)
    taste = Taste(history, lastfm, excluded=excluded, attended=attended, loves=loves, attended_seen=seen)
    known_keys = set(taste.known)

    digest = json.loads(DIGEST_PATH.read_text())
    cal = {}  # act key -> (display name, [(date, venue)])
    for ev in digest["calendar"]:
        for a in ev["acts"]:
            if not a.get("skipped"):
                cal.setdefault(normalize_name(a["artist"]), (a["artist"], []))[1].append((ev["starts_at"][:10], ev["venue"]["name"]))
    wl = wavelength_acts(today)
    wl_keys = {normalize_name(a): a for a in wl}
    print(f"calendar acts (Ticketmaster, Toronto): {len(cal)}; Wavelength acts: {len(wl)}", flush=True)

    mb = MusicBrainz()
    seeds = sorted(taste.seeds, key=lambda k: -taste.weights[k])
    wanted = ["angine de poitrine"] + [s for s in seeds if s != "angine de poitrine"]
    wanted = wanted[:N_SEEDS]
    edges: dict[str, list[tuple[str, float]]] = {}  # recommended key -> [(seed name, seed weight)]
    tried = with_bc = with_recs = 0
    per_seed = {}
    print("\n===== Seeds: Bandcamp page and recommendations =====")
    for key in wanted:
        row = taste.known.get(key)
        if not row:
            print(f"- {key}: not a seed (not in history)")
            continue
        name = row["name"]
        tried += 1
        info = lastfm.artist_info(name) or {}
        links = mb.links(name, info.get("mbid", ""))
        url = links.get("bandcamp")
        if not url:
            print(f"- {name}: no Bandcamp page on MusicBrainz")
            continue
        with_bc += 1
        recs, n_pages = recommends(url)
        per_seed[name] = recs
        if recs:
            with_recs += 1
        print(f"- {name} (w={taste.weights.get(key, 0):.2f}) {url}: {len(recs)} recs from {n_pages} page(s): {[r[0] for r in recs][:6]}", flush=True)
        for rname, _ in recs:
            edges.setdefault(normalize_name(rname), []).append((name, taste.weights.get(key, 0)))
    mb.save()
    print(f"\nseeds tried {tried}; with a Bandcamp page {with_bc}; with recommendations {with_recs}; "
          f"distinct recommended artists {len(edges)}")
    in_known = [k for k in edges if k in known_keys]
    print(f"of those, already known to you (3+ days): {len(in_known)} ({len(in_known) / max(len(edges), 1):.0%})")

    print("\n===== Hits among Wavelength's upcoming acts =====")
    for k, a in wl_keys.items():
        print(f"- {a}: {edges.get(k) or 'no seed recommends them'}")

    print("\n===== Hits among every act on the Toronto calendar (Ticketmaster) =====")
    hits = [(k, edges[k]) for k in cal if k in edges and k not in known_keys]
    print(f"{len(hits)} unknown acts recommended by at least one seed (of {len(cal)} calendar acts)")
    for k, by in sorted(hits, key=lambda x: -sum(w for _, w in x[1])):
        disp, shows = cal[k]
        aff, _ = taste.affinity(disp)
        info = lastfm.artist_info(disp)
        print(f"- {disp}: recommended by {[s for s, _ in by]} | listeners={info['listeners'] if info else 'none'} "
              f"| current affinity={aff:.2f} | {shows[0][0]} {shows[0][1]}")

    print("\n===== Reverse edge: whom the Wavelength acts recommend =====")
    for a in wl:
        info = lastfm.artist_info(a) or {}
        url = mb.links(a, info.get("mbid", "")).get("bandcamp")
        if not url:
            print(f"- {a}: no Bandcamp page on MusicBrainz")
            continue
        recs, _ = recommends(url)
        mine = [r[0] for r in recs if normalize_name(r[0]) in known_keys]
        print(f"- {a} ({url}): recommends {len(recs)}; you already know: {mine}; sample: {[r[0] for r in recs][:6]}", flush=True)
    mb.save()


main()
