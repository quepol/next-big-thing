"""Optional Apple Music embeds for the two Discover tiers."""
import time
from urllib.parse import parse_qs, urlsplit

import requests

from .config import DATA_DIR, SITE_DIR
from .store import Cache, read_json, write_json


def choose(artist, results):
    """Use Apple's result order, skipping ambiguous artists and unavailable songs."""
    matches = [r for r in results if r.get("kind") == "song"
               and r.get("artistName", "").casefold() == artist.casefold()]
    ids = {r.get("artistId") for r in matches}
    if len(ids) != 1 or None in ids:
        return {}
    for song in matches:
        url = urlsplit(song.get("trackViewUrl", ""))
        track = str(song.get("trackId"))
        if (url.scheme == "https" and url.netloc == "music.apple.com"
                and url.path.startswith("/ca/album/") and track.isdigit()
                and parse_qs(url.query).get("i") == [track]
                and song.get("previewUrl") and song.get("trackName")):
            return {"title": song["trackName"], "url": f"https://music.apple.com{url.path}?i={track}"}
    return {}


def resolve(picks, previous, cache_dir):
    hits = Cache(cache_dir / "apple_ca.json", 30)
    misses = Cache(cache_dir / "apple_ca_misses.json", 7)
    artists = dict.fromkeys(p["artist"] for tier in ("next_big_thing", "would_like")
                            for p in picks.get(tier, []))
    tracks = {}
    searches = failures = 0
    offline = False
    for artist in artists:
        key = artist.casefold()
        track = hits.get(key)
        if track is None and not misses.get(key):
            if not offline:
                if searches:
                    time.sleep(3.2)  # Apple's approximate limit is 20 requests/minute.
                searches += 1
                try:
                    response = requests.get("https://itunes.apple.com/search", timeout=8,
                                            params=dict(term=artist, country="CA", entity="song", limit=10))
                    response.raise_for_status()
                    track = choose(artist, response.json()["results"])
                    if track:
                        hits.set(key, track)
                    else:
                        misses.set(key, True)
                except (requests.RequestException, ValueError, KeyError, TypeError, AttributeError) as exc:
                    failures += 1
                    status = getattr(getattr(exc, "response", None), "status_code", None)
                    offline = status in (403, 429) or failures >= 3
            if track is None:  # Transient failure. Don't turn it into a cached miss.
                track = previous.get(artist)
        if track:
            tracks[artist] = track
    hits.save()
    misses.save()
    print(f"Apple Music: {len(tracks)}/{len(artists)} matches, {searches} searches, {failures} errors")
    return tracks


if __name__ == "__main__":
    path = SITE_DIR / "v2" / "tracks.json"
    digest = read_json(SITE_DIR / "data" / "digest.json")
    write_json(path, resolve(digest["picks"], read_json(path, {}), DATA_DIR / "cache"))
