from datetime import date, datetime, timezone

from nbt import history as hist
from nbt.config import Config
from nbt.models import Event, Venue, haversine_km, normalize_name
from nbt.scoring import calendar, score_events, smallness, venue_bonus
from nbt.snapshots import save_listeners, velocity
from nbt.sources.ticketmaster import _parse_event as parse_tm_event
from nbt.taste import Taste


def uts(y, m, d, h=20):
    return int(datetime(y, m, d, h, tzinfo=timezone.utc).timestamp())


def test_normalize_name():
    assert normalize_name("The Beatles") == normalize_name("beatles")
    assert normalize_name("Florence + The Machine") == "florence the machine"
    assert normalize_name("Simon & Garfunkel") == "simon and garfunkel"
    assert normalize_name("Björk") == "bjork"


def test_haversine_toronto_hamilton():
    assert 55 < haversine_km(43.6532, -79.3832, 43.2557, -79.8711) < 65


def test_ingest_counts_distinct_days_and_is_idempotent():
    h = hist.empty_history()
    plays = [
        {"artist": "Big Thief", "uts": uts(2008, 1, 1)},
        {"artist": "Big Thief", "uts": uts(2008, 1, 1, 21)},  # same day
        {"artist": "Big Thief", "uts": uts(2015, 6, 2)},
        {"artist": "Big Thief", "uts": uts(2026, 3, 3)},
        {"artist": "One-off", "uts": uts(2019, 5, 5)},
    ]
    assert hist.ingest(h, plays) == 5
    assert hist.ingest(h, plays) == 0  # already seen
    bt = h["artists"]["big thief"]
    assert (bt["days"], bt["plays"], bt["first"]) == (3, 4, "2008-01-01")
    assert set(hist.known(h)) == {"big thief"}


def test_ingest_uses_toronto_local_day():
    h = hist.empty_history()
    # 03:00 UTC on Jan 2 is still Jan 1 in Toronto
    hist.ingest(h, [{"artist": "X", "uts": uts(2020, 1, 2, 3)}])
    assert h["artists"]["x"]["first"] == "2020-01-01"


def test_smallness_is_monotonic():
    assert smallness(50, 50_000) == 1.0
    assert smallness(1_000, 50_000) > smallness(10_000, 50_000) > smallness(49_000, 50_000)
    assert smallness(80_000, 50_000) == 0.0


def test_velocity_needs_enough_history(tmp_path):
    today = date(2026, 10, 16)
    save_listeners(date(2026, 10, 1), {"x": 1000}, base=tmp_path)
    assert velocity("x", today, 2000, base=tmp_path) is None  # only 2 weeks
    save_listeners(date(2026, 8, 21), {"x": 1000}, base=tmp_path)
    growth, weeks = velocity("x", today, 2000, base=tmp_path)
    assert weeks == 8 and 0.08 < growth < 0.10  # doubled in 8 weeks ≈ 9%/week


def test_parse_tm_event():
    ev = parse_tm_event({
        "id": "tm001", "name": "Hovvdy", "url": "https://x",
        "dates": {"start": {"localDate": "2026-11-09", "localTime": "20:00:00"}},
        "_embedded": {
            "venues": [{"id": "KovZpZAdt7JA", "name": "Horseshoe Tavern",
                        "city": {"name": "Toronto"},
                        "location": {"latitude": "43.649", "longitude": "-79.401"}}],
            "attractions": [{"name": "Hovvdy"}, {"name": "Christian Lee Hutson"}],
        },
    })
    assert ev.id == "tm:tm001"
    assert ev.starts_at == "2026-11-09T20:00:00"
    assert ev.venue.name == "Horseshoe Tavern"
    assert ev.venue.capacity == 400
    assert ev.lineup == ["Hovvdy", "Christian Lee Hutson"]
    assert ev.source == "ticketmaster"


def test_parse_tm_event_no_attractions_falls_back_to_event_name():
    ev = parse_tm_event({
        "id": "tm002", "name": "Solo Act",
        "dates": {"start": {"localDate": "2026-11-10", "localTime": "21:00:00"}},
        "_embedded": {"venues": [{"id": "KovZ917AqfB", "name": "The Baby G",
                                   "city": {"name": "Toronto"},
                                   "location": {"latitude": "43.65", "longitude": "-79.43"}}]},
    })
    assert ev.lineup == ["Solo Act"]
    assert ev.venue.capacity == 200


def test_event_titles_split_into_acts():
    from nbt.titles import split_title
    cases = {
        "Soft Set w/ Swiims, Away Forward & Seaver": ["Soft Set", "Swiims", "Away Forward", "Seaver"],
        "Class of 91 w/ Nerima, Crowd Surf & Steve Tidy & the Unkempt":
            ["Class of 91", "Nerima", "Crowd Surf", "Steve Tidy & the Unkempt"],
        "SELFISH THINGS (LAST SHOW) with Special Guests Jules is Dead & Seas": ["SELFISH THINGS", "Jules is Dead", "Seas"],
        "Shitkid with Special Guests": ["Shitkid"],
        "Around The Corner Presents: Man Is Five, Mad Iris, Mellow Casualty and Hockey Academy":
            ["Man Is Five", "Mad Iris", "Mellow Casualty", "Hockey Academy"],
        "Mack Geiger - When It's Pouring 2026 Tour": ["Mack Geiger"],
        "Sevalynn Fall Tour 2026 Toronto - Rune, Sevalynn, Afraid.,": ["Rune", "Sevalynn", "Afraid"],
        "NOISE MACHINE Album Release Show - STACKS with Lia Pappas-Kemps and Lila Ravelle":
            ["STACKS", "Lia Pappas-Kemps", "Lila Ravelle"],
        "Aj Christou | 4AM License": ["Aj Christou"],
        "Nitepunk @ Runnymede Hall - Nov 27": ["Nitepunk"],
        "Eelke Kleijn (Live)": ["Eelke Kleijn"],
    }
    for title, acts in cases.items():
        assert split_title(title) == acts, title
    # Left alone: band names with "&", "+" or commas, and things that aren't a lineup.
    for title in ["Shovels & Rope", "Florence + the Machine", "Earth, Wind & Fire", "Dancing with the Stars",
                  "Rock with Love 5 featuring Dwayne Gretzky", "PRACTICALLY HIP TRAGICALLY HIP TRIBUTE SHOW"]:
        assert split_title(title) == [title], title


