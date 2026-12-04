(() => {
  const root=document.getElementById("hockey-view");
  if(!root||document.getElementById("hockey-prematch-panel"))return;
  const switcher=root.querySelector(".hockey-switch"),archivePanel=document.getElementById("hockey-archive-panel");
  if(!switcher||!archivePanel)return;
  const tab=document.createElement("button");tab.id="hockey-prematch-tab";tab.className="basketball-view-tab";tab.type="button";tab.setAttribute("aria-pressed","false");tab.textContent="🏒 PREMATCH AI · LEAGUE POWER";switcher.appendChild(tab);
  const evalTab=document.createElement("button");evalTab.id="hockey-evaluation-tab";evalTab.className="basketball-view-tab";evalTab.type="button";evalTab.setAttribute("aria-pressed","false");evalTab.textContent="📊 VYHODNOTENIE";switcher.appendChild(evalTab);
  const panel=document.createElement("section");panel.id="hockey-prematch-panel";panel.style.display="none";
  panel.innerHTML='<div class="card hockey-panel"><div class="hockey-section-heading"><div><span>JEDINÝ AKTÍVNY HOKEJOVÝ MODEL</span><h3>PREMATCH AI · LEAGUE POWER</h3></div><b class="hockey-section-icon">🏒</b></div><p class="hockey-quality-note">Samostatné výpočty pre každú ligu podľa tabuľky Flashscore. Favorit a trhy 1X2 aj OVER/UNDER sa vyhodnocujú výhradne po 60 minútach, bez predĺženia a nájazdov.</p><div id="hockey-prematch-status" class="hockey-meta">Čakám na dáta modelu…</div><div id="hockey-league-power-summary" class="hockey-quality-grid" style="margin-top:10px"></div></div><div class="card hockey-panel"><div class="hockey-section-heading"><div><span>PREMATCH PREDIKCIE</span><h3>Nadchádzajúce zápasy</h3></div></div><div class="hockey-pm-filters"><select id="hockey-pm-league"><option value="">Všetky ligy</option></select><input id="hockey-pm-search" type="search" placeholder="Hľadať zápas alebo tím"></div><p id="hockey-pm-count" class="hockey-meta"></p><div id="hockey-league-power-fixtures"><p class="hockey-meta">Načítavam predikcie…</p></div><div style="display:flex;justify-content:flex-end;margin-top:12px"><button id="hockey-prematch-refresh" type="button" class="basketball-view-tab">↻ AKTUALIZOVAŤ MODEL</button></div></div><div class="card hockey-panel"><div class="hockey-section-heading"><div><span>VÝKONNOSŤ MODELU</span><h3>ROI · 1 jednotka na tip</h3></div></div><div id="hockey-league-power-roi"></div><p class="hockey-quality-note">Modelové ROI používa uzamknutý minimálny kurz. ROI sa simuluje pri uzamknutom minimálnom kurze vypočítanom modelom; bookmaker kurzy sa nepoužívajú. Kým nie je dostatok uzavretých tipov, výsledok je iba priebežný audit, nie potvrdenie ziskovosti.</p></div>';
  const evaluation=document.createElement("section");evaluation.id="hockey-evaluation-panel";evaluation.style.display="none";
  evaluation.innerHTML='<div class="card hockey-panel"><div class="hockey-section-heading"><div><span>WF8 · LEAGUE POWER</span><h3>VYHODNOTENIE MODELU</h3></div><b class="hockey-section-icon">📊</b></div><p class="hockey-quality-note">Audit uzamknutých predzápasových tipov podľa ligy a trhu. Iba regulárnych 60 minút; predĺženie a nájazdy sa nezapočítavajú. Stávka 1u, bez progresie.</p><div id="hockey-eval-summary" class="hockey-quality-grid"></div><div style="margin:12px 0"><select id="hockey-eval-league" style="width:100%;background:#0d1928;color:#edf4fc;border:1px solid #334a63;border-radius:9px;padding:10px"><option value="">Všetky ligy</option></select></div><div id="hockey-eval-table"><p class="hockey-meta">Načítavam vyhodnotenie…</p></div><p class="hockey-quality-note">ROI je simulované pri minimálnom kurze uloženom pri predikcii. 1X2 sa vyhodnocuje ako presnosť najpravdepodobnejšieho výsledku samostatne pre každú ligu; ROI pre 1X2 sa nezapočítava.</p></div>';
  archivePanel.insertAdjacentElement("afterend",panel);
  panel.insertAdjacentElement("afterend",evaluation);
  const style=document.createElement("style");style.textContent='#hockey-evaluation-panel .hockey-panel{border-radius:18px;background:linear-gradient(145deg,#132943,#0b1728);border-color:#294765;margin-bottom:12px}#hockey-evaluation-panel .hockey-quality-note{line-height:1.55}#hockey-prematch-panel .hockey-panel{border-radius:18px;background:linear-gradient(145deg,#132943,#0b1728);border-color:#294765;margin-bottom:12px}#hockey-prematch-panel .hockey-pm-filters{display:grid;grid-template-columns:1fr 1.5fr;gap:8px;margin:10px 0}#hockey-prematch-panel .hockey-pm-filters select,#hockey-prematch-panel .hockey-pm-filters input{min-width:0;width:100%;background:#0d1928;color:#edf4fc;border:1px solid #334a63;border-radius:9px;padding:10px;font-size:12px}#hockey-prematch-panel .hockey-pm-row{border:1px solid #2a4968;background:linear-gradient(115deg,#142c47,#0d192a);border-radius:13px;padding:12px;margin:9px 0}#hockey-prematch-panel .hockey-pm-rowhead{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:12px}#hockey-prematch-panel .hockey-pm-markets{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin-top:9px}#hockey-prematch-panel .hockey-pm-market{background:#10243a;border:1px solid #31516d;border-radius:9px;padding:9px;min-width:0}#hockey-prematch-panel .hockey-pm-market b{font-size:11px;display:block}#hockey-prematch-panel .hockey-pm-market strong{display:block;color:#58e0b0;font-size:13px;margin:5px 0}#hockey-prematch-panel .hockey-pm-market small{display:block;font-size:10px;line-height:1.55;color:#9eb0c4}@media(max-width:440px){#hockey-prematch-panel .hockey-pm-markets,#hockey-prematch-panel .hockey-pm-filters{grid-template-columns:1fr}}';document.head.appendChild(style);
  const DATA_URL="https://raw.githubusercontent.com/elcicarito/live-edge-ai-pro./hockey-data-v2/data/hockey-league-power.json";
  const evalLeague=evaluation.querySelector("#hockey-eval-league"),evalSummary=evaluation.querySelector("#hockey-eval-summary"),evalTable=evaluation.querySelector("#hockey-eval-table");
  const status=panel.querySelector("#hockey-prematch-status"),summary=panel.querySelector("#hockey-league-power-summary"),fixtures=panel.querySelector("#hockey-league-power-fixtures"),roi=panel.querySelector("#hockey-league-power-roi"),league=panel.querySelector("#hockey-pm-league"),search=panel.querySelector("#hockey-pm-search"),count=panel.querySelector("#hockey-pm-count"),refresh=panel.querySelector("#hockey-prematch-refresh");
  const esc=v=>String(v??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const num=(v,d=2)=>v===null||v===undefined||v===""||!Number.isFinite(Number(v))?"—":Number(v).toFixed(d);
  let data=null;
  function leagueFlag(value){
    const s=String(value||"").toLowerCase();
    if(/nhl|ahl|echl|usa|united states|canada|oilers|hockeyallsvenskan/.test(s))return "🇺🇸";
    if(/shl|hockeyallsvenskan|sweden|švéd|swe/.test(s))return "🇸🇪";
    if(/liiga|finland|fíns|fin/.test(s))return "🇫🇮";
    if(/slovak|slovensko|tipsport liga|extraliga slov|svk/.test(s))return "🇸🇰";
    if(/czech|čes|česk|tipsport extraliga|cze/.test(s))return "🇨🇿";
    if(/del|germany|nemec|deu/.test(s))return "🇩🇪";
    if(/swiss|švaj|sui|national league/.test(s))return "🇨🇭";
    if(/france|franc|ligue magnus|fra/.test(s))return "🇫🇷";
    if(/austria|rakús|ice hockey league|aut/.test(s))return "🇦🇹";
    if(/international|champions hockey|world championship|worlds|iihf/.test(s))return "🌍";
    if(/poland|poľ|pol/.test(s))return "🇵🇱";
    if(/denmark|dáns|den/.test(s))return "🇩🇰";
    if(/norway|nór|nor/.test(s))return "🇳🇴";
    if(/russia|khl|rus/.test(s))return "🇷🇺";
    return "🏒";
  }
  function renderEvaluation(){
    if(!data)return;
    const selected=evalLeague.value;
    const settled=(data.ledger||[]).filter(x=>x.status==="settled"&&(!selected||x.league_slug===selected));
    const stats=(data.league_backtest||[]).filter(x=>(x.bets||0)>0&&(!selected||x.league_slug===selected));
    const totalBets=stats.reduce((n,x)=>n+(Number(x.bets)||0),0);
    const totalHits=stats.reduce((n,x)=>n+(Number(x.hits)||0),0);
    const totalProfit=stats.reduce((n,x)=>n+Number(x.profit_units||0),0);
    const totalRoi=totalBets?totalProfit/totalBets*100:null;
    const roiColor=v=>v==null?"#9fb2c7":v>0?"#42df9a":v<0?"#ff7777":"#f5c66b";
    evalSummary.innerHTML=[
      [settled.length,"uzavreté zápasy","#64c8f2"],
      [totalBets,"vyhodnotené tipy O/U","#8db7ff"],
      [totalBets?(totalHits/totalBets*100).toFixed(1)+"%":"—","úspešnosť O/U","#a78bfa"],
      [totalRoi==null?"—":(totalRoi>0?"+":"")+totalRoi.toFixed(1)+"%","ROI · 1u flat",roiColor(totalRoi)]
    ].map(x=>'<div class="hockey-quality-cell" style="border:1px solid '+x[2]+'55;background:linear-gradient(145deg,'+x[2]+'20,#0c1929);border-radius:13px;padding:12px"><b style="color:'+x[2]+';font-size:20px">'+esc(x[0])+'</b><span>'+esc(x[1])+'</span></div>').join("");
    const grouped=new Map();
    stats.forEach(x=>{
      const key=x.league_slug||x.league_name||"unknown";
      if(!grouped.has(key))grouped.set(key,{name:x.league_name||x.league_slug||"Neznáma liga",markets:[]});
      grouped.get(key).markets.push(x);
    });
    const leagueCards=[...grouped.entries()].sort((a,b)=>{
      const ap=a[1].markets.reduce((n,x)=>n+Number(x.profit_units||0),0);
      const bp=b[1].markets.reduce((n,x)=>n+Number(x.profit_units||0),0);
      return bp-ap;
    }).map(([slug,g])=>{
      const bets=g.markets.reduce((n,x)=>n+Number(x.bets||0),0);
      const hits=g.markets.reduce((n,x)=>n+Number(x.hits||0),0);
      const misses=g.markets.reduce((n,x)=>n+Number(x.misses||0),0);
      const profit=g.markets.reduce((n,x)=>n+Number(x.profit_units||0),0);
      const roi=bets?profit/bets*100:null;
      const hit=bets?hits/bets*100:0;
      const color=roiColor(roi);
      const marketRows=g.markets.sort((a,b)=>String(a.market).localeCompare(String(b.market))).map(x=>{
        const c=roiColor(x.roi_pct);
        return '<div class="hockey-eval-market" style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px;align-items:center;padding:8px 9px;border-top:1px solid #263d54"><span style="color:#c8d8e8;font-weight:800">'+esc(x.market)+'</span><b style="color:'+c+';font-variant-numeric:tabular-nums">'+(x.roi_pct==null?'—':(x.roi_pct>0?'+':'')+num(x.roi_pct,1)+'%')+'</b><small style="grid-column:1/-1;color:#8fa7bf">'+Number(x.bets||0)+' tipov · '+Number(x.hits||0)+' HIT · '+Number(x.misses||0)+' MISS · '+num(x.hit_rate_pct,1)+'% úspešnosť</small></div>';
      }).join("");
      return '<article class="hockey-eval-league" style="margin:10px 0;border:1px solid '+color+'66;border-left:4px solid '+color+';border-radius:14px;overflow:hidden;background:linear-gradient(130deg,'+color+'14,#0b1929 65%)"><div style="padding:12px 12px 9px"><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span style="font-size:23px">'+leagueFlag(g.name+" "+slug)+'</span><b style="font-size:13px;color:#eff7ff;flex:1">'+esc(g.name)+'</b><span style="font-size:10px;padding:4px 8px;border-radius:20px;background:'+color+'22;color:'+color+';border:1px solid '+color+'66;font-weight:900">'+(roi==null?'BEZ ROI':(roi>0?'+':'')+roi.toFixed(1)+'% ROI')+'</span></div><div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-top:11px"><div><b style="display:block;color:#eaf3ff;font-size:16px">'+bets+'</b><small style="color:#8fa7bf;font-size:9px">TIPY</small></div><div><b style="display:block;color:#42df9a;font-size:16px">'+hits+'</b><small style="color:#8fa7bf;font-size:9px">HIT</small></div><div><b style="display:block;color:#ff8585;font-size:16px">'+misses+'</b><small style="color:#8fa7bf;font-size:9px">MISS</small></div><div><b style="display:block;color:'+color+';font-size:16px">'+(profit>0?'+':'')+profit.toFixed(2)+'u</b><small style="color:#8fa7bf;font-size:9px">ZISK</small></div></div><div style="height:6px;border-radius:9px;background:#26384b;overflow:hidden;margin-top:10px"><div style="height:100%;width:'+Math.max(0,Math.min(100,hit))+'%;background:linear-gradient(90deg,#35c98a,#77e6b1);border-radius:9px"></div></div><div style="display:flex;justify-content:space-between;margin-top:5px;color:#9eb3c8;font-size:9px"><span>Úspešnosť '+hit.toFixed(1)+'%</span><span>ROI z uzamknutého min. kurzu</span></div></div><div>'+marketRows+'</div></article>';
    }).join("");
    const oneXGroups=new Map();
    settled.forEach(m=>{
      if(!m.regulation_1x2)return;
      const key=m.league_slug||"unknown";
      if(!oneXGroups.has(key))oneXGroups.set(key,{name:m.league_name||key,games:[],hits:0});
      const g=oneXGroups.get(key);g.games.push(m);
      const x=m.regulation_1x2||{};
      const picks=[["DOMÁCI",Number(x.home_win_pct)],["REMÍZA",Number(x.draw_pct)],["HOSTIA",Number(x.away_win_pct)]].filter(v=>Number.isFinite(v[1]));
      if(!picks.length)return;
      const predicted=picks.sort((a,b)=>b[1]-a[1])[0][0];
      const actual=Number(m.regulation_home_goals)>Number(m.regulation_away_goals)?"DOMÁCI":Number(m.regulation_home_goals)<Number(m.regulation_away_goals)?"HOSTIA":"REMÍZA";
      if(predicted===actual)g.hits++;
    });
    const oneX=[...oneXGroups.values()].filter(g=>g.games.length).map(g=>{
      const pct=g.hits/g.games.length*100;
      return '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:9px 11px;border:1px solid #31516d;border-radius:10px;background:#10243a;margin:6px 0"><span>'+leagueFlag(g.name)+' <b>'+esc(g.name)+'</b><small style="display:block;color:#8fa7bf">'+g.games.length+' zápasov · 1X2 top P</small></span><b style="color:'+(pct>=55?'#42df9a':pct>=45?'#f5c66b':'#ff8585')+'">'+pct.toFixed(1)+'% <small style="color:#9eb3c8">'+g.hits+'/'+g.games.length+'</small></b></div>';
    }).join("");
    evalTable.innerHTML=(leagueCards||'<p class="hockey-meta">Zatiaľ nie sú uzavreté O/U tipy pre vybrané ligy.</p>')+(oneX?'<h4 style="margin:16px 0 7px;color:#75cffa;font-size:12px;letter-spacing:.7px">🎯 PRESNOSŤ 1X2 PODĽA LÍG</h4>'+oneX:'')+'<p class="hockey-quality-note">O/U: uzavreté tipy na OVER/UNDER 4.5, 5.5 a 6.5. ROI vychádza z uloženého minimálneho kurzu a rovného vkladu 1u. 1X2: presnosť najpravdepodobnejšieho výsledku po 60 minútach; 1X2 ROI sa nezapočítava. Ligy sú zoradené podľa čistého zisku v jednotkách.</p>';
  }
  function render(){if(!data)return;const q=search.value.trim().toLowerCase(),selected=league.value;const rows=(data.forecasts||[]).filter(m=>m.model==="HOCKEY_LEAGUE_POWER_AI"&&m.status!=="settled"&&(!selected||m.league_slug===selected)&&(!q||[m.fixture_name,m.home,m.away,m.league_name].join(" ").toLowerCase().includes(q))).sort((a,b)=>Date.parse(a.kickoff)-Date.parse(b.kickoff));count.textContent="Nadchádzajúce zápasy: "+rows.length;fixtures.innerHTML=rows.slice(0,150).map(m=>{const x=m.regulation_1x2||{};return '<article class="hockey-pm-row"><div class="hockey-pm-rowhead"><b>'+esc(m.fixture_name||m.home+" – "+m.away)+'</b><small>'+esc(m.league_name||m.league_slug)+' · '+esc(m.kickoff?new Date(m.kickoff).toLocaleString("sk-SK"):"")+'</small></div><div class="hockey-pm-rowhead" style="margin-top:7px"><b>Favorit 60 min.: '+esc(x.favorite||"—")+'</b><small>1X2 · Domáci '+num(x.home_win_pct,1)+'% · X '+num(x.draw_pct,1)+'% · Hostia '+num(x.away_win_pct,1)+'%</small></div><p class="hockey-meta">Očakávané góly '+num(m.expected_home_goals)+' : '+num(m.expected_away_goals)+' · spolu '+num(m.expected_total_goals)+'</p><div class="hockey-pm-markets"><div class="hockey-pm-market"><b>1X2 · FAIR / MIN</b><strong>'+num(x.home_fair_odds)+' / '+num(x.home_min_odds)+' · '+num(x.draw_fair_odds)+' / '+num(x.draw_min_odds)+' · '+num(x.away_fair_odds)+' / '+num(x.away_min_odds)+'</strong><small>Minimálne kurzy sa určujú iba modelom</small></div>'+(m.markets||[]).map(y=>'<div class="hockey-pm-market"><b>'+esc(y.market||y.side+" "+y.line)+' · '+num(y.probability_pct,1)+'%</b><strong>Fair '+num(y.fair_odds)+' · Min '+num(y.min_odds)+'</strong><small>1u simulácia pri minimálnom kurze</small></div>').join("")+'</div></article>'}).join("")||'<p class="hockey-meta">Zatiaľ nie sú predikcie s dostupnými tabuľkami.</p>';}
  async function load(){refresh.disabled=true;refresh.textContent="NAČÍTAVAM…";try{const r=await fetch(DATA_URL+"?t="+Date.now(),{cache:"no-store"});if(!r.ok)throw new Error("League Power čaká na prvé úspešné spustenie zberača.");data=await r.json();const q=data.data_quality||{};status.textContent="League Power AI · aktualizované "+(data.updated_at?new Date(data.updated_at).toLocaleString("sk-SK"):"—")+" · iba tabuľky Flashscore · regulárnych 60 minút";summary.innerHTML=[[data.competitions_available||0,"ligy s tabuľkou"],[q.forecasts_with_standings||0,"predikcie s dostupnou tabuľkou"]].map(x=>'<div class="hockey-quality-cell"><b>'+esc(x[0])+'</b><span>'+esc(x[1])+'</span></div>').join("");const activeForecasts=(data.forecasts||[]).filter(x=>x.model==="HOCKEY_LEAGUE_POWER_AI");const leagues=[...new Map(activeForecasts.map(x=>[x.league_slug,x.league_name||x.league_slug])).entries()].sort((a,b)=>String(a[1]).localeCompare(String(b[1])));const evalPrev=evalLeague.value;evalLeague.innerHTML='<option value="">Všetky ligy</option>'+leagues.map(x=>'<option value="'+esc(x[0])+'">'+esc(x[1])+'</option>').join("");evalLeague.value=evalPrev;const prev=league.value;league.innerHTML='<option value="">Všetky ligy</option>'+leagues.map(x=>'<option value="'+esc(x[0])+'">'+esc(x[1])+'</option>').join("");league.value=prev;const leagueRows=(data.league_backtest||[]).filter(x=>(x.bets||0)>0).sort((a,b)=>String(a.league_name||a.league_slug).localeCompare(String(b.league_name||b.league_slug))||String(a.market).localeCompare(String(b.market)));roi.innerHTML='<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:10px"><thead><tr><th style="padding:8px;text-align:left">LIGA</th><th>TRH</th><th>TIPY</th><th>ÚSPEŠNOSŤ</th><th>ROI</th></tr></thead><tbody>'+leagueRows.map(x=>'<tr style="border-top:1px solid #293b52"><td style="padding:7px">'+esc(x.league_name||x.league_slug)+'</td><td>'+esc(x.market)+'</td><td>'+(x.bets||0)+'</td><td>'+(x.bets?num(x.hits/x.bets*100,1)+'%':'—')+'</td><td>'+(x.roi_pct==null?'—':num(x.roi_pct)+'%')+'</td></tr>').join('')+'</tbody></table></div><p class="hockey-quality-note">Výsledky sú oddelené podľa konkrétnej ligy a trhu. Zobrazené iba uzavreté tipy; 1u flat staking, bez progresie. Celkovo uzavreté zápasy: '+(data.ledger||[]).filter(x=>x.status==="settled").length+'.</p>';render();renderEvaluation();}catch(e){status.textContent=e.message;summary.innerHTML="";fixtures.innerHTML='<p class="hockey-meta">Predikcie sa zobrazia po úspešnom zbere Flashscore a výpočte League Power.</p>';roi.innerHTML="";evalTable.innerHTML="";evalSummary.innerHTML="";}finally{refresh.disabled=false;refresh.textContent="↻ AKTUALIZOVAŤ MODEL";}}
  tab.addEventListener("click",()=>document.dispatchEvent(new CustomEvent("hockey:view",{detail:"prematch"})));evalTab.addEventListener("click",()=>document.dispatchEvent(new CustomEvent("hockey:view",{detail:"evaluation"})));evalLeague.addEventListener("change",renderEvaluation);league.addEventListener("change",render);search.addEventListener("input",render);refresh.addEventListener("click",load);load();
})();