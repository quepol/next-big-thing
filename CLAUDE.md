# next-big-thing

A personal tool that alerts the user to Toronto shows, scored against ~20 years of their Last.fm listening. The pipeline is Python in `nbt/`. A daily GitHub Actions job writes `site/data/digest.json`, and a static site in `site/` is served on GitHub Pages: https://quepol.github.io/next-big-thing/

Where things stand right now is in `HANDOFF.md`. The backlog lives in **GitHub Issues** (#3 onward), not in files.

## The person and how to work with them

- The product owner. Claude builds. Give a recommendation, not a menu of options.
- They want no sugar-coating, pushback on their thinking, connected dots and a sharp chief of staff.
- Last.fm user `quepol`; setlist.fm user `quepol`. They live in **Toronto** and travel to **Hamilton, Buffalo, Kitchener-Waterloo, Guelph, London or Orillia** only for bands they love.
- **They love musicals.** Cast recordings and musical theatre are their taste, not kids' noise.
- **Kids share the Last.fm account.** Kids' and kid-franchise artists are excluded (see Taste rules).
- They switch between a Mac and a phone. The site runs as a **home-screen app on the phone**, so design for phones first.

## Working agreement

- **Branch:** develop on `claude/music-venue-alerts-ayb8hs`. No pull requests unless asked.
- **UI work:** render it locally, show the user screenshots (phone and desktop, light and dark), and commit only when they approve.
- **"Ship it"** means: merge `origin/main` into the branch, run `python -m pytest -q`, push the branch, then push to `main` (a fast-forward).
  - A push to `main` that touches `site/**` deploys on its own in about a minute (deploy-only mode of `daily.yml`).
  - The data pipeline runs daily at about 6am Toronto: cron `17 3 * * *`, set ~8 hours early because GitHub starts it late. A backup cron (`47 7 * * *`, ~10am in practice) skips itself if today's digest (by Toronto date) is already on `main`.
- **Pipeline or scoring changes** (`nbt/`, and the score scale in `site/ladder.js`) change what shows up in the picks. Propose them first and get the user's OK.
- **Docs:** when a change alters how something works, update `CLAUDE.md` or `docs/` in the same commit. Update `HANDOFF.md` at the end of a working session. Put new ideas in Issues.
- **Billing assumptions must be visible.** When the data doesn't say something (for example who headlined), the page labels it as an assumption ("likely support").

## Product

Three tiers in the daily digest:
1. **Know:** played on 3 or more distinct days, ever. No recency weighting, by request.
2. **You'd probably like:** close to their taste, including artists they've heard of but don't play. No listener cap yet (a soft cap is in #11).
3. **Next big thing (the MVP priority):** at most **100K** Last.fm listeners and close to their taste.
   - The goal is the "Northampton feeling": catching a future-big band in a small room.
   - Room size matters. A venue bonus (`0.15 × (1 − cap/1500)`) favours small rooms, and since 2026-11-07 rooms over 1,500 (`nbt_max_capacity`) are a hard cap: a band there has arrived, so it can only be "you'd probably like". Unknown capacity is allowed.
   - It needs taste evidence (affinity ≥ 0.15). Sharing a bill alone no longer qualifies (2026-11-07). Bands that played the user's SF rooms get +0.05 (`SF_BONUS`), a tiebreaker: only ~5% of small acts have.

Other product decisions:
- Every pick explains itself ("similar to X (0.62)"), and **the 1–10 score and similarity weights stay visible**. The user uses them as a sanity check. Each tab's raw score maps onto 1–10 (`SCALES` in `site/ladder.js`): 8.0+ is Strong, 5.0+ Good, 3.0+ Worth a look, below that Long shot (no filled pips), on every tab. Since 2026-10-22 the raw score shows only in the badge's tooltip.
- **Follow / Hide** (replaced 👍/👎 on 2026-11-10, #5) live in the repo, `data/yours/quepol.json`, with the followed rooms, so every device sees them; `site/yours.js` reads and writes it. Saving needs a repo-only GitHub fine-grained token (Contents: read and write) pasted once per device on the Yours page, kept in that browser's storage. **Follow is a pure watchlist for now** (the user's call; revisit letting it feed taste lightly, since Bandcamp sampling doesn't scrobble). **Hide is for good:** the band leaves every list, with an Undo row until reload and undo on the Yours page; it doesn't affect other bands. On the phone the buttons are icons (☆/★, ⊘); following shows a short message.
- **Out-of-town alerts ("worth the trip"):** `loved` (`hist.loved()`, reasons from `hist.travel_reasons()`, since 2026-10-26; `loves.txt` is only one way in) is the top 200 by days played *if played at all since 2023*, plus anyone with 8+ days since 2023 (`loved_hot_days`), plus `loves.txt`, plus setlist.fm-attended artists you also play (3+ days). Since 2026-11-07, a band seen live but never followed up on (an opener, a festival set) influences nothing: not seeds, not out-of-town alerts. The window matches seed recency: this year and the 3 before. The user chose this blend over a top-50 cut and over a pure recency cut, which dropped bursty favourites (William Fitzsimmons, Iron & Wine). Old favourites with no recent plays are out unless they're in `loves.txt`.
- **Following:** following a band is a watchlist, not a love, and doesn't feed taste. Followed rooms filter and sort; they never add to a score (#5).
- **Momentum** (moving up the venue ladder) may boost next big thing and add a timing chip to "you'd probably like". It must never create a pick on its own. Taste stays the gate (#11, after a weekly research refresh).

## Design rules (detail in `docs/design.md`)

- The palette matches **OpenPublic.cc** (quepol/OpenPublic). Colours are tokens at the top of `site/style.css`, in light and dark. Body text is Inter; the title is Momo Trust Display, self-hosted.
- **Contrast split:** `--accent-fill` `#FF1493` is for marks only (dots, edges, underlines, focus rings). Small pink text uses `--accent` (`#cc0077` in light, softer in dark), because `#FF1493` fails AA on white. Meet WCAG AA in both themes.
- **Keep pink rare,** so it means something: strength marks, Strong picks, "Tonight", out-of-town, Tickets links. Fact chips are neutral grey; the user tried pink fact chips and a Tickets pill and dropped both. The exception is pink pills (`.chips li.hot`) for a pick's tier (Next big thing, You'd probably like, Bands you know, on every card) and "Moving up". They mean "this is a pick", so they stay.
- **Phone first,** with no sideways scrolling at 390px. Charts need labels a phone can read; the unlabelled Climb chart was replaced by a list for that reason.
- Every page shares the saved theme (`nbt.theme`). All `localStorage` access is wrapped in try/catch.

## Taste rules (from the history checks; detail in `docs/history-checks.md`)

- Seeds: known artists weighted by log of listening depth, √(distinct days × plays), times recency, with `data/loves.txt` loves first. Depth ranks an artist played album-deep (The Civil Wars, 24 days, 110 plays) above one song on shuffle (Gary Jules, 26 days, 26 plays). Old favourites with no recent plays can fall out of the 300 seeds (Joshua Radin, Hunter Parrish); add any that still matter to `loves.txt`, which skips recency. **Seen live (setlist.fm) is a floor:** every artist seen live *and played on 3+ days* (or in `loves.txt`) is a seed, at its listening weight or the floor, whichever is higher. Seen live but never followed up on counts for nothing (the user's call, 2026-11-07). The floor is 0.40 (about seed #125) if seen since 2023, seen 2+ times, or in `loves.txt`, and 0.25 (just above the seed cut) for one show before that (`ATTENDED_SEED_WEIGHT`, `ATTENDED_OLD_SEED_WEIGHT` in `nbt/taste.py`, since 2026-10-29). Before, a band seen live and played on 3+ days got no credit for the show, so it could rank below one never played.
- Affinity comes from three sources: forward (the candidate is in a seed's similar-artist list), reverse (a known artist is in the candidate's list), and tags (cosine similarity to the user's tag profile, capped at 0.3 since 2026-11-07, as the fallback for tiny artists; generic tags such as indie, rock, pop, alternative, places and decades are ignored, `GENERIC_TAGS` in `nbt/taste.py`, and a tags-only match needs 2+ specific tags shared with the profile, `MIN_TAG_MATCHES`). Indie rock, indie pop and singer-songwriter still count. Rarity weighting (IDF) is to replace the hand list (#11). On 2026-11-07, 8 of 15 next-big-thing picks came in on tags alone, one on "indie". A pick's "similar to" reason names the three seeds that contribute most (seed weight × similarity), listed by the similarity shown, highest first (since 2026-11-07).
- "Heard once" artists (1–2 days) count as unknown for next big thing; the card's chip says "Played 1 day, in 2019". Since 2026-11-07 the same facts use the same words on every tab: "23 days played", "Seen live", "Played Bottom of the Hill (SF)", "Not on Last.fm yet", and a band you know on the bill goes on the venue line ("with Feist (you've played them 53 days)").
- **Kids' exclusion is automatic:** `exclusions.effective()` drops known artists with kids' or kid-franchise tags (ULTRAKILL, Deltarune, FNAF, Roblox, Vocaloid…). `data/exclude.txt` handles what tags miss; a `+` line keeps an artist. Orchestral game scores are the user's own (`+ Ludvig Forssell`, `+ Jamie Christopherson`). Generic game tags are flagged for review only.
- Confirmed keeps (`+` lines): Ludvig Forssell, Jamie Christopherson, Bad Bunny, Marshmello. Also the user's, unlisted: Linkin Park, Backstreet Boys, Ariana Grande, Teddy Swims. On 2026-10-21 the user removed the keeps for Hunter Parrish, Julie Andrews, Selena Gomez and Central Park Cast, knowing the kids' tag filter may now exclude them. Excluded on purpose: Alan Menken.

## Architecture

- `nbt/pipeline.py` `run()`: syncs Last.fm history → exclusions → setlist.fm attended → `Taste` → Ticketmaster events → `score_events()` (picks) and `calendar()` (every upcoming Toronto show, per-act affinity, for the room view) → ledger and snapshots → `site/data/digest.json`.
- `nbt/scoring.py`: tiers, the next-big-thing score `affinity × (0.6 + 0.4 × smallness) + bill_bonus + venue_bonus + sf_bonus (+ velocity once 4+ weeks of snapshots)`, `calendar()`.
- `nbt/taste.py`: seeds, affinity, `is_noise`. `nbt/exclusions.py`: kids and game rules, loves.
- `nbt/sources/`:
  - `ticketmaster.py`: **the only event feed**, including TicketWeb, queried for every region in `nbt/config.py` (Toronto, plus Hamilton, Buffalo, Orillia, Kitchener, Guelph and London, where scoring keeps only loved bands). It holds a capacity table keyed by Ticketmaster venue ID. Events with no attraction list (usual for TicketWeb) get their acts from the title (`nbt/titles.py`, #10): "X w/ Y & Z", "Presents: …", " - … Tour", "| club night". It splits only on billing markers, keeps "& the" and top-level "&", "+" and commas whole (Shovels & Rope, Earth, Wind & Fire), and leaves tribute nights, parties and "featuring" titles alone.
  - `setlistfm.py`: attended shows.
- `nbt/links.py`: each pick's Bandcamp, SoundCloud and YouTube pages from MusicBrainz (`pick.listen` in the digest), cached 30 days in `data/cache/`. The site's listen links prefer them over searches (no Spotify: it scrobbles). On 2026-11-10, 18 of 24 picks had a Bandcamp or SoundCloud page. MusicBrainz allows 1 request a second and wants an identifying User-Agent.
  - Bandsintown was removed (2026-10-19): its city feed got 403 and its app ID 401. Out-of-town shows had silently depended on it.
- `data/`:
  - Committed: `history.json`, `exclude.txt`, `loves.txt`, `ledger.json`, `snapshots/` (daily events, with lineups headliner-first, and listener counts).
  - Not committed: `cache/` (kept in the CI cache).
- `site/`: static, vanilla JS.
  - `index.html` + `app.js`: the picks, in five tabs: **Soon** (picks from all three tiers playing tonight or tomorrow, tonight first, then by 1–10 score), the three tiers, and **Your rooms** (shows at followed rooms, same cards and sort).
  - `venues.html` + `venues.js`: the "SF overlap" research page (raw tables, with sticky section links).
  - `explore.html` + `explore.js`: **Backstage**, the data behind the picks (was Explore; the file name stays). Tabs: The Climb (default), Rivers, Ledger, Attended, Bands. **Bands** shows the worth-the-trip list (out-of-town alerts) and the taste seeds, with why each band is on them, from the digest's `bands` section (`nbt/bands.py`).
  - `ladder.js`: shared helpers (`el`, `norm`, `localDay()` for local dates), the 1–10 score scale (`SCALES`, `strengthOf()`), and the billing and ladder rules, used by every page.
  - `rooms.js`: followed rooms (`nbt.rooms`) and the show score (`WEIGHTS`), used by the picks page; Backstage uses its calendar helpers.
  - `yours.html` + `yours-page.js`: **Yours**, the bands you follow and hide and the rooms you follow, each with undo, plus this device's GitHub key. `yours.js` holds the shared state for every page. It's the seed of the public version's settings page (#7).
  - `foot.js`: the shared footer on every page (Picks/Yours/Backstage links, Refresh and auto-refresh, theme switch).
  - D3 7.9.0 is self-hosted in `site/vendor/`. Design detail is in `docs/design.md`.
- `research/`: one-off setlist.fm studies, each run by its own workflow on pushes to the dev branch. See `docs/research.md`.
- Tests: `python -m pytest -q`; 48 pass.

## Gotchas that have bitten us

- **The sandbox can't reach** Last.fm, setlist.fm, Bandsintown, Wikipedia or CDNs. Anything needing them runs as a GitHub Actions workflow; read its output through the GitHub tools or from the commit it pushes.
- **A cloud session can't start workflows by hand** (`workflow_dispatch` returns 403). Push a real change to a path the workflow watches, or ask the user to click Run workflow.
- **GitHub starts the daily cron late,** by about 5 hours in Oct 2026 and nearly 8 by early Nov (05:17 UTC scheduled, ~13:00 actual, 8am Toronto after the clocks went back), and skipped it entirely on 2026-10-19. Hence the crons set early (moved 2 hours earlier on 2026-11-07) and the backup. If runs start landing in the middle of the night or the evening before, the delay has shrunk; move them back.
- **Local UI testing:** run `python3 -m http.server 8767 --directory site` (in a cloud session, run it as a background task; `setsid nohup … &` servers die between turns), then Playwright with Chromium at `/opt/pw-browsers/chromium-1194/chrome-linux/chrome`. Never `pkill -f http.server`; it kills its own shell.
- **setlist.fm allows about 1,440 calls a day.** Research jobs cache responses and never overwrite good results with a partial run Each research workflow triggers only on its own script, so editing one study doesn't run another.
- **Tests run on `main` only,** and only for changes to `nbt/`, `tests/` or `requirements.txt`. Run `python -m pytest -q` locally before every push.
- **Changing an `actions/cache` step's `path` changes the cache version.** The old cache silently stops restoring. Give new files their own cache step.
- **Typographic quotes, Unicode dashes and `+`** ("Arm’s Length", setlist.fm's "alt‐J" with U+2010, "Florence + the Machine") make Last.fm return near-empty pages. `nbt/lastfm.py` looks names up with straight quotes and plain hyphens, and sends `+` as `%2B`, because Last.fm decodes the artist parameter twice and a bare `+` arrives as a space (`lastfm_name()`). Those names get their own cache key (`q:`, `d:`, `p:`) so answers cached before each fix aren't reused. Looking up by mbid doesn't help: Florence's mbid points at the same broken page (probe, 2026-10-27).
- **Stylised names** ("half•alive") have the same problem: the plain spelling lands on a near-empty page, so an established band looks like a next big thing. Artists under 20K listeners also get an `artist.search` with the plain name (`normalize_name()`); a same-name match (punctuation aside, exact spelling allowed) with 10× the listeners wins (`_stylised_match()` in `nbt/lastfm.py`). Similar artists and tags then come from the matched page too (`via` in the info cache). Never take a search's top hit on its own: search ranks popular artists first, so a tiny band would turn into a big one with a similar name. `ALIAS_VERSION` re-checks old answers once when the check changes.
- **`days_by_year` was missing for almost everyone until a rebuild** (Oct 2026: only 16 of 6,442 artists had it, and only for 2026). The taste model trusts it whenever it exists, so partial data under-weights an artist. To rebuild, commit `data/rebuild-history`. The next daily run re-downloads every scrobble, keeps the old history unless the new one has per-year counts for every artist and is no more than 0.5% short on play days (`scripts/check_rebuild.py`; deleted scrobbles and merged names make it a little short), and deletes the flag on success.
- **Last.fm needs Pro for almost everything now.** From 2026-12-01 only `track.scrobble`, `track.updateNowPlaying`, `track.removeNowPlaying` and the `auth.*` calls are free; every other method (`user.getrecenttracks`, `artist.getsimilar`, `artist.getinfo`, tags, search) fails with error 33 unless the account that owns `LASTFM_API_KEY` has an active Pro subscription (<https://support.last.fm/t/api-update-pro-will-not-be-required-to-use-scrobbling-methods/121188>). The daily run failed for nine days (Dec 1–9) before it was noticed; the user subscribed and the run passed on Dec 9. **If the subscription lapses, the whole pipeline stops.** A new API key also needs Pro. If the run dies with error 33, check the subscription before the code.
- **Dates:** a bare `YYYY-MM-DD` string parses as UTC midnight and shows the day before in Toronto. Build local dates from their parts.
- **`parseReasons()` in `site/app.js`** parses the pipeline's reason strings with regexes. Changing reason wording in `nbt/scoring.py` means updating those regexes.
- **`site/data/digest.json` must stay committed.** Deploy-only runs publish whatever copy is on `main`.

## Environment

- Secrets (GitHub, and `.env` locally): `LASTFM_API_KEY`, `TICKETMASTER_API_KEY`, `SETLISTFM_API_KEY`. There is no Bandsintown secret.
- GitHub repository variables (optional): `LASTFM_USER`, `SETLISTFM_USER`. Unset means the defaults in `nbt/config.py` (`quepol`). The README's "Make your own" steps rely on them.
- GitHub secrets can't be read back, so a cloud session can't run the pipeline locally; use the workflows.
