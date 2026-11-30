// Hogwarts Legacy widget for the Corsair Xeneon Edge.
// Cloudflare Worker: polls the Steam Web API and serves a self-contained page.
// Only fields seen in real responses from this account are used:
//   GetPlayerSummaries: personaname, avatarfull, personastate, lastlogoff
//     (+ gameid / gameextrainfo, documented by Valve; confirm via /debug while in-game)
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
    --bg: #0a0910; --panel: #14111d; --gold: #d4af37; --gold-dim: #8f7424;
    --burgundy: #7a1f2b; --text: #efe6cf; --muted: #9b917c;
  }
  * { box-sizing: border-box; margin: 0; }
  html, body { height: 100%; background: var(--bg); color: var(--text);
    font-family: Palatino, "Palatino Linotype", Georgia, serif; overflow: hidden; }
  body { display: grid; grid-template-columns: 1fr 1.7fr; gap: 2vh; padding: 3vh 2.5vw;
    background: radial-gradient(120% 140% at 0% 0%, #1d1226 0%, var(--bg) 60%); }
  .card { background: var(--panel); border: 1px solid var(--gold-dim); border-radius: 2vh;
    padding: 3vh 2vw; display: flex; flex-direction: column; min-height: 0; }
  h1 { font-size: 5vh; color: var(--gold); letter-spacing: .05em; font-weight: 600; }
  .sub { font-size: 2.6vh; color: var(--muted); margin-top: .6vh; }
  .badge { display: inline-block; margin-top: 2vh; padding: .8vh 1.4vw; border-radius: 99px;
    font-size: 2.6vh; border: 1px solid var(--gold-dim); color: var(--muted); }
  [data-mode="live"] .badge { color: #1a1305; background: var(--gold); border-color: var(--gold);
    animation: pulse 2.4s ease-in-out infinite; }
  [data-mode="other"] .badge { color: var(--text); border-color: var(--burgundy); }
  @keyframes pulse { 50% { box-shadow: 0 0 2.5vh var(--gold); } }
  .ringwrap { position: relative; flex: 1; display: flex; align-items: center;
    justify-content: center; min-height: 0; margin-top: 2vh; }
  svg { height: 100%; max-height: 34vh; aspect-ratio: 1; }
  .ringtext { position: absolute; text-align: center; }
  .ringtext b { display: block; font-size: 7vh; color: var(--gold); font-weight: 600; }
  .ringtext span { font-size: 2.4vh; color: var(--muted); }
  .session { font-size: 2.6vh; color: var(--text); margin-top: 1vh; min-height: 3.2vh; }
  h2 { font-size: 3.4vh; color: var(--gold); font-weight: 600; margin-bottom: 2vh;
    display: flex; justify-content: space-between; align-items: baseline; }
  h2 small { font-size: 2.2vh; color: var(--muted); font-weight: 400; }
  ul { list-style: none; padding: 0; display: grid; gap: 1.6vh; }
  li { border-left: .5vh solid var(--burgundy); padding: .4vh 0 .4vh 1.2vw; }
  li .n { font-size: 3vh; color: var(--text); }
  li .d { font-size: 2.3vh; color: var(--muted); margin-top: .3vh; }
  .err { position: fixed; bottom: .8vh; right: 1.5vw; font-size: 1.8vh; color: #c98b8b; }
</style>
</head>
<body data-mode="idle">
  <section class="card">
    <h1>Hogwarts Legacy</h1>
    <div class="sub" id="who">&nbsp;</div>
    <div><span class="badge" id="badge">Loading&hellip;</span></div>
    <div class="session" id="session"></div>
    <div class="ringwrap">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r="52" fill="none" stroke="#2a2236" stroke-width="10"></circle>
        <circle id="arc" cx="60" cy="60" r="52" fill="none" stroke="#d4af37" stroke-width="10"
          stroke-linecap="round" stroke-dasharray="0 999" transform="rotate(-90 60 60)"></circle>
      </svg>
      <div class="ringtext"><b id="count">&ndash;</b><span id="of">achievements</span></div>
    </div>
  </section>
  <section class="card">
    <h2><span>Still to earn</span><small id="page"></small></h2>
    <ul id="list"></ul>
  </section>
  <div class="err" id="err"></div>
<script>
  var $ = function (id) { return document.getElementById(id); };
  var ach = null, page = 0, PER = 5, CIRC = 2 * Math.PI * 52;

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
      $("session").textContent = s ? "Session: " + fmtDuration(Date.now() - s) : "";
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

  function renderAch() {
    if (!ach) return;
    $("count").textContent = ach.unlocked + " / " + ach.total;
    var frac = ach.total ? ach.unlocked / ach.total : 0;
    $("arc").setAttribute("stroke-dasharray", (CIRC * frac) + " " + CIRC);
    $("of").textContent = Math.round(frac * 100) + "% unlocked";
    var locked = ach.list.filter(function (a) { return !a.done; });
    var pages = Math.max(1, Math.ceil(locked.length / PER));
    if (page >= pages) page = 0;
    var ul = $("list");
    while (ul.firstChild) ul.removeChild(ul.firstChild);
    locked.slice(page * PER, page * PER + PER).forEach(function (a) {
      var li = document.createElement("li");
      var n = document.createElement("div"); n.className = "n"; n.textContent = a.name;
      var d = document.createElement("div"); d.className = "d";
      d.textContent = a.desc || "Hidden achievement";
      li.appendChild(n); li.appendChild(d); ul.appendChild(li);
    });
    $("page").textContent = locked.length ? (page + 1) + " / " + pages + " \\u00B7 " + locked.length + " left" : "All done!";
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
  setInterval(function () { page++; renderAch(); }, 10000);
</script>
</body>
</html>`;
