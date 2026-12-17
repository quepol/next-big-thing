"""One-off, round 2: how to read Wavelength's listings, Bandcamp's recommendations, what Subsonic wants.

Run by .github/workflows/discovery-probe.yml; commits nothing. Unauthenticated requests only.
"""

import re
import time

import requests

S = requests.Session()
S.headers["User-Agent"] = "next-big-thing/0.1 (https://github.com/quepol/next-big-thing)"
W = "https://www.wavelengthmusic.ca"


def section(t):
    print(f"\n===== {t} =====", flush=True)


def safe(fn):
    try:
        fn()
    except Exception as e:
        print("  ERROR", type(e).__name__, e)


def text_of(html):
    html = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", html, flags=re.S)
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html)).strip()


def wavelength():
    section("Wavelength: event page")
    h = S.get(f"{W}/event/animatist-cute-stacks-wavelength/", timeout=30).text
    print("generator:", re.findall(r'<meta name="generator" content="([^"]+)"', h))
    t = text_of(h)
    i = t.lower().find("animatist")
    print("page text near title:", t[max(0, i - 200):i + 900])
    print("script srcs:", sorted(set(re.findall(r'<script[^>]+src="([^"]+)"', h)))[:15])
    print("inline script hints:", [m for m in ("tribe", "mec-", "eventon", "wp-event", "sugar_calendar", "fullcalendar", "eventbrite") if m in h.lower()])
    print("wp-json links:", re.findall(r'href="([^"]*wp-json[^"]*)"', h)[:5])
    print("outbound ticket links:", [u for u in re.findall(r'href="(https?://[^"]+)"', h) if W not in u and any(k in u for k in ("ticket", "eventbrite", "showpass", "dice", "universe", "tix"))][:5])
    section("Wavelength: events page")
    h = S.get(f"{W}/events/", timeout=30).text
    print("script srcs:", sorted(set(re.findall(r'<script[^>]+src="([^"]+)"', h)))[:15])
    print("all internal hrefs (first 40):", sorted(set(re.findall(r'href="(https://www\.wavelengthmusic\.ca[^"#]*)"', h)))[:40])
    print("text sample:", text_of(h)[:700])
    section("Wavelength: WordPress REST")
    r = S.get(f"{W}/wp-json/", timeout=30)
    print("root:", r.status_code, r.headers.get("content-type"))
    if r.ok:
        try:
            j = r.json()
            print("namespaces:", j.get("namespaces"))
            print("routes with event:", [k for k in j.get("routes", {}) if "event" in k.lower()][:15])
        except ValueError:
            print(r.text[:200])
    for p in ["/wp-json/wp/v2/types", "/wp-json/wp/v2/event?per_page=3", "/wp-json/wp/v2/events?per_page=3"]:
        r = S.get(W + p, timeout=30)
        print(p, r.status_code, r.text[:350].replace("\n", " "))


def bandcamp():
    section("Bandcamp: recommendations on a track page")
    h = S.get("https://animatist.bandcamp.com/track/space-cadet", timeout=30).text
    i = h.find("recommended-album")
    block = h[i - 200:i + 6000]
    anchors = re.findall(r'<a[^>]+class="[^"]*recommended-album[^"]*"[^>]*href="([^"]+)"[^>]*>(.*?)</a>', block, re.S)
    print("anchors via class-first:", len(anchors))
    for m in re.finditer(r'recommended-album', h):
        seg = h[m.start() - 150:m.start() + 450]
        print("  ...", re.sub(r"\s+", " ", seg)[:420])
        break
    names = re.findall(r'class="[^"]*(?:recommended-album-title|recommended-album-artist|recommended-album-info)[^"]*"[^>]*>(.*?)<', h, re.S)
    print("titles/artists:", [re.sub(r"\s+", " ", n).strip() for n in names][:20])
    print("data-recommended / tralbum json keys:", re.findall(r'data-(?:recommended|tralbum|embed)[a-z-]*', h)[:6])
    m = re.search(r'&quot;(?:supporters|thumbs|shown_thumbs)&quot;', h)
    print("supporter JSON present:", bool(m), "| 'more_thumbs_count' =", re.findall(r'&quot;more_thumbs_count&quot;:(\d+)', h)[:2])
    print("supporter fan links:", re.findall(r'href="(https://bandcamp\.com/[^"?]+)"[^>]*class="[^"]*fan', h)[:5], re.findall(r'class="[^"]*fan[^"]*"[^>]*href="(https://bandcamp\.com/[^"?]+)"', h)[:5])
    section("Bandcamp Subsonic: what does it ask for? (no credentials sent)")
    base = "https://bandcamp.com/api/subsonic/rest"
    for ep in ["getOpenSubsonicExtensions", "getLicense", "getArtists", "getStarred2", "getAlbumList2&type=newest", "search3&query=animatist"]:
        r = S.get(f"{base}/{ep.split('&')[0]}?v=1.16.1&c=probe&f=json" + ("&" + ep.split("&", 1)[1] if "&" in ep else ""), timeout=30)
        print(f"- {ep}: HTTP {r.status_code} {r.text[:350]!r}")


def listenbrainz():
    section("ListenBrainz on a bigger band (retrying MusicBrainz)")
    algo = "session_based_days_9000_session_300_contribution_5_threshold_15_limit_50_skip_30"
    for name in ["Angine de Poitrine", "Horse Lords"]:
        arts = []
        for _ in range(4):
            time.sleep(2)
            r = S.get("https://musicbrainz.org/ws/2/artist", params={"query": f'artist:"{name}"', "limit": 3, "fmt": "json"}, timeout=30)
            if r.ok:
                arts = r.json().get("artists", [])
                break
            print(f"  MB {name}: HTTP {r.status_code}, retrying")
        if not arts:
            print(f"- {name}: no MusicBrainz match")
            continue
        a = arts[0]
        print(f"- {name}: MB {a['name']} {a['id']} score={a.get('score')}")
        r = S.get("https://labs.api.listenbrainz.org/similar-artists/json", params={"artist_mbids": a["id"], "algorithm": algo}, timeout=60)
        rows = r.json() if r.ok else []
        rows = rows if isinstance(rows, list) else rows.get("data", [])
        print(f"  ListenBrainz HTTP {r.status_code}, {len(rows)} rows:", [(x.get("name"), x.get("score")) for x in rows[:12]])
        print("  Animatist among them:", any("animatist" in (x.get("name") or "").lower() for x in rows))


for fn in (wavelength, bandcamp, listenbrainz):
    safe(fn)
