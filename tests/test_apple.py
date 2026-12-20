from unittest.mock import Mock

import requests

from nbt import apple


def song(name):
    return dict(kind="song", artistName=name, artistId=7, trackId=23, trackName="Sample",
                previewUrl="https://example.org/audio", trackViewUrl="https://music.apple.com/ca/album/a/1?i=23&uo=4")


def test_choose():
    row = song("Band")
    assert apple.choose("band", [song("Band B"), row]) == {
        "title": "Sample", "url": "https://music.apple.com/ca/album/a/1?i=23"}
    assert not apple.choose("Band", [row, dict(row, artistId=8)])
    assert not apple.choose("Band", [dict(row, previewUrl=None)])
    assert not apple.choose("Band", [dict(row, trackViewUrl="https://example.org/ca/album/a/1?i=23")])


def test_discover_only_and_expiry(tmp_path, monkeypatch):
    monkeypatch.setattr(apple.time, "sleep", lambda _: None)
    now = 1000000
    monkeypatch.setattr(apple.time, "time", lambda: now)
    picks = {"next_big_thing": [{"artist": str(i)} for i in range(6)],
             "would_like": [{"artist": "0"}, {"artist": "Missing"}], "know": [{"artist": "Known"}]}
    def lookup(url, params, timeout):
        name = params["term"]
        assert params == dict(term=name, country="CA", entity="song", limit=10)
        response = Mock()
        response.json.return_value = {"results": [] if name == "Missing" else [song(name)]}
        return response
    get = Mock(side_effect=lookup)
    monkeypatch.setattr(apple.requests, "get", get)
    tracks = apple.resolve(picks, {}, tmp_path)
    assert set(tracks) == set("012345")
    assert apple.resolve(picks, {}, tmp_path) == tracks
    assert get.call_count == 7
    now += 8 * 86400
    apple.resolve(picks, {}, tmp_path)
    assert get.call_count == 8
    now += 23 * 86400
    apple.resolve(picks, {}, tmp_path)
    assert get.call_count == 15


def test_throttle_preserves_current_tracks_and_retries(tmp_path, monkeypatch):
    response = requests.Response()
    response.status_code = 429
    get = Mock(return_value=response)
    monkeypatch.setattr(apple.requests, "get", get)
    picks = {"would_like": [{"artist": "New"}, {"artist": "Band"}]}
    previous = {"Band": apple.choose("Band", [song("Band")]), "Gone": {"title": "Old"}}
    for _ in range(2):
        assert apple.resolve(picks, previous, tmp_path) == {"Band": previous["Band"]}
    assert get.call_count == 2
