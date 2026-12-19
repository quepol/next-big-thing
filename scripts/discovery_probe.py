"""Dry run: score Wavelength's upcoming shows with the real taste model, without touching the picks.

Reads Wavelength's public WordPress API and event pages, builds the same Taste the daily run
builds (committed history, cached Last.fm answers, setlist.fm attended), and prints every act
with its affinity, Last.fm footprint, tags and tier. Commits nothing. Run by
.github/workflows/discovery-probe.yml.
"""

import html
import json
import re
import time
from datetime import date, datetime

import requests

from nbt import exclusions
from nbt import history as hist
from nbt.config import CONFIG
from nbt.lastfm import LastFM
from nbt.models import Event, Venue, normalize_name
from nbt.pipeline import DIGEST_PATH, sf_rooms
from nbt.scoring import score_events
from nbt.sources.setlistfm import SetlistFM
from nbt.taste import GENERIC_TAGS, NOISE_TAGS, Taste

W = "https://www.wavelengthmusic.ca"
S = requests.Session()
S.headers["User-Agent"] = "next-big-thing/0.1 (https://github.com/quepol/next-big-thing)"
# Assumption, from the user's ChatGPT note ("a 350-person room"); not verified.
CAPACITY_GUESS = {"st. anne": 350}
DATE_RE = re.compile(r"([A-Z][a-z]+ \d{1,2}, \d{4}) @ (\d{1,2}:\d{2} [ap]m)\s+(.{0,90})")


def text_of(h):
    h = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", h, flags=re.S)
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", h))).strip()


def acts_from_title(title):
    t = re.sub(r"[:\-–]\s*Wavelength.*$", "", html.unescape(title), flags=re.I).strip()
    t = re.sub(r"^Wavelength Presents:?\s*", "", t, flags=re.I)
    return [a.strip() for a in re.split(r"\s+\+\s+|\s+/\s+", t) if a.strip()]


def wavelength_events(today):
    r = S.get(f"{W}/wp-json/wp/v2/event", params={"per_page": 100, "orderby": "date", "order": "desc",
                                                   "_fields": "id,link,title,date"}, timeout=30)
    items = r.json()
    print(f"Wavelength REST: {len(items)} event posts (newest published first)")
    out, skipped_past = [], 0
    for it in items:
        time.sleep(0.4)
        h = S.get(it["link"], timeout=30).text
        m = DATE_RE.search(text_of(h))
        if not m:
            print("  no date found:", it["link"])
            continue
        d = datetime.strptime(f"{m.group(1)} {m.group(2)}", "%B %d, %Y %I:%M %p")
        if d.date() < today:
            skipped_past += 1
            continue
        vm = re.match(r"^(.*?)\s+\d{2,}\s", m.group(3) + " ")
        venue = (vm.group(1) if vm else m.group(3)).strip()
        out.append({"id": it["id"], "title": html.unescape(it["title"]["rendered"]), "url": it["link"],
                    "starts_at": d.isoformat(timespec="minutes"), "venue": venue, "raw": m.group(3),
                    "acts": acts_from_title(it["title"]["rendered"]), "text": text_of(h)})
    print(f"  upcoming: {len(out)}; already past: {skipped_past}")
    return sorted(out, key=lambda e: e["starts_at"])


def main():
    today = date.today()
    wl = wavelength_events(today)
    print("\n===== Upcoming Wavelength shows (parsed) =====")
    for e in wl:
        print(f"- {e['starts_at']} | {e['venue']!r} | {e['title']} -> {e['acts']}")
        print(f"    raw after date: {e['raw']!r}")

    lastfm = LastFM()
    history = hist.load()
    excluded, _ = exclusions.effective(history, lastfm, CONFIG.known_min_days)
    loves = exclusions.load_loves()
    attended, seen, venues = {}, {}, set()
    if CONFIG.setlistfm_api_key:
        slm = SetlistFM()
        known = hist.known(history, excluded=excluded)
        attended = {k: v for k, v in slm.attended_artists().items() if k in known or k in loves}
        seen, venues = slm.attended_seen(), slm.attended_venue_names()
    print("\nbuilding taste graph (cached Last.fm answers where the cache restored)", flush=True)
    taste = Taste(history, lastfm, excluded=excluded, attended=attended, loves=loves, attended_seen=seen)

    events = []
    for e in wl:
        cap = next((c for k, c in CAPACITY_GUESS.items() if k in e["venue"].lower()), None)
        events.append(Event(id=f"wl-{e['id']}", starts_at=e["starts_at"], venue=Venue(e["venue"], "Toronto", capacity=cap),
                            lineup=e["acts"], url=e["url"], source="wavelength", region="Toronto"))
    picks = score_events(events, history, set(), affinity=taste.affinity, artist_info=lastfm.artist_info,
                         velocity=lambda k, l: None, regions={"Toronto": "all"}, is_noise=taste.is_noise,
                         excluded=excluded, attended_venues=venues or None, sf_rooms=sf_rooms())
    tier_of = {(p.tier, normalize_name(p.artist)): p for p in picks}

    try:
        digest = json.loads(DIGEST_PATH.read_text())
        in_digest = {normalize_name(a["artist"]) for ev in digest["calendar"] for a in ev["acts"]}
    except (OSError, ValueError, KeyError):
        in_digest = set()

    print("\n===== Every act, scored =====")
    rows = []
    for ev in events:
        for name in ev.lineup:
            key = normalize_name(name)
            row = history["artists"].get(key)
            days = row["days"] if row else 0
            if key in excluded:
                rows.append((ev, name, "EXCLUDED", 0, None, [], [], days)); continue
            noise = taste.is_noise(name)
            aff, why = taste.affinity(name)
            info = lastfm.artist_info(name)
            tags = [t for t in lastfm.top_tags(name) if t not in NOISE_TAGS and t not in GENERIC_TAGS][:6]
            tier = next((t for t in ("know", "next_big_thing", "would_like") if (t, key) in tier_of), "-")
            rows.append((ev, name, tier + (" (noise)" if noise else ""), aff, info["listeners"] if info else None, why, tags, days))
    for ev, name, tier, aff, listeners, why, tags, days in rows:
        shared = [t for t in tags if taste.tag_profile.get(t)]
        print(f"{ev.starts_at[:10]} {ev.venue.name[:22]:22} | {name[:30]:30} | tier={tier:22} aff={aff:.2f} "
              f"listeners={listeners if listeners is not None else 'none'} days={days} "
              f"inTM-digest={normalize_name(name) in in_digest}")
        print(f"      why={why} tags={tags} in-your-profile={shared}")

    print("\n===== Summary =====")
    acts = [r for r in rows if r[2] != "EXCLUDED"]
    count = lambda pred: sum(1 for r in acts if pred(r))
    print(f"shows: {len(events)}; acts: {len(rows)}")
    print("know:", count(lambda r: r[2].startswith("know")), "| next_big_thing:", count(lambda r: r[2].startswith("next_big_thing")),
          "| would_like:", count(lambda r: r[2].startswith("would_like")))
    print("acts with affinity >0 but no tier:", [(r[1], round(r[3], 2), r[4]) for r in acts if r[3] > 0 and r[2].startswith("-")])
    print("acts with no Last.fm page:", [r[1] for r in acts if r[4] is None])
    print("acts already visible via Ticketmaster digest:", [r[1] for r in acts if normalize_name(r[1]) in in_digest])
    print("picks:")
    for p in picks:
        print(f"  {p.tier:15} {p.score:.2f} {p.artist} @ {p.event.starts_at[:10]} — {'; '.join(p.reasons)}")


main()
