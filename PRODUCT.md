# Next Big Thing · V2 product brief

Help a Toronto music fan hear a promising act and decide whether to see them while they still play small rooms.

## The morning check

On a phone, with half a minute to spare, can I find one act worth hearing? Start with the strongest eligible discovery. Show the show date, room, taste match and a way to listen immediately. Let me check the bill before I buy. A small audience alone is no reason to promise a breakout.

| Destination | Question | First release |
| --- | --- | --- |
| Discover | Who should I try? | Default to NBT first. Show Next big thing followed by You’d probably like in one labelled list. Keep the 1–10 score and named similarities visible. |
| Shows | When can I go? | Soon covers today and the next six calendar days. Discoveries combines both discovery tiers. Know includes trips for familiar bands. Rooms opens the venue calendar. Remember the last filter and each sort separately. Default to Soonest except in Rooms, which starts with Best match. |
| Yours | What did I want to remember? | Followed artists and rooms, hidden acts and undo. Keep existing preferences across devices. |

Soon lists personal picks first, then other shows at followed rooms. Sort each section separately. Keep scores visible, including 0.0, along with available similarity weights and reasons.

Keep Follow independent of scoring. Respect hides everywhere. When there are no emerging picks, say so and show the broader matches without relabelling them.

## Backstage

Give research a separate entrance and navigation on the same site. Keep The Climb, Rivers, SF overlap and analysis of the ledger there. Bring a specific finding into Discover only when it helps explain a show. Always distinguish artist audience growth from venue capacity and label inferred billing. Eventually, Yours should answer “Did I see them early?” while Backstage asks “How often did our picks grow?”

## First comparison

Reuse the existing typography, cards, date blocks and score treatments. Keep Best match and Soonest available on both views and remember the choice. Best match compares both tiers using their displayed 1–10 scores. Soonest orders the combined list by show time.

Use the same digest, preferences, scores and recommendations as V1 for Discover. Compare both versions on the same phone. Try the following tasks without coaching.

- In 30 seconds, name a pick, explain the connection to your taste and start listening.
- Find the venue, date and ticket page without opening research.
- Find the next familiar act worth travelling for and recover a hidden artist.
- Check a quiet day, an unknown room size and a multi-act bill. No invented urgency, capacity, prices or headliner claims.

Record taps, time and points of confusion. Prefer V2 if discovery gets faster without losing a pick or making the familiar tasks harder.

## Rollout

Prototype under site/v2/ with the existing JSON and score conversion. Keep main serving V1 and collecting snapshots. Compare on phone and desktop in both themes before switching the homepage. Preserve old links and a route back to V1 during migration.

Defer new feeds, ranking changes, momentum predictions, accounts and a separate deployment. Revisit them after the comparison so the effect of the interface is clear.

## Discover playback

After the daily digest, `python -m nbt.apple` searches Apple’s Canadian song catalog once per uncached Discover artist. It sends the artist name and fixed catalog parameters. It never sends listening history or scores. An exact name with a single artist ID among the first ten results qualifies. The first matching song with a preview and valid track link supplies the embed. Namesakes can still cause mistakes.

Cache titles and links for 30 days and retry missing matches after seven days. On service errors keep previous links for current picks and retry on the next run. The published file `site/v2/tracks.json` contains only current matches. Apple hosts the media and receives browser requests as cards load. Existing listening links remain available on every card.