def test_venue_bonus():
    from nbt.scoring import VENUE_BONUS_MAX, VENUE_BONUS_THRESHOLD
    assert venue_bonus(None) == 0.0
    assert venue_bonus(VENUE_BONUS_THRESHOLD) == 0.0
    assert venue_bonus(VENUE_BONUS_THRESHOLD + 1) == 0.0
    assert venue_bonus(0) == VENUE_BONUS_MAX
    assert venue_bonus(200) > venue_bonus(700) > venue_bonus(1400) > 0


def test_venue_bonus_appears_in_nbt_score_and_reason():
    small_venue_ev = Event(
        id="e1", starts_at="2026-11-01T20:00:00",
        venue=Venue("Baby G", "Toronto", 43.65, -79.43, capacity=200),
        lineup=["Tiny Newcomer"], region="Toronto",
    )
    large_venue_ev = Event(
        id="e2", starts_at="2026-11-01T20:00:00",
        venue=Venue("Scotiabank", "Toronto", 43.64, -79.38, capacity=19800),
        lineup=["Tiny Newcomer"], region="Toronto",
    )
    picks_small = by_artist(run_scoring([small_venue_ev]))
    picks_large = by_artist(run_scoring([large_venue_ev]))
    assert picks_small["Tiny Newcomer"].score > picks_large["Tiny Newcomer"].score
    assert any("small venue" in r for r in picks_small["Tiny Newcomer"].reasons)
    assert not any("small venue" in r for r in picks_large["Tiny Newcomer"].reasons)


# --- scoring end to end with fakes -----------------------------------------

class FakeLastFM:
    SIMILAR = {
        "big thief": [("Tiny Newcomer", 0.9), ("Mid Band", 0.7), ("Adrianne Lenker", 0.95)],
        "adrianne lenker": [("Big Thief", 0.95)],
        "tiny newcomer": [],
        "mid band": [("Big Thief", 0.7)],
    }
    TAGS = {"big thief": {"indie folk": 100, "freak folk": 80, "folk": 70},
            "tag only kid": {"indie folk": 100, "freak folk": 60}}
    INFO = {"tiny newcomer": 2_400, "mid band": 300_000, "big thief": 900_000, "tag only kid": 150, "heard once": 8_000}

    def similar(self, name):
        return self.SIMILAR.get(normalize_name(name), [])

    def top_tags(self, name):
        return self.TAGS.get(normalize_name(name), {})

    def artist_info(self, name):
        n = self.INFO.get(normalize_name(name))
        return {"name": name, "listeners": n} if n is not None else None


def make_history():
    h = hist.empty_history()
    plays = [{"artist": "Big Thief", "uts": uts(2010 + i, 1, 1)} for i in range(10)]
    plays += [{"artist": "Adrianne Lenker", "uts": uts(2018 + i, 2, 1)} for i in range(4)]
    plays += [{"artist": "Heard Once", "uts": uts(2019, 3, 1)}]
    plays.sort(key=lambda p: p["uts"])
    hist.ingest(h, plays)
    return h


def ev(lineup, region="Toronto", day="2026-11-01"):
    return Event(id="e" + lineup[0], starts_at=f"{day}T20:00:00", venue=Venue("Room", "Toronto"),
                 lineup=lineup, region=region)


_TEST_LOVES = {"big thief", "adrianne lenker"}  # pin test seeds to bypass recency decay


def run_scoring(events, cfg=Config(lastfm_user="u", lastfm_api_key="k")):
    h = make_history()
    lfm = FakeLastFM()
    taste = Taste(h, lfm, log=lambda *_: None, loves=_TEST_LOVES)
    return score_events(events, h, hist.loved(h, loves=_TEST_LOVES), taste.affinity, lfm.artist_info,
                        velocity=lambda k, n: None, regions={"Toronto": "all", "Buffalo": "loved"}, cfg=cfg)


def by_artist(picks):
    return {p.artist: p for p in picks}


def test_tiers():
    picks = by_artist(run_scoring([
        ev(["Big Thief", "Tiny Newcomer"]),
        ev(["Mid Band"]),
        ev(["Tag Only Kid"]),
        ev(["Heard Once"]),
    ]))
    assert picks["Big Thief"].tier == "know"
    nbt = picks["Tiny Newcomer"]
    assert nbt.tier == "next_big_thing"
    assert any("similar to Big Thief" in r for r in nbt.reasons)
    assert any("sharing the bill with Big Thief" in r for r in nbt.reasons)
    assert picks["Mid Band"].tier == "would_like"  # too big to be a next big thing
    assert picks["Tag Only Kid"].tier == "next_big_thing"
    assert any("tags match" in r for r in picks["Tag Only Kid"].reasons)
    assert "Heard Once" not in picks  # no similarity evidence


