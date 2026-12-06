(() => {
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
  prematchStyle.textContent = `#hockey-view .hockey-live-prematch{margin:9px 0;padding:10px;border:1px solid #31516a;border-radius:10px;background:linear-gradient(135deg,#102b36,#102033)}#hockey-view .hockey-live-prematch-head{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;color:#7dd3fc;font-size:10px;margin-bottom:8px}#hockey-view .hockey-live-prematch-head span{color:#9fb4c9;font-size:9px}#hockey-view .hockey-live-prematch-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}#hockey-view .hockey-live-prematch-grid>div{min-width:0;padding:7px;background:#142b40;border-radius:7px}#hockey-view .hockey-live-prematch-grid small{display:block;color:#9eb2c7;font-size:9px}#hockey-view .hockey-live-prematch-grid strong{display:block;margin-top:4px;color:#67e8b5;font-size:13px;overflow-wrap:anywhere}#hockey-view .hockey-live-prematch-note{display:block;margin-top:8px;color:#9eb2c7;font-size:9px;line-height:1.4}@media(max-width:420px){#hockey-view .hockey-live-prematch-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}`;
  document.head.appendChild(prematchStyle);

  // HOKEJ UI v2 – obdĺžnikové zápasové karty a kompaktné štvorcové metriky.
  const hockeyVisualStyle = document.createElement("style");
  hockeyVisualStyle.textContent = `
    #hockey-view .hockey-panel{border-radius:20px;background:linear-gradient(145deg,#132943 0%,#0b1728 100%);border-color:#294765;box-shadow:0 12px 28px rgba(0,0,0,.2)}
    #hockey-view .hockey-section-heading{margin-bottom:12px}
    #hockey-view .hockey-section-heading>div>span{font-size:9px;letter-spacing:1.35px;font-weight:900;color:#62c9ee}
    #hockey-view .hockey-section-heading h3{font-size:18px;letter-spacing:.1px}
    #hockey-view .hockey-section-icon{width:38px;height:38px;border-radius:13px;background:linear-gradient(145deg,#173e5b,#15314a);border:1px solid #2d5a78}
    #hockey-view .hockey-match{position:relative;overflow:hidden;display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,.9fr);column-gap:14px;row-gap:8px;padding:14px 15px;margin:10px 0;border-radius:16px;border:1px solid #2a4968;border-left:3px solid #42c6e8;background:linear-gradient(115deg,#142c47 0%,#101f34 58%,#0d192a 100%);box-shadow:0 7px 18px rgba(0,0,0,.16)}
    #hockey-view .hockey-match-head{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;margin:0 0 2px;color:#75dff3;font-size:10px}
    #hockey-view .hockey-match-head>span{padding:5px 8px;border:1px solid #31516d;border-radius:20px;background:#10253a;color:#c1d8ed;font-size:9px}
    #hockey-view .hockey-score-row{grid-column:1;grid-row:2;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center;padding:10px 11px;border:1px solid rgba(112,164,205,.16);border-radius:12px;background:rgba(4,14,27,.36);font-size:13px;line-height:1.3}
    #hockey-view .hockey-team-lines{display:grid;gap:9px;min-width:0}
    #hockey-view .hockey-team-lines>div{display:flex;align-items:center;gap:8px;min-width:0}
    #hockey-view .hockey-team-lines span{flex:0 0 43px;color:#779bb9;font-size:8px;font-weight:900;letter-spacing:.6px}
    #hockey-view .hockey-team-lines b{overflow-wrap:anywhere;color:#eaf4ff;font-size:12px}
    #hockey-view .hockey-score-row>strong{display:grid;gap:7px;min-width:32px;text-align:center;color:#fff;font-size:21px;line-height:1.15;font-variant-numeric:tabular-nums}
    #hockey-view .hockey-periods{grid-column:2;grid-row:2;align-self:stretch;justify-content:center;margin:0;padding:10px;border:1px solid rgba(112,164,205,.13);border-radius:12px;background:rgba(4,14,27,.26);font-size:9px;line-height:1.55}
    #hockey-view .hockey-live-prematch{grid-column:1/-1;margin:0;padding:10px 11px;border-radius:12px;border:1px solid #28566a;background:linear-gradient(110deg,#0d2b3a,#10243a)}
    #hockey-view .hockey-live-prematch-head{margin-bottom:8px;color:#79ddf1;font-size:10px}
    #hockey-view .hockey-live-prematch-grid>div{padding:8px;border:1px solid rgba(111,190,218,.12);border-radius:9px;background:rgba(4,15,28,.38)}
    #hockey-view .hockey-live-prematch-grid strong{font-size:15px;color:#54e2b0}
    #hockey-view .hockey-match>details{grid-column:1/-1;margin:0;padding-top:7px}
    #hockey-view .hockey-stats-grid>div{padding:8px;border:1px solid rgba(112,164,205,.12);border-radius:10px;background:rgba(4,14,27,.24)}
    #hockey-view .hockey-stat-list{list-style:none;padding:0;margin:6px 0 0;display:grid;gap:5px}#hockey-view .hockey-stat-list li{display:flex;justify-content:space-between;gap:8px;color:#a9bfd4;font-size:10px}#hockey-view .hockey-stat-list b{color:#eaf4ff;font-variant-numeric:tabular-nums}
    #hockey-view .hockey-quality-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}
    #hockey-view .hockey-quality-cell{aspect-ratio:1.12;display:flex;flex-direction:column;justify-content:center;padding:12px;border-radius:14px;background:linear-gradient(145deg,#17334e,#102238);border-color:#2b4a67}
    #hockey-view .hockey-quality-cell b{font-size:clamp(18px,3vw,24px);color:#65d9ee}
    #hockey-view .hockey-quality-cell span{font-size:9px}
    #hockey-view .hockey-meta{border-radius:11px;background:#0b1a2b;border-color:#263e57}
    @media(max-width:560px){
      #hockey-view .hockey-match{grid-template-columns:minmax(0,1fr);padding:11px;gap:7px}
      #hockey-view .hockey-match-head{grid-column:1}
      #hockey-view .hockey-score-row{grid-column:1;grid-row:auto}
      #hockey-view .hockey-periods{grid-column:1;grid-row:auto;display:grid;grid-template-columns:1fr 1fr;gap:6px}
      #hockey-view .hockey-live-prematch{grid-column:1}
      #hockey-view .hockey-match>details{grid-column:1}
      #hockey-view .hockey-quality-grid{gap:6px}
      #hockey-view .hockey-quality-cell{aspect-ratio:1/1;padding:8px 6px}
      #hockey-view .hockey-quality-cell b{font-size:19px}
      #hockey-view .hockey-quality-cell span{font-size:8px}
    }
    @media(max-width:360px){#hockey-view .hockey-team-lines b{font-size:11px}#hockey-view .hockey-periods{grid-template-columns:1fr}}
  `;
  document.head.appendChild(hockeyVisualStyle);

  let leaguePowerData = null;
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  const score = value => value === null || value === undefined ? "–" : value;
  const livePrematch = match => {
    const slug = String(match.league_slug || "");
    const home = teamKey(match.home?.name), away = teamKey(match.away?.name);
    const forecasts = leaguePowerData?.forecasts || leaguePowerData?.ledger || [];
    const matchInfo = forecasts.map(p => {
      if (p.league_slug !== slug) return null;
      if (match.source_match_id && String(p.fixture_id) === String(match.source_match_id)) return { forecast:p, reversed:false };
      const teams = String(p.fixture_name || "").split(/\\s+[–-]\\s+/);
      const forecastHome = teamKey(teams[0] || p.home || "");
      const forecastAway = teamKey(teams[1] || p.away || "");
      if (forecastHome === home && forecastAway === away) return { forecast:p, reversed:false };
      if (forecastHome === away && forecastAway === home) return { forecast:p, reversed:true };
      return null;
    }).find(Boolean);
    const forecast = matchInfo?.forecast;
    const reversed = Boolean(matchInfo?.reversed);
    if (!forecast) return `<div class="hockey-live-prematch"><div class="hockey-live-prematch-head"><b>🏒 LEAGUE POWER AI · PREMATCH</b><span>ODHAD NEDOSTUPNÝ</span></div><small class="hockey-live-prematch-note">Pre tento zápas zatiaľ nie je uložený predzápasový výpočet alebo chýbajú údaje v tabuľke Flashscore.</small></div>`;
    const x = forecast.regulation_1x2 || {};
    const favoriteIsHome = reversed ? x.favorite === "HOSTIA" : x.favorite === "DOMÁCI";
    const favoriteIsAway = reversed ? x.favorite === "DOMÁCI" : x.favorite === "HOSTIA";
    const favoriteName = favoriteIsHome ? (match.home?.name || "Domáci") : favoriteIsAway ? (match.away?.name || "Hostia") : "Bez jasného favorita";
    const favoritePct = favoriteIsHome ? (reversed ? x.away_win_pct : x.home_win_pct) : favoriteIsAway ? (reversed ? x.home_win_pct : x.away_win_pct) : null;
    const favoriteFair = favoriteIsHome ? (reversed ? x.away_fair_odds : x.home_fair_odds) : favoriteIsAway ? (reversed ? x.home_fair_odds : x.away_fair_odds) : null;
    const favoriteMin = favoriteIsHome ? (reversed ? x.away_min_odds : x.home_min_odds) : favoriteIsAway ? (reversed ? x.home_min_odds : x.away_min_odds) : null;
    const market = (side, line) => (forecast.markets || []).find(v => String(v.side || "").toUpperCase() === side && Number(v.line) === line);
    const over = market("OVER", 5.5);
    const under = market("UNDER", 5.5);
    const over65 = market("OVER", 6.5);
    const under65 = market("UNDER", 6.5);
    const fmt = v => Number.isFinite(Number(v)) ? Number(v).toFixed(2) : "—";
    const marketValue = v => v ? fmt(v.probability_pct)+"%" : "—";
    const marketOdds = v => v ? fmt(v.fair_odds)+" / "+fmt(v.min_odds) : "—";
    return `<div class="hockey-live-prematch" style="border-color:#47765f"><div class="hockey-live-prematch-head"><b>🏒 LEAGUE POWER AI · PREMATCH</b><span>UZAMKNUTÉ PRED ZÁPASOM</span></div><div class="hockey-live-prematch-grid">
      <div><small>FAVORIT ZÁPASU · 60 MIN.</small><strong>${esc(favoriteName)}</strong></div>
      <div><small>PRAVDEPODOBNOSŤ VÝHRY FAVORITA</small><strong>${favoritePct == null ? "—" : fmt(favoritePct)+"%"}</strong></div>
      <div><small>KURZ FAVORITA · FÉROVÝ / MINIMÁLNY</small><strong>${fmt(favoriteFair)} / ${fmt(favoriteMin)}</strong></div>
      <div><small>OVER 5.5 · PRAVDEPODOBNOSŤ</small><strong>${marketValue(over)}</strong></div>
      <div><small>FÉROVÝ / MIN. KURZ OVER 5.5</small><strong>${marketOdds(over)}</strong></div>
      <div><small>UNDER 5.5 · PRAVDEPODOBNOSŤ</small><strong>${marketValue(under)}</strong></div>
      <div><small>FÉROVÝ / MIN. KURZ UNDER 5.5</small><strong>${marketOdds(under)}</strong></div>
      <div><small>OVER 6.5 · PRAVDEPODOBNOSŤ</small><strong>${marketValue(over65)}</strong></div>
      <div><small>FÉROVÝ / MIN. KURZ OVER 6.5</small><strong>${marketOdds(over65)}</strong></div>
      <div><small>UNDER 6.5 · PRAVDEPODOBNOSŤ</small><strong>${marketValue(under65)}</strong></div>
      <div><small>FÉROVÝ / MIN. KURZ UNDER 6.5</small><strong>${marketOdds(under65)}</strong></div>
      <div><small>OČAKÁVANÉ GÓLY</small><strong>${fmt(reversed ? forecast.expected_away_goals : forecast.expected_home_goals)} : ${fmt(reversed ? forecast.expected_home_goals : forecast.expected_away_goals)} · spolu ${fmt(forecast.expected_total_goals)}</strong></div>
    </div><small class="hockey-live-prematch-note">Uzamknutý predzápasový odhad z tabuľky tejto ligy · počas LIVE sa nemení · regulárnych 60 minút, bez predĺženia a nájazdov.</small></div>`;
  };
  const dateText = value => value ? new Date(value).toLocaleString("sk-SK") : "Dátum neznámy";
  const teamKey = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  function selectView(view) {
    const isArchive = view === "archive";
    const isPrematch = view === "prematch";
    const isEvaluation = view === "evaluation";
    const prematchPanel = document.getElementById("hockey-prematch-panel");
    const prematchTab = document.getElementById("hockey-prematch-tab");
    const evaluationPanel = document.getElementById("hockey-evaluation-panel");
    const evaluationTab = document.getElementById("hockey-evaluation-tab");
    livePanel.style.display = isArchive || isPrematch || isEvaluation ? "none" : "block";
    archivePanel.style.display = isArchive ? "block" : "none";
    if (prematchPanel) prematchPanel.style.display = isPrematch ? "block" : "none";
    if (evaluationPanel) evaluationPanel.style.display = isEvaluation ? "block" : "none";
    liveTab.classList.toggle("active", !isArchive && !isPrematch && !isEvaluation);
    archiveTab.classList.toggle("active", isArchive);
    if (prematchTab) prematchTab.classList.toggle("active", isPrematch);
    if (evaluationTab) evaluationTab.classList.toggle("active", isEvaluation);
    liveTab.setAttribute("aria-pressed", String(!isArchive && !isPrematch && !isEvaluation));
    archiveTab.setAttribute("aria-pressed", String(isArchive));
    if (prematchTab) prematchTab.setAttribute("aria-pressed", String(isPrematch));
    if (evaluationTab) evaluationTab.setAttribute("aria-pressed", String(isEvaluation));
  }
  liveTab.addEventListener("click", () => selectView("live"));
  archiveTab.addEventListener("click", () => selectView("archive"));
  document.addEventListener("hockey:view", event => selectView(event.detail));
  function renderStats(match, side) {
    const values = match?.stats?.[side] || {};
    const entries = Object.entries(values);
    if (!entries.length) return '<span class="hockey-muted">Štatistiky zatiaľ nie sú dostupné z Flashscore.</span>';
    return '<ul class="hockey-stat-list">' + entries.map(([label,value]) => '<li><span>'+esc(label)+'</span><b>'+esc(value)+'</b></li>').join("") + '</ul>';
  }
  function card(match, archived) {
    const period = match.period ? ` · ${match.period}. tretina` : "";
    const state = archived ? "UKONČENÉ" : (match.status_text || "LIVE");
    return `<article class="hockey-match">
      <div class="hockey-match-head"><b>🏒 ${esc(match.league_name || match.league_slug)} <small>${esc(match.source || "Flashscore")}</small></b><span>${esc(state)}${period} ${esc(match.clock || "")}</span></div>
      <div class="hockey-score-row"><div class="hockey-team-lines"><div><span>DOMÁCI</span><b>${esc(match.home?.name)}</b></div><div><span>HOSTIA</span><b>${esc(match.away?.name)}</b></div></div><strong><span>${esc(score(match.home?.score))}</span><span>${esc(score(match.away?.score))}</span></strong></div>
      <div class="hockey-periods"><span>Po tretinách – domáci: ${esc((match.periods?.home || []).join(" · ") || "–")}</span><span>Hostia: ${esc((match.periods?.away || []).join(" · ") || "–")}</span></div>
      ${archived ? "" : livePrematch(match)}
      
      <details><summary>Štatistiky zápasu</summary><div class="hockey-stats-grid"><div><b>Domáci</b><br>${renderStats(match,"home")}</div><div><b>Hostia</b><br>${renderStats(match,"away")}</div></div></details>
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
      const flashCurrentResponse = await fetch(FLASH_CURRENT_URL + "?t=" + Date.now(), { cache:"no-store" });
      if (!flashCurrentResponse.ok) throw new Error("Flashscore LIVE hokejové dáta ešte nie sú publikované.");
      const flashCurrent = await flashCurrentResponse.json();
      const flashArchiveResponse = await fetch(FLASH_ARCHIVE_URL + "?t=" + Date.now(), { cache:"no-store" }).catch(() => null);
      const flashArchive = flashArchiveResponse?.ok ? await flashArchiveResponse.json().catch(() => ({matches:[]})) : { matches:[] };
      const powerResponse = await fetch("https://raw.githubusercontent.com/elcicarito/live-edge-ai-pro./hockey-data-v2/data/hockey-league-power.json?t="+Date.now(),{cache:"no-store"}).catch(()=>null);
      leaguePowerData = powerResponse?.ok ? await powerResponse.json() : null;
      archiveMatches = Array.isArray(flashArchive) ? flashArchive : (flashArchive.matches || []);
      const leagues = [...new Map(archiveMatches.map(m => [m.league_slug, m.league_name || m.league_slug])).entries()];
      const currentValue = leagueFilter.value;
      leagueFilter.innerHTML = '<option value="">Všetky ligy</option>' + leagues.map(([slug,name]) => `<option value="${esc(slug)}">${esc(name)}</option>`).join("");
      leagueFilter.value = currentValue;
      const matches = flashCurrent.matches || [];
      liveMeta.textContent = `Flashscore · ${matches.length} LIVE zápasov · Zber: ${dateText(flashCurrent.collected_at)}`;
      liveList.innerHTML = matches.length ? matches.map(m => card(m,false)).join("") : '<p>Flashscore momentálne nevracia prebiehajúci hokejový zápas.</p>';
      if (dataQuality) {
        const flashStats = matches.filter(m => m.has_statistics && (Object.keys(m.stats?.home || {}).length || Object.keys(m.stats?.away || {}).length)).length;
        const flashPeriods = matches.filter(m => Number.isInteger(Number(m.period)) && Number(m.period) >= 1 && Number(m.period) <= 3).length;
        const flashClocks = matches.filter(m => String(m.clock || "").trim()).length;
        dataQuality.innerHTML = `<div class="hockey-quality-grid">
          <div class="hockey-quality-cell"><b>${flashStats}</b><span>Flashscore LIVE zápasy so štatistikami</span></div>
          <div class="hockey-quality-cell"><b>${flashPeriods}/${matches.length}</b><span>Flashscore zápasy s rozpoznanou tretinou</span></div>
          <div class="hockey-quality-cell"><b>${flashClocks}/${matches.length}</b><span>Flashscore zápasy s dostupným časom</span></div>
        </div><div class="hockey-quality-note">Flashscore archív: ${archiveMatches.length} záznamov Všetky hokejové LIVE aj PREMATCH dáta pochádzajú výhradne z Flashscore.</div>`;
      }
      renderArchive();
    } catch (error) {
      liveMeta.textContent = error.message;
      liveList.innerHTML = '<p>Čakám na prvý úspešný Flashscore zber hokejových dát.</p>';
      if (dataQuality) dataQuality.innerHTML = '<p class="hockey-meta">Kontrola dát momentálne nie je dostupná.</p>';
      archiveMeta.textContent = "Archív zatiaľ nie je dostupný.";
    }
  }
  load();
  setInterval(load, 60000);
  const prematchScript = document.createElement("script");
  prematchScript.src = "./hockey-prematch.js?v=23";
  prematchScript.async = true;
  document.head.appendChild(prematchScript);
})();
