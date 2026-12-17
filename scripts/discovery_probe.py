"""One-off: why was Animatist (Toronto, St. Anne's Lower Hall, 2027-01-22) not in the digest?

Checks, from a GitHub runner (the sandbox can't reach these hosts): Last.fm's view of the band,
ListenBrainz similar artists, Ticketmaster coverage, the Wavelength listing, one Bandcamp page and
Bandcamp's Subsonic endpoint (unauthenticated ping only). Run by .github/workflows/discovery-probe.yml;
commits nothing.
"""

import json
import os
import re
import time

import requests

from nbt.lastfm import LastFM

UA = "next-big-thing/0.1 (https://github.com/quepol/next-big-thing)"
S = requests.Session()
S.headers["User-Agent"] = UA
BANDS = ["Animatist", "Angine de Poitrine", "Cute Stacks"]


def section(t):
    print(f"\n===== {t} =====", flush=True)


def safe(fn):
    try:
        fn()
    except Exception as e:  # a probe should report, not die
        print("  ERROR", type(e).__name__, e)


def lastfm():
    section("Last.fm")
    fm = LastFM()
    for b in BANDS:
        info = (fm.call("artist.getinfo", artist=b, autocorrect=1) or {}).get("artist", {})
        stats = info.get("stats", {})
        sim = (info.get("similar") or {}).get("tag") or (info.get("similar") or {}).get("artist") or []
        tags = [t["name"] for t in (info.get("tags") or {}).get("tag", [])]
        print(f"- {b}: listeners={stats.get('listeners')} plays={stats.get('playcount')} tags={tags}")
        print(f"  similar in getinfo: {[a['name'] for a in sim] if isinstance(sim, list) else sim}")
        gs = (fm.call("artist.getsimilar", artist=b, autocorrect=1, limit=50) or {}).get("similarartists", {}).get("artist", [])
        print(f"  getsimilar: {len(gs)} artists; first 8: {[a['name'] for a in gs[:8]]}")
    gs = (fm.call("artist.getsimilar", artist="Angine de Poitrine", autocorrect=1, limit=200) or {}).get("similarartists", {}).get("artist", [])
    print("  Animatist in Angine de Poitrine's similar list:", any(a["name"].lower() == "animatist" for a in gs))


def mb_search(name):
    time.sleep(1.1)
    r = S.get("https://musicbrainz.org/ws/2/artist", params={"query": f'artist:"{name}"', "limit": 5, "fmt": "json"}, timeout=30)
    return r.json().get("artists", []) if r.ok else []


def listenbrainz():
    section("MusicBrainz + ListenBrainz similar artists")
    algo = "session_based_days_9000_session_300_contribution_5_threshold_15_limit_50_skip_30"
    for b in BANDS:
        arts = mb_search(b)
        for a in arts[:3]:
            print(f"- MB {b}: {a['name']} score={a.get('score')} {a.get('country')} {a.get('disambiguation','')} {a['id']}")
        if not arts:
            continue
        mbid = arts[0]["id"]
        time.sleep(1.1)
        rel = S.get(f"https://musicbrainz.org/ws/2/artist/{mbid}", params={"inc": "url-rels", "fmt": "json"}, timeout=30)
        if rel.ok:
            urls = [r["url"]["resource"] for r in rel.json().get("relations", []) if r.get("url")]
            print("  urls:", [u for u in urls if "bandcamp" in u or "soundcloud" in u][:4])
        r = S.get("https://labs.api.listenbrainz.org/similar-artists/json", params={"artist_mbids": mbid, "algorithm": algo}, timeout=60)
        print(f"  ListenBrainz similar: HTTP {r.status_code}")
        if r.ok:
            rows = r.json()
            rows = rows if isinstance(rows, list) else rows.get("data", [])
            print(f"  {len(rows)} rows; first 10:", [(x.get("name"), x.get("score")) for x in rows[:10]])
            if b == "Angine de Poitrine":
                print("  Animatist among them:", any("animatist" in (x.get("name") or "").lower() for x in rows))
        else:
            print("  ", r.text[:200])


