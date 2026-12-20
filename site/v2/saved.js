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
        id: ev.id, artist, starts_at: ev.starts_at, lineup: ev.lineup, url: ev.url,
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

  function render(list) {
    const shows = upcoming(events());
    const top = el("div", "title-row");
    const title = el("h2", "week-title", "Saved shows");
    title.append(el("span", "", shows.length));
    const manage = el("a", "", "Following & settings");
    manage.href = "yours.html";
    top.append(title, manage);
    list.append(top);
    if (!shows.length) list.append(el("p", "empty", "Bookmark a show in Discover or Shows to find its ticket link here."));
    for (const ev of shows) {
      const card = document.getElementById("card").content.firstElementChild.cloneNode(true);
      card.classList.add("shortlist");
      fillDate(card, ev.starts_at);
      card.querySelector(".head").replaceChildren(el("h2", "artist", ev.artist));
      card.querySelector(".where").textContent = [venueName(ev.venue.name), ev.venue.city].filter(Boolean).join(" · ");
      const others = ev.lineup.filter(a => a !== ev.artist);
      if (others.length) card.querySelector(".why").append(el("li", "", "Also on the bill · " + others.join(", ")));
      const tickets = card.querySelector(".tickets");
      if (/^https:\/\//i.test(ev.url)) tickets.href = ev.url;
      else tickets.replaceWith(el("span", "muted small", "Ticket link unavailable"));
      card.querySelector(".listen").remove();
      card.querySelector(".vote").replaceChildren();
      attach(card, ev, ev.artist);
      list.append(card);
    }
    const settings = el("details", "save-settings");
    settings.append(el("summary", "", syncing() ? "Public GitHub sync" : "Saved on this device"));
    settings.append(el("p", "", "Sync publishes saved show details in your public GitHub history. Turning it off keeps a local copy and leaves published entries online."));
    if (Yours.hasKey) {
      const toggle = el("button", "roomchip", syncing() ? "Use this device only" : "Publish and sync saved shows");
      toggle.onclick = () => {
        const enable = !syncing();
        if (enable) {
          const entries = Object.fromEntries(shows.map(ev => [ev.id, ev]));
          if (shows.length) Yours.updateSaved(entries);
        } else store.set(localKey, Yours.saved());
        store.set(syncKey, enable);
        select("saved");
      };
      settings.append(toggle);
    } else {
      const setup = el("a", "", "Set up GitHub access");
      setup.href = "yours.html#saving";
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
  return { attach, render };
})();
