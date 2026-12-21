const myTaste = (() => {
  let query = "";
  function render(digest, bands) {
    const page = el("section", "rsec taste");
    document.getElementById("tab-bands").replaceChildren(page);
    const since = Number(digest.generated_at?.slice(0,4)) - 3;
    // Rank against the full model, keeping equal published weights tied.
    const ranks = new Map();
    (digest.bands || []).filter(r => r.seed && r.weight != null)
      .sort((a,b) => b.weight - a.weight)
      .forEach((r,i) => {
        if (!ranks.has(r.weight)) ranks.set(r.weight, i + 1);
      });
    const visible = name => bands[Yours.keyOf(name)]?.state !== "hide";
    const rows = (digest.bands || []).filter(r => visible(r.artist));
    // Only link picks whose published explanation explicitly names this artist.
    const links = new Map();
    for (const tier of ["next_big_thing","would_like"]) {
      for (const pick of digest.picks?.[tier] || []) {
        if (!visible(pick.artist)) continue;
        for (const reason of pick.reasons || []) {
          if (!reason.startsWith("similar to ")) continue;
          for (const [,name,weight] of reason.slice(11).matchAll(/(.+?) \((\d+\.\d+)\)(?:, |$)/g)) {
            const key = norm(name);
            if (!links.has(key)) links.set(key, []);
            links.get(key).push({artist:pick.artist,weight});
          }
        }
      }
    }
    const modes = {
      influence: ["Influences", r => r.seed, "How your picks take shape",
        "The pink number ranks artists by influence across your whole taste profile. Equal weights share a rank. Listening on different days and listening recently both count. Favourites keep their weight and live shows can give an artist a boost. Discover links show current picks that cite this artist."],
      travel: ["Worth the trip", r => r.travel.length, "Why these artists qualify",
        "We check out-of-town dates for recent favourites, artists in heavy rotation, handpicked favourites and artists you’ve seen live."],
      faded: ["Past favourites", r => r.top && !r.travel.length, "Why these artists dropped off",
        "These artists are in your all-time top 200 by listening days. You haven’t played them since the start of " + since + ", and they no longer trigger out-of-town alerts."],
      all: ["All", () => true, "Who’s included",
        "Artists that influence recommendations, qualify for travel alerts or rank in your top 200 by listening days."]
    };
    const filters = el("div", "taste-filters");
    const note = el("details", "momentum-note");
    const bar = el("div", "prediction-bar");
    const count = el("strong");
    count.setAttribute("aria-live","polite");
    const label = el("label", "sort", "Sort by");
    const sort = el("select");
    for (const [value,text] of [["weight","Influence"],["days","Days played"],["last","Last played"],["name","Artist"]]) sort.add(new Option(text,value));
    label.append(sort);
    bar.append(count,label);
    const results = el("div","prediction-list");
    page.append(filters,note,bar,results);
    let mode;
    function change(next) {
      mode = next;
      for (const b of filters.children) b.setAttribute("aria-pressed",b.dataset.mode === mode);
      note.replaceChildren(el("summary","",modes[mode][2]),el("p","",modes[mode][3]));
      sort.value = mode === "influence" ? "weight" : "days";
      draw();
    }
    for (const [key,[name]] of Object.entries(modes)) {
      const b = el("button","",name);
      b.dataset.mode = key;
      b.onclick = () => change(key);
      filters.append(b);
    }
    const reasons = {rotation:"In rotation", heavy:"Heavy rotation", love:"Favourite", live:"Seen live"};
    function card(r) {
      const item = el("article","momentum-card taste-card");
      const title = el("div","prediction-title");
      title.append(el("strong","",r.artist));
      if (r.seed && r.weight != null) {
        const rank = ranks.get(r.weight);
        const badge = el("span","influence-rank","#" + rank);
        badge.title = "Influence rank #" + rank;
        badge.setAttribute("aria-label", badge.title);
        title.append(badge);
      }
      const details = el("details","taste-details");
      const plays = r.days ? fmt(r.plays) + " plays over " + fmt(r.days) + (r.days === 1 ? " day" : " days") : "No recorded plays";
      details.append(el("summary","",plays));
      if (r.last) details.append(el("div","","Last played " + parseDate(r.last.slice(0,10)).toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"})));
      details.append(el("div","",fmt(r.recent) + " listening days since " + since));
      if (r.weight != null) details.append(el("div","","Influence weight · " + r.weight));
      if (r.top) details.append(el("div","","All-time rank by days · #" + r.top));
      item.append(title,details);
      const tags = r.travel.filter(t => t !== "rotation" || !r.travel.includes("heavy")).map(t => reasons[t]);
      if (tags.length) item.append(el("div","taste-reasons",tags.join(" · ")));
      for (const link of links.get(norm(r.artist)) || []) {
        const line = el("div","momentum-next");
        const a = el("a","tickets",link.artist + " ›");
        a.href = "v2/?artist=" + encodeURIComponent(link.artist) + "#discover";
        line.append(el("span","","Discover"),a);
        a.title = "Similarity " + link.weight;
        item.append(line);
      }
      return item;
    }
    function draw() {
      const matches = rows.filter(r => modes[mode][1](r) && norm(r.artist).includes(norm(query)));
      matches.sort((a,b) => {
        if (sort.value === "name") return a.artist.localeCompare(b.artist);
        if (sort.value === "last") return (b.last || "").localeCompare(a.last || "");
        return (b[sort.value] ?? -1) - (a[sort.value] ?? -1);
      });
      count.textContent = matches.length + (matches.length === 1 ? " artist" : " artists");
      results.replaceChildren();
      if (!matches.length) results.append(el("p","empty","No matches in this group. Try another search or filter."));
      let offset = 0;
      const more = el("button","taste-more","Show more");
      function batch() {
        more.remove();
        results.append(...matches.slice(offset,offset + 25).map(card));
        offset += 25;
        if (offset < matches.length) results.append(more);
      }
      more.onclick = batch;
      batch();
    }
    sort.onchange = draw;
    document.getElementById("lookup").addEventListener("input", e => {
      if (state.tab === "bands") { query = e.target.value; draw(); }
    });
    change("influence");
  }
  return {render, get query() { return query; }};
})();
