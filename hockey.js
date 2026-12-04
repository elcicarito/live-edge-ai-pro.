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
  prematchStyle.textContent = `#hockey-view .hockey-live-prematch{margin:9px 0;padding:10px;border:1px solid #31516a;border-radius:10px;background:linear-gradient(135deg,#102b36,#102033)}#hockey-view .hockey-live-prematch-head{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;color:#7dd3fc;font-size:10px;margin-bottom:8px}#hockey-view .hockey-live-prematch-head span{color:#9fb4c9;font-size:9px}#hockey-view .hockey-live-prematch-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}#hockey-view .hockey-live-prematch-grid>div{min-width:0;padding:7px;background:#142b40;border-radius:7px}#hockey-view .hockey-live-prematch-grid small{display:block;color:#9eb2c7;font-size:9px}#hockey-view .hockey-live-prematch-grid strong{display:block;margin-top:4px;color:#67e8b5;font-size:13px;overflow-wrap:anywhere}#hockey-view .hockey-live-prematch-note{display:block;margin-top:8px;color:#9eb2c7;font-size:9px;line-height:1.4}@media(max-width:420px){#hockey-view .hockey-live-prematch-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}`;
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

  let prematchData = null;
  let leaguePowerData = null;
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
    const powerForecast=(leaguePowerData?.forecasts||[]).find(p=>p.league_slug===slug&&(String(p.fixture_id)===String(match.source_match_id||"")||(norm(p.home||"")===home&&norm(p.away||"")===away)));
    const powerMarket=powerForecast?.markets?.find(x=>x.side==="OVER"&&Number(x.line)===5.5);
    const powerCard=powerForecast?`<div class="hockey-live-prematch" style="border-color:#47765f"><div class="hockey-live-prematch-head"><b>🏒 LEAGUE POWER AI · PREMATCH</b><span>UZAMKNUTÉ PRED ZÁPASOM</span></div><div class="hockey-live-prematch-grid"><div><small>Favorit 60 min.</small><strong>${esc(powerForecast.regulation_1x2?.favorite||"—")}</strong></div><div><small>Odhad gólov</small><strong>${Number(powerForecast.expected_home_goals||0).toFixed(2)} : ${Number(powerForecast.expected_away_goals||0).toFixed(2)}</strong></div><div><small>OVER 5.5</small><strong>${powerMarket?Number(powerMarket.probability_pct).toFixed(1)+"%":"—"}</strong></div><div><small>Fair / min. OVER</small><strong>${powerMarket?Number(powerMarket.fair_odds).toFixed(2)+" / "+Number(powerMarket.min_odds).toFixed(2):"—"}</strong></div></div><small class="hockey-live-prematch-note">1X2 fair/min/kurz: domáci ${Number(powerForecast.regulation_1x2?.home_fair_odds||0).toFixed(2)}/${Number(powerForecast.regulation_1x2?.home_min_odds||0).toFixed(2)}/${powerForecast.regulation_1x2?.home_observed_odds??"—"} · hostia ${Number(powerForecast.regulation_1x2?.away_fair_odds||0).toFixed(2)}/${Number(powerForecast.regulation_1x2?.away_min_odds||0).toFixed(2)}/${powerForecast.regulation_1x2?.away_observed_odds??"—"} · 60 minút bez predĺženia · kurz OVER 5.5: ${powerMarket?.observed_odds??"—"}</small></div>`:"";

    const history = leagueStat && Number(leagueStat.bets) > 0
      ? `${Number(leagueStat.hit_rate_pct).toFixed(1)}% (${leagueStat.hits}/${leagueStat.bets})`
      : "Nedostatok dát v tejto lige";
    if (!market) return `${powerCard}<div class="hockey-live-prematch"><div class="hockey-live-prematch-head"><b>🎯 PREMATCH OVER 5.5</b><span>BEZ ULOŽENEJ PREDIKCIE</span></div><div class="hockey-live-prematch-grid"><div><small>Odhad</small><strong>—</strong></div><div><small>Férový kurz</small><strong>—</strong></div><div><small>Min. kurz</small><strong>—</strong></div><div><small>Úspešnosť ligy</small><strong>${esc(history)}</strong></div></div><small class="hockey-live-prematch-note">Odhad sa nezamieňa s inou ligou ani sa nedopočítava z LIVE skóre.</small></div>`;
    const pct = Number(market.probability_pct);
    const fair = Number(market.fair_odds);
    const min = Number(market.min_odds);
    return `${powerCard}<div class="hockey-live-prematch"><div class="hockey-live-prematch-head"><b>🎯 PREMATCH OVER 5.5</b><span>UZAMKNUTÝ PREMATCH ODHAD</span></div><div class="hockey-live-prematch-grid"><div><small>Pravdepodobnosť</small><strong>${Number.isFinite(pct) ? pct.toFixed(1)+"%" : "—"}</strong></div><div><small>Férový kurz</small><strong>${Number.isFinite(fair) ? fair.toFixed(2) : "—"}</strong></div><div><small>Min. kurz</small><strong>${Number.isFinite(min) ? min.toFixed(2) : "—"}</strong></div><div><small>Úspešnosť ligy</small><strong>${esc(history)}</strong></div></div><small class="hockey-live-prematch-note">Historická úspešnosť: iba ${esc(match.league_name || slug)} · ${leagueStat?.bets || 0} vyhodnotených tipov · odhad bez LIVE vstupov.</small></div>`;
  };
  const dateText = value => value ? new Date(value).toLocaleString("sk-SK") : "Dátum neznámy";
  const teamKey = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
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
    const oddsRows=(match.odds?.markets||[]).filter(m=>/(regular|60 min|60 minute|regulation)/i.test(String(m.bet_scope||""))).slice(0,8);
    const oddsMarkup=oddsRows.length?`<details><summary>Kurzy Flashscore · SK · ${esc(match.odds?.bookmaker_count||0)} bookmakerov · ${esc(match.odds?.captured_at||"")}</summary><div class="hockey-stats-grid">${oddsRows.map(m=>`<div><b>${esc(m.bet_type||"Trh")} · ${esc(m.bet_scope||"")}</b><br>${(m.selections||[]).map(s=>`<span class="hockey-stat">${esc(s.selection)}: <b>${s.value==null?"—":esc(s.value)}</b> ${s.handicap?("("+esc(s.handicap)+")"):""}</span>`).join("")}<small class="hockey-muted">${esc(m.bookmaker?.name||"Bookmaker")}</small></div>`).join("")}</div></details>`:"";
    const stats = (side) => {
      const s = match.stats?.[side] || {};
      const pairs = Object.entries(s).filter(([k,v]) => v !== null && v !== undefined).slice(0,8);
      return pairs.length ? pairs.map(([k,v]) => `<span class="hockey-stat"><b>${esc(k)}:</b> ${esc(v)}</span>`).join("") : '<span class="hockey-muted">Štatistiky zatiaľ nie sú dostupné.</span>';
    };
    return `<article class="hockey-match">
      <div class="hockey-match-head"><b>🏒 ${esc(match.league_name || match.league_slug)} <small>${esc(match.source || "Flashscore")}</small></b><span>${esc(state)}${period} ${esc(match.clock || "")}</span></div>
      <div class="hockey-score-row"><div class="hockey-team-lines"><div><span>DOMÁCI</span><b>${esc(match.home?.name)}</b></div><div><span>HOSTIA</span><b>${esc(match.away?.name)}</b></div></div><strong><span>${esc(score(match.home?.score))}</span><span>${esc(score(match.away?.score))}</span></strong></div>
      <div class="hockey-periods"><span>Po tretinách – domáci: ${esc((match.periods?.home || []).join(" · ") || "–")}</span><span>Hostia: ${esc((match.periods?.away || []).join(" · ") || "–")}</span></div>
      ${archived ? "" : livePrematch(match)}
      ${archived ? "" : oddsMarkup}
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
      const [flashCurrentResponse, flashArchiveResponse, prematchResponse] = await Promise.all([
        fetch(FLASH_CURRENT_URL + "?t=" + Date.now(), { cache:"no-store" }),
        fetch(FLASH_ARCHIVE_URL + "?t=" + Date.now(), { cache:"no-store" }),
        fetch(PREMATCH_URL + "?t=" + Date.now(), { cache:"no-store" }).catch(() => null)
      ]);
      if (!flashCurrentResponse.ok) throw new Error("Flashscore LIVE hokejové dáta ešte nie sú publikované.");
      const flashCurrent = await flashCurrentResponse.json();
      const flashArchive = flashArchiveResponse?.ok ? await flashArchiveResponse.json() : { matches:[] };
      prematchData = prematchResponse?.ok ? await prematchResponse.json() : null;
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
        </div><div class="hockey-quality-note">Flashscore archív: ${archiveMatches.length} záznamov · LIVE zápasy s kurzami: ${matches.filter(m=>m.odds?.markets?.length).length}. Tieto počty merajú dostupnosť dát, nie presnosť predikcie. Kurzy sa zobrazia iba pre dostupné 60-minútové trhy. Všetky hokejové LIVE aj PREMATCH dáta pochádzajú výhradne z Flashscore.</div>`;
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
  prematchScript.src = "./hockey-prematch.js?v=10";
  prematchScript.async = true;
  document.head.appendChild(prematchScript);
})();
