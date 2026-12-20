// Compare a recent headline booking with the artist's previous Toronto peak.
// Capacity is a property of the room, not an estimate of attendance.
const momentum = (() => {
  let query = "";
  function tasteCue(card, band) {
    const key = norm(band.artist);
    const shared = D.shared.get(key);
    const match = scoreFor(key, shared);
    const cue = el("div", "momentum-taste");
    if (match) {
      const level = strengthOf(match.tier, match.score);
      const tier = {next_big_thing: "NBT", would_like: "You might like", know: "Known"}[match.tier];
      const badge = el("span", "strength");
      const pips = el("span", "pips");
      for (let i = 0; i < 3; i++) pips.append(el("i", i < level.pips ? "on" : ""));
      badge.append(pips, el("span", "label", tier), el("span", "score", (match.live ? "" : "≈") + level.n.toFixed(1)));
      badge.title = level.label + (match.live ? " · Current pick" : " · Estimated match");
      cue.append(badge);
    }
    const reason = match?.why.find(r => r.startsWith("similar to ")) || shared?.why;
    if (D.seen.has(key)) cue.append(el("span", "seenbadge", "Seen live"));
    else if (reason) {
      // One familiar name on the card. The artist sheet retains the full list.
      const similar = [...reason.matchAll(/(?:^similar to |, )(.+?) \((\d+\.\d+)\)(?=, |$)/g)]
        .sort((a,b) => Number(b[2]) - Number(a[2]));
      const why = whyList([similar.length ? "similar to " + similar[0][1] + " (" + similar[0][2] + ")" : reason]);
      if (why.childElementCount) cue.append(why);
    }
    if (cue.childElementCount) card.append(cue);
  }

  function render() {
    const root = document.querySelector("#tab-climb");
    for (const child of root.children) child.hidden = true;
    const section = el("section", "rsec");
    root.append(section);
    const asOf = parseDate(D.research.generated_at.slice(0, 10));
    const cutoff = new Date(asOf);
    cutoff.setFullYear(cutoff.getFullYear() - 1);
    const rows = [];
    for (const band of D.research.repeat_artists) {
      const heads = band.shows.filter(s => billing(s) === "headline" && s.cap > 0 && parseDate(s.date) <= asOf)
        .sort((a,b) => a.date.localeCompare(b.date));
      const latest = heads.pop();
      if (!latest || parseDate(latest.date) < cutoff) continue;
      const peak = heads.filter(s => s.date < latest.date).sort((a,b) => b.cap - a.cap)[0];
      if (!peak || latest.cap < peak.cap * 1.25) continue;
      const key = norm(band.artist);
      rows.push({ band, latest, peak, ratio: latest.cap / peak.cap, next: D.next.get(key) });
    }
    section.append(el("h2", "", "Moving up in Toronto"));
    const controls = el("div", "prediction-bar");
    const count = el("strong");
    count.setAttribute("aria-live", "polite");
    const sort = el("select");
    sort.add(new Option("Upcoming first", "next"));
    sort.add(new Option("Biggest jump", "jump"));
    sort.add(new Option("Most recent", "recent"));
    const label = el("label", "sort", "Sort by");
    label.append(sort);
    controls.append(count, label);
    const results = el("div", "prediction-list");
    const note = el("details", "momentum-note");
    note.append(el("summary", "", "12 months to " + monthYear(asOf) + " · How it works"),
      el("p", "", "Artists from your SF rooms whose latest Toronto headline show moved up at least 25% in capacity from their previous biggest room."),
      el("p", "", "Pips show your match strength. Scores marked ≈ are estimates without show-specific bonuses. Tap an artist for the full breakdown."),
      el("p", "", "We compare the latest recorded headline show in this period with earlier Toronto shows that have known capacities. Billing is estimated. Room size doesn’t measure ticket sales. Upcoming dates come from the separate show calendar."));
    section.append(note, controls, results);
    const format = s => nick(s.venue) + " · " + fmt(s.cap);
    function draw() {
      const filtered = rows.filter(r => norm(r.band.artist).includes(norm(query)));
      filtered.sort((a,b) => {
        if (sort.value === "next") {
          const byDate = (a.next?.starts_at || "z").localeCompare(b.next?.starts_at || "z");
          if (byDate) return byDate;
        }
        if (sort.value === "jump") return b.ratio - a.ratio;
        return b.latest.date.localeCompare(a.latest.date);
      });
      count.textContent = filtered.length + (filtered.length === 1 ? " artist" : " artists");
      results.replaceChildren();
      if (!filtered.length) results.append(el("p", "empty", "No matching artists."));
      for (const { band, latest, peak, ratio, next } of filtered) {
        const card = el("article", "momentum-card");
        const title = el("div", "prediction-title");
        const artist = el("button", "", band.artist);
        artist.onclick = () => select(band.artist);
        title.append(artist, el("b", "growth", "+" + Math.round((ratio - 1) * 100) + "%"));
        card.append(title);
        tasteCue(card, band);
        for (const show of [peak, latest]) {
          const row = el("div", "momentum-step");
          row.append(el("span", "", monthYear(parseDate(show.date))), el("span", "", format(show)));
          card.append(row);
        }
        if (next) {
          const upcoming = el("div", "momentum-next");
          const date = new Date(next.starts_at).toLocaleDateString(undefined, {month:"short", day:"numeric", year:"numeric"});
          upcoming.append(el("span", "", date + " · " + next.venue.name));
          if (next.url?.startsWith("https://")) {
            const link = el("a", "tickets", "Tickets");
            Object.assign(link, {href: next.url, target: "_blank", rel: "noopener"});
            upcoming.append(link);
          }
          card.append(upcoming);
        }
        results.append(card);
      }
    }
    sort.onchange = draw;
    document.querySelector("#lookup").addEventListener("input", e => {
      if (state.tab === "climb") { query = e.target.value; draw(); }
    });
    draw();
  }
  return { render, get query() { return query; } };
})();