def test_calendar_keeps_every_show_and_act():
    h = make_history()
    lfm = FakeLastFM()
    taste = Taste(h, lfm, log=lambda *_: None, loves=_TEST_LOVES)
    rows = calendar([ev(["Heard Once"], day="2026-11-02"), ev(["Big Thief", "Tiny Newcomer"])],
                    h, taste.affinity, lfm.artist_info, excluded={"tiny newcomer"})
    assert [r["acts"][0]["artist"] for r in rows] == ["Big Thief", "Heard Once"]  # by date
    big, tiny = rows[0]["acts"]
    assert big["days"] == 10 and big["listeners"] == 900_000
    assert tiny == {"artist": "Tiny Newcomer", "skipped": True}
    once = rows[1]["acts"][0]
    assert once["affinity"] == 0 and once["days"] == 1  # no pick, but still on the calendar


def test_out_of_town_only_for_loved_artists():
    picks = run_scoring([ev(["Big Thief", "Tiny Newcomer"], region="Buffalo")])
    assert [p.artist for p in picks] == ["Big Thief"]


def test_loved_blends_rotation_heavy_rotation_and_loves():
    h = hist.empty_history()
    plays = [{"artist": "Old Favourite", "uts": uts(2005 + i, 1, 1)} for i in range(15)]  # last 2019
    plays += [{"artist": "Still Around", "uts": uts(2010 + i, 1, 1, h=21)} for i in range(10)]
    plays += [{"artist": "Still Around", "uts": uts(2025, 5, 1)}]
    plays += [{"artist": "New Obsession", "uts": uts(2025, 1, 1 + i)} for i in range(8)]
    plays += [{"artist": "Dabbling", "uts": uts(2025, 2, 1 + i)} for i in range(7)]
    hist.ingest(h, sorted(plays, key=lambda p: p["uts"]))
    today = date(2026, 10, 26)
    loved = hist.loved(h, top_n=2, excluded=set(), loves=set(), today=today)
    # Top 2 by days: Old Favourite (not played since 2019, out) and Still Around (in).
    # New Obsession has 8 recent days (in); Dabbling has 7 and isn't top 2 (out).
    assert loved == {"still around", "new obsession"}
    assert "old favourite" in hist.loved(h, top_n=2, excluded=set(), loves={"Old Favourite"}, today=today)


def test_out_of_town_loves_artist_needs_no_play_days():
    h = make_history()
    lfm = FakeLastFM()
    taste = Taste(h, lfm, log=lambda *_: None, loves=_TEST_LOVES)
    picks = score_events([ev(["Seen Once Live", "Tiny Newcomer"], region="Buffalo")], h,
                         {"seen once live"}, taste.affinity, lfm.artist_info, velocity=lambda k, n: None,
                         regions={"Buffalo": "loved"}, excluded=set())
    # loved holds a loves.txt artist played on too few days to be known (seen-live-only
    # artists no longer reach loved: the pipeline drops ones you never followed up on).
    assert [(p.artist, p.tier, p.reasons) for p in picks] == [("Seen Once Live", "know", ["one of your favourites"])]


def test_generic_tags_alone_match_nothing():
    class Fm(FakeLastFM):
        TAGS = {**FakeLastFM.TAGS, "big thief": {"indie folk": 100, "indie": 90, "folk": 80},
                "just indie": {"indie": 100, "rock": 60}}
        INFO = {**FakeLastFM.INFO, "just indie": 382}
    t = Taste(make_history(), Fm(), log=lambda *_: None, loves=_TEST_LOVES)
    assert t.affinity("Just Indie") == (0.0, [])  # "indie" is true of half of everything
    class One(Fm):
        TAGS = {**Fm.TAGS, "one tag": {"indie folk": 100}}
    assert Taste(make_history(), One(), log=lambda *_: None, loves=_TEST_LOVES).affinity("One Tag") == (0.0, [])


def test_tags_only_match_needs_two_specific_tags_and_stays_low():
    class Fm(FakeLastFM):
        TAGS = {**FakeLastFM.TAGS, "big thief": {"indie folk": 100, "freak folk": 80, "indie": 90},
                "two tags": {"indie folk": 100, "freak folk": 70, "indie": 100}}
        INFO = {**FakeLastFM.INFO, "two tags": 500}
    t = Taste(make_history(), Fm(), log=lambda *_: None, loves=_TEST_LOVES)
    aff, why = t.affinity("Two Tags")
    assert 0 < aff <= 0.3 and why == ["tags match your taste: indie folk, freak folk"]


def test_next_big_thing_needs_a_small_room_and_taste_evidence():
    from dataclasses import replace
    big = ev(["Tiny Newcomer"])
    big = replace(big, venue=Venue("Meridian Hall", "Toronto", capacity=3191))
    small = replace(ev(["Tiny Newcomer"], day="2026-11-02"), id="e2", venue=Venue("Rivoli", "Toronto", capacity=200))
    picks = run_scoring([big, small])
    tiers = {p.event.venue.name: p.tier for p in picks if p.artist == "Tiny Newcomer"}
    assert tiers == {"Rivoli": "next_big_thing", "Meridian Hall": "would_like"}  # big room: arrived
    # No Last.fm footprint and no taste match: sharing a bill with a known band isn't enough.
    assert "No Footprint" not in {p.artist for p in run_scoring([ev(["Big Thief", "No Footprint"])])}


