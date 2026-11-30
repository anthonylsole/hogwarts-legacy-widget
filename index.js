// Hogwarts Legacy widget for the Corsair Xeneon Edge.
// Cloudflare Worker: polls the Steam Web API and serves a self-contained page.
// Only fields seen in real responses from this account are used:
//   GetPlayerSummaries: personaname, avatarfull, personastate, lastlogoff, gameid, gameextrainfo
//   GetPlayerAchievements: playerstats.gameName, achievements[].apiname/achieved/unlocktime/name/description

const STEAM = "https://api.steampowered.com";
const APPID = 990080; // Hogwarts Legacy

async function steamGet(env, path, params) {
  if (!env.STEAM_API_KEY) throw new Error("STEAM_API_KEY secret is not set");
  const url = new URL(STEAM + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  url.searchParams.set("key", env.STEAM_API_KEY);
  const res = await fetch(url.toString());
  // Never include the URL (it contains the key) in errors.
  if (!res.ok) throw new Error("Steam API returned HTTP " + res.status);
  return res.json();
}

const getSummary = (env) =>
  steamGet(env, "/ISteamUser/GetPlayerSummaries/v2/", { steamids: env.STEAM_ID });

const getRawAchievements = (env) =>
  steamGet(env, "/ISteamUserStats/GetPlayerAchievements/v1/", {
    steamid: env.STEAM_ID,
    appid: APPID,
    l: "english",
  });

async function getNow(env) {
  const data = await getSummary(env);
  const p = data && data.response && data.response.players && data.response.players[0];
  if (!p) throw new Error("Player not found");
  const gameId = p.gameid ? Number(p.gameid) : null;
  return {
    name: p.personaname,
    avatar: p.avatarfull,
    personaState: p.personastate,
    lastLogoff: p.lastlogoff,
    gameId,
    gameName: p.gameextrainfo || null,
    inHogwarts: gameId === APPID,
  };
}

async function getAchievements(env) {
  const data = await getRawAchievements(env);
  const ps = data && data.playerstats;
  if (!ps || ps.success !== true) {
    throw new Error((ps && ps.error) || "Achievements unavailable");
  }
  const list = (ps.achievements || []).map((a) => ({
    id: a.apiname,
    name: a.name,
    desc: a.description || "",
    done: a.achieved === 1,
    time: a.unlocktime || 0,
  }));
  return {
    game: ps.gameName,
    total: list.length,
    unlocked: list.filter((a) => a.done).length,
    list,
  };
}

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/") {
        return new Response(HTML, {
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
        });
      }
      if (url.pathname === "/api/now") return json(await getNow(env));
      if (url.pathname === "/api/achievements") return json(await getAchievements(env));
      if (url.pathname === "/debug") {
        // Raw Steam responses for verifying field names. The API key is never included.
        return json({
          summary: await getSummary(env),
          achievements: await getRawAchievements(env),
        });
      }
      return new Response("Not found", { status: 404 });
    } catch (e) {
      return json({ error: String(e && e.message ? e.message : e) }, 500);
    }
  },
};

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hogwarts Legacy</title>
<style>
  :root {
    --bg: #07060c; --panel: #120f1b; --panel2: #191425; --gold: #e0b93e; --gold-dim: #7d6620;
    --burgundy: #8c2434; --text: #f3ead2; --muted: #a39881;
  }
  * { box-sizing: border-box; margin: 0; }
  html, body { width: 100%; height: 100%; background: var(--bg); color: var(--text);
    font-family: Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif; overflow: hidden; }
  body {
    display: grid; grid-template-columns: 31% 1fr; gap: 2.6vh; padding: 3vh 1.6vw;
    background:
      radial-gradient(60% 90% at 12% 0%, rgba(140,36,52,.28) 0%, transparent 70%),
      radial-gradient(50% 80% at 100% 100%, rgba(224,185,62,.10) 0%, transparent 70%),
      var(--bg);
  }
  .card { position: relative; background: linear-gradient(160deg, var(--panel2), var(--panel));
    border: 1px solid var(--gold-dim); border-radius: 2.2vh; padding: 3.4vh 1.6vw;
    display: flex; flex-direction: column; min-height: 0; min-width: 0; overflow: hidden; }
  .card::before { content: ""; position: absolute; left: 8%; right: 8%; top: 0; height: .5vh;
    background: linear-gradient(90deg, transparent, var(--gold), transparent); opacity: .85; }
  [data-mode="live"] .left { box-shadow: 0 0 4vh rgba(224,185,62,.30); border-color: var(--gold); }

  /* left card */
  .eyebrow { font-size: 2.2vh; letter-spacing: .28em; text-transform: uppercase; color: var(--gold-dim); }
  h1 { font-size: 6.6vh; line-height: 1.05; color: var(--gold); font-weight: 600; margin-top: .8vh; }
  .who { font-size: 2.8vh; color: var(--muted); margin-top: 1vh; }
  .status { display: flex; align-items: center; gap: 1.2vw; margin-top: 2.2vh; flex-wrap: wrap; }
  .badge { display: inline-block; padding: 1vh 1.4vw; border-radius: 99px; font-size: 2.9vh;
    border: 1px solid var(--gold-dim); color: var(--muted); }
  [data-mode="live"] .badge { color: #1b1404; background: var(--gold); border-color: var(--gold);
    animation: pulse 2.6s ease-in-out infinite; }
  [data-mode="other"] .badge { color: var(--text); border-color: var(--burgundy); }
  .session { font-size: 2.9vh; color: var(--text); }
  @keyframes pulse { 50% { box-shadow: 0 0 2.6vh var(--gold); } }

  .ringwrap { position: relative; flex: 1; display: flex; align-items: center;
    justify-content: center; min-height: 0; }
  svg { width: 40vh; height: 40vh; max-width: 100%; filter: drop-shadow(0 0 1.4vh rgba(224,185,62,.35)); }
  .ringtext { position: absolute; text-align: center; }
  .ringtext b { display: block; font-size: 9vh; line-height: 1; color: var(--gold); font-weight: 600; }
  .ringtext span { display: block; font-size: 2.6vh; color: var(--muted); margin-top: 1vh; }

  .latest { border-top: 1px solid rgba(125,102,32,.45); padding-top: 2vh; min-height: 9vh; }
  .latest .k { font-size: 2vh; letter-spacing: .22em; text-transform: uppercase; color: var(--gold-dim); }
  .latest .v { font-size: 3vh; margin-top: .6vh; color: var(--text); white-space: nowrap;
    overflow: hidden; text-overflow: ellipsis; }
  .latest .t { font-size: 2.3vh; color: var(--muted); margin-top: .3vh; }

  /* right card */
  .head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 2.4vh; }
  h2 { font-size: 4.4vh; color: var(--gold); font-weight: 600; }
  .head small { font-size: 2.6vh; color: var(--muted); }
  #list { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 1fr;
    grid-template-rows: repeat(3, 1fr); gap: 2.2vh 1.4vw; list-style: none; padding: 0; }
  #list li { display: flex; flex-direction: column; justify-content: center; min-width: 0;
    padding: 1.4vh 1.4vw; border-radius: 1.6vh; border: 1px solid rgba(125,102,32,.35);
    border-left: .8vh solid var(--burgundy);
    background: linear-gradient(120deg, rgba(140,36,52,.16), rgba(255,255,255,.02));
    animation: rise .7s ease both; }
  #list li:nth-child(2n) { animation-delay: .06s; }
  #list li:nth-child(3n) { animation-delay: .12s; }
  @keyframes rise { from { opacity: 0; transform: translateY(1.2vh); } to { opacity: 1; transform: none; } }
  li .n { font-size: 3.7vh; line-height: 1.12; color: var(--text); font-weight: 600; }
  li .d { font-size: 2.7vh; line-height: 1.25; color: var(--muted); margin-top: .8vh;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  li .d.hidden { font-style: italic; opacity: .8; }
  .dots { display: flex; gap: .8vh; align-items: center; }
  .dot { width: 1.3vh; height: 1.3vh; border-radius: 50%; background: #3a3046; }
  .dot.on { background: var(--gold); }
  .err { position: fixed; bottom: .6vh; right: 1.2vw; font-size: 1.8vh; color: #d39a9a; }
</style>
</head>
<body data-mode="idle">
  <section class="card left">
    <div class="eyebrow">Achievements</div>
    <h1>Hogwarts Legacy</h1>
    <div class="who" id="who">&nbsp;</div>
    <div class="status">
      <span class="badge" id="badge">Loading&hellip;</span>
      <span class="session" id="session"></span>
    </div>
    <div class="ringwrap">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#f4d675"></stop>
            <stop offset="1" stop-color="#b8901f"></stop>
          </linearGradient>
        </defs>
        <circle cx="60" cy="60" r="52" fill="none" stroke="#262034" stroke-width="9"></circle>
        <circle id="arc" cx="60" cy="60" r="52" fill="none" stroke="url(#g)" stroke-width="9"
          stroke-linecap="round" stroke-dasharray="0 999" transform="rotate(-90 60 60)"></circle>
      </svg>
      <div class="ringtext"><b id="count">&ndash;</b><span id="of">achievements</span></div>
    </div>
    <div class="latest" id="latest" style="visibility:hidden">
      <div class="k">Latest unlock</div>
      <div class="v" id="latestName"></div>
      <div class="t" id="latestDate"></div>
    </div>
  </section>
  <section class="card">
    <div class="head">
      <h2>Still to earn</h2>
      <div class="dots" id="dots"></div>
      <small id="page"></small>
    </div>
    <ul id="list"></ul>
  </section>
  <div class="err" id="err"></div>
<script>
  var $ = function (id) { return document.getElementById(id); };
  var ach = null, page = 0, PER = 6, CIRC = 2 * Math.PI * 52;

  function getJson(path) {
    return fetch(path, { cache: "no-store" }).then(function (r) {
      return r.json().then(function (d) {
        if (!r.ok) throw new Error(d && d.error ? d.error : "HTTP " + r.status);
        return d;
      });
    });
  }

  function sessionStart(inGame) {
    try {
      if (!inGame) { localStorage.removeItem("hl_session"); return null; }
      var s = Number(localStorage.getItem("hl_session"));
      if (!s) { s = Date.now(); localStorage.setItem("hl_session", String(s)); }
      return s;
    } catch (e) { return null; }
  }

  function fmtDuration(ms) {
    var m = Math.floor(ms / 60000), h = Math.floor(m / 60);
    return h > 0 ? h + "h " + (m % 60) + "m" : m + "m";
  }

  function renderNow(n) {
    var mode = n.inHogwarts ? "live" : (n.gameId ? "other" : "idle");
    document.body.setAttribute("data-mode", mode);
    $("who").textContent = n.name || "";
    if (mode === "live") {
      $("badge").textContent = "\\u25CF In the castle now";
      var s = sessionStart(true);
      $("session").textContent = s ? "Session " + fmtDuration(Date.now() - s) : "";
    } else if (mode === "other") {
      sessionStart(false);
      $("badge").textContent = "Playing " + (n.gameName || "another game");
      $("session").textContent = "";
    } else {
      sessionStart(false);
      $("badge").textContent = "Not playing";
      $("session").textContent = "";
    }
  }

  function renderLatest() {
    var done = ach.list.filter(function (a) { return a.done && a.time; });
    if (!done.length) { $("latest").style.visibility = "hidden"; return; }
    done.sort(function (a, b) { return b.time - a.time; });
    $("latestName").textContent = done[0].name;
    $("latestDate").textContent = new Date(done[0].time * 1000).toLocaleDateString(undefined,
      { year: "numeric", month: "long", day: "numeric" });
    $("latest").style.visibility = "visible";
  }

  function renderAch() {
    if (!ach) return;
    $("count").textContent = ach.unlocked + " / " + ach.total;
    var frac = ach.total ? ach.unlocked / ach.total : 0;
    $("arc").setAttribute("stroke-dasharray", (CIRC * frac) + " " + CIRC);
    $("of").textContent = Math.round(frac * 100) + "% unlocked";
    renderLatest();

    var locked = ach.list.filter(function (a) { return !a.done; });
    var pages = Math.max(1, Math.ceil(locked.length / PER));
    if (page >= pages) page = 0;

    var ul = $("list");
    while (ul.firstChild) ul.removeChild(ul.firstChild);
    locked.slice(page * PER, page * PER + PER).forEach(function (a) {
      var li = document.createElement("li");
      var n = document.createElement("div"); n.className = "n"; n.textContent = a.name;
      var d = document.createElement("div"); d.className = "d" + (a.desc ? "" : " hidden");
      d.textContent = a.desc || "No description from Steam";
      li.appendChild(n); li.appendChild(d); ul.appendChild(li);
    });

    var dots = $("dots");
    while (dots.firstChild) dots.removeChild(dots.firstChild);
    for (var i = 0; i < pages; i++) {
      var dot = document.createElement("span");
      dot.className = "dot" + (i === page ? " on" : "");
      dots.appendChild(dot);
    }
    $("page").textContent = locked.length ? locked.length + " left" : "All done!";
  }

  function tickNow() {
    getJson("/api/now").then(function (n) { renderNow(n); $("err").textContent = ""; })
      .catch(function (e) { $("err").textContent = "Steam: " + e.message; });
  }
  function loadAch() {
    getJson("/api/achievements").then(function (a) { ach = a; renderAch(); })
      .catch(function (e) { $("err").textContent = "Achievements: " + e.message; });
  }

  tickNow(); loadAch();
  setInterval(tickNow, 20000);
  setInterval(loadAch, 600000);
  setInterval(function () { page++; renderAch(); }, 12000);
</script>
</body>
</html>`;
