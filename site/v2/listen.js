// Only the five prototype tracks have catalog metadata. All others keep direct links.
const listening = {
  tracks: {},
  decorate(card, pick) {
    card.classList.add("discovery");
    const body = card.querySelector(".body");
    const gig = el("div", "gig");
    gig.append(card.querySelector(".when"), card.querySelector(".where"), card.querySelector(".tickets") || "");
    const foot = card.querySelector(".foot");
    const track = this.tracks[pick.artist];
    if (track?.url?.startsWith("https://music.apple.com/")) foot.before(this.sample(track, pick.artist));
    else foot.classList.add("direct-only");
    body.append(gig);
  },
  sample(track, artist) {
    const row = el("div", "sample");
    const frame = el("iframe");
    frame.title = track.title + " by " + artist + " on Apple Music";
    frame.allow = "autoplay; encrypted-media";
    frame.referrerPolicy = "no-referrer";
    const url = new URL(track.url);
    url.hostname = "embed.music.apple.com";
    url.searchParams.set("theme", getComputedStyle(document.documentElement).colorScheme === "dark" ? "dark" : "light");
    frame.src = url.href;
    frame.loading = "lazy";
    row.append(frame);
    return row;
  }
};

function refreshPlayerThemes() {
  const theme = getComputedStyle(document.documentElement).colorScheme === "dark" ? "dark" : "light";
  for (const frame of document.querySelectorAll(".sample iframe")) {
    const url = new URL(frame.src);
    if (url.searchParams.get("theme") === theme) continue;
    url.searchParams.set("theme", theme);
    frame.src = url.href;
  }
}
new MutationObserver(refreshPlayerThemes).observe(document.documentElement, {
  attributes: true, attributeFilter: ["data-theme"]
});
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", refreshPlayerThemes);

// Cross-origin players don't expose their audio controls. While a player has
// focus, watch for a direct switch to another iframe (no second window blur).
let lastPlayer;
let focusTimer;
function checkPlayerFocus() {
  clearTimeout(focusTimer);
  const frame = document.activeElement;
  if (!frame?.matches(".sample iframe")) return;
  if (lastPlayer?.isConnected && lastPlayer !== frame) {
    lastPlayer.src = lastPlayer.src;
  }
  lastPlayer = frame;
  focusTimer = setTimeout(checkPlayerFocus, 200);
}
window.addEventListener("blur", () => setTimeout(checkPlayerFocus, 0));