def ticketmaster():
    section("Ticketmaster (our only event feed)")
    key = os.environ["TICKETMASTER_API_KEY"]
    base = "https://app.ticketmaster.com/discovery/v2"
    for kw in ["Animatist", "Cute Stacks", "Wavelength"]:
        r = S.get(f"{base}/events.json", params={"apikey": key, "keyword": kw, "countryCode": "CA", "size": 5}, timeout=30)
        ev = (r.json().get("_embedded") or {}).get("events", []) if r.ok else []
        print(f"- events keyword={kw!r}: HTTP {r.status_code}, {len(ev)} hits", [(e["name"], e["dates"]["start"].get("localDate")) for e in ev])
    r = S.get(f"{base}/venues.json", params={"apikey": key, "keyword": "St. Anne", "countryCode": "CA", "size": 5}, timeout=30)
    vs = (r.json().get("_embedded") or {}).get("venues", []) if r.ok else []
    print("- venues 'St. Anne':", [(v["name"], v.get("city", {}).get("name"), v["id"]) for v in vs])
    for v in vs:
        r = S.get(f"{base}/events.json", params={"apikey": key, "venueId": v["id"], "size": 10}, timeout=30)
        ev = (r.json().get("_embedded") or {}).get("events", []) if r.ok else []
        print(f"  upcoming at {v['name']}: {len(ev)}", [e["name"] for e in ev][:5])


def wavelength():
    section("Wavelength listing")
    url = "https://www.wavelengthmusic.ca/event/animatist-cute-stacks-wavelength/"
    r = S.get(url, timeout=30)
    print(f"- event page HTTP {r.status_code}, {len(r.text)} bytes")
    blocks = re.findall(r'<script[^>]*application/ld\+json[^>]*>(.*?)</script>', r.text, re.S)
    print(f"  JSON-LD blocks: {len(blocks)}")
    for b in blocks[:3]:
        print("  ", b.strip()[:700].replace("\n", " "))
    print("  feeds:", re.findall(r'<link[^>]+(?:rss|atom|ical)[^>]*>', r.text, re.I)[:3])
    for path in ["/events/", "/events/?ical=1", "/feed/", "/wp-json/tribe/events/v1/events?per_page=5"]:
        u = "https://www.wavelengthmusic.ca" + path
        rr = S.get(u, timeout=30)
        links = set(re.findall(r'/event/[a-z0-9-]+/', rr.text))
        print(f"- {path}: HTTP {rr.status_code}, {len(rr.text)} bytes, {len(links)} event links, type={rr.headers.get('content-type')}")
        if "tribe" in path and rr.ok:
            print("  ", rr.text[:300])


def bandcamp():
    section("Bandcamp")
    r = S.get("https://bandcamp.com/robots.txt", timeout=30)
    print("- robots.txt:", r.status_code, r.text[:400].replace("\n", " | "))
    r = S.get("https://animatist.bandcamp.com/track/space-cadet", timeout=30)
    t = r.text
    print(f"- track page HTTP {r.status_code}, {len(t)} bytes")
    for needle in ["supported by", "also bought", "you may also like", "collected by", "data-tralbum", "recommended-album"]:
        print(f"  {needle!r}: {len(re.findall(needle, t, re.I))}")
    m = re.search(r'supported by.{0,300}', t, re.I | re.S)
    print("  supporters snippet:", re.sub(r"<[^>]+>", " ", m.group(0))[:200] if m else None)
    print("  recs (hrefs in 'recommended' blocks):", re.findall(r'recommended[^"]*"[^>]*href="([^"]+)"', t)[:5])
    section("Bandcamp Subsonic (unauthenticated ping only)")
    for path in ["/rest/ping.view?v=1.16.1&c=probe&f=json", "/rest/ping?v=1.16.1&c=probe&f=json"]:
        rr = S.get("https://bandcamp.com/api/subsonic" + path, timeout=30)
        print(f"- {path}: HTTP {rr.status_code} {rr.headers.get('content-type')} {rr.text[:300]!r}")


for fn in (lastfm, listenbrainz, ticketmaster, wavelength, bandcamp):
    safe(fn)