def test_sf_rooms_add_a_small_bonus():
    h = make_history()
    lfm = FakeLastFM()
    taste = Taste(h, lfm, log=lambda *_: None, loves=_TEST_LOVES)
    score = lambda sf: score_events([ev(["Tiny Newcomer"])], h, set(), taste.affinity, lfm.artist_info,
                                    velocity=lambda k, n: None, regions={"Toronto": "all"}, excluded=set(),
                                    sf_rooms=sf)[0]
    plain, linked = score(None), score({"tiny newcomer": ["Bottom of the Hill"]})
    assert round(linked.score - plain.score, 3) == 0.05
    assert "played Bottom of the Hill in SF" in linked.reasons
    two = score({"tiny newcomer": ["Bottom of the Hill", "Café du Nord"]})
    assert "played Bottom of the Hill and Café du Nord in SF" in two.reasons


def test_dedupe_keeps_earliest_and_counts_dates():
    picks = run_scoring([ev(["Big Thief"], day="2026-12-01"), ev(["Big Thief"], day="2026-11-01")])
    assert len(picks) == 1
    assert picks[0].event.starts_at.startswith("2026-11-01")
    assert "+1 more date nearby" in picks[0].reasons


def test_gather_events_assigns_regions_and_filters(monkeypatch):
    from nbt import pipeline

    class FakeTM:
        def __init__(self):
            self.asked = []

        def city_events(self, region):
            self.asked.append(region.name)
            mk = lambda i, lat, lon, day: Event(f"tm:{region.name}{i}", f"{day}T20:00:00", Venue("V", "C", lat, lon), ["Big Thief"])
            return [
                mk(1, 43.66, -79.40, "2026-11-01"),  # Toronto
                mk(2, 42.89, -78.88, "2026-11-02"),  # Buffalo
                mk(3, 45.50, -73.57, "2026-11-03"),  # Montreal: out of range
                mk(4, 43.66, -79.40, "2027-06-01"),  # beyond lookahead
            ]

        def save(self):
            pass

    tm = FakeTM()
    events = pipeline.gather_events(tm, date(2026, 10, 16), log=lambda *_: None)
    # Every region is fetched, out-of-town ones included (scoring keeps only loved bands there).
    assert tm.asked == [r.name for r in pipeline.CONFIG.regions]
    assert {e.region for e in events} == {"Toronto", "Buffalo"}
    assert all(e.starts_at < "2027" for e in events)

def test_exclusions_file_parsing(tmp_path):
    from nbt import exclusions
    f = tmp_path / "exclude.txt"
    f.write_text("# header\nThe Wiggles\nKidz Bop  # the kids\n\n")
    assert exclusions.load(f) == {"wiggles", "kidz bop"}
    assert exclusions.load(tmp_path / "missing.txt") == set()


def test_kid_tags_ignore_low_weight_tags():
    from nbt.exclusions import kid_tags
    assert kid_tags({"children's music": 100, "pop": 80}) == ["children's music"]
    assert kid_tags({"kids": 5, "indie": 100}) == []
    assert kid_tags({"video game music": 60, "electronic": 100}) == []   # review only
    assert kid_tags({"fnaf": 50}) == ["fnaf"] and kid_tags({"vocaloid": 80}) == ["vocaloid"]


def test_game_tags_are_review_only():
    from nbt.exclusions import game_tags
    assert game_tags({"video game music": 60, "orchestral": 90}) == ["video game music"]


def test_excluded_artist_is_not_a_seed_or_a_pick():
    h = make_history()
    lfm = FakeLastFM()
    excluded = {"big thief"}
    taste = Taste(h, lfm, log=lambda *_: None, excluded=excluded, loves=_TEST_LOVES)
    assert "big thief" not in taste.known and "big thief" not in taste.seeds
    assert "tiny newcomer" not in taste.forward  # only reachable via the excluded seed
    picks = score_events([ev(["Big Thief", "Tiny Newcomer"])], h, hist.loved(h, excluded=excluded),
                         taste.affinity, lfm.artist_info, velocity=lambda k, n: None,
                         regions={"Toronto": "all"}, cfg=Config(), excluded=excluded)
    names = {p.artist for p in picks}
    assert "Big Thief" not in names


def test_affinity_is_bounded_and_does_not_saturate_on_hubs():
    h = hist.empty_history()
    seeds = [f"Seed {i}" for i in range(20)]
    hist.ingest(h, [{"artist": s, "uts": uts(2010 + d, 1, 1 + i)} for i, s in enumerate(seeds) for d in range(5)])

    class HubLastFM(FakeLastFM):
        def similar(self, name):
            k = normalize_name(name)
            if k.startswith("seed"):
                return [("Hub Band", 0.6)] + ([("Niche Band", 0.95)] if k == "seed 0" else [])
            return []

    taste = Taste(h, HubLastFM(), log=lambda *_: None, loves=_TEST_LOVES)
    hub, _ = taste.affinity("Hub Band")      # weak link from all 20 seeds
    niche, _ = taste.affinity("Niche Band")  # one strong link
    assert 0 < hub < 1 and 0 < niche < 1
    assert hub < 0.65  # 20 weak links no longer pin it at 1.0


def test_alias_pages_are_detected():
    class AliasLastFM(FakeLastFM):
        INFO = {**FakeLastFM.INFO, "michael jackson": 5_000_000}

        def artist_info(self, name):
            if name == "マイケル・ジャクソン":
                return {"name": name, "listeners": 14_000}
            if name == "Old Spelling":
                return {"name": "New Spelling", "listeners": 900}
            return super().artist_info(name)

        def similar(self, name):
            if name == "マイケル・ジャクソン":
                return [("Michael Jackson", 0.97)]
            if name == "Deb Talan":
                return [("Big Thief", 0.99)]
            return super().similar(name)

    taste = Taste(make_history(), AliasLastFM(), log=lambda *_: None, loves=_TEST_LOVES)
    assert taste.looks_like_alias("マイケル・ジャクソン")
    assert taste.looks_like_alias("Old Spelling")          # Last.fm autocorrects it
    assert not taste.looks_like_alias("Tiny Newcomer")
    assert not taste.looks_like_alias("Deb Talan")         # Latin-script side project: keep


