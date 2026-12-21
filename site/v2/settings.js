// Keep the panel across profile refreshes so open sections and edits survive.
const preferences = (() => {
  const panel = document.querySelector("#settings-template").content.firstElementChild;
  const find = selector => panel.querySelector(selector);
  const status = {
    local: "Loading profile…", synced: "Synced with GitHub", saving: "Saving…",
    nokey: "Preferences saved on this device",
    badkey: "Check your GitHub key and repository permissions.",
    error: "GitHub unavailable. Changes stay here until sync succeeds."
  };

  const groups = [...panel.querySelectorAll("[data-group]")];
  const routes = groups.map(group => "settings-" + group.dataset.group);
  let manager;

  function itemsFor(kind) {
    if (kind !== "rooms") return Yours.bands(kind);
    return rooms.followed.map(key => ({ key, artist: rooms.names.get(key) || key }))
      .sort((a, b) => a.artist.localeCompare(b.artist));
  }

  function management(kind) {
    const room = kind === "rooms";
    const hidden = kind === "hide";
    const group = groups.find(g => g.dataset.group === kind);
    const view = el("section", "management");
    const back = el("a", "manage-follows", "‹ Settings");
    back.href = "v2/#settings";
    const title = el("h2", "week-title", group.firstChild.textContent);
    const count = el("span");
    count.setAttribute("aria-live", "polite");
    title.append(count);
    const field = el("div", "history-field");
    const search = el("input", "history-search");
    search.type = "search";
    search.placeholder = room ? "Search rooms" : "Search artists";
    search.setAttribute("aria-label", search.placeholder);
    const clear = el("button", "history-clear", "×");
    clear.setAttribute("aria-label", "Clear search");
    field.append(search, clear);
    view.append(back, title, field);
    const sort = el("select");
    if (!room) {
      const label = el("label", "sort", "Sort by");
      sort.add(new Option("A–Z", "name"));
      sort.add(new Option(hidden ? "Recently hidden" : "Recently followed", "recent"));
      sort.value = hidden ? "recent" : "name";
      label.append(sort);
      view.append(label);
    }
    const list = el("ul", "ylist settings-box");
    view.append(list);
    let timer;
    const notice = el("div", "toast on undo-pref");
    notice.setAttribute("role", "status");

    function remove(item) {
      const index = rooms.followed.indexOf(item.key);
      if (room) {
        const known = store.get(ROOMS_KNOWN_KEY, []);
        if (!known.includes(item.key)) store.set(ROOMS_KNOWN_KEY, [...known, item.key]);
        Yours.setRooms(rooms.followed.filter(k => k !== item.key));
      } else {
        Yours.setBand(item.artist, null);
        shortlist.updateNotice(currentTab());
      }
      const undo = el("button", "linkish", "Undo");
      undo.onclick = () => {
        notice.remove();
        if (room) {
          const restored = [...rooms.followed];
          if (!restored.includes(item.key)) restored.splice(index, 0, item.key);
          Yours.setRooms(restored);
        } else {
          Yours.restoreBand(item);
          shortlist.updateNotice(currentTab());
        }
      };
      notice.replaceChildren(el("span", "", (hidden ? "Unhidden" : "Unfollowed") + " · " + item.artist), undo);
      view.append(notice);
      clearTimeout(timer);
      timer = setTimeout(() => notice.remove(), 8000);
    }

    const normalize = text => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    function refresh() {
      const query = normalize(search.value.trim());
      clear.hidden = !search.value;
      const items = itemsFor(kind).filter(item => normalize(item.artist).includes(query));
      if (sort.value === "recent") items.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
      count.textContent = items.length;
      list.replaceChildren();
      if (!items.length) list.append(el("li", "empty", query ? "No matches." : "None yet."));
      for (const item of items) {
        const row = el("li");
        const name = el("span", "yname", item.artist);
        const date = new Date(item.at);
        if (item.at && !isNaN(date)) {
          const formatted = date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
          name.append(el("span", "ywhen", (hidden ? "Hidden " : "Followed ") + formatted));
        }
        const action = el("button", "linkish", hidden ? "Unhide" : "Unfollow");
        action.setAttribute("aria-label", action.textContent + " " + item.artist);
        action.onclick = () => remove(item);
        row.append(name, action);
        list.append(row);
      }
    }
    search.oninput = sort.onchange = refresh;
    clear.onclick = () => { search.value = ""; refresh(); search.focus(); };
    return { kind, view, refresh };
  }

  function draw() {
    if (!panel.isConnected && !manager?.view.isConnected) return;
    rooms.followed = Yours.rooms(rooms.followed);
    if (manager?.view.isConnected) return manager.refresh();
    for (const group of groups) {
      group.querySelector("span").textContent = itemsFor(group.dataset.group).length;
    }
    find("#status").textContent = status[Yours.status];
    find("#forget").hidden = !Yours.hasKey;
    const storage = find(".storage");
    const open = storage.querySelector("details")?.open;
    storage.replaceChildren();
    shortlist.storageControls(storage);
    storage.querySelector("details").open = !!open;
  }

  find("#savekey").onclick = () => {
    const input = find("#key");
    const value = input.value.trim();
    if (!value) return;
    input.value = "";
    Yours.setKey(value);
    draw();
  };
  find("#forget").onclick = () => {
    shortlist.keepLocal();
    Yours.setKey("");
    draw();
  };
  Yours.onChange(draw);

  function render(list, tier) {
    if (routes.includes(tier)) {
      const kind = tier.slice("settings-".length);
      if (manager?.kind !== kind) manager = management(kind);
      list.append(manager.view);
      draw();
      return;
    }
    manager = null;
    list.append(panel);
    find(".updated").textContent = digest.generated_at
      ? "Shows updated " + new Date(digest.generated_at).toLocaleString() : "Demo data";
    draw();
  }
  function open(group) {
    select("settings");
    const section = find(group);
    section.open = true;
    section.querySelector("summary").focus({ preventScroll: true });
    section.scrollIntoView({ block: "center" });
  }
  return { render, open, routes };
})();
