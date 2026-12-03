(() => {
  const root = document.getElementById("hockey-view");
  if (!root || document.getElementById("hockey-prematch-panel")) return;
  const switcher = root.querySelector(".hockey-switch");
  const archivePanel = document.getElementById("hockey-archive-panel");
  if (!switcher || !archivePanel) return;

  const tab = document.createElement("button");
  tab.id = "hockey-prematch-tab";
  tab.className = "basketball-view-tab";
  tab.type = "button";
  tab.setAttribute("aria-pressed", "false");
  tab.textContent = "🎯 PREMATCH AI";
  switcher.appendChild(tab);

  const panel = document.createElement("section");
  panel.id = "hockey-prematch-panel";
  panel.style.display = "none";
  panel.innerHTML = `
    <div class="card hockey-panel">
      <div class="hockey-section-heading">
        <div><span>HOCKEY INTELLIGENCE · PREMATCH ONLY</span><h3>AI HOCKEY PREMATCH</h3></div>
        <b class="hockey-section-icon">🎯</b>
      </div>
      <p class="hockey-meta">Predikcie sa počítajú iba pred začiatkom zápasu. Výsledok sa vyhodnocuje po 60 minútach; predĺženie a nájazdy sa do gólových hraníc nezapočítavajú.</p>
      <div id="hockey-prematch-status" class="hockey-meta" style="margin-top:9px">Načítavam historický audit a predikcie…</div>
      <div id="hockey-prematch-metrics" class="hockey-quality-grid" style="margin-top:10px"></div>
    </div>
    <div class="card hockey-panel">
      <div class="hockey-section-heading"><div><span>TOP PREMATCH OPPORTUNITIES</span><h3>Nadchádzajúce zápasy</h3></div><b class="hockey-section-icon">⌁</b></div>
      <div id="hockey-prematch-fixtures"><p class="hockey-meta">Čakám na predzápasový rozpis Flashscore.</p></div>
    </div>
    <div class="card hockey-panel">
      <div class="hockey-section-heading"><div><span>WALK-FORWARD VALIDATION</span><h3>Historický test modelu</h3></div><b class="hockey-section-icon">▥</b></div>
      <div id="hockey-prematch-backtest"><p class="hockey-meta">Historický audit sa pripravuje…</p></div>
      <p class="hockey-quality-note">Test používa iba zápasy odohrané pred testovaným zápasom. ROI je simulované pri teoretickom minimálnom kurze = férový kurz × 1,05; nejde o skutočné historické kurzy bookmakerov.</p>
    </div>
    <div class="card hockey-panel">
      <div class="hockey-section-heading"><div><span>LOCKED PREDICTION LEDGER</span><h3>História predikcií</h3></div><b class="hockey-section-icon">▤</b></div>
      <div id="hockey-prematch-ledger"><p class="hockey-meta">Zatiaľ bez uložených predikcií.</p></div>
    </div>
    <div class="hockey-footnote"><b>MODEL POLICY</b><p>Samostatný Flashscore-only model. Vklad 1 jednotka na tip. Pravdepodobnosť, férový kurz a minimálny kurz sa po vytvorení predikcie nemenia. Ak archív nemá dostatok predchádzajúcich zápasov danej ligy, model nevytvorí tip.</p></div>
    <div style="display:flex;justify-content:flex-end;margin:8px 0 16px"><button id="hockey-prematch-refresh" type="button" class="basketball-view-tab">↻ AKTUALIZOVAŤ PREMATCH</button></div>
  `;
  archivePanel.insertAdjacentElement("afterend", panel);
  tab.addEventListener("click", () => document.dispatchEvent(new CustomEvent("hockey:view", { detail: "prematch" })));

  const DATA_URL = "https://raw.githubusercontent.com/elcicarito/live-edge-ai-pro./hockey-data-v2/data/hockey-flashscore-predictions.json";
  const statusEl = panel.querySelector("#hockey-prematch-status");
  const metricsEl = panel.querySelector("#hockey-prematch-metrics");
  const fixturesEl = panel.querySelector("#hockey-prematch-fixtures");
  const backtestEl = panel.querySelector("#hockey-prematch-backtest");
  const ledgerEl = panel.querySelector("#hockey-prematch-ledger");
  const refreshButton = panel.querySelector("#hockey-prematch-refresh");
  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch]));
  const pct = value => Number.isFinite(Number(value)) ? Number(value).toFixed(1) + "%" : "—";
  const odds = value => Number.isFinite(Number(value)) ? Number(value).toFixed(2) : "—";
  const date = value => value ? new Date(value).toLocaleString("sk-SK", { dateStyle:"short", timeStyle:"short" }) : "Dátum neznámy";
  const metric = (value, label) => `<div class="hockey-quality-cell"><b>${esc(value)}</b><span>${esc(label)}</span></div>`;

  function render(data) {
    const archive = data.archive || {};
    const summary = data.ledger_summary || {};
    const rows = data.backtest || [];
    const predictions = data.predictions || [];
    const open = predictions.filter(item => item.status === "open");
    const noHistory = predictions.filter(item => item.status === "insufficient_history");
    const settled = predictions.filter(item => item.status === "settled");
    statusEl.textContent = `Zdroj: Flashscore · Model: ${data.model_version || "—"} · Aktualizácia: ${date(data.updated_at)} · Archív: ${archive.finished_confirmed || 0} potvrdených výsledkov`;
    metricsEl.innerHTML = [
      metric(archive.finished_confirmed || 0, "Potvrdené zápasy v archíve"),
      metric(summary.open || 0, "Otvorené predikcie"),
      metric(summary.settled_fixtures || 0, "Vyhodnotené zápasy"),
      metric(summary.simulated_roi_pct == null ? "—" : pct(summary.simulated_roi_pct), "Simulované ROI ledgeru")
    ].join("");

    const candidateFixtures = open.filter(item => (item.markets || []).some(market => market.candidate));
    fixturesEl.innerHTML = candidateFixtures.length ? candidateFixtures.map(item => {
      const markets = (item.markets || []).filter(market => market.candidate);
      return `<article class="hockey-match">
        <div class="hockey-match-head"><b>🏒 ${esc(item.league_name)}</b><span>${esc(date(item.kickoff))}</span></div>
        <div style="font-size:14px;font-weight:800;margin:5px 0 9px">${esc(item.fixture_name)}</div>
        ${markets.map(market => `<div style="display:grid;grid-template-columns:1fr auto;gap:8px;padding:8px 0;border-top:1px solid #293b52">
          <div><b style="color:#55d8f2">${esc(market.market)}</b><div class="hockey-muted">${pct(market.probability_pct)} · férový kurz ${odds(market.fair_odds)}</div></div>
          <div style="text-align:right"><small class="hockey-muted">MIN. KURZ</small><b style="display:block;color:#39e6a5;font-size:19px">${odds(market.min_odds)}</b></div>
        </div>`).join("")}
        <small class="hockey-muted">Očakávané góly: ${odds(item.expected_total_goals)} · predchádzajúce zápasy ligy: ${item.history?.league_matches ?? "—"}</small>
      </article>`;
    }).join("") : `<p class="hockey-meta">${open.length || noHistory.length ? "Zatiaľ nie je žiadny zápas nad prahom modelu 55 %." : "Flashscore zatiaľ neposkytol nadchádzajúce zápasy. Model čaká na budúci rozpis; LIVE zápasy sa spätne nemenia na PREMATCH tipy."}</p>`;
    if (noHistory.length) fixturesEl.innerHTML += `<p class="hockey-quality-note">${noHistory.length} zápasov čaká na dostatočnú historickú vzorku svojej ligy.</p>`;

    backtestEl.innerHTML = rows.length ? `<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:11px"><thead><tr style="color:#8fa3ba;text-align:left"><th style="padding:8px">TRH</th><th>TIPY</th><th>HIT</th><th>ÚSP.</th><th>ROI*</th><th>ZISK</th></tr></thead><tbody>${rows.map(row => `<tr style="border-top:1px solid #293b52"><td style="padding:9px 8px;font-weight:800">${esc("OVER " + Number(row.line).toFixed(1))}</td><td>${row.bets}</td><td>${row.hits}/${row.misses}</td><td>${pct(row.hit_rate_pct)}</td><td style="font-weight:900;color:${Number(row.roi_pct) >= 0 ? "#39e6a5" : "#ff9b9b"}">${pct(row.roi_pct)}</td><td>${Number(row.profit_units || 0).toFixed(2)} u</td></tr>`).join("")}</tbody></table></div><p class="hockey-quality-note">Walk-forward test: ${rows[0]?.eligible || 0} zápasov s dostatočnou predchádzajúcou históriou ligy. *Teoretický kurz, nie reálny bookmaker kurz.</p>` : '<p class="hockey-meta">Historický test ešte nie je dostupný.</p>';

    const recent = [...settled].sort((a,b) => Date.parse(b.kickoff || 0) - Date.parse(a.kickoff || 0)).slice(0,20);
    ledgerEl.innerHTML = recent.length ? recent.map(item => {
      const results = (item.markets || []).filter(market => market.result);
      return `<article class="hockey-match"><div class="hockey-match-head"><b>${esc(item.league_name)}</b><span>${esc(date(item.kickoff))}</span></div><b>${esc(item.fixture_name)}</b><div class="hockey-muted">Regulačný výsledok: ${esc(item.regulation_total_goals)} gólov</div><div style="margin-top:7px">${results.map(market => `<span style="display:inline-block;margin:3px 6px 0 0;padding:5px 7px;border-radius:6px;background:#0d1827;font-size:10px">${esc(market.market)} · <b style="color:${market.result === "HIT" ? "#39e6a5" : "#ff9b9b"}">${esc(market.result)}</b> · ${Number(market.profit_units).toFixed(2)} u</span>`).join("")}</div></article>`;
    }).join("") : '<p class="hockey-meta">Po prvých predikciách sa tu zobrazí nemenná história a vyhodnotenie.</p>';
  }

  async function load() {
    refreshButton.disabled = true;
    refreshButton.textContent = "NAČÍTAVAM…";
    try {
      const response = await fetch(DATA_URL + "?t=" + Date.now(), { cache:"no-store" });
      if (!response.ok) throw new Error("PREMATCH dáta ešte neboli publikované na vetve hockey-data-v2.");
      render(await response.json());
    } catch (error) {
      statusEl.textContent = error.message;
      metricsEl.innerHTML = "";
      fixturesEl.innerHTML = '<p class="hockey-meta">Predikcie sa zobrazia po prvom úspešnom spustení zberača a predzápasového modelu.</p>';
      backtestEl.innerHTML = '<p class="hockey-meta">Čakám na výsledok historického walk-forward testu.</p>';
    } finally {
      refreshButton.disabled = false;
      refreshButton.textContent = "↻ AKTUALIZOVAŤ PREMATCH";
    }
  }
  refreshButton.addEventListener("click", load);
  load();
  setInterval(() => { if (panel.style.display !== "none") load(); }, 60000);
})();