def test_normalize_name_keeps_non_latin_scripts():
    assert normalize_name("マイケル・ジャクソン") == "マイケル ジャクソン"
    assert normalize_name("Кино") == "кино"
    assert normalize_name("マイケル・ジャクソン") != normalize_name("宇多田ヒカル")
    assert normalize_name("Sigur Rós") == "sigur ros"


def test_symbol_only_names_do_not_collide():
    assert normalize_name("†††") == "†††"
    assert normalize_name("†††") != normalize_name("!!!")


def test_keep_lines_are_not_excluded(tmp_path):
    from nbt import exclusions
    f = tmp_path / "exclude.txt"
    f.write_text("Kidz Bop\n+ Selena Gomez  # mine\n")
    assert exclusions.load(f) == {"kidz bop"}
    assert exclusions.load_keeps(f) == {"selena gomez"}


def test_kids_tagged_unknown_artist_is_never_picked():
    class KidsLastFM(FakeLastFM):
        TAGS = {**FakeLastFM.TAGS, "tiny newcomer": {"children's music": 90}}

    h = make_history()
    lfm = KidsLastFM()
    taste = Taste(h, lfm, log=lambda *_: None, loves=_TEST_LOVES)
    picks = score_events([ev(["Big Thief", "Tiny Newcomer"])], h, hist.loved(h), taste.affinity,
                         lfm.artist_info, velocity=lambda k, n: None, regions={"Toronto": "all"},
                         is_noise=taste.is_noise)
    assert {p.artist for p in picks} == {"Big Thief"}


def test_effective_exclusions_auto_exclude_kids_tags_but_honour_keeps(tmp_path, monkeypatch):
    from nbt import exclusions
    f = tmp_path / "exclude.txt"
    f.write_text("Manual Kid\n+ Kept Kid\n")
    monkeypatch.setattr(exclusions, "EXCLUDE_PATH", f)
    monkeypatch.setattr(exclusions.load, "__defaults__", (f,))
    monkeypatch.setattr(exclusions.load_keeps, "__defaults__", (f,))

    class TagLastFM:
        TAGS = {"Tagged Kid": {"children's music": 90}, "Kept Kid": {"roblox": 90},
                "Game Composer": {"video game music": 90}}

        def top_tags(self, name):
            return self.TAGS.get(name, {})

    h = hist.empty_history()
    names = ["Tagged Kid", "Kept Kid", "Game Composer", "Manual Kid", "Grown Up"]
    hist.ingest(h, [{"artist": n, "uts": uts(2015 + d, 1, 1 + i)} for i, n in enumerate(names) for d in range(3)])
    excluded, auto = exclusions.effective(h, TagLastFM(), min_days=3)
    assert set(auto) == {"tagged kid"}
    assert excluded == {"tagged kid", "manual kid"}


# ---------------------------------------------------------------------------
# setlist.fm integration
# ---------------------------------------------------------------------------

def test_attended_artists_never_played_are_not_seeds_unless_loved():
    """Seen live but never followed up on: no influence, unless it's in loves.txt."""
    h = make_history()
    lfm = FakeLastFM()
    # "Live Only Band" was never scrobbled but seen live; assume it's similar to Tiny Newcomer
    class LiveLastFM(FakeLastFM):
        SIMILAR = {
            **FakeLastFM.SIMILAR,
            "live only band": [("Tiny Newcomer", 0.95)],
        }

    taste = Taste(h, LiveLastFM(), log=lambda *_: None, attended={"live only band": "Live Only Band"})
    assert "live only band" not in taste.seeds
    loved = Taste(h, LiveLastFM(), log=lambda *_: None, attended={"live only band": "Live Only Band"},
                  loves={"live only band"})
    assert "live only band" in loved.seeds
    aff, _ = loved.affinity("Tiny Newcomer")  # its neighbours now count
    assert aff > 0


def test_attended_artists_do_not_override_known_weight():
    """An attended artist already in known keeps its scrobble-derived seed weight."""
    h = make_history()
    lfm = FakeLastFM()
    taste_no_att = Taste(h, lfm, log=lambda *_: None, loves=_TEST_LOVES)
    taste_with_att = Taste(h, lfm, log=lambda *_: None, loves=_TEST_LOVES, attended={"big thief": "Big Thief"})
    # Weight should be unchanged (attended weight is lower than a 10-day listen habit)
    assert taste_no_att.weights.get("big thief") == taste_with_att.weights.get("big thief")


def test_similar_to_lists_the_top_seeds_by_shown_similarity():
    class Fm(FakeLastFM):
        SIMILAR = {"big thief": [("Cand", 0.5)], "adrianne lenker": [("Cand", 0.7)]}
    t = Taste(make_history(), Fm(), log=lambda *_: None, loves=_TEST_LOVES)
    # Big Thief contributes more (heavier listening × 0.50), but 0.70 reads first.
    assert t._links(t.forward["cand"])[0][0] == "big thief"
    assert t.affinity("Cand")[1] == ["similar to Adrianne Lenker (0.70), Big Thief (0.50)"]


