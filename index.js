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
    --bg: #07060c; --gold: #e8bf45; --gold-dim: #8a6f22; --burgundy: #9b2638;
    --text: #f6edd5; --muted: #b3a78d;
  }
  * { box-sizing: border-box; margin: 0; }
  html, body { width: 100%; height: 100%; overflow: hidden; color: var(--text);
    font-family: Palatino, "Palatino Linotype", "Book Antiqua", Georgia, serif;
    background:
      radial-gradient(55% 90% at 10% 0%, rgba(155,38,56,.45) 0%, transparent 70%),
      radial-gradient(60% 90% at 100% 100%, rgba(232,191,69,.16) 0%, transparent 70%),
      var(--bg); }

  /* ---------- atmosphere ---------- */
  .bg { position: fixed; inset: -5%; background-size: cover; background-position: center 25%;
    opacity: 0; filter: saturate(.45) brightness(.55);
    transition: opacity 1.8s ease, filter 1.8s ease;
    animation: drift 70s ease-in-out infinite alternate; }
  .bg.on { opacity: 1; }
  [data-mode="live"] .bg { filter: saturate(1.15) brightness(.9); }
  @keyframes drift { from { transform: scale(1.04) translate3d(-1.2%, 0, 0); }
                     to   { transform: scale(1.13) translate3d(1.2%, -1%, 0); } }
  .veil { position: fixed; inset: 0; pointer-events: none;
    background:
      linear-gradient(90deg, rgba(7,6,12,.90) 0%, rgba(7,6,12,.60) 40%, rgba(7,6,12,.72) 100%),
      radial-gradient(120% 100% at 50% 120%, rgba(7,6,12,.85) 0%, transparent 60%); }
  #fx { position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; }

  main { position: relative; height: 100%; display: grid; grid-template-columns: 30% 1fr;
    gap: 2.4vh 1.5vw; padding: 3vh 1.6vw; }
  .glass { position: relative; display: flex; flex-direction: column; min-height: 0; min-width: 0;
    overflow: hidden; padding: 3.2vh 1.6vw; border-radius: 2.4vh;
    background: linear-gradient(165deg, rgba(26,19,38,.72), rgba(12,9,19,.70));
    border: 1px solid rgba(232,191,69,.34); box-shadow: 0 1.5vh 5vh rgba(0,0,0,.45); }
  .glass::before { content: ""; position: absolute; left: 6%; right: 6%; top: 0; height: .45vh;
    background: linear-gradient(90deg, transparent, var(--gold), transparent); }
  [data-mode="live"] .left { border-color: var(--gold); box-shadow: 0 0 5vh rgba(232,191,69,.28), 0 1.5vh 5vh rgba(0,0,0,.45); }

  /* ---------- left ---------- */
  .eyebrow { font-size: 2vh; letter-spacing: .32em; text-transform: uppercase; color: var(--gold-dim); }
  h1 { font-size: 7.6vh; line-height: 1.02; font-weight: 700; margin-top: .6vh; white-space: nowrap;
    background: linear-gradient(180deg, #fff3c4 0%, #e8bf45 55%, #b88f22 100%);
    -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; }
  .who { font-size: 2.7vh; color: var(--muted); margin-top: .8vh; }
  .status { display: flex; align-items: center; gap: 1.2vw; margin-top: 2vh; flex-wrap: wrap; }
  .badge { padding: .9vh 1.3vw; border-radius: 99px; font-size: 2.8vh;
    border: 1px solid var(--gold-dim); color: var(--muted); background: rgba(0,0,0,.25); }
  [data-mode="live"] .badge { color: #1b1404; background: linear-gradient(180deg, #f6d874, #d8ac2f);
    border-color: var(--gold); animation: pulse 2.6s ease-in-out infinite; }
  [data-mode="other"] .badge { color: var(--text); border-color: var(--burgundy); }
  .session { font-size: 2.8vh; }
  @keyframes pulse { 50% { box-shadow: 0 0 3vh var(--gold); } }

  .ringwrap { position: relative; flex: 1; display: flex; align-items: center; justify-content: center; min-height: 0; }
  svg.ring { width: 41vh; height: 41vh; max-width: 100%; overflow: visible; }
  .tick { stroke: #2f2742; stroke-width: 3.1; stroke-linecap: round; }
  .tick.on { stroke: #f2c94c; animation: light .7s ease both;
    filter: drop-shadow(0 0 .5vh rgba(232,191,69,.85)); }
  @keyframes light { from { opacity: .1; } to { opacity: 1; } }
  .ringtext { position: absolute; text-align: center; }
  .ringtext b { display: block; font-size: 13vh; line-height: .95; font-weight: 700;
    background: linear-gradient(180deg, #fff3c4, #e8bf45 60%, #b88f22);
    -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; }
  .ringtext span { display: block; font-size: 2.9vh; color: var(--muted); margin-top: .8vh; }
  .ringtext i { display: block; font-style: normal; font-size: 2.4vh; color: var(--gold); margin-top: .4vh; letter-spacing: .08em; }

  .latest { border-top: 1px solid rgba(232,191,69,.28); padding-top: 1.8vh; min-height: 10vh; }
  .latest .k { font-size: 1.9vh; letter-spacing: .26em; text-transform: uppercase; color: var(--gold-dim); }
  .latest .v { font-size: 3.1vh; margin-top: .6vh; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .latest .t { font-size: 2.2vh; color: var(--muted); margin-top: .2vh; }

  /* ---------- right ---------- */
  .head { display: flex; align-items: baseline; gap: 1.4vw; margin-bottom: 2.2vh; }
  .head .eyebrow { color: var(--gold); font-size: 2.3vh; }
  .head .count { margin-left: auto; font-size: 2.8vh; color: var(--muted); }
  .stage { flex: 1; min-height: 0; display: grid; grid-template-columns: 1.3fr 1fr; gap: 1.5vw; }

  .spot { position: relative; overflow: hidden; border-radius: 2vh; padding: 3.6vh 2.2vw;
    display: flex; flex-direction: column; justify-content: center;
    background: linear-gradient(135deg, rgba(155,38,56,.62), rgba(28,19,40,.55) 65%);
    border: 1px solid rgba(232,191,69,.5); }
  .spot .star { position: absolute; right: 1.2vw; top: -2vh; font-size: 34vh; line-height: 1;
    color: rgba(232,191,69,.09); pointer-events: none; }
  .spot::after { content: ""; position: absolute; top: 0; bottom: 0; width: 22%; left: -30%;
    background: linear-gradient(100deg, transparent, rgba(255,240,190,.13), transparent);
    transform: skewX(-18deg); animation: sweep 9s ease-in-out infinite; }
  @keyframes sweep { 0%, 55% { left: -30%; } 100% { left: 120%; } }
  .tag { font-size: 2.1vh; letter-spacing: .3em; text-transform: uppercase; color: var(--gold); }
  .name { font-size: 7.8vh; line-height: 1.04; font-weight: 700; margin-top: 1.8vh; }
  .desc { font-size: 3.7vh; line-height: 1.3; color: #ddd0b3; margin-top: 2.2vh; max-width: 92%; }
  .desc.none { font-style: italic; opacity: .75; }
  .bar { position: absolute; left: 0; bottom: 0; height: .7vh; width: 100%;
    background: linear-gradient(90deg, var(--gold), rgba(232,191,69,0));
    transform-origin: left; animation: fill 9s linear both; }
  @keyframes fill { from { transform: scaleX(0); } to { transform: scaleX(1); } }
  .swap .tag, .swap .name, .swap .desc { animation: rise .8s ease both; }
  .swap .name { animation-delay: .06s; } .swap .desc { animation-delay: .12s; }
  @keyframes rise { from { opacity: 0; transform: translateY(1.4vh); } to { opacity: 1; transform: none; } }

  .stack { display: grid; grid-template-rows: repeat(4, 1fr); gap: 1.7vh; min-height: 0; }
  .row { display: flex; align-items: center; gap: 1.1vw; padding: 0 1.2vw; min-width: 0;
    border-radius: 1.7vh; background: rgba(255,255,255,.045); border: 1px solid rgba(232,191,69,.2);
    animation: rise .7s ease both; }
  .row:nth-child(2) { animation-delay: .07s; } .row:nth-child(3) { animation-delay: .14s; }
  .row:nth-child(4) { animation-delay: .21s; }
  .row .no { font-size: 4.6vh; font-weight: 700; color: var(--gold-dim); min-width: 4.4vh; text-align: center; }
  .row .txt { min-width: 0; }
  .row .n { font-size: 3vh; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .row .d { font-size: 2.3vh; color: var(--muted); margin-top: .3vh; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .row .d.none { font-style: italic; opacity: .75; }
  .err { position: fixed; bottom: .6vh; right: 1.2vw; font-size: 1.8vh; color: #d39a9a; }
  @media (prefers-reduced-motion: reduce) { .bg, .spot::after, .badge { animation: none !important; } }
</style>
</head>
<body data-mode="idle">
  <div class="bg" id="bg"></div>
  <div class="veil"></div>
  <canvas id="fx"></canvas>
  <main>
    <section class="glass left">
      <div class="eyebrow">Achievements</div>
      <h1>Hogwarts Legacy</h1>
      <div class="who" id="who">&nbsp;</div>
      <div class="status">
        <span class="badge" id="badge">Loading&hellip;</span>
        <span class="session" id="session"></span>
      </div>
      <div class="ringwrap">
        <svg class="ring" viewBox="0 0 120 120" aria-hidden="true">
          <defs>
            <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stop-color="#fbe28a"></stop>
              <stop offset="1" stop-color="#c9992a"></stop>
            </linearGradient>
          </defs>
          <g id="ticks"></g>
        </svg>
        <div class="ringtext"><b id="num">&ndash;</b><span id="of">of 45</span><i id="pct"></i></div>
      </div>
      <div class="latest" id="latest" style="visibility:hidden">
        <div class="k">Latest unlock</div>
        <div class="v" id="latestName"></div>
        <div class="t" id="latestDate"></div>
      </div>
    </section>

    <section class="glass">
      <div class="head">
        <span class="eyebrow">Still to earn</span>
        <span class="count" id="count"></span>
      </div>
      <div class="stage">
        <div class="spot swap" id="spot">
          <div class="star">&#10022;</div>
          <div class="tag" id="sTag"></div>
          <div class="name" id="sName"></div>
          <div class="desc" id="sDesc"></div>
          <div class="bar" id="bar"></div>
        </div>
        <div class="stack" id="stack"></div>
      </div>
    </section>
  </main>
  <div class="err" id="err"></div>
<script>
  var $ = function (id) { return document.getElementById(id); };
  var NS = "http://www.w3.org/2000/svg";
  var ach = null, spot = 0, tickKey = "", SPOT_MS = 9000;

  /* Game art from Steam's CDN. Tries a few known locations; if none load, the
     built-in gradient stays. */
  var ART = [
    "https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/990080/library_hero.jpg",
    "https://cdn.cloudflare.steamstatic.com/steam/apps/990080/library_hero.jpg",
    "https://cdn.cloudflare.steamstatic.com/steam/apps/990080/header.jpg"
  ];
  function loadArt(i) {
    if (i >= ART.length) return;
    var im = new Image();
    im.onload = function () {
      $("bg").style.backgroundImage = "url(" + ART[i] + ")";
      $("bg").classList.add("on");
    };
    im.onerror = function () { loadArt(i + 1); };
    im.src = ART[i];
  }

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

  /* One tick per achievement, in game order. Gold = unlocked. */
  function buildTicks() {
    var key = ach.unlocked + "/" + ach.total;
    if (key === tickKey) return;
    tickKey = key;
    var g = $("ticks");
    while (g.firstChild) g.removeChild(g.firstChild);
    var n = ach.list.length;
    ach.list.forEach(function (a, i) {
      var ang = (i / n) * 2 * Math.PI - Math.PI / 2, c = Math.cos(ang), s = Math.sin(ang);
      var l = document.createElementNS(NS, "line");
      l.setAttribute("x1", 60 + c * 43); l.setAttribute("y1", 60 + s * 43);
      l.setAttribute("x2", 60 + c * 55); l.setAttribute("y2", 60 + s * 55);
      l.setAttribute("class", "tick" + (a.done ? " on" : ""));
      if (a.done) l.style.animationDelay = (i * 45) + "ms";
      g.appendChild(l);
    });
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
    $("num").textContent = ach.unlocked;
    $("of").textContent = "of " + ach.total + " achievements";
    $("pct").textContent = Math.round((ach.total ? ach.unlocked / ach.total : 0) * 100) + "% COMPLETE";
    buildTicks();
    renderLatest();
    renderSpot();
  }

  function renderSpot() {
    if (!ach) return;
    var locked = ach.list.filter(function (a) { return !a.done; });
    $("count").textContent = locked.length ? locked.length + " left" : "";
    var stack = $("stack");
    while (stack.firstChild) stack.removeChild(stack.firstChild);
    if (!locked.length) {
      $("sTag").textContent = "Complete";
      $("sName").textContent = "Every achievement unlocked";
      $("sDesc").textContent = "";
      return;
    }
    spot = spot % locked.length;
    var a = locked[spot];
    $("sTag").textContent = "Up next  \\u00B7  " + (spot + 1) + " of " + locked.length;
    $("sName").textContent = a.name;
    var d = $("sDesc");
    d.textContent = a.desc || "No description from Steam";
    d.className = "desc" + (a.desc ? "" : " none");

    // restart entrance + progress-bar animations
    var sp = $("spot"), bar = $("bar");
    sp.classList.remove("swap"); bar.style.animation = "none";
    void sp.offsetWidth;
    sp.classList.add("swap"); bar.style.animation = "";

    var more = Math.min(4, locked.length - 1);
    for (var k = 1; k <= more; k++) {
      var b = locked[(spot + k) % locked.length];
      var row = document.createElement("div"); row.className = "row";
      var no = document.createElement("div"); no.className = "no";
      no.textContent = String((spot + k) % locked.length + 1);
      var txt = document.createElement("div"); txt.className = "txt";
      var n = document.createElement("div"); n.className = "n"; n.textContent = b.name;
      var dd = document.createElement("div"); dd.className = "d" + (b.desc ? "" : " none");
      dd.textContent = b.desc || "No description from Steam";
      txt.appendChild(n); txt.appendChild(dd); row.appendChild(no); row.appendChild(txt);
      stack.appendChild(row);
    }
  }

  function tickNow() {
    getJson("/api/now").then(function (n) { renderNow(n); $("err").textContent = ""; })
      .catch(function (e) { $("err").textContent = "Steam: " + e.message; });
  }
  function loadAch() {
    getJson("/api/achievements").then(function (a) { ach = a; renderAch(); })
      .catch(function (e) { $("err").textContent = "Achievements: " + e.message; });
  }

  /* Drifting golden embers (original effect, light on CPU). */
  (function () {
    var cv = $("fx"), cx = cv.getContext("2d"), W = 0, H = 0, P = [], N = 38;
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function size() { W = cv.width = window.innerWidth; H = cv.height = window.innerHeight; }
    function mk(init) {
      return { x: Math.random() * W, y: init ? Math.random() * H : H + 20,
        r: 1 + Math.random() * 2.6, vy: .25 + Math.random() * .7, vx: (Math.random() - .5) * .3,
        ph: Math.random() * 6.28, sp: .01 + Math.random() * .03 };
    }
    size(); window.addEventListener("resize", size);
    for (var i = 0; i < N; i++) P.push(mk(true));
    function frame() {
      cx.clearRect(0, 0, W, H);
      for (var i = 0; i < N; i++) {
        var p = P[i]; p.y -= p.vy; p.x += p.vx + Math.sin(p.ph) * .25; p.ph += p.sp;
        if (p.y < -20) P[i] = mk(false);
        var a = .25 + .55 * Math.abs(Math.sin(p.ph * 1.7));
        cx.globalAlpha = a * .22; cx.fillStyle = "#ffd36a";
        cx.beginPath(); cx.arc(p.x, p.y, p.r * 3.2, 0, 6.2832); cx.fill();
        cx.globalAlpha = a; cx.fillStyle = "#fff0b8";
        cx.beginPath(); cx.arc(p.x, p.y, p.r, 0, 6.2832); cx.fill();
      }
      if (!still) requestAnimationFrame(frame);
    }
    frame();
  })();

  loadArt(0);
  tickNow(); loadAch();
  setInterval(tickNow, 20000);
  setInterval(loadAch, 600000);
  setInterval(function () { spot++; renderSpot(); }, SPOT_MS);
</script>
</body>
</html>`;
