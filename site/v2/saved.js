// Private bookmarks stay outside the shared profile, even when an artist is followed.
const shortlist = (() => {
  const localKey = "nbt.saved.local";
  const syncKey = "nbt.saved.sync";
  const syncing = () => Yours.hasKey && store.get(syncKey, false);
  const events = () => syncing() ? Yours.saved() : store.get(localKey, {});
  const upcoming = entries => Object.values(entries)
    .filter(ev => ev.starts_at.slice(0, 10) >= localDay())
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));

  function mark(button, saved) {
    button.setAttribute("aria-pressed", saved);
    const action = saved ? "Remove from Saved" : "Save show";
    button.title = action;
    button.setAttribute("aria-label", action + " · " + button.dataset.label);
    button.querySelector(".txt").textContent = saved ? "Saved" : "Save";
  }

  function attach(node, ev, artist) {
    const button = el("button", "bookmark");
    button.type = "button";
    button.dataset.event = ev.id;
    button.dataset.label = artist + " · " + fmtDate(ev.starts_at);
    button.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 1.5h10v13L8 11l-5 3.5Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg><span class="txt"></span>';
    mark(button, !!events()[ev.id]);
    button.onclick = () => {
      const saved = events();
      const add = !saved[ev.id];
      const entry = add ? {
        id: ev.id, artist, artists: ev.artists, starts_at: ev.starts_at, lineup: ev.lineup, url: ev.url,
        venue: { name: ev.venue.name, city: ev.venue.city },
      } : null;
      if (syncing()) Yours.updateSaved({ [ev.id]: entry });
      else {
        if (add) saved[ev.id] = entry;
        else delete saved[ev.id];
        store.set(localKey, saved);
        if (!!events()[ev.id] !== add) return toast("Couldn’t update this device’s bookmarks.");
      }
      document.querySelectorAll(".bookmark").forEach(b => {
        if (b.dataset.event === ev.id) mark(b, add);
      });
      if (currentTab() === "saved") select("saved");
      toast(add ? "Show saved · see Yours" : "Removed from Saved");
    };
    node.querySelector(".vote").append(button);
  }

  function moreDates(node, p, chip) {
    const today = localDay();
    const dates = (digest.calendar || []).filter(row =>
      row.id !== p.event.id && row.starts_at.slice(0, 10) >= today &&
      row.acts.some(act => Yours.keyOf(act.artist) === Yours.keyOf(p.artist)));
    if (!dates.length) return;
    const local = p.event.region !== "Toronto" && dates.some(row => row.region === "Toronto");
    const panel = el("div", "extra-dates");
    panel.hidden = !local;
    const toggle = el("button", "date-toggle", local ? (dates.length === 1 ? "Toronto date" : "Toronto dates") : chip.textContent);
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", !panel.hidden);
    toggle.onclick = () => {
      panel.hidden = !panel.hidden;
      toggle.setAttribute("aria-expanded", !panel.hidden);
    };
    chip.className = "date-chip";
    chip.replaceChildren(toggle);
    for (const row of dates) {
      const item = el("div", "extra-date");
      const details = el("div");
      const venue = venueName(row.venue.name);
      const place = venue.includes(row.region) ? venue : venue + " · " + row.region;
      details.append(el("strong", "", fmtDate(row.starts_at)),
        el("div", "muted", place));
      item.append(details);
      if (/^https:\/\//i.test(row.url)) {
        const tickets = node.querySelector(".tickets").cloneNode(true);
        tickets.href = row.url;
        tickets.setAttribute("aria-label", "Tickets · " + place + " · " + fmtDate(row.starts_at));
        item.append(tickets);
      }
      item.append(el("span", "vote"));
      attach(item, { ...row, lineup: row.acts.map(act => act.artist) }, p.artist);
      panel.append(item);
    }
    node.querySelector(".foot").after(panel);
  }

  function matches() {
    const followed = new Set(Yours.bands("follow").map(b => Yours.keyOf(b.artist)));
    const dates = new Map();
    const today = localDay();
    for (const row of digest.calendar || []) {
      if (row.starts_at.slice(0, 10) < today || dates.has(row.id)) continue;
      const lineup = row.acts.map(a => a.artist);
      const artists = lineup.filter(name => followed.has(Yours.keyOf(name)));
      if (artists.length) dates.set(row.id, {
        id: row.id, starts_at: row.starts_at, venue: row.venue, url: row.url,
        lineup, artists, artist: artists.join(" · "),
      });
    }
    return [...dates.values()].sort((a,b) => a.starts_at.localeCompare(b.starts_at));
  }

  // Remember event IDs locally. A newly followed artist's existing dates
  // should not appear to be new announcements.
  const seenKey = "nbt.v2.following.seen";
  const highlighted = new Set();
  function updateNotice(tier) {
    const dates = matches();
    const today = localDay();
    const previous = store.get(seenKey, null);
    const seen = Object.fromEntries(Object.entries(previous || {}).filter(([, day]) => day >= today));
    if (tier !== "following") highlighted.clear();
    const fresh = previous ? dates.filter(ev => !seen[ev.id]) : [];
    const reading = tier === "following" && !document.hidden;
    if (reading) fresh.forEach(ev => highlighted.add(ev.id));
    const unread = new Set(reading ? [] : fresh.map(ev => ev.id));
    // Wait for the profile before marking non-matches seen. Otherwise a
    // first render with stale follows can swallow a notification.
    if (Yours.status !== "local" && digest.calendar?.length) {
      for (const row of digest.calendar) {
        const day = row.starts_at.slice(0, 10);
        if (day >= today && !unread.has(row.id)) seen[row.id] = day;
      }
      store.set(seenKey, seen);
    }
    const tab = document.querySelector('#tabs [data-tier="saved"]');
    tab.querySelector(".show-new")?.remove();
    if (unread.size) tab.append(el("span", "show-new", "New shows from artists you follow"));
    return { dates, unread };
  }

  function showDates(list, shows, heading) {
    if (heading) {
      const title = el("h2", "week-title", heading);
      title.append(el("span", "", shows.length));
      list.append(title);
    }
    for (const ev of shows) {
      const card = document.getElementById("card").content.firstElementChild.cloneNode(true);
      card.classList.add("shortlist");
      fillDate(card, ev.starts_at);
      card.querySelector(".head").replaceChildren(el("h2", "artist", ev.artist));
      if (currentTab() === "following" && highlighted.has(ev.id)) {
        card.querySelector(".head").append(el("span", "show-new", "New"));
      }
      card.querySelector(".where").textContent = [venueName(ev.venue.name), ev.venue.city].filter(Boolean).join(" · ");
      const others = ev.lineup.filter(a => !(ev.artists || [ev.artist]).includes(a));
      if (others.length) card.querySelector(".why").append(el("li", "", "Also on the bill · " + others.join(", ")));
      const tickets = card.querySelector(".tickets");
      if (/^https:\/\//i.test(ev.url)) tickets.href = ev.url;
      else tickets.replaceWith(el("span", "muted small", "Ticket link unavailable"));
      card.querySelector(".listen").remove();
      card.querySelector(".vote").replaceChildren();
      attach(card, ev, ev.artist);
      list.append(card);
    }
  }

  function following(list, dates) {
    const touring = new Set(dates.flatMap(ev => ev.artists.map(Yours.keyOf)));
    const artists = Yours.bands("follow");
    const quiet = artists.filter(b => !touring.has(Yours.keyOf(b.artist)));
    if (dates.length) showDates(list, dates, "Coming to Toronto");
    else list.append(el("p", "muted", artists.length ? "No upcoming Toronto dates in this calendar." : "Star an artist in Discover or Shows to track their Toronto dates."));
    if (quiet.length) {
      const heading = el("h2", "week-title", "No Toronto dates listed");
      heading.append(el("span", "", quiet.length));
      list.append(heading);
      const names = el("ul", "quiet-artists");
      for (const band of quiet) names.append(el("li", "", band.artist));
      list.append(names);
    }
    const manage = el("a", "manage-follows", "Manage followed artists and rooms");
    manage.href = "v2/#settings";
    manage.onclick = e => {
      e.preventDefault();
      preferences.open('[data-group="follow"]');
    };
    list.append(manage);
  }

  function renderHistory(list) {
    const grouped = new Map();
    for (const row of digest.attended_ledger || []) {
      const [day, month, year] = row.date.split("-");
      const date = [year, month, day].join("-");
      const key = JSON.stringify([date, row.venue, row.city]);
      if (!grouped.has(key)) grouped.set(key, { date, venue: row.venue, city: row.city, artists: new Map() });
      grouped.get(key).artists.set(row.artist, row.listeners_now ?? -1);
    }
    const shows = [...grouped.values()].sort((a, b) => b.date.localeCompare(a.date));
    // Estimate billing from current popularity. Stable sort keeps source order for ties and missing counts.
    for (const show of shows) {
      show.lineup = [...show.artists].sort((a, b) => b[1] - a[1]).map(([name]) => name).join(" · ");
    }
    if (!shows.length) return list.append(el("p", "empty", "No attended shows available from setlist.fm."));
    const heading = el("h2", "week-title", "Seen live");
    const count = el("span");
    count.setAttribute("aria-live", "polite");
    heading.append(count);
    const search = el("input", "history-search");
    search.type = "search";
    search.placeholder = "Search artist, venue, city or year";
    search.setAttribute("aria-label", search.placeholder);
    const results = el("div", "history-results");
    const field = el("div", "history-field");
    const clear = el("button", "history-clear", "×");
    clear.type = "button";
    clear.setAttribute("aria-label", "Clear search");
    clear.onclick = () => {
      search.value = "";
      filter();
      search.focus();
    };
    field.append(search, clear);
    list.append(heading, field, results);
    const normalize = value => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    function filter() {
      results.replaceChildren();
      clear.hidden = !search.value;
      const query = normalize(search.value.trim());
      let year, total = 0;
      for (const show of shows) {
        const artists = show.lineup;
        const place = [show.venue, show.city].filter(Boolean).join(", ");
        if (!normalize([artists, place, show.date].join(" ")).includes(query)) continue;
        if (year !== show.date.slice(0, 4)) {
          year = show.date.slice(0, 4);
          results.append(el("h3", "week-title", year));
        }
        const card = el("article", "card");
        const when = document.querySelector("#card").content.querySelector(".when").cloneNode(true);
        fillDate(when, show.date + "T12:00:00");
        when.querySelector(".rel").remove();
        const body = el("div", "body");
        body.append(el("h4", "artist", artists), el("p", "where", place));
        card.append(when, body);
        results.append(card);
        total++;
      }
      count.textContent = total + (total === 1 ? " show" : " shows");
      if (!total) results.append(el("p", "empty", "No matching shows."));
    }
    search.oninput = filter;
    filter();
  }

  function render(list, tier, { dates, unread }) {
    const button = document.querySelector('#your-filters [data-tier="following"]');
    button.textContent = "Following";
    if (unread.size) button.append(el("span", "show-new", "· " + unread.size + " new"));
    else if (dates.length) {
      const count = el("span", "date-count", dates.length);
      count.setAttribute("aria-label", dates.length + " upcoming Toronto shows");
      button.append(count);
    }
    if (tier === "settings") return preferences.render(list);
    if (tier === "history") return renderHistory(list);
    if (tier === "following") return following(list, dates);
    const shows = upcoming(events());
    const top = el("div", "title-row");
    const title = el("h2", "week-title", "Saved shows");
    title.append(el("span", "", shows.length));
    top.append(title);
    list.append(top);
    if (!shows.length) list.append(el("p", "empty", "Bookmark a show in Discover or Shows to find its ticket link here."));
    showDates(list, shows);
    storageControls(list);
  }

  function keepLocal() {
    if (syncing()) {
      store.set(localKey, Yours.saved());
      store.set(syncKey, false);
    }
  }

  function storageControls(list) {
    const shows = upcoming(events());
    const settings = el("details", "save-settings");
    settings.append(el("summary", "", syncing() ? "Saved shows · Public GitHub sync" : "Saved shows · This device"));
    settings.append(el("p", "", "Sync publishes saved show details in your public GitHub history. Turning it off keeps a local copy and leaves published entries online."));
    if (Yours.hasKey) {
      const toggle = el("button", "roomchip", syncing() ? "Use this device only" : "Publish and sync saved shows");
      toggle.onclick = () => {
        const enable = !syncing();
        if (enable) {
          const entries = Object.fromEntries(shows.map(ev => [ev.id, ev]));
          if (shows.length) Yours.updateSaved(entries);
          store.set(syncKey, true);
        } else keepLocal();
        select(currentTab());
      };
      settings.append(toggle);
    } else {
      const setup = el("a", "", "Set up GitHub access");
      setup.href = "v2/#settings";
      setup.onclick = e => {
        e.preventDefault();
        preferences.open("#keybox");
      };
      settings.append(setup);
    }
    list.append(settings);
    if (syncing()) {
      const status = el("p", "muted small");
      status.id = "saved-status";
      list.append(status);
      updateStatus();
    }
  }
  function updateStatus() {
    const status = document.getElementById("saved-status");
    if (status) status.textContent = ({ synced: "Synced", saving: "Saving…", error: "Sync failed", badkey: "Check your GitHub key" })[Yours.status] || "";
  }
  Yours.onChange(updateStatus);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && digest && currentTab() === "following") select("following");
  });
  return { storageControls, keepLocal, attach, moreDates, render, matches, showDates, updateNotice };
})();
