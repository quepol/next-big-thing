// Same overlap calculation as the SF research report. Keep room affinity
// separate from the personal match score for each show.
const venueGuide = (() => {
  let query = "";
  function render(digest, bands) {
    const root = document.getElementById("tab-rivers");
    const section = el("section", "rsec venue-guide");
    root.replaceChildren(section);
    const data = D.research;
    const { byRoom } = roomsByKey(digest);
    const sources = data.sf_venues.map(s => s.name);
    const reach = new Map(sources.map(name => [name,
      data.shared_artists.filter(a => a.sf.includes(name)).length / data.toronto.artists]));
    const controls = el("div", "venue-controls");
    const source = el("select");
    source.setAttribute("aria-label", "San Francisco room");
    source.add(new Option("All SF rooms", ""));
    for (const name of sources) source.add(new Option(name));
    const upcoming = el("input");
    upcoming.type = "checkbox";
    upcoming.checked = true;
    const label = el("label");
    label.append(upcoming, "With shows");
    controls.append(source, label);
    const note = el("details", "momentum-note");
    const report = el("a", "", "Full SF overlap report");
    report.href = "venues.html?v2";
    const baseline = el("p");
    const percent = share => (share * 100).toFixed(1) + "%";
    note.append(el("summary", "", "How rooms match · " + monthYear(parseDate(data.generated_at.slice(0,10)))),
      baseline, el("p", "", "We compare rooms with at least 20 artists and 5 in common. Your show picks use a separate taste score."), report);
    const results = el("div", "prediction-list");
    const count = el("strong");
    count.setAttribute("aria-live", "polite");
    section.append(el("h2", "", "Toronto rooms by SF overlap"), note, controls, count, results);
    function draw() {
      const sf = source.value;
      const average = sf ? reach.get(sf) : data.baseline;
      baseline.textContent = `Across Toronto, ${percent(average)} of artists also played ${sf || "at least one of your SF rooms"}. A room marked 3× has three times that percentage.`;
      const matches = [];
      for (const venue of data.toronto_venues) {
        const key = roomKey(venue.name);
        const shared = sf ? venue.by_sf_venue[sf] || 0 : venue.overlap;
        if (venue.artists < 20 || shared < 5 || !norm(venue.name).includes(norm(query))) continue;
        const shows = (byRoom.get(key)?.rows || []).filter(r => r.acts.length && bands[Yours.keyOf(r.acts[0].artist)]?.state !== "hide")
          .sort((a,b) => a.starts_at.localeCompare(b.starts_at));
        if (upcoming.checked && !shows.length) continue;
        const lift = sf ? shared / venue.artists / reach.get(sf) : venue.lift;
        matches.push({venue, key, shared, lift, shows});
      }
      matches.sort((a,b) => b.lift - a.lift || b.shared - a.shared);
      count.textContent = matches.length + (matches.length === 1 ? " room" : " rooms");
      results.replaceChildren();
      if (!matches.length) results.append(el("p", "empty", "No matching rooms. Try a different SF room or clear the filters."));
      for (const {venue, key, shared, lift, shows} of matches) {
        const card = el("article", "momentum-card");
        const title = el("div", "prediction-title");
        title.append(el("strong", "", venue.name), el("b", "growth", lift.toFixed(1) + "×"));
        const capacity = CAPS[venue.name.toLowerCase()] || byRoom.get(key)?.cap;
        const facts = el("div", "prediction-date", (typeof capacity === "number" ? fmt(capacity) + " capacity · " : "") + fmt(shared) + " shared artists (" + percent(shared / venue.artists) + ")");
        const examples = el("details", "venue-artists");
        const names = venue.overlap_artists.filter(name => !sf || D.shared.get(norm(name))?.sf.includes(sf));
        names.sort((a,b) => {
          const weight = n => Number(D.seen.has(norm(n))) + (D.shared.get(norm(n))?.affinity || 0);
          return weight(b) - weight(a);
        });
        const visible = names.filter(name => bands[Yours.keyOf(name)]?.state !== "hide");
        examples.append(el("summary", "", visible.slice(0, 3).join(" · ")));
        examples.ontoggle = () => {
          if (!examples.open || examples.childElementCount > 1) return;
          const artists = el("div");
          for (const name of visible) {
            const button = el("button", "", name);
            button.onclick = () => select(name);
            artists.append(button);
          }
          examples.append(artists);
        };
        card.append(title, facts);
        if (visible.length) card.append(examples);
        if (shows.length) {
          const next = shows[0];
          const date = new Date(next.starts_at).toLocaleDateString(undefined, {month:"short",day:"numeric"});
          const link = el("a", "tickets", shows.length + (shows.length === 1 ? " show" : " shows") + " ›");
          link.href = "v2/?room=" + encodeURIComponent(key) + "#rooms";
          link.setAttribute("aria-label", "View shows at " + venue.name);
          const line = el("div", "momentum-next");
          line.append(el("span", "", date + " · " + next.acts[0].artist), link);
          card.append(line);
        } else card.append(el("div", "momentum-next", "No upcoming shows listed"));
        results.append(card);
      }
    }
    source.onchange = upcoming.onchange = draw;
    document.getElementById("lookup").addEventListener("input", e => {
      if (state.tab === "rivers") { query = e.target.value; draw(); }
    });
    draw();
  }
  return { render, get query() { return query; } };
})();
