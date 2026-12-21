const predictions = (() => {
  const active = new URLSearchParams(location.search).has("v2");
  if (!active) return { active };
  document.body.classList.add("backstage");
  const home = document.querySelector(".crumb a");
  home.href = "v2/";
  home.textContent = "← Next Big Thing";
  home.parentElement.replaceChildren(home);
  document.querySelector("#tab-rivers a")?.setAttribute("href", "venues.html?v2");
  const nav = document.querySelector("#xtabs");
  const ledger = nav.querySelector('[data-tab="ledger"]');
  ledger.dataset.tab = "predictions";
  ledger.textContent = "Predictions";
  nav.prepend(ledger);
  nav.querySelector('[data-tab="climb"]').textContent = "Momentum";
  nav.querySelector('[data-tab="rivers"]').textContent = "Venues";
  nav.querySelector('[data-tab="bands"]').textContent = "My Taste";
  nav.querySelector('[data-tab="attended"]').remove();
  document.querySelector("#tab-ledger").id = "tab-predictions";
  const box = document.querySelector("#ledger");
  box.previousElementSibling.textContent = "Last.fm listeners since each artist was first picked as a Next Big Thing.";
  const input = document.querySelector("#lookup");
  let query = "";
  function tab(t) {
    if (t === "bands") {
      input.removeAttribute("list");
      input.placeholder = "Search your artists";
      input.setAttribute("aria-label", input.placeholder);
      input.value = myTaste.query;
      return;
    }
    if (t === "climb" || t === "rivers") {
      input.removeAttribute("list");
      input.placeholder = t === "rivers" ? "Search Toronto rooms" : "Search momentum";
      input.setAttribute("aria-label", input.placeholder);
      input.value = t === "rivers" ? venueGuide.query : momentum.query;
      return;
    }
    const on = t === "predictions";
    input.placeholder = on ? "Search predictions" : "Look up a band…";
    input.setAttribute("aria-label", input.placeholder);
    if (on) input.removeAttribute("list");
    else input.setAttribute("list", "bands");
    input.value = on ? query : state.selected || "";
  }
  const date = iso => iso ? parseDate(iso.slice(0, 10)).toLocaleDateString(undefined,
    {month:"short", day:"numeric", year:"numeric"}) : "Unknown";
  const normalize = s => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  function render(digest, bands) {
    const rows = (digest.ledger || []).map(r => ({ ...r,
      growth: r.listeners_at_flag > 0 && Number.isFinite(r.listeners_now)
        ? 100 * (r.listeners_now / r.listeners_at_flag - 1) : null
    }));
    const bar = el("div", "prediction-bar");
    const count = el("strong");
    count.setAttribute("aria-live", "polite");
    const label = el("label", "sort", "Sort by");
    const sort = el("select");
    sort.add(new Option("Most growth", "growth"));
    sort.add(new Option("Newest picks", "new"));
    sort.add(new Option("Oldest picks", "old"));
    sort.add(new Option("Artist", "artist"));
    label.append(sort);
    bar.append(count, label);
    const results = el("div", "prediction-list");
    box.append(bar, results);
    const preference = artist => bands[Yours.keyOf(artist)]?.state;
    const seen = new Set((digest.attended_ledger || []).map(r => norm(r.artist)));

    function card(r) {
      const item = el("details", "prediction");
      const top = el("summary");
      const title = el("div", "prediction-title");
      const growth = r.growth == null ? "—" : r.growth.toLocaleString(undefined,
        { signDisplay: "exceptZero", maximumFractionDigits: 1 }) + "%";
      title.append(el("strong", "", r.artist), el("b", "growth", growth));
      const numbers = el("div", "comparison");
      const latest = r.listeners_now == null ? "Awaiting update" : fmt(r.listeners_now);
      numbers.append(el("span", "", (r.listeners_at_flag == null ? "—" : fmt(r.listeners_at_flag)) + " → " + latest));
      const flags = [preference(r.artist) === "follow" && "Following", seen.has(norm(r.artist)) && "Seen live"].filter(Boolean);
      const caption = el("div", "prediction-date", "Picked " + date(r.first_flagged) + (flags.length ? " · " + flags.join(" · ") : ""));
      top.append(title, caption, numbers);
      item.append(top);
      const more = el("div", "prediction-info");
      if (r.checked) more.append(el("p", "", "Listeners checked " + date(r.checked)));
      if (r.event) more.append(el("p", "", "Original show · " + r.event.venue + " · " + date(r.event.starts_at)));
      const rep = D?.repeat.get(norm(r.artist));
      if (rep) {
        const steps = climbOf(rep).steps;
        if (steps.length > 1) more.append(el("p", "", "Toronto headline capacity · " + steps.map(s => fmt(s.cap)).join(" → ")));
      }
      if (r.score_at_flag != null) more.append(el("strong", "", "Original pick · " + strengthOf("next_big_thing", r.score_at_flag).n.toFixed(1) + "/10"));
      const reasons = el("ul");
      for (const reason of r.reasons || []) reasons.append(el("li", "", reason));
      more.append(reasons);
      item.append(more);
      return item;
    }
    function draw() {
      const filtered = rows.filter(r => preference(r.artist) !== "hide" && normalize(r.artist).includes(normalize(query.trim())));
      filtered.sort((a,b) => {
        if (sort.value === "artist") return a.artist.localeCompare(b.artist);
        if (sort.value === "growth") return (b.growth ?? -Infinity) - (a.growth ?? -Infinity);
        return a.first_flagged.localeCompare(b.first_flagged) * (sort.value === "old" ? 1 : -1);
      });
      count.textContent = filtered.length + (filtered.length === 1 ? " artist" : " artists");
      results.replaceChildren(...filtered.map(card));
      if (!filtered.length) results.append(el("p", "empty", rows.length ? "No matching artists." : "No predictions available."));
    }
    function refreshBands() {
      const profile = store.get("nbt.yours", null);
      if (profile?.bands) { bands = profile.bands; draw(); }
    }
    window.addEventListener("storage", e => { if (e.key === "nbt.yours") refreshBands(); });
    window.addEventListener("pageshow", e => { if (e.persisted) refreshBands(); });
    sort.onchange = draw;
    input.addEventListener("input", () => {
      if (state.tab === "predictions") { query = input.value; draw(); }
    });
    draw();
  }
  return { active, render, tab };
})();