def test_seen_live_is_a_floor_that_fades():
    """Seen live is a floor on seed weight: playing a band a little never lowers it."""
    h = hist.empty_history()
    plays = [{"artist": "Big Thief", "uts": uts(2026, 1, 1 + i)} for i in range(30)]  # the max-depth seed
    plays += [{"artist": "Played A Bit", "uts": uts(2014, 1, 1 + i, h=21)} for i in range(4)]
    plays += [{"artist": "Old One Off", "uts": uts(2012, 1, 1 + i, h=22)} for i in range(3)]
    plays += [{"artist": "Old Repeat", "uts": uts(2012, 2, 1 + i, h=22)} for i in range(3)]
    hist.ingest(h, sorted(plays, key=lambda p: p["uts"]))
    attended = {"played a bit": "Played A Bit", "never played": "Never Played",
                "old one off": "Old One Off", "old repeat": "Old Repeat", "big thief": "Big Thief"}
    seen = {"played a bit": (1, 2025), "never played": (1, 2024), "old one off": (1, 2008),
            "old repeat": (2, 2009), "big thief": (1, 2010)}
    t = Taste(h, FakeLastFM(), log=lambda *_: None, loves=set(), attended=attended,
              attended_seen=seen, _today=date(2026, 10, 29))
    loved = Taste(h, FakeLastFM(), log=lambda *_: None, loves={"old one off"}, attended=attended,
                  attended_seen=seen, _today=date(2026, 10, 29))
    assert loved.weights["old one off"] >= 0.4  # loves.txt keeps an old one-off at full strength
    w = t.weights
    assert w["played a bit"] == 0.4  # recent show: the floor
    assert "never played" not in t.seeds  # seen live but never followed up on: no influence
    assert w["old one off"] == 0.25  # one show before the window fades
    assert w["old repeat"] == 0.4  # seen twice: still strong
    assert w["big thief"] == 1.0  # a heavier listening weight is kept
    assert set(attended) - {"never played"} <= set(t.seeds)


def test_venue_novelty_reason_added_for_new_venue():
    h = make_history()
    lfm = FakeLastFM()
    taste = Taste(h, lfm, log=lambda *_: None, loves=_TEST_LOVES)
    new_venue_ev = Event(
        id="enew", starts_at="2026-11-01T20:00:00",
        venue=Venue("Brand New Room", "Toronto"),
        lineup=["Tiny Newcomer"], region="Toronto",
    )
    picks = score_events(
        [new_venue_ev], h, hist.loved(h), taste.affinity, lfm.artist_info,
        velocity=lambda k, n: None, regions={"Toronto": "all"},
        attended_venues={"some other venue"},  # Brand New Room not in attended
    )
    nbt = [p for p in picks if p.tier == "next_big_thing" and p.artist == "Tiny Newcomer"]
    assert nbt and any("never been to" in r for r in nbt[0].reasons)


def test_venue_novelty_reason_not_added_for_known_venue():
    h = make_history()
    lfm = FakeLastFM()
    taste = Taste(h, lfm, log=lambda *_: None, loves=_TEST_LOVES)
    # TM calls it "The Horseshoe Tavern"; setlist.fm logged it as "horseshoe tavern"
    familiar_ev = Event(
        id="efam", starts_at="2026-11-01T20:00:00",
        venue=Venue("The Horseshoe Tavern", "Toronto"),
        lineup=["Tiny Newcomer"], region="Toronto",
    )
    picks = score_events(
        [familiar_ev], h, hist.loved(h), taste.affinity, lfm.artist_info,
        velocity=lambda k, n: None, regions={"Toronto": "all"},
        attended_venues={"horseshoe tavern"},  # setlist.fm short form matches TM "The …" form
    )
    nbt = [p for p in picks if p.tier == "next_big_thing" and p.artist == "Tiny Newcomer"]
    assert nbt and not any("never been to" in r for r in nbt[0].reasons)


def test_venue_novelty_city_suffix_variant():
    from nbt.scoring import _venue_attended
    # "History Toronto" (TM) vs "history" (setlist.fm)
    assert _venue_attended("History Toronto", {"history"})
    assert _venue_attended("The Danforth Music Hall", {"danforth music hall"})
    assert not _venue_attended("Massey Hall", {"roy thomson hall"})


def test_attended_ledger_includes_listener_counts():
    from nbt.sources.setlistfm import SetlistFM
    import unittest.mock as mock

    slm = SetlistFM.__new__(SetlistFM)
    slm._raw_attended = [
        {"artist": {"name": "Guster"}, "eventDate": "07-12-1995",
         "venue": {"name": "Iron Horse Music Hall", "city": {"name": "Northampton"}}},
        {"artist": {"name": "Ani DiFranco"}, "eventDate": "04-02-1993",
         "venue": {"name": "Iron Horse Music Hall", "city": {"name": "Northampton"}}},
    ]
    with mock.patch.object(slm, "attended", return_value=slm._raw_attended):
        rows = slm.attended_ledger(current_listeners={"guster": 123_456, "ani difranco": 890_000})
    assert rows[0] == {"artist": "Guster", "date": "07-12-1995",
                       "venue": "Iron Horse Music Hall", "city": "Northampton",
                       "listeners_now": 123_456}
    assert rows[1]["listeners_now"] == 890_000


def test_lastfm_lookups_use_straight_quotes_and_a_fresh_cache_key(tmp_path, monkeypatch):
    from nbt import lastfm as lf

    monkeypatch.setattr(lf, "DATA_DIR", tmp_path)
    client = lf.LastFM(api_key="x")
    asked = []
    client.call = lambda method, **p: asked.append((method, p["artist"])) or None
    # A wrong answer cached before the fix, under the quote-less key both spellings share.
    client.info_cache.set(lf.normalize_name("Arm’s Length"), {"name": "Arm’s Length", "listeners": 12})
    assert client.artist_info("Arm’s Length") is None  # refetched, not the stale entry
    # getinfo uses straight quotes; search gets the plain name.
    assert asked == [("artist.getinfo", "Arm's Length"), ("artist.search", "arm s length")]
    assert lf.cache_key("Arm’s Length") == lf.cache_key("Arm's Length") == "q:" + lf.normalize_name("Arm's Length")
    assert lf.cache_key("Big Thief") == "big thief"


def test_attended_is_fetched_fresh_each_run_and_once_per_run(tmp_path, monkeypatch):
    from nbt.sources import setlistfm as sf

    monkeypatch.setattr(sf, "DATA_DIR", tmp_path)
    calls = []

    class Resp:
        status_code = 200

        def __init__(self, shows):
            self._shows = shows

        def raise_for_status(self):
            pass

        def json(self):
            return {"setlist": self._shows, "total": len(self._shows), "itemsPerPage": 20}

    logged = [[{"artist": {"name": "Beck"}}]]
    monkeypatch.setattr(sf.requests, "get", lambda *a, **k: calls.append(1) or Resp(logged[0]))

    run1 = sf.SetlistFM(api_key="x")
    assert len(run1.attended("quepol")) == 1
    run1.attended("quepol")  # artists, venues and the ledger all ask; one fetch per run
    assert len(calls) == 1
    run1.save()

    logged[0] = logged[0] + [{"artist": {"name": "Weezer"}}]  # a show logged overnight
    run2 = sf.SetlistFM(api_key="x")  # next day's run, same on-disk cache
    assert len(run2.attended("quepol")) == 2


def test_seed_weight_prefers_depth_over_one_song_on_shuffle():
    from nbt.taste import depth

    one_song = {"days": 26, "plays": 26}      # Gary Jules: "Mad World" on shuffle
    album_deep = {"days": 24, "plays": 110}   # The Civil Wars
    binge = {"days": 2, "plays": 228}         # one weekend on repeat
    assert depth(album_deep) > depth(one_song) > depth(binge)



def test_stylised_names_resolve_to_the_real_artist(tmp_path, monkeypatch):
    from nbt import lastfm as lf

    monkeypatch.setattr(lf, "DATA_DIR", tmp_path)
    client = lf.LastFM(api_key="x")
    pages = {"half alive": 1_141, "half•alive": 1_050_000, "tiny band": 2_400}

    def call(method, **p):
        if method == "artist.getinfo":
            n = p["artist"]
            return {"artist": {"name": n, "stats": {"listeners": pages[n], "playcount": 1}}} if n in pages else None
        matches = [{"name": n, "listeners": str(v)} for n, v in pages.items()
                   if lf.normalize_name(n) == lf.normalize_name(p["artist"])]
        return {"results": {"artistmatches": {"artist": matches}}}

    client.call = call
    assert client.artist_info("half alive")["listeners"] == 1_050_000  # not the near-empty page
    assert client.artist_info("tiny band")["listeners"] == 2_400  # genuinely small stays small
    # A wrong small answer cached before the check gets re-checked once.
    client.info_cache.set(lf.cache_key("half alive"), {"name": "half alive", "listeners": 1_141})
    assert client.artist_info("half alive")["listeners"] == 1_050_000


def test_unicode_dashes_and_plus_resolve_to_the_real_artist(tmp_path, monkeypatch):
    from nbt import lastfm as lf

    monkeypatch.setattr(lf, "DATA_DIR", tmp_path)
    client = lf.LastFM(api_key="x")
    # Last.fm's name pages as the API sees them. It decodes "+" to a space, so only
    # "%2B" reaches Florence (probe of 2026-10-27); "alt‐J" (U+2010) is near-empty.
    by_name = {"alt-J": 3_100_000, "alt‐J": 6_239, "Florence %2B the Machine": 4_011_768,
               "Florence + the Machine": 19_924, "Lens": 900, "Lenny": 2_000_000, "half alive": 1_141,
               "half•alive": 1_050_000}
    search = {"lens": [("Lenny", 2_000_000), ("Lens", 900)], "half alive": [("half•alive", 1_050_000)]}
    asked = []

    def call(method, **p):
        asked.append((method, p["artist"]))
        if method == "artist.getinfo":
            n = by_name.get(p["artist"])
            return {"artist": {"name": p["artist"].replace("%2B", "+"), "stats": {"listeners": n, "playcount": 1}}} if n else None
        if method == "artist.search":
            hits = [{"name": a, "listeners": str(n)} for a, n in search.get(p["artist"], [])]
            return {"results": {"artistmatches": {"artist": hits}}}
        if method == "artist.getsimilar":
            ok = p["artist"] in ("Florence %2B the Machine", "half•alive")
            return {"similarartists": {"artist": [{"name": "Hozier", "match": "0.7"}]}} if ok else None
        return None

    client.call = call
    assert lf.lastfm_name("alt‐J") == "alt-J"
    assert lf.cache_key("alt‐J") == "d:alt j" != lf.cache_key("alt-J")  # fresh key: old answers were wrong
    assert client.artist_info("alt‐J")["listeners"] == 3_100_000
    assert lf.cache_key("Florence + the Machine") == "p:florence the machine"
    assert client.artist_info("Florence + the Machine")["listeners"] == 4_011_768
    assert client.similar("Florence + the Machine") == [("Hozier", 0.7)]  # same page for similar
    assert client.artist_info("Lens")["listeners"] == 900  # a similar, bigger name never wins
    # A stylised match is used for similar artists and tags too, once its info is cached
    # (plain names don't trigger an info lookup from similar/tags).
    assert client.similar("half alive") == []
    assert client.artist_info("half alive")["listeners"] == 1_050_000
    assert client.similar("half alive") == [("Hozier", 0.7)]  # new key, so not the stale []
    # Answers checked by the old version get one re-check...
    client.info_cache.set(lf.cache_key("Sigur Rós"), {"name": "Sigur Rós", "listeners": 50, "alias_checked": True})
    asked.clear()
    client.artist_info("Sigur Rós")
    assert ("artist.search", "sigur ros") in asked
    # ...but only names with punctuation or symbols: plain ones couldn't have gone wrong.
    client.info_cache.set(lf.cache_key("Tiny Band"), {"name": "Tiny Band", "listeners": 50, "alias_checked": True})
    asked.clear()
    assert client.artist_info("Tiny Band")["listeners"] == 50 and asked == []


