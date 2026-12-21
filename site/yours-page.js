// The Yours page: the bands you follow and hide, the rooms you follow, and this device's key.
// All the data handling is in yours.js; this only draws it.

(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const titleCase = (s) => s.replace(/(^|\s)\w/g, (c) => c.toUpperCase()); // "lee's palace" -> "Lee's Palace"
  const STATUS = {
    synced: "Saved to GitHub. Every device sees these lists.",
    saving: "Saving…",
    nokey: "Changes stay in this browser. Adding a GitHub key publishes pending preferences to the public profile.",
    error: "Couldn't reach GitHub. Changes are kept on this device and saved next time.",
    badkey: "GitHub didn't accept this device's key: it may have expired, or lack Contents: read and write for this repo. Changes are kept on this device until a new key is saved.",
    local: "Loading…",
  };

  function list(id, items, undoLabel, undo) {
    const ul = $(id);
    ul.replaceChildren();
    if (!items.length) return ul.append(el("li", "empty", "None yet."));
    for (const b of items) {
      const li = el("li");
      li.append(el("span", "yname", b.label));
      if (b.when) li.append(el("span", "ywhen", b.when));
      if (undo) {
        const btn = el("button", "linkish", undoLabel);
        btn.type = "button";
        btn.addEventListener("click", () => undo(b));
        li.append(btn);
      }
      ul.append(li);
    }
  }

  const since = (iso) => {
    const d = new Date(iso);
    return isNaN(d) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  };

  function draw() {
    for (const which of ["follow", "hide"]) {
      const items = Yours.bands(which).map((b) => ({ label: b.artist, when: since(b.at), artist: b.artist }));
      $(`n-${which}`).textContent = items.length || "";
      list(which, items, which === "follow" ? "Unfollow" : "Unhide", (b) => Yours.setBand(b.artist, null));
    }
    const followed = Yours.rooms(DEFAULT_ROOMS);
    list("rooms", followed.map((k) => ({ label: titleCase(k), key: k })), "Unfollow",
      (r) => {
        Yours.setRooms(Yours.rooms(DEFAULT_ROOMS).filter((k) => k !== r.key));
        // Remember it, so a quiet room can still be found and followed again on Picks.
        try {
          const known = JSON.parse(localStorage.getItem(ROOMS_KNOWN_KEY)) || [];
          if (!known.includes(r.key)) localStorage.setItem(ROOMS_KNOWN_KEY, JSON.stringify([...known, r.key]));
        } catch {}
      });
    $("status").textContent = STATUS[Yours.status] || "";
    $("keybox").open = !Yours.hasKey;
    $("forget").hidden = !Yours.hasKey;
  }

  $("savekey").addEventListener("click", () => {
    const v = $("key").value.trim();
    if (!v) return;
    $("key").value = "";
    Yours.setKey(v).then(draw);
  });
  $("forget").addEventListener("click", () => Yours.setKey("").then(draw));
  // Tabs, as on Picks and Backstage: one section at a time, kept in the address (#hidden).
  const TABS = ["following", "hidden", "rooms", "saving"];
  function showTab(t) {
    if (!TABS.includes(t)) t = TABS[0];
    document.querySelectorAll("#ytabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === t));
    for (const id of TABS) $(`tab-${id}`).hidden = id !== t;
    if (location.hash.slice(1) !== t) history.replaceState(null, "", `#${t}`);
  }
  $("ytabs").addEventListener("click", (e) => {
    const t = e.target.closest("button")?.dataset.tab;
    if (!t) return;
    // As on the other pages: if the bar is frozen, start the new tab just under it.
    const stuck = $("tabbar").getBoundingClientRect().top <= 0;
    showTab(t);
    if (stuck) window.scrollTo({ top: $("tabbar-mark").getBoundingClientRect().top + window.scrollY });
  });
  window.addEventListener("hashchange", () => showTab(location.hash.slice(1)));
  showTab(location.hash.slice(1));

  Yours.onChange(draw);
  draw();
  Yours.load();
})();
