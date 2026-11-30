// Hogwarts Legacy widget for the Corsair Xeneon Edge.
// Cloudflare Worker: reads the Steam Web API and serves a self-contained page.
// Every field used below was seen in a real response from this account:
//   GetPlayerSummaries      -> personaname, personastate, lastlogoff, gameid, gameextrainfo
//   GetPlayerAchievements   -> playerstats.achievements[].apiname/achieved/unlocktime/name/description
//   GetSchemaForGame        -> game.availableGameStats.achievements[].name/hidden/icon/icongray
//   GetGlobalAchievementPercentagesForApp -> achievementpercentages.achievements[].name/percent
//   GetOwnedGames (filtered) -> response.games[].playtime_forever/playtime_2weeks/rtime_last_played

const STEAM = "https://api.steampowered.com";
const APPID = 990080; // Hogwarts Legacy

async function steamGet(env, path, params, useKey = true) {
  const url = new URL(STEAM + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  if (useKey) {
    if (!env.STEAM_API_KEY) throw new Error("STEAM_API_KEY secret is not set");
    url.searchParams.set("key", env.STEAM_API_KEY);
  }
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

const getRawPlaytime = (env) =>
  steamGet(env, "/IPlayerService/GetOwnedGames/v1/", {
    input_json: JSON.stringify({ steamid: env.STEAM_ID, appids_filter: [APPID] }),
  });

async function getNow(env) {
  const data = await getSummary(env);
  const p = data && data.response && data.response.players && data.response.players[0];
  if (!p) throw new Error("Player not found");
  const gameId = p.gameid ? Number(p.gameid) : null;
  return {
    name: p.personaname,
    personaState: p.personastate,
    lastLogoff: p.lastlogoff,
    gameId,
    gameName: p.gameextrainfo || null,
    inHogwarts: gameId === APPID,
  };
}

async function getAchievements(env) {
  // Icons/hidden flags and rarity are nice-to-have: if either call fails, the page still works.
  const [mine, schema, pcts] = await Promise.all([
    getRawAchievements(env),
    steamGet(env, "/ISteamUserStats/GetSchemaForGame/v2/", { appid: APPID, l: "english" }).catch(() => null),
    steamGet(env, "/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v0002/", { gameid: APPID }, false).catch(() => null),
  ]);

  const ps = mine && mine.playerstats;
  if (!ps || ps.success !== true) {
    throw new Error((ps && ps.error) || "Achievements unavailable");
  }

  const meta = {};
  const sch = schema && schema.game && schema.game.availableGameStats && schema.game.availableGameStats.achievements;
  (sch || []).forEach((s) => {
    meta[s.name] = { icon: s.icon || null, iconGray: s.icongray || null, hidden: s.hidden === 1 };
  });

  const rarity = {};
  const pl = pcts && pcts.achievementpercentages && pcts.achievementpercentages.achievements;
  (pl || []).forEach((p) => {
    const n = Number(p.percent);
    if (!Number.isNaN(n)) rarity[p.name] = n;
  });

  const list = (ps.achievements || []).map((a) => {
    const m = meta[a.apiname] || {};
    return {
      id: a.apiname,
      name: a.name,
      desc: a.description || "",
      done: a.achieved === 1,
      time: a.unlocktime || 0,
      icon: m.icon || null,
      iconGray: m.iconGray || null,
      hidden: !!m.hidden,
      pct: Object.prototype.hasOwnProperty.call(rarity, a.apiname) ? rarity[a.apiname] : null,
    };
  });
  return {
    game: ps.gameName,
    total: list.length,
    unlocked: list.filter((a) => a.done).length,
    list,
  };
}

async function getPlaytime(env) {
  const data = await getRawPlaytime(env);
  const g = data && data.response && data.response.games && data.response.games[0];
  if (!g) return { totalMinutes: null, twoWeekMinutes: null, lastPlayed: null };
  return {
    totalMinutes: g.playtime_forever,
    twoWeekMinutes: g.playtime_2weeks || 0,
    lastPlayed: g.rtime_last_played || null,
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
      if (url.pathname === "/api/playtime") return json(await getPlaytime(env));
      if (url.pathname === "/debug") {
        // Raw Steam responses for verifying field names. The API key is never included.
        return json({
          summary: await getSummary(env),
          achievements: await getRawAchievements(env),
          playtime: await getRawPlaytime(env),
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
  /* Sizing rule: the Edge is ~10 cm tall, so 1vh is ~1 mm. Nothing below 3.4vh. */
  :root {
    --bg: #07060c; --gold: #f0c850; --gold-dim: #a8892e; --burgundy: #9b2638;
    --text: #fbf3dc; --muted: #cfc4a8;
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
    opacity: 0; filter: saturate(.7) brightness(.72);
    transition: opacity 1.8s ease, filter 1.8s ease;
    animation: drift 70s ease-in-out infinite alternate; }
  .bg.on { opacity: 1; }
  [data-mode="live"] .bg { filter: saturate(1.15) brightness(.95); }
  @keyframes drift { from { transform: scale(1.04) translate3d(-1.2%, 0, 0); }
                     to   { transform: scale(1.13) translate3d(1.2%, -1%, 0); } }
  .veil { position: fixed; inset: 0; pointer-events: none;
    background:
      linear-gradient(90deg, rgba(7,6,12,.88) 0%, rgba(7,6,12,.55) 25%, rgba(7,6,12,0) 52%),
      linear-gradient(0deg, rgba(7,6,12,.55) 0%, transparent 40%); }
  #fx { position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; }

  main { position: relative; height: 100%; display: grid; grid-template-columns: 31% 1fr;
    gap: 2.4vh 1.4vw; padding: 3vh 1.4vw; }
  .glass { position: relative; display: flex; flex-direction: column; min-height: 0; min-width: 0;
    overflow: hidden; padding: 3vh 1.5vw; border-radius: 2.4vh;
    background: linear-gradient(165deg, rgba(26,19,38,.74), rgba(12,9,19,.72));
    border: 1px solid rgba(232,191,69,.38); box-shadow: 0 1.5vh 5vh rgba(0,0,0,.45); }
  .glass::before { content: ""; position: absolute; left: 6%; right: 6%; top: 0; height: .45vh;
    background: linear-gradient(90deg, transparent, var(--gold), transparent); }
  [data-mode="live"] .left { border-color: var(--gold); box-shadow: 0 0 5vh rgba(232,191,69,.28), 0 1.5vh 5vh rgba(0,0,0,.45); }

  .ico { flex: none; object-fit: cover; border-radius: 1.8vh;
    border: 2px solid rgba(240,200,80,.6); background: #1a1426; }

  /* ---------- left ---------- */
  h1 { font-size: 10vh; line-height: 1; font-weight: 700; white-space: nowrap;
    background: linear-gradient(180deg, #fff3c4 0%, #f0c850 55%, #c9992a 100%);
    -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; }
  .badge { display: inline-block; margin-top: 2vh; padding: 1vh 1.5vw; border-radius: 99px; font-size: 4.6vh;
    border: 2px solid var(--gold-dim); color: var(--muted); background: rgba(0,0,0,.3); }
  [data-mode="live"] .badge { color: #1b1404; background: linear-gradient(180deg, #f8dc7c, #d8ac2f);
    border-color: var(--gold); animation: pulse 2.6s ease-in-out infinite; }
  [data-mode="other"] .badge { color: var(--text); border-color: var(--burgundy); }
  @keyframes pulse { 50% { box-shadow: 0 0 3vh var(--gold); } }

  .mid { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: space-between; gap: 1vw; }
  .ringwrap { position: relative; flex: none; display: flex; align-items: center; justify-content: center; }
  svg.ring { width: 58vh; height: 58vh; overflow: visible; }
  .tick { stroke: #3a3150; stroke-width: 3.4; stroke-linecap: round; }
  .tick.on { stroke: #f6d055; animation: light .7s ease both;
    filter: drop-shadow(0 0 .5vh rgba(232,191,69,.85)); }
  @keyframes light { from { opacity: .1; } to { opacity: 1; } }
  .ringtext { position: absolute; text-align: center; }
  .ringtext b { display: block; font-size: 19.5vh; line-height: .9; font-weight: 700;
    background: linear-gradient(180deg, #fff3c4, #f0c850 60%, #c9992a);
    -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; }
  .ringtext span { display: block; font-size: 5.8vh; color: var(--muted); margin-top: .8vh; }

  .stats { display: grid; gap: 3.6vh; min-width: 0; }
  .stat .v { font-size: 5.8vh; font-weight: 700; color: var(--text); line-height: 1; white-space: nowrap; }
  .stat .k { font-size: 3.5vh; color: var(--gold); margin-top: .8vh; }

  /* ---------- bottom banner (one achievement at a time over the art) ---------- */
  .banner { align-self: end; position: relative; min-width: 0; height: 33vh; overflow: hidden;
    border-radius: 2.4vh; border: 1px solid rgba(240,200,80,.42); box-shadow: 0 1.5vh 5vh rgba(0,0,0,.5);
    background: linear-gradient(90deg, rgba(10,8,18,.42), rgba(10,8,18,.58)); text-shadow: 0 .2vh 1vh rgba(0,0,0,.85); }
  .banner::before { content: ""; position: absolute; left: 6%; right: 6%; top: 0; height: .45vh;
    background: linear-gradient(90deg, transparent, var(--gold), transparent); }
  .spot { position: absolute; inset: 0; display: flex; align-items: center; gap: 1.8vw; padding: 1.8vh 1.8vw; }
  .spot .ico { width: 23vh; height: 23vh; border-radius: 2.4vh; border-width: 3px; }
  .stext { flex: 1; min-width: 0; overflow: hidden; }
  .tag { font-size: 3.8vh; letter-spacing: .08em; text-transform: uppercase; color: var(--gold); }
  .name { font-size: 7.2vh; line-height: 1.05; font-weight: 700; margin-top: .6vh;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .desc { font-size: 4.5vh; line-height: 1.2; color: #e8dcc0; margin-top: .8vh;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .desc.none { font-style: italic; opacity: .85; }
  .rar { flex: none; text-align: right; }
  .rar b { display: block; font-size: 11.5vh; line-height: 1; color: var(--gold); font-weight: 700; }
  .rar span { display: block; font-size: 3.9vh; line-height: 1.15; color: var(--text); margin-top: .4vh; }
  .bar { position: absolute; left: 0; bottom: 0; height: .8vh; width: 100%;
    background: linear-gradient(90deg, var(--gold), rgba(232,191,69,0));
    transform-origin: left; animation: fill 9s linear both; }
  @keyframes fill { from { transform: scaleX(0); } to { transform: scaleX(1); } }
  .swap .ico, .swap .stext, .swap .rar { animation: rise .8s ease both; }
  .swap .stext { animation-delay: .06s; } .swap .rar { animation-delay: .12s; }
  @keyframes rise { from { opacity: 0; transform: translateY(1.4vh); } to { opacity: 1; transform: none; } }
  .err { position: fixed; bottom: .6vh; right: 1.2vw; font-size: 3.4vh; color: #e0a8a8; }
  @media (prefers-reduced-motion: reduce) { .bg, .badge { animation: none !important; } }
</style>
</head>
<body data-mode="idle">
  <div class="bg" id="bg"></div>
  <div class="veil"></div>
  <canvas id="fx"></canvas>
  <main>
    <section class="glass left">
      <h1>Hogwarts Legacy</h1>
      <div><span class="badge" id="badge">Loading&hellip;</span></div>
      <div class="mid">
        <div class="ringwrap">
          <svg class="ring" viewBox="0 0 120 120" aria-hidden="true"><g id="ticks"></g></svg>
          <div class="ringtext"><b id="num">&ndash;</b><span id="of">of 45</span></div>
        </div>
        <div class="stats">
          <div class="stat"><div class="v" id="ptTotal">&ndash;</div><div class="k">Total playtime</div></div>
          <div class="stat"><div class="v" id="pt2w">&ndash;</div><div class="k">Last 2 weeks</div></div>
          <div class="stat"><div class="v" id="lastUnlock">&ndash;</div><div class="k">Last achievement</div></div>
        </div>
      </div>
    </section>

    <section class="banner">
      <div class="spot swap" id="spot">
        <img class="ico" id="sIco" alt="" referrerpolicy="no-referrer">
        <div class="stext">
          <div class="tag" id="sTag"></div>
          <div class="name" id="sName"></div>
          <div class="desc" id="sDesc"></div>
        </div>
        <div class="rar" id="sRar"><b id="sPct"></b><span>of players have<br>earned this</span></div>
        <div class="bar" id="bar"></div>
      </div>
    </section>
  </main>
  <div class="err" id="err"></div>
<script>
  var $ = function (id) { return document.getElementById(id); };
  var NS = "http://www.w3.org/2000/svg";
  var ach = null, spot = 0, tickKey = "", SPOT_MS = 9000;

  /* Game art from Steam's CDN. Tries a few locations; if none load, the built-in gradient stays. */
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

  function setIco(img, url) {
    if (!url) { img.style.display = "none"; return; }
    img.style.display = "";
    img.onerror = function () { img.style.display = "none"; };
    img.src = url;
  }
  function fmtHM(min) {
    if (min === null || min === undefined) return "\\u2013";
    return Math.floor(min / 60) + "h " + (min % 60) + "m";
  }
  function agoText(sec) {
    if (!sec) return "\\u2013";
    var d = Math.floor((Date.now() / 1000 - sec) / 86400);
    if (d <= 0) return "Today";
    if (d === 1) return "Yesterday";
    if (d < 60) return d + " days ago";
    return Math.floor(d / 30) + " months ago";
  }
  function renderLastUnlock() {
    var t = 0, l = (ach && ach.list) || [];
    for (var i = 0; i < l.length; i++) if (l[i].done && l[i].time > t) t = l[i].time;
    $("lastUnlock").textContent = agoText(t);
  }
  function pctText(p) { return p === null || p === undefined ? "" : p.toFixed(1) + "%"; }
  function descOf(a) { return a.hidden ? "Hidden achievement" : (a.desc || "No description from Steam"); }
  function isPlain(a) { return !a.hidden && !!a.desc; }

  function renderNow(n) {
    var mode = n.inHogwarts ? "live" : (n.gameId ? "other" : "idle");
    document.body.setAttribute("data-mode", mode);
    if (mode === "live") $("badge").textContent = "\\u25CF Playing now";
    else if (mode === "other") $("badge").textContent = "Playing " + (n.gameName || "another game");
    else $("badge").textContent = "Not playing";
  }

  function renderPlaytime(p) {
    $("ptTotal").textContent = fmtHM(p.totalMinutes);
    $("pt2w").textContent = fmtHM(p.twoWeekMinutes);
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

  function renderAch() {
    if (!ach) return;
    $("num").textContent = ach.unlocked;
    $("of").textContent = "of " + ach.total;
    buildTicks();
    renderSpot();
  }

  function lockedSorted() {
    // Most commonly earned (highest global %) first; achievements with no % go last.
    return ach.list.filter(function (a) { return !a.done; }).sort(function (a, b) {
      var x = a.pct === null || a.pct === undefined ? -1 : a.pct;
      var y = b.pct === null || b.pct === undefined ? -1 : b.pct;
      return y - x;
    });
  }

  function renderSpot() {
    if (!ach) return;
    var locked = lockedSorted();
    if (!locked.length) {
      $("sTag").textContent = "Complete";
      $("sName").textContent = "Every achievement unlocked";
      $("sDesc").textContent = ""; setIco($("sIco"), null);
      $("sRar").style.display = "none";
      return;
    }
    spot = spot % locked.length;
    var a = locked[spot];
    $("sTag").textContent = "Not yet earned  \\u00B7  " + (spot + 1) + " of " + locked.length;
    $("sName").textContent = a.name;
    var d = $("sDesc");
    d.textContent = descOf(a);
    d.className = "desc" + (isPlain(a) ? "" : " none");
    setIco($("sIco"), a.iconGray);
    if (a.pct === null || a.pct === undefined) {
      $("sRar").style.display = "none";
    } else {
      $("sRar").style.display = "";
      $("sPct").textContent = pctText(a.pct);
    }

    // restart entrance + progress-bar animations
    var sp = $("spot"), bar = $("bar");
    sp.classList.remove("swap"); bar.style.animation = "none";
    void sp.offsetWidth;
    sp.classList.add("swap"); bar.style.animation = "";
  }

  function tickNow() {
    getJson("/api/now").then(function (n) { renderNow(n); $("err").textContent = ""; })
      .catch(function (e) { $("err").textContent = "Steam: " + e.message; });
  }
  function loadAch() {
    getJson("/api/achievements").then(function (a) { ach = a; renderAch(); renderLastUnlock(); })
      .catch(function (e) { $("err").textContent = "Achievements: " + e.message; });
    getJson("/api/playtime").then(renderPlaytime).catch(function () {});
  }

  /* Drifting golden embers (original effect, light on CPU). */
  (function () {
    var cv = $("fx"), cx = cv.getContext("2d"), W = 0, H = 0, P = [], N = 30;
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
