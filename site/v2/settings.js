// Keep the panel across profile refreshes so open sections and edits survive.
const preferences = (() => {
  const panel = document.querySelector("#settings-template").content.firstElementChild;
  const find = selector => panel.querySelector(selector);
  const status = {
    local: "Loading profile…", synced: "Synced with GitHub", saving: "Saving…",
    nokey: "No GitHub key on this device",
    badkey: "Check your GitHub key and repository permissions.",
    error: "Couldn’t reach GitHub. Showing this device’s copy."
  };

  function draw() {
    if (!panel.isConnected) return;
    rooms.followed = Yours.rooms(rooms.followed);
    for (const kind of ["follow", "hide", "rooms"]) {
      const group = find('[data-group="' + kind + '"]');
      const isRoom = kind === "rooms";
      const items = isRoom ? rooms.followed : Yours.bands(kind).map(b => b.artist);
      group.querySelector("span").textContent = items.length;
      const list = group.querySelector("ul");
      list.replaceChildren();
      if (!items.length) list.append(el("li", "empty", "None yet."));
      for (const key of items) {
        const name = isRoom ? rooms.names.get(key) || key : key;
        const row = el("li");
        const undo = el("button", "linkish", kind === "hide" ? "Unhide" : "Unfollow");
        undo.setAttribute("aria-label", undo.textContent + " " + name);
        undo.onclick = () => {
          if (isRoom) {
            const known = store.get(ROOMS_KNOWN_KEY, []);
            if (!known.includes(key)) store.set(ROOMS_KNOWN_KEY, [...known, key]);
            Yours.setRooms(rooms.followed.filter(k => k !== key));
          } else {
            Yours.setBand(key, null);
            shortlist.updateNotice("settings");
          }
        };
        row.append(el("span", "yname", name), undo);
        list.append(row);
      }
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

  function render(list) {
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
  return { render, open };
})();