def test_bands_table_lists_travel_seeds_and_dropped_favourites():
    from nbt import bands
    h = hist.empty_history()
    plays = [{"artist": "Old Favourite", "uts": uts(2005 + i, 1, 1)} for i in range(15)]  # last 2019
    plays += [{"artist": "New Obsession", "uts": uts(2025, 1, 1 + i)} for i in range(8)]
    hist.ingest(h, sorted(plays, key=lambda p: p["uts"]))
    today = date(2026, 10, 26)
    why = hist.travel_reasons(h, excluded=set(), loves=set(), today=today)
    why["seen live"] = ["live"]
    rows = {r["artist"]: r for r in bands.table(h, why, ["new obsession"], {"new obsession": 0.5},
                                                  {"seen live": "Seen Live"}, set(), today)}
    assert rows["Old Favourite"]["travel"] == [] and rows["Old Favourite"]["top"] == 1  # dropped off
    assert rows["New Obsession"] == {"artist": "New Obsession", "days": 8, "plays": 8, "recent": 8,
                                     "last": "2025-01-08", "top": 2, "travel": ["rotation", "heavy"],
                                     "seed": 1, "weight": 0.5}
    assert rows["Seen Live"]["travel"] == ["live"] and rows["Seen Live"]["days"] == 0


def test_listen_links_from_musicbrainz(tmp_path, monkeypatch):
    from nbt import links as lk
    from nbt.pipeline import add_listen_links

    monkeypatch.setattr(lk, "DATA_DIR", tmp_path)
    monkeypatch.setattr(lk, "MIN_INTERVAL", 0)
    rels = {"mbid-otnes": [
        {"url": {"resource": "https://otnes.bandcamp.com/"}},
        {"url": {"resource": "https://www.youtube.com/@otnes"}},
        {"url": {"resource": "https://open.spotify.com/artist/x"}},  # never used: it scrobbles
        {"url": {"resource": "https://soundcloud.com/old-otnes"}, "ended": True},
    ]}
    asked = []

    def call(path, **p):
        asked.append(path)
        if path == "artist":  # name search for artists without an MBID from Last.fm
            return {"artists": [{"name": "Hockey Academy", "score": 100, "id": "mbid-ha"}]} if "Hockey" in p["query"] else {"artists": []}
        if path == "artist/mbid-down":
            return None  # MusicBrainz didn't answer
        return {"relations": rels.get(path.split("/")[1], [])}

    mb = lk.MusicBrainz()
    mb.call = call
    assert mb.links("OTNES", "mbid-otnes") == {"bandcamp": "https://otnes.bandcamp.com/",
                                                 "youtube": "https://www.youtube.com/@otnes"}
    assert mb.links("Hockey Academy") == {}  # found by name, but no pages on MusicBrainz
    assert mb.links("Nobody Knows") == {}
    assert mb.links("Down Band", "mbid-down") == {}
    n = len(asked)
    assert mb.links("OTNES", "mbid-otnes") and len(asked) == n  # cached
    mb.links("Down Band", "mbid-down")
    assert len(asked) == n + 1  # an outage isn't cached: asked again

    class Fm:
        def artist_info(self, name):
            return {"mbid": "mbid-otnes"} if name == "OTNES" else {}
    digest = {"picks": {"next_big_thing": [{"artist": "OTNES"}, {"artist": "Nobody Knows"}]}}
    add_listen_links(digest, Fm(), log=lambda *_: None, mb=mb)
    assert digest["picks"]["next_big_thing"][0]["listen"]["bandcamp"] == "https://otnes.bandcamp.com/"
    assert "listen" not in digest["picks"]["next_big_thing"][1]


def test_sync_survives_lastfm_pro_wall(tmp_path, monkeypatch):
    from nbt.lastfm import LastFMError, PRO_REQUIRED

    monkeypatch.setattr(hist, "HISTORY_PATH", tmp_path / "h.json", raising=False)
    h = hist.empty_history()
    hist.ingest(h, [{"artist": "X", "uts": uts(2020, 1, 2, 15)}])
    monkeypatch.setattr(hist, "load", lambda: h)
    monkeypatch.setattr(hist, "save", lambda x: None)

    class Blocked:
        def recent_tracks(self, *a, **k):
            raise LastFMError("user.getrecenttracks: 33 Pro Required", code=PRO_REQUIRED)
            yield

    out = hist.sync(Blocked(), "u", log=lambda *_: None)
    assert out["sync_blocked"] and hist.last_scrobble_day(out) == "2020-01-02"

    class Broken(Blocked):
        def recent_tracks(self, *a, **k):
            raise LastFMError("boom", code=8)
            yield

    import pytest
    with pytest.raises(LastFMError):
        hist.sync(Broken(), "u", log=lambda *_: None)
