(() => {
  const CURRENT_URL = "https://raw.githubusercontent.com/elcicarito/live-edge-ai-pro./hockey-data-v2/data/hockey-current.json";
  const ARCHIVE_URL = "https://raw.githubusercontent.com/elcicarito/live-edge-ai-pro./hockey-data-v2/data/hockey-archive.json";
  const FLASH_CURRENT_URL = "https://raw.githubusercontent.com/elcicarito/live-edge-ai-pro./hockey-data-v2/data/hockey-flashscore-current.json";
  const FLASH_ARCHIVE_URL = "https://raw.githubusercontent.com/elcicarito/live-edge-ai-pro./hockey-data-v2/data/hockey-flashscore-archive.json";
  const root = document.getElementById("hockey-view");
  if (!root) return;
  const liveList = document.getElementById("hockey-matches");
  const liveMeta = document.getElementById("hockey-meta");
  const dataQuality = document.getElementById("hockey-data-quality");
  const archiveList = document.getElementById("hockey-archive");
  const archiveMeta = document.getElementById("hockey-archive-meta");
  const leagueFilter = document.getElementById("hockey-archive-league");
  const dateFilter = document.getElementById("hockey-archive-date");
  const applyFilter = document.getElementById("hockey-archive-apply");
  const livePanel = document.getElementById("hockey-live-panel");
  const archivePanel = document.getElementById("hockey-archive-panel");
  const liveTab = document.getElementById("hockey-live-tab");
  const archiveTab = document.getElementById("hockey-archive-tab");
  let archiveMatches = [];
  const prematchStyle = document.createElement("style");
  prematchStyle.textContent = `#hockey-view .hockey-live-prematch{margin:9px 0;padding:10px;border:1px solid #31516a;border-radius:10px;background:linear-gradient(135deg,#102b36,#102033)}#hockey-view .hockey-live-prematch-head{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;color:#7dd3fc;font-size:10px;margin-bottom:8px}#hockey-view .hockey-live-prematch-head span{color:#9fb4c9;font-size:9px}#hockey-view .hockey-live-prematch-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}#hockey-view .hockey-live-prematch-grid>div{min-width:0;padding:7px;background:#142b40;border-radius:7px}#hockey-view .hockey-live-prematch-grid small{display:block;color:#9eb2c7;font-size:9px}#hockey-view .hockey-live-prematch-grid strong{display:block;margin-top:4px;color:#67e8b5;font-size:13px;overflow-wrap:anywhere}#hockey-view .hockey-live-prematch-note{display:block;margin-top:8px;color:#9eb2c7;font-size:9px;line-height:1.4}@media(max-width:420px){#hockey-view .hockey-live-prematch-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}`;
  document.head.appendChild(prematchStyle);

  let prematchData = null;
  const PREMATCH_URL = "https://raw.githubusercontent.com/elcicarito/live-edge-ai-pro./hockey-data-v2/data/hockey-flashscore-predictions.json";
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  const score = value => value === null || value === undefined ? "–" : value;
  const livePrematch = match => {
    const slug = String(match.league_slug || "");
    const leagueStat = (prematchData?.league_backtest || []).find(x => x.league_slug === slug && Number(x.line) === 5.5);
    const norm = value => teamKey(value);
    const home = norm(match.home?.name), away = norm(match.away?.name);
    const candidates = prematchData?.predictions || [];
    const prediction = candidates.find(p => {
      if (p.league_slug !== slug) return false;
      const pHome = p.home || String(p.fixture_name || "").split(/\s+[–—-]\s+/)[0];
      const pAway = p.away || String(p.fixture_name || "").split(/\s+[–—-]\s+/)[1];
      return norm(pHome) === home && norm(pAway) === away;
    });
    const market = prediction?.markets?.find(x => Number(x.line) === 5.5);
    const history = leagueStat && Number(leagueStat.bets) > 0
      ? `${Number(leagueStat.hit_rate_pct).toFixed(1)}% (${leagueStat.hits}/${leagueStat.bets})`
      : "Nedostatok dát v tejto lige";
    if (!market) return `<div class="hockey-live-prematch"><div class="hockey-live-prematch-head"><b>🎯 PREMATCH OVER 5.5</b><span>BEZ ULOŽENEJ PREDIKCIE</span></div><div class="hockey-live-prematch-grid"><div><small>Odhad</small><strong>—</strong></div><div><small>Férový kurz</small><strong>—</strong></div><div><small>Min. kurz</small><strong>—</strong></div><div><small>Úspešnosť ligy</small><strong>${esc(history)}</strong></div></div><small class="hockey-live-prematch-note">Odhad sa nezamieňa s inou ligou ani sa nedopočítava z LIVE skóre.</small></div>`;
    const pct = Number(market.probability_pct);
    const fair = Number(market.fair_odds);
    const min = Number(market.min_odds);
    return `<div class="hockey-live-prematch"><div class="hockey-live-prematch-head"><b>🎯 PREMATCH OVER 5.5</b><span>UZAMKNUTÝ PREMATCH ODHAD</span></div><div class="hockey-live-prematch-grid"><div><small>Pravdepodobnosť</small><strong>${Number.isFinite(pct) ? pct.toFixed(1)+"%" : "—"}</strong></div><div><small>Férový kurz</small><strong>${Number.isFinite(fair) ? fair.toFixed(2) : "—"}</strong></div><div><small>Min. kurz</small><strong>${Number.isFinite(min) ? min.toFixed(2) : "—"}</strong></div><div><small>Úspešnosť ligy</small><strong>${esc(history)}</strong></div></div><small class="hockey-live-prematch-note">Historická úspešnosť: iba ${esc(match.league_name || slug)} · ${leagueStat?.bets || 0} vyhodnotených tipov · odhad bez LIVE vstupov.</small></div>`;
  };
  const dateText = value => value ? new Date(value).toLocaleString("sk-SK") : "Dátum neznámy";
  const teamKey = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  function mergeSources(...lists) {
    const merged = new Map();
    for (const match of lists.flat()) {
      const home = teamKey(match.home?.name), away = teamKey(match.away?.name);
      const key = home && away ? home + "|" + away : String(match.id || "");
      if (!key) continue;
      const old = merged.get(key);
      if (!old) { merged.set(key, match); continue; }
      const oldTime = Date.parse(old.collected_at || 0) || 0;
      const newTime = Date.parse(match.collected_at || 0) || 0;
      const latest = newTime >= oldTime ? match : old;
      const older = latest === match ? old : match;
      const stats = { home: { ...(older.stats?.home || {}), ...(latest.stats?.home || {}) }, away: { ...(older.stats?.away || {}), ...(latest.stats?.away || {}) } };
      merged.set(key, { ...older, ...latest, stats,
        source: [...new Set([...(String(old.source || "ESPN").split(" + ")), ...(String(match.source || "ESPN").split(" + "))].filter(Boolean))].join(" + "),
        stats_by_period: latest.stats_by_period?.length ? latest.stats_by_period : (older.stats_by_period || [])
      });
    }
    return [...merged.values()];
  }
  function selectView(view) {
    const isArchive = view === "archive";
    const isPrematch = view === "prematch";
    const prematchPanel = document.getElementById("hockey-prematch-panel");
    const prematchTab = document.getElementById("hockey-prematch-tab");
    livePanel.style.display = isArchive || isPrematch ? "none" : "block";
    archivePanel.style.display = isArchive ? "block" : "none";
    if (prematchPanel) prematchPanel.style.display = isPrematch ? "block" : "none";
    liveTab.classList.toggle("active", !isArchive && !isPrematch);
    archiveTab.classList.toggle("active", isArchive);
    if (prematchTab) prematchTab.classList.toggle("active", isPrematch);
    liveTab.setAttribute("aria-pressed", String(!isArchive && !isPrematch));
    archiveTab.setAttribute("aria-pressed", String(isArchive));
    if (prematchTab) prematchTab.setAttribute("aria-pressed", String(isPrematch));
  }
  liveTab.addEventListener("click", () => selectView("live"));
  archiveTab.addEventListener("click", () => selectView("archive"));
  document.addEventListener("hockey:view", event => selectView(event.detail));
  function card(match, archived) {
    const period = match.period ? ` · ${match.period}. tretina` : "";
    const state = archived ? "UKONČENÉ" : (match.status_text || "LIVE");
    const stats = (side) => {
      const s = match.stats?.[side] || {};
      const pairs = Object.entries(s).filter(([k,v]) => v !== null && v !== undefined).slice(0,8);
      return pairs.length ? pairs.map(([k,v]) => `<span class="hockey-stat"><b>${esc(k)}:</b> ${esc(v)}</span>`).join("") : '<span class="hockey-muted">Štatistiky zatiaľ nie sú dostupné.</span>';
    };
    return `<article class="hockey-match">
      <div class="hockey-match-head"><b>🏒 ${esc(match.league_name || match.league_slug)} <small>${esc(match.source || "ESPN")}</small></b><span>${esc(state)}${period} ${esc(match.clock || "")}</span></div>
      <div class="hockey-score-row"><div>${esc(match.home?.name)}<br>${esc(match.away?.name)}</div><strong>${esc(score(match.home?.score))}<br>${esc(score(match.away?.score))}</strong></div>
      <div class="hockey-periods"><span>Po tretinách – domáci: ${esc((match.periods?.home || []).join(" · ") || "–")}</span><span>Hostia: ${esc((match.periods?.away || []).join(" · ") || "–")}</span></div>
      ${archived ? "" : livePrematch(match)}
      <details><summary>Štatistiky zápasu</summary><div class="hockey-stats-grid"><div><b>Domáci</b><br>${stats("home")}</div><div><b>Hostia</b><br>${stats("away")}</div></div></details>
      ${archived ? `<small class="hockey-muted">Dátum: ${esc(dateText(match.date))}</small>` : ""}
    </article>`;
  }
  function renderArchive() {
    const league = leagueFilter.value;
    const date = dateFilter.value;
    const matches = archiveMatches.filter(m => (!league || m.league_slug === league) && (!date || String(m.date || "").slice(0,10) === date));
    archiveMeta.textContent = `Zápasov v archíve: ${matches.length} · Celkovo uložených: ${archiveMatches.length}`;
    archiveList.innerHTML = matches.length ? matches.slice(0,250).map(m => card(m,true)).join("") : '<p>Pre zvolený filter nie sú v archíve žiadne zápasy.</p>';
  }
  applyFilter.addEventListener("click", renderArchive);
  async function load() {
    try {
      const [currentResponse, archiveResponse, flashCurrentResponse, flashArchiveResponse, prematchResponse] = await Promise.all([
        fetch(CURRENT_URL + "?t=" + Date.now(), { cache:"no-store" }),
        fetch(ARCHIVE_URL + "?t=" + Date.now(), { cache:"no-store" }),
        fetch(FLASH_CURRENT_URL + "?t=" + Date.now(), { cache:"no-store" }),
        fetch(FLASH_ARCHIVE_URL + "?t=" + Date.now(), { cache:"no-store" }),
        fetch(PREMATCH_URL + "?t=" + Date.now(), { cache:"no-store" }).catch(() => null)
      ]);
      if (!currentResponse.ok && !flashCurrentResponse.ok) throw new Error("LIVE hokejové dáta ešte nie sú publikované.");
      const current = currentResponse.ok ? await currentResponse.json() : { matches:[], collected_at:null };
      const archive = archiveResponse.ok ? await archiveResponse.json() : { matches:[] };
      const flashCurrent = flashCurrentResponse.ok ? await flashCurrentResponse.json() : { matches:[], collected_at:null };
      const flashArchive = flashArchiveResponse.ok ? await flashArchiveResponse.json() : { matches:[] };
      prematchData = prematchResponse?.ok ? await prematchResponse.json() : null;
      const espnArchiveMatches = Array.isArray(archive) ? archive : (archive.matches || []);
      const flashArchiveMatches = Array.isArray(flashArchive) ? flashArchive : (flashArchive.matches || []);
      archiveMatches = mergeSources(espnArchiveMatches, flashArchiveMatches);
      const leagues = [...new Map(archiveMatches.map(m => [m.league_slug, m.league_name || m.league_slug])).entries()];
      const currentValue = leagueFilter.value;
      leagueFilter.innerHTML = '<option value="">Všetky ligy</option>' + leagues.map(([slug,name]) => `<option value="${esc(slug)}">${esc(name)}</option>`).join("");
      leagueFilter.value = currentValue;
      const matches = mergeSources(current.matches || [], flashCurrent.matches || []);
      const latestCollected = [current.collected_at, flashCurrent.collected_at].filter(Boolean).sort().at(-1);
      const espnCount = (current.matches || []).length, flashCount = (flashCurrent.matches || []).length;
      liveMeta.textContent = `ESPN + Flashscore · ${matches.length} unikátnych LIVE zápasov (ESPN: ${espnCount}, Flashscore: ${flashCount}) · Zber: ${dateText(latestCollected)}`;
      liveList.innerHTML = matches.length ? matches.map(m => card(m,false)).join("") : '<p>ESPN ani Flashscore momentálne nevracajú prebiehajúci hokejový zápas.</p>';
      if (dataQuality) {
        const espnMatches = current.matches || [], flashMatches = flashCurrent.matches || [];
        const espnStats = espnMatches.filter(m => Object.keys(m.stats?.home || {}).length || Object.keys(m.stats?.away || {}).length).length;
        const flashStats = flashMatches.filter(m => m.has_statistics && (Object.keys(m.stats?.home || {}).length || Object.keys(m.stats?.away || {}).length)).length;
        // Model readiness is intentionally Flashscore-only. ESPN remains
        // visible in the live overview but must never inflate model data counts.
        const flashPeriods = flashMatches.filter(m => Number.isInteger(Number(m.period)) && Number(m.period) >= 1 && Number(m.period) <= 3).length;
        const flashClocks = flashMatches.filter(m => String(m.clock || "").trim()).length;
        const archiveCount = flashArchiveMatches.length;
        dataQuality.innerHTML = `<div class="hockey-quality-grid">
          <div class="hockey-quality-cell"><b>${flashStats}</b><span>Flashscore LIVE zápasy so štatistikami<br>ESPN oddelené: ${espnStats}</span></div>
          <div class="hockey-quality-cell"><b>${flashPeriods}/${flashMatches.length}</b><span>Flashscore zápasy s rozpoznanou tretinou</span></div>
          <div class="hockey-quality-cell"><b>${flashClocks}/${flashMatches.length}</b><span>Flashscore zápasy s dostupným časom</span></div>
        </div><div class="hockey-quality-note">Flashscore archív: ${archiveCount} záznamov. Tieto počty merajú dostupnosť dát, nie presnosť predikcie. ESPN je iba oddelený zobrazovací zdroj; do hokejového modelu nevstupuje. AI HOCKEY zostáva v prípravnej fáze.</div>`;
      }
      renderArchive();
    } catch (error) {
      liveMeta.textContent = error.message;
      liveList.innerHTML = '<p>Čakám na prvý úspešný ESPN zber hokejových dát.</p>';
      if (dataQuality) dataQuality.innerHTML = '<p class="hockey-meta">Kontrola dát momentálne nie je dostupná.</p>';
      archiveMeta.textContent = "Archív zatiaľ nie je dostupný.";
    }
  }
  load();
  setInterval(load, 60000);
  const prematchScript = document.createElement("script");
  prematchScript.src = "./hockey-prematch.js?v=8";
  prematchScript.async = true;
  document.head.appendChild(prematchScript);
})();
