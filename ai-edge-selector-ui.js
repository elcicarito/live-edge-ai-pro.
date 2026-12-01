"use strict";
(() => {
  const FEED = "https://raw.githubusercontent.com/elcicarito/live-edge-ai-pro./live-data-v2/data/flashscore-primary-current.json";
  let activeTopFilter = "ALL";
  const SIMULATION = "https://raw.githubusercontent.com/elcicarito/live-edge-ai-pro./live-data-v2/data/ai-edge-strategy-simulation.json";
  const LATE_FT_MODEL = "https://raw.githubusercontent.com/elcicarito/live-edge-ai-pro./live-data-v2/data/ai-edge-live-late-ft-model.json";
  const CORNERS_MODEL = "https://raw.githubusercontent.com/elcicarito/live-edge-ai-pro./live-data-v2/data/ai-edge-live-corners-under-model.json";
  const CARDS_MODEL = "https://raw.githubusercontent.com/elcicarito/live-edge-ai-pro./live-data-v2/data/ai-edge-live-cards-under-model.json";
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? "—").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  const fmt = value => Number.isFinite(Number(value)) ? Number(value).toLocaleString("sk-SK") : "—";
  const date = value => { const d=new Date(value||""); return Number.isNaN(d.getTime())?"—":d.toLocaleTimeString("sk-SK"); };
  const dateTime = value => { const d=new Date(value||""); return Number.isNaN(d.getTime())?"—":d.toLocaleString("sk-SK",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"}); };
  const ODDS_STORAGE_KEY = "live-edge-ai-pro-found-odds-v1";
  const foundOdds = new Map();
  try { const saved=JSON.parse(localStorage.getItem(ODDS_STORAGE_KEY)||"{}"); for(const [key,value] of Object.entries(saved)) foundOdds.set(key,String(value)); } catch {}
  async function load(){
    const res=await fetch(FEED+"?t="+Date.now(),{cache:"no-store",headers:{Accept:"application/json"}});
    if(!res.ok) throw new Error("LIVE feed HTTP "+res.status);
    return res.json();
  }
  function stat(stats, tests){
    if(!Array.isArray(stats)) return null;
    const found=stats.find(s=>tests.some(re=>re.test(String(s.label||s.name||"")))&&(!s.period||String(s.period).toLowerCase()==="match"));
    if(!found) return null;
    const n=v=>{const x=Number(String(v??"").replace("%","").replace(",","."));return Number.isFinite(x)?x:null;};
    const h=n(found.home_numeric??found.home),a=n(found.away_numeric??found.away);
    return h===null||a===null?null:{home:h,away:a};
  }
  const defs={
    sot:[/shots on target/i,/strely na bránu/i],
    shots:[/total shots/i,/shots off target/i,/celkové strely/i],
    off:[/shots off target/i],
    corners:[/corner kicks/i,/corners/i,/rohov/i],
    possession:[/ball possession/i,/possession/i,/držanie lopty/i],
    xg:[/expected goals\s*\(xg\)/i,/^expected goals$/i,/^xg$/i],
    xgot:[/xg on target/i],
    box:[/shots inside the box/i],
    touches:[/touches in opposition box/i],
    big:[/big chances/i]
  };
  function features(match, history, collectedAt){
    const stats=match.stats||match.flashscore_stats||[];
    const values={}; for(const [k,re] of Object.entries(defs)) values[k]=stat(stats,re);
    const previous=(history||[]).filter(x=>String(x.match?.id)===String(match.id)&&Number(x.time)<Date.parse(collectedAt||"")&&Array.isArray(x.match?.stats)&&x.match.stats.length).slice(-1)[0];
    const old=previous?.match?.stats||[];
    const delta={home:0,away:0,minutes:null,ready:false};
    if(previous){
      const elapsed=(Date.parse(collectedAt||"")-Number(previous.time))/60000;
      const oldSot=stat(old,defs.sot),oldShots=stat(old,defs.shots),oldCorners=stat(old,defs.corners);
      if(elapsed>0&&elapsed<=12&&values.sot&&values.shots&&oldSot&&oldShots){
        const nowC=values.corners,oldC=stat(old,defs.corners);
        const dif=(now,was,side)=>now&&was?Math.max(0,now[side]-was[side]):0;
        delta.home=dif(values.sot,oldSot,"home")*12+dif(values.shots,oldShots,"home")*3+(nowC&&oldC?dif(nowC,oldC,"home")*2:0);
        delta.away=dif(values.sot,oldSot,"away")*12+dif(values.shots,oldShots,"away")*3+(nowC&&oldC?dif(nowC,oldC,"away")*2:0);
        delta.minutes=elapsed;delta.ready=true;
      }
    }
    const score=(side)=>{
      const v=k=>values[k]?.[side]??0;
      const raw=v("sot")*9+v("off")*3+v("corners")*2+v("big")*11+v("xg")*13+(delta.ready?delta[side]:0);
      const poss=values.possession?.[side];
      return Math.max(0,Math.min(100,Math.round(raw+ (poss?Math.max(0,poss-50)*0.18:0))));
    };
    const home=score("home"),away=score("away");
    const hasCore=!!(values.sot||values.shots||values.corners||values.xg||values.xgot||values.box||values.touches||values.big);
    const statsAge=Date.parse(match.stats_collected_at||match.match_collected_at||match.collected_at||collectedAt||"");
    const age=Number.isFinite(statsAge)?Math.max(0,(Date.now()-statsAge)/60000):null;
    return {values,delta,home,away,hasCore,age,ready:hasCore&&age!==null&&age<=12};
  }
  function band(score,ready){
    if(!ready)return ["NEDOSTATOK DÁT","—"];
    if(score>=48)return ["VYSOKÝ TLAK","high"];
    if(score>=25)return ["ZVÝŠENÝ TLAK","mid"];
    return ["NÍZKY TLAK","low"];
  }

  async function loadModel(){
    const url="https://raw.githubusercontent.com/elcicarito/live-edge-ai-pro./live-data-v2/data/ai-edge-live-model.json?t="+Date.now();
    const res=await fetch(url,{cache:"no-store",headers:{Accept:"application/json"}});
    if(res.status===404)return null;
    if(!res.ok)throw new Error("LIVE model HTTP "+res.status);
    const model=await res.json();
    if(model.source!=="Flashscore"||model.mode!=="FORWARD_ONLY_LIVE_TRAINING")throw new Error("Neplatný formát LIVE modelu");
    return model;
  }
  async function loadLateFTModel(){
    const res=await fetch(LATE_FT_MODEL+"?t="+Date.now(),{cache:"no-store",headers:{Accept:"application/json"}});
    if(res.status===404)return null;
    if(!res.ok)throw new Error("LIVE full-time model HTTP "+res.status);
    const model=await res.json();
    if(model.source!=="Flashscore"||model.mode!=="FORWARD_ONLY_LIVE_TRAINING_LATE_FT")throw new Error("Neplatný formát full-time modelu");
    return model;
  }
  function renderModelStatus(model,lateFtModel){
    const el=$("ai-edge-model-status");if(!el)return;
    if(!model){
      el.textContent="Čakám na prvý zber po aktivácii tréningu. Model prijíma iba nové Flashscore LIVE snímky; staršie zápasy sa spätne nenačítavajú.";
      return;
    }
    const policy=model.validation_policy||{};
    const line=[15,25].map(h=>{
      const item=model.models?.[String(h)]||{},counts=item.counts||{},m=item.metrics||{};
      const status=item.status==="SHADOW_VALIDATED"?(policy.min_validation_matches?"tieňovo validovaný · selektívna kalibrácia":"čaká na prísnejšie overenie"):item.status==="NOT_VALIDATED"?"nesplnil validačné kritériá":"zbiera vzorky";
      const progress=(counts.validation_matches||0)+"/"+(policy.min_validation_matches||50)+" nezávislých zápasov";
      const quality=m.log_loss!==undefined?" · log-loss "+Number(m.log_loss).toFixed(3)+" / základ "+Number(m.baseline_log_loss).toFixed(3)+" · Brier "+Number(m.brier).toFixed(3)+" / základ "+Number(m.baseline_brier).toFixed(3):"";
      const cal=m.calibration;
      const calibrationText=cal?" · kalibrácia ECE "+(Number(cal.expected_calibration_error)*100).toFixed(1)+" % · MCE "+(Number(cal.maximum_calibration_error)*100).toFixed(1)+" % · intervaly "+(cal.populated_bins||0)+"/"+(cal.bin_count||10):" · kalibrácia čaká na nové vyhodnotenie";
      return h+" min: "+status+" · tréning "+fmt(counts.train||0)+" vzoriek · overenie "+progress+quality+calibrationText;
    }).join(" | ");
    const calibrationTables=[15,25].map(h=>{
      const item=model.models?.[String(h)]||{},cal=item.metrics?.calibration;
      if(!cal||!Array.isArray(cal.bins)||!cal.bins.length)return "";
      const rows=cal.bins.map(b=>{
        const sparse=Number(b.matches_weight||0)<5;
        return "<tr><td>"+esc(b.range)+" %</td><td>"+fmt(b.count)+"</td><td>"+Number(b.matches_weight||0).toFixed(1)+"</td><td>"+(Number(b.mean_predicted)*100).toFixed(1)+" %</td><td>"+(Number(b.observed_rate)*100).toFixed(1)+" %</td><td>"+(Number(b.absolute_error)*100).toFixed(1)+" %"+(sparse?" · malá vzorka":"")+"</td></tr>";
      }).join("");
      return "<div style='overflow-x:auto;margin:8px 0 12px'><b>Kalibrácia "+h+" min · "+(cal.populated_bins||0)+"/"+(cal.bin_count||10)+" obsadených intervalov</b><table style='width:100%;border-collapse:collapse;font-size:12px;margin-top:5px'><thead><tr><th>Rozsah</th><th>Počet</th><th>Váha zápasov</th><th>Predikcia</th><th>Realita</th><th>Odchýlka</th></tr></thead><tbody>"+rows+"</tbody></table></div>";
    }).join("");
    const ft=lateFtModel?.model||{},ftCounts=ft.counts||{},ftPolicy=lateFtModel?.validation_policy||{};
    const ftStatus=ft.status==="SHADOW_VALIDATED"?"tieňovo validovaný":ft.status==="NOT_VALIDATED"?"nesplnil validačné kritériá":"zbiera vzorky";
    const ftTrainSamples=Number(ftPolicy.min_train_samples||500),ftValidationSamples=Number(ftPolicy.min_validation_samples||300),ftTrainMatches=Number(ftPolicy.min_train_matches||100),ftValidationMatches=Number(ftPolicy.min_validation_matches||50);
    const ftMetrics=ft.metrics||{},ftCal=ftMetrics.calibration;
    const ftQuality=ftMetrics.log_loss!==undefined
      ?" · log-loss "+Number(ftMetrics.log_loss).toFixed(3)+" / základ "+Number(ftMetrics.baseline_log_loss).toFixed(3)+" · zlepšenie "+(Number(ftMetrics.relative_log_loss_gain)*100).toFixed(1)+" % · Brier "+Number(ftMetrics.brier).toFixed(3)+" / základ "+Number(ftMetrics.baseline_brier).toFixed(3)+" · zlepšenie "+(Number(ftMetrics.relative_brier_gain)*100).toFixed(1)+" % · ECE "+(Number(ftCal?.expected_calibration_error)*100).toFixed(1)+" % · MCE "+(Number(ftCal?.maximum_calibration_error)*100).toFixed(1)+" %"
      :" · kvalitatívna validácia čaká na minimálne počty vzoriek";
    const ftCalibrationTable=ftCal&&Array.isArray(ftCal.bins)&&ftCal.bins.length
      ?"<div style='overflow-x:auto;margin:8px 0 12px'><b>Kalibrácia GÓL DO KONCA ZÁPASU · "+(ftCal.populated_bins||0)+"/"+(ftCal.bin_count||10)+" obsadených intervalov</b><table style='width:100%;border-collapse:collapse;font-size:12px;margin-top:5px'><thead><tr><th>Rozsah</th><th>Počet</th><th>Váha zápasov</th><th>Predikcia</th><th>Realita</th><th>Odchýlka</th></tr></thead><tbody>"+ftCal.bins.map(b=>"<tr><td>"+esc(b.range)+" %</td><td>"+fmt(b.count)+"</td><td>"+Number(b.matches_weight||0).toFixed(1)+"</td><td>"+(Number(b.mean_predicted)*100).toFixed(1)+" %</td><td>"+(Number(b.observed_rate)*100).toFixed(1)+" %</td><td>"+(Number(b.absolute_error)*100).toFixed(1)+" %"+(Number(b.matches_weight||0)<8?" · malá vzorka":"")+"</td></tr>").join("")+"</tbody></table></div>"
      :"";
    const ftValidationGap=Math.max(0,ftValidationSamples-Number(ftCounts.validation||0));
    const ftTrainGap=Math.max(0,ftTrainSamples-Number(ftCounts.train||0));
    const ftMatchGap=Math.max(0,ftValidationMatches-Number(ftCounts.validation_matches||0));
    const ftTrainMatchGap=Math.max(0,ftTrainMatches-Number(ftCounts.train_matches||0));
    const ftRate=(positive,negative)=>{const total=Number(positive||0)+Number(negative||0);return total?(Number(positive||0)/total*100).toFixed(1)+" %":"—";};
    const ftClassBalance=" · pozitívne/negatívne: tréning "+fmt(ftCounts.train_positive||0)+"/"+fmt(ftCounts.train_negative||0)+" ("+ftRate(ftCounts.train_positive,ftCounts.train_negative)+" pozitívnych) · validácia "+fmt(ftCounts.validation_positive||0)+"/"+fmt(ftCounts.validation_negative||0)+" ("+ftRate(ftCounts.validation_positive,ftCounts.validation_negative)+" pozitívnych)";
    const ftProgress=ftValidationGap===0&&ftTrainGap===0&&ftMatchGap===0&&ftTrainMatchGap===0
      ?" · minimálne počty vzoriek a zápasov splnené; pokračuje kontrola kvality a kalibrácie"
      :" · do minima chýba: "+(ftValidationGap?fmt(ftValidationGap)+" validačných vzoriek":"0 validačných vzoriek")+", "+(ftTrainGap?fmt(ftTrainGap)+" tréningových vzoriek":"0 tréningových vzoriek")+", "+(ftTrainMatchGap?fmt(ftTrainMatchGap)+" tréningových zápasov":"0 tréningových zápasov")+", "+(ftMatchGap?fmt(ftMatchGap)+" validačných zápasov":"0 validačných zápasov");
    const ftLine="Gól do konca zápasu: "+ftStatus+" · tréning "+fmt(ftCounts.train||0)+"/"+fmt(ftTrainSamples)+" vzoriek a "+fmt(ftCounts.train_matches||0)+"/"+fmt(ftTrainMatches)+" zápasov · validácia "+fmt(ftCounts.validation||0)+"/"+fmt(ftValidationSamples)+" vzoriek a "+fmt(ftCounts.validation_matches||0)+"/"+fmt(ftValidationMatches)+" zápasov · spolu "+fmt(lateFtModel?.total_labeled_samples||0)+"/"+fmt(ftTrainSamples+ftValidationSamples)+" označených vzoriek z "+fmt(lateFtModel?.total_labeled_matches||0)+" zápasov"+ftProgress+ftClassBalance+ftQuality;
    const shortStatus=[15,25].map(h=>{const item=model.models?.[String(h)]||{};return h+" min: "+(item.status==="SHADOW_VALIDATED"?"tieňovo validovaný":item.status==="NOT_VALIDATED"?"bez validácie":"zbiera vzorky");}).join(" · ")+" · FT: "+ftStatus;
    el.innerHTML="<details class='ai-edge-training-details'><summary><span>ONLINE TRÉNING · IBA NOVÉ LIVE MERANIA</span><small>"+esc(shortStatus)+" · "+fmt(model.total_labeled_samples||0)+" LIVE vzoriek</small></summary><div class='ai-edge-training-content'><div>Spustené "+esc(date(model.started_at))+" · oneskorenie započítané: 5 min · "+fmt(model.total_labeled_samples||0)+" označených LIVE vzoriek. "+esc(line)+" | "+esc(ftLine)+". Každý zápas má pri vyhodnotení rovnakú váhu. Model používa selektívnu kalibráciu: potrebuje aspoň dva spoľahlivé intervaly; samotnú predikciu zobrazí iba v intervale s aspoň "+fmt(model.calibration_policy?.min_effective_match_weight||8)+" efektívnych zápasov a kalibračná odchýlka nepresahuje "+(Number(model.calibration_policy?.max_absolute_error??0.08)*100).toFixed(0)+" %. Staršie výsledky bez nových validačných pravidiel sa nepovažujú za potvrdenie modelu. Pravdepodobnosti sú tieňové a automaticky vyhodnocované; nejde o potvrdenú produkčnú ani stávkovú výhodu.</div>"+calibrationTables+ftCalibrationTable+"</div></details>";
  }

  function renderPredictionLedger(ledger){
    const summary=$("ai-edge-prediction-summary"),topSummary=$("ai-edge-top-simulation-summary"),list=$("ai-edge-prediction-log");
    if(!ledger){
      if(summary)summary.innerHTML="<div><span>Trvalá história</span><b>Čaká na prvý zber</b></div>";
      if(topSummary)topSummary.innerHTML="<div class=\"ai-edge-prediction-group\"><strong>Čaká sa na prvý zber</strong><span>Simulácia sa zobrazí po načítaní predikčného ledgeru.</span></div>";
      if(list)list.innerHTML="<p>Trvalá história sa vytvorí po prvom úspešnom zbere s novým modulom.</p>";
      return;
    }
    const counts=ledger.counts||{};
    const groups=Object.entries(ledger.by_target||{});
    const accuracyPanel=$("ai-edge-accuracy-engine");
    if(accuracyPanel){
      const tracked=groups.filter(([id])=>["MODEL_15","MODEL_25","MODEL_FT","MODEL_FT_69","FT_EARLY_45_55","BTTS","RESULT_1X2","NEXT_TEAM"].includes(id));
      const cards=tracked.map(([id,g])=>{
        const decided=Number(g.decided||0),accuracy=Number(g.accuracy);
        const enough=decided>=100,stable=decided>=300;
        const status=decided===0?"ČAKÁ NA VÝSLEDKY":!enough?"MALÁ VZORKA":!stable?"PREDČASNÉ VYHODNOTENIE":"VZORKA NA PODROBNÚ VALIDÁCIU";
        const pct=Number.isFinite(accuracy)?(accuracy*100).toFixed(1)+" %":"—";
        return "<div class='ai-edge-accuracy-item'><strong>"+esc(g.label||id)+"</strong><b>"+pct+"</b><span>"+fmt(g.HIT||0)+" HIT · "+fmt(g.MISS||0)+" MISS · "+fmt(decided)+" rozhodnutých</span><small>"+status+"</small></div>";
      }).join("");
      accuracyPanel.innerHTML="<div class='ai-edge-accuracy-head'><strong>AI ACCURACY &amp; CONFIDENCE ENGINE</strong><span>Meraná úspešnosť podľa trhu</span></div>"+(cards||"<p>Zatiaľ nie sú dostupné vyhodnotené skupiny modelov.</p>")+"<p class='ai-edge-note'>Úspešnosť je podiel HIT z rozhodnutých predikcií; otvorené a nevyhodnotiteľné záznamy sa nezapočítavajú. Každý trh sa vyhodnocuje samostatne. 100/300 prípadov sú orientačné hranice pre veľkosť vzorky, nie dôkaz ziskovosti ani štatistickej istoty. Pravdepodobnosť modelu sa považuje za dôveryhodnú až po samostatnej kalibrácii a teste na nových zápasoch.</p>";
    }
    if(summary){
      const totals=[["Všetky predikcie",ledger.total_predictions||0],["HIT",counts.HIT||0],["MISS",counts.MISS||0],["Nevyhodnotiteľné",counts.UNRESOLVED||0],["Otvorené",counts.OPEN||0]];
      const cards=totals.map(x=>"<div><span>"+esc(x[0])+"</span><b>"+fmt(x[1])+"</b></div>").join("");
      const renderProbabilityThresholds=g=>{const rows=g.probability_thresholds;if(!Array.isArray(rows))return "";return "<div class='ai-edge-prediction-group'><strong>FT · KALIBROVANÁ ÚSPEŠNOSŤ PODĽA PRAVDEPODOBNOSTI</strong><span>Prvý zachytený tip na zápas · kumulatívne hranice</span>"+rows.map(x=>"<span>"+x.threshold+" % + · "+fmt(x.HIT)+" HIT / "+fmt(x.MISS)+" MISS · vzorka "+fmt(x.decided)+" · úspešnosť "+(x.accuracy===null?"—":(x.accuracy*100).toFixed(1)+" %")+" · priemerné P "+(x.mean_predicted_probability===null?"—":(x.mean_predicted_probability*100).toFixed(1)+" %")+" · kalibračná odchýlka "+(x.absolute_calibration_error===null?"—":(x.absolute_calibration_error*100).toFixed(1)+" %")+" · ROI "+(x.simulated_roi===null?"—":(x.simulated_roi>0?"+":"")+x.simulated_roi.toFixed(1)+" %")+"</span>").join("")+"<span>ROI je simulované podľa uloženého minimálneho kurzu, nie podľa skutočne zaznamenaných kurzov. Pri malej alebo nulovej vzorke nie je úspešnosť potvrdená.</span></div>";};const renderMinimumOddsSimulation=([id,g])=>{const sim=g.minimum_odds_simulation;if(!sim||!["MODEL_15","MODEL_25","MODEL_FT","MODEL_FT_69","FT_EARLY_45_55"].includes(id))return "";return "<div class='ai-edge-prediction-group'><strong>"+esc(g.label)+"</strong><span>SIMULÁCIA PRI INDIVIDUÁLNOM MINIMÁLNOM KURZE · 1 jednotka na zápas</span><b>Čistý výsledok: "+(sim.net_profit>0?"+":"")+Number(sim.net_profit||0).toFixed(2)+" j. · ROI "+(sim.roi===null?"—":(sim.roi>0?"+":"")+Number(sim.roi).toFixed(2)+" %")+"</b><span>Vyhodnotené "+fmt(sim.decided)+" · HIT "+fmt(sim.HIT)+" / MISS "+fmt(sim.MISS)+" · otvorené "+fmt(sim.OPEN)+" · nevyriešené "+fmt(sim.UNRESOLVED)+" · priemerný min. kurz "+(sim.average_minimum_odds===null?"—":Number(sim.average_minimum_odds).toFixed(2))+"</span></div>";};
      const breakdown=groups.map(([id,g])=>{const sim=g.minimum_odds_simulation;const simulation=sim?"<span>SIMULÁCIA PRI INDIVIDUÁLNOM MINIMÁLNOM KURZE · 1 jednotka na zápas</span><b>Čistý výsledok: "+(sim.net_profit>0?"+":"")+Number(sim.net_profit||0).toFixed(2)+" j. · ROI "+(sim.roi===null?"—":(sim.roi>0?"+":"")+Number(sim.roi).toFixed(2)+" %")+"</b><span>Vyhodnotené "+fmt(sim.decided)+" · HIT "+fmt(sim.HIT)+" / MISS "+fmt(sim.MISS)+" · otvorené "+fmt(sim.OPEN)+" · nevyriešené "+fmt(sim.UNRESOLVED)+" · priemerný min. kurz "+(sim.average_minimum_odds===null?"—":Number(sim.average_minimum_odds).toFixed(2))+"</span>":"";return "<div class='ai-edge-prediction-group'><strong>"+esc(g.label)+"</strong><span>HIT "+fmt(g.HIT)+" · MISS "+fmt(g.MISS)+" · nevyhodnotiteľné "+fmt(g.UNRESOLVED)+" · otvorené "+fmt(g.OPEN)+"</span><b>Úspešnosť vyhodnotených: "+(g.accuracy===null||g.accuracy===undefined?"—":Math.round(g.accuracy*100)+"%")+" ("+fmt(g.decided)+")</b>"+simulation+"</div>";}).join("");
      summary.innerHTML=cards+breakdown;
      const topSimulations=groups.map(renderMinimumOddsSimulation).join("")+renderProbabilityThresholds(groups.find(([id])=>id==="MODEL_FT")?.[1]||{});
      if(topSummary)topSummary.innerHTML=topSimulations||"<div class=\"ai-edge-prediction-group\"><strong>Simulácia čaká na vhodné predikcie</strong><span>Výsledky sa zobrazia po uzavretí predikcií s uloženým individuálnym minimálnym kurzom.</span></div>";
    }
    if(list){
      const allRows=ledger.predictions||[];const rows=allRows.slice(0,30);
      list.innerHTML=rows.length?rows.map(p=>{
        const status=p.status==="HIT"?"HIT":p.status==="MISS"?"MISS":p.status==="UNRESOLVED"?"NEVYHODNOTITEĽNÉ":"OTVORENÉ";
        const target=p.target==="RESULT_1X2"?"1X2 · "+(p.predictedOutcome==="HOME"?p.home:p.predictedOutcome==="AWAY"?p.away:"remíza"):p.target==="NEXT_TEAM"?"ďalší skórujúci · "+esc(p.predictedTeam||"—"):p.target==="BTTS"?"oba tímy skórujú do FT":(p.target==="MODEL_15"||p.target==="MODEL_25")?"AI EDGE · gól do "+(p.target==="MODEL_15"?15:25)+" min · "+(Number.isFinite(Number(p.modelProbability))?(Number(p.modelProbability)*100).toFixed(1)+"% SHADOW":"bez pravdepodobnosti"):(p.target==="MODEL_FT"||p.target==="MODEL_FT_69")?"AI EDGE · "+(p.target==="MODEL_FT_69"?"FT 69+":"FT 60+")+" · gól do konca zápasu · "+(Number.isFinite(Number(p.modelProbability))?(Number(p.modelProbability)*100).toFixed(1)+"% SHADOW":"bez pravdepodobnosti"):p.target==="FT"?"gól do konca zápasu":"gól do "+p.target+" min";
        const result=p.resultScore?" · výsledok "+p.resultScore:"";
        const actual=p.actualOutcome?" · skutočný výsledok "+(p.actualOutcome==="HOME"?p.home:p.actualOutcome==="AWAY"?p.away:"remíza"):"";
        const pressure=p.target==="BTTS"?" · tlak tímu bez gólu "+fmt(p.scorelessPressure)+"/100":" · tlak "+fmt(p.pressure)+"/100";
        const stats=p.startStats||{};const statline=["SOT "+fmt(stats.sot?.home)+":"+fmt(stats.sot?.away),"strely "+fmt(stats.shots?.home)+":"+fmt(stats.shots?.away),"rohy "+fmt(stats.corners?.home)+":"+fmt(stats.corners?.away),"xG "+(stats.xg?Number(stats.xg.home).toFixed(2)+":"+Number(stats.xg.away).toFixed(2):"—")].join(" · ");
        const actualTeam=p.actualTeam?" · skóroval "+p.actualTeam:"";
        const detail=p.status==="OPEN"?" · čaká na vyhodnotenie":p.status==="UNRESOLVED"?" · "+(p.unresolvedReason||"nedostatočné dôkazy na férové vyhodnotenie"):result+actual+actualTeam;
        const modelInfo=(p.target==="MODEL_15"||p.target==="MODEL_25"||p.target==="MODEL_FT"||p.target==="MODEL_FT_69"||p.target==="FT_EARLY_45_55")?"<br><span class='ai-edge-model-time'>SHADOW · vygenerované "+esc(dateTime(p.createdAt))+" · P "+(Number(p.modelProbability)*100).toFixed(1)+" % · férový kurz "+(Number(p.modelProbability)>0?(1/Number(p.modelProbability)).toFixed(2):"—")+" · minimálny kurz "+(Number.isFinite(Number(p.modelMinimumOdds))?Number(p.modelMinimumOdds).toFixed(2):"—")+" · okno "+fmt(p.actionableAfterMinute)+"′–"+fmt(p.deadlineMinute)+"′</span>":"";
        return "<div class='ai-edge-prediction-item'><span class='ai-edge-prediction-status "+(p.status==="UNRESOLVED"?"unresolved":p.status==="HIT"?"hit":p.status==="MISS"?"miss":"open")+"'>"+status+"</span><strong>"+esc(p.home)+" – "+esc(p.away)+"</strong><br>"+esc(target)+" · "+fmt(p.startMinute)+"′ · skóre pri predikcii "+fmt(p.startHome)+":"+fmt(p.startAway)+pressure+modelInfo+"<br><span class='ai-edge-note'>"+esc(statline)+"</span>"+esc(detail)+"</div>";
      }).join(""):"<p>Zatiaľ nebola zachytená žiadna predikcia.</p>";
      list.innerHTML+="<p class='ai-edge-note'>Zobrazených "+fmt(rows.length)+" z "+fmt(ledger.total_predictions||allRows.length)+" trvalých predikcií · aktualizácia "+esc(date(ledger.updated_at))+" · zdroj Flashscore</p>";
    }
  }
  async function loadStrategy(){const res=await fetch(SIMULATION+"?t="+Date.now(),{cache:"no-store",headers:{Accept:"application/json"}});if(!res.ok)throw new Error("Simulátor HTTP "+res.status);const data=await res.json();if(data.source!=="Flashscore"||data.mode!=="AI_EDGE_STRATEGY_SIMULATION_DATA"||!Array.isArray(data.predictions))throw new Error("Neplatné dáta simulátora");return data;}
  function runStrategySimulation(data){
    const out=$("ai-edge-strategy-results");if(!out)return;
    const odds=Number($("ai-edge-sim-odds")?.value),bankroll=Number($("ai-edge-sim-bankroll")?.value),baseStake=Number($("ai-edge-sim-stake")?.value);
    if(![odds,bankroll,baseStake].every(Number.isFinite)||odds<=1||bankroll<=0||baseStake<=0){out.textContent="Zadaj kurz vyšší ako 1, kladný bankroll a kladný základný vklad.";return;}
    const money=x=>Number(x||0).toLocaleString("sk-SK",{minimumFractionDigits:2,maximumFractionDigits:2});
    const targets=[{id:"MODEL_25",label:"AI EDGE 25 · GÓL V NASLEDUJÚCICH 25 MIN"},{id:"MODEL_15",label:"AI EDGE 15 · GÓL V NASLEDUJÚCICH 15 MIN"}];
    const simulate=(sourceRows,progressive,scenarioOdds=odds)=>{
      let balance=bankroll,peak=bankroll,maxDrawdown=0,stake=baseStake,lossStreak=0,wins=0,losses=0,skippedOdds=0,duplicate=0,staked=0,maxStake=0,progressionSteps=0,stopped=false;
      const used=new Set();
      for(const row of sourceRows.slice().sort((a,b)=>Number(a.createdAt)-Number(b.createdAt))){
        const minimum=Number(row.minimumOdds);
        if(!Number.isFinite(minimum)||minimum<=1||scenarioOdds+1e-9<minimum){skippedOdds++;continue;}
        const key=String(row.matchId||row.id||"");
        if(!key||used.has(key)){duplicate++;continue;}
        used.add(key);
        if(balance<=0){stopped=true;break;}
        const wager=Math.min(balance,progressive?stake:baseStake);
        if(wager<=0){stopped=true;break;}
        staked+=wager;maxStake=Math.max(maxStake,wager);
        if(row.status==="HIT"){
          balance+=wager*(scenarioOdds-1);wins++;lossStreak=0;stake=baseStake;
        }else if(row.status==="MISS"){
          balance-=wager;losses++;lossStreak++;
          if(progressive&&lossStreak%3===0){
            const next=Math.min(baseStake*3,stake*1.5);
            if(next>stake+1e-9){stake=next;progressionSteps++;}
          }
        }else continue;
        peak=Math.max(peak,balance);maxDrawdown=Math.max(maxDrawdown,peak-balance);
      }
      const bets=wins+losses,net=balance-bankroll;
      return {bets,wins,losses,hitRate:bets?wins/bets:null,skippedOdds,duplicate,net,end:balance,drawdown:maxDrawdown,staked,roi:staked?net/staked*100:null,maxStake,progressionSteps,stopped};
    };
    const metric=(label,value)=>"<div style='padding:8px 9px;border:1px solid rgba(137,165,194,.15);border-radius:9px;background:rgba(9,19,31,.48)'><div style='font-size:15px;font-weight:900;color:#edf6ff;font-variant-numeric:tabular-nums'>"+value+"</div><div style='font-size:9px;color:#91a8bd;margin-top:3px'>"+label+"</div></div>";
    const sections=targets.map(target=>{
      const rows=(data.predictions||[]).filter(r=>r.target===target.id&&(r.status==="HIT"||r.status==="MISS"));
      const flat=simulate(rows,false),progression=simulate(rows,true);
      const fmtNet=x=>(x>=0?"+":"")+money(x)+" €";
      const fmtRoi=x=>x===null?"—":(x>=0?"+":"")+money(x)+" %";
      const tableRows=[
        ["Čistý výsledok",fmtNet(flat.net),fmtNet(progression.net)],
        ["ROI",fmtRoi(flat.roi),fmtRoi(progression.roi)],
        ["Konečný bankroll",money(flat.end)+" €",money(progression.end)+" €"],
        ["Počet tipov",fmt(flat.bets),fmt(progression.bets)],
        ["HIT / MISS",fmt(flat.wins)+" / "+fmt(flat.losses),fmt(progression.wins)+" / "+fmt(progression.losses)],
        ["Úspešnosť",flat.hitRate===null?"—":(flat.hitRate*100).toFixed(1)+" %",progression.hitRate===null?"—":(progression.hitRate*100).toFixed(1)+" %"],
        ["Max. prepad od maxima",money(flat.drawdown)+" €",money(progression.drawdown)+" €"],
        ["Vsadené spolu",money(flat.staked)+" €",money(progression.staked)+" €"],
        ["Najvyšší vklad",money(flat.maxStake)+" €",money(progression.maxStake)+" €"],
        ["Navýšenia", "—",fmt(progression.progressionSteps)]
      ];
      const body=tableRows.map(r=>"<tr><td>"+r[0]+"</td><td>"+r[1]+"</td><td>"+r[2]+"</td></tr>").join("");
      const sampleNote=flat.bets<100?"<div style='margin-top:8px;color:#f2ce82;font-size:10px'>MALÁ VZORKA · výsledok tohto trhu zatiaľ nemožno považovať za stabilný.</div>":"";
      return "<section class='ai-edge-sim-result' style='margin:10px 0'><strong>"+target.label+"</strong><div style='font-size:10px;color:#91a8bd;margin:5px 0 9px'>Rozhodnuté záznamy: "+fmt(rows.length)+" · unikátne započítané zápasy: "+fmt(flat.bets)+" · vynechané pre minimálny kurz: "+fmt(flat.skippedOdds)+"</div><div class='ai-edge-sim-table-wrap'><table class='ai-edge-sim-table'><thead><tr><th>Ukazovateľ</th><th>Rovný vklad</th><th>AI PROGRESSION</th></tr></thead><tbody>"+body+"</tbody></table></div>"+sampleNote+"</section>";
    }).join("");
    out.innerHTML="<div class='ai-edge-sim-meta'>Flashscore backtest · hypotetický kurz "+money(odds)+" · počiatočný bankroll "+money(bankroll)+" € · základný vklad "+money(baseStake)+" € · progresia +50 % po každej ďalšej sérii 3 prehier · strop "+money(baseStake*3)+" € · výhra resetuje vklad · dáta aktualizované "+esc(dateTime(data.updated_at))+"</div>"+sections+"<p class='ai-edge-note'>Metodika: iba uzavreté HIT/MISS predikcie; najviac jeden prvý kurzovo oprávnený tip na zápas a model; tip sa započíta len ak zadaný hypotetický kurz dosahuje uložený individuálny minimálny kurz. Kurz nie je skutočný historický kurz stávkovej kancelárie. Ide o spätnú simuláciu, nie dôkaz budúcej ziskovosti. Modely 15 a 25 minút sa vyhodnocujú oddelene.</p>";
  }

  async function loadLedger(){
    const url="https://raw.githubusercontent.com/elcicarito/live-edge-ai-pro./live-data-v2/data/ai-edge-prediction-live.json?t="+Date.now();
    const res=await fetch(url,{cache:"no-store",headers:{Accept:"application/json"}});
    if(res.status===404)return null;
    if(!res.ok)throw new Error("Predikčná história HTTP "+res.status);
    const data=await res.json();
    if(data.source!=="Flashscore"||data.mode!=="LIVE_PREDICTION_LEDGER_VIEW")throw new Error("Neplatný formát trvalej histórie");
    return data;
  }
  async function loadTopLedger(){
    const url="https://raw.githubusercontent.com/elcicarito/live-edge-ai-pro./live-data-v2/data/ai-edge-top-opportunity-live.json?t="+Date.now();
    const res=await fetch(url,{cache:"no-store",headers:{Accept:"application/json"}});
    if(res.status===404)return null;
    if(!res.ok)throw new Error("TOP história HTTP "+res.status);
    const data=await res.json();
    if(data.source!=="Flashscore"||data.mode!=="TOP_OPPORTUNITY_LEDGER_VIEW"||!Array.isArray(data.entries))throw new Error("Neplatný formát TOP histórie");
    return data;
  }
  async function loadMarketModel(url,expectedMode){
    const res=await fetch(url+"?t="+Date.now(),{cache:"no-store",headers:{Accept:"application/json"}});
    if(res.status===404)return null;
    if(!res.ok)throw new Error("Market model HTTP "+res.status);
    const value=await res.json();
    if(value.source!=="Flashscore"||value.mode!==expectedMode)throw new Error("Neplatný Flashscore market model");
    return value;
  }
  function applyTopFilter(){
    const panel=$("ai-edge-top-opportunities");if(!panel)return;
    panel.querySelectorAll("[data-top-module]").forEach(card=>{card.style.display=activeTopFilter==="ALL"||card.dataset.topModule===activeTopFilter?"":"none";});
    panel.querySelectorAll("[data-top-filter]").forEach(button=>{const active=button.dataset.topFilter===activeTopFilter;button.setAttribute("aria-pressed",String(active));button.style.opacity=active?"1":".66";button.style.transform=active?"translateY(-1px)":"";button.style.boxShadow=active?"0 0 0 2px rgba(226,240,255,.16)":"none";});
  }
  let topPanelLastInteractionAt=0;
  let pendingTopPanelRender=null;
  let topPanelFlushTimer=null;
  function topPanelIsBusy(){
    const panel=$("ai-edge-top-opportunities");
    return !!panel && (Date.now()-topPanelLastInteractionAt<18000 || panel.contains(document.activeElement) || !!panel.querySelector("details[open]"));
  }
  function scheduleTopPanelFlush(){
    if(topPanelFlushTimer)clearTimeout(topPanelFlushTimer);
    topPanelFlushTimer=setTimeout(()=>{
      topPanelFlushTimer=null;
      if(!pendingTopPanelRender || topPanelIsBusy())return;
      const args=pendingTopPanelRender;
      pendingTopPanelRender=null;
      renderTopOpportunities(...args);
    },18500);
  }
  function renderTopOpportunities(data,ledger,model,lateFtModel,cornersModel,cardsModel,usable,topLedger,ftOnly=false,force=false){
    const panel=$("ai-edge-top-opportunities");if(!panel)return;
    if(!force&&topPanelIsBusy()){
      pendingTopPanelRender=[data,ledger,model,lateFtModel,cornersModel,cardsModel,usable,topLedger,ftOnly];
      scheduleTopPanelFlush();
      return;
    }
    pendingTopPanelRender=null;
    const title="<div style='display:flex;align-items:center;justify-content:space-between;gap:10px'><div style='font-size:13px;font-weight:900;letter-spacing:.6px;color:#d7f2ff'>🎯 TOP LIVE PRÍLEŽITOSTI</div><button type='button' data-top-refresh style='flex:0 0 auto;border:1px solid rgba(56,189,248,.55);border-radius:9px;padding:8px 11px;background:rgba(56,189,248,.13);color:#8bdcff;font-size:10px;font-weight:900;letter-spacing:.35px;cursor:pointer'>↻ AKTUALIZOVAŤ TOP</button></div>";
    const note="";
    const emptyFilterBar="<div style='font-size:9px;font-weight:900;letter-spacing:.8px;color:#9fb4ca;margin:9px 0 5px'>RÝCHLE PREPNUTIE MODULU</div><div aria-label='Filtrovanie TOP príležitostí' style='display:flex;gap:8px;overflow-x:auto;padding:4px 2px 10px;margin:0 0 8px;scrollbar-width:thin;-webkit-overflow-scrolling:touch'>"+[["ALL","VŠETKY","#e5edf7"],["EDGE25","EDGE 25","#38bdf8"],["FT","FT 60+","#a78bfa"],["FT69","FT 69+","#c084fc"],["FT_EARLY","FT EARLY 45–55","#22d3ee"],["CORNERS","ROHY","#34d399"],["CARDS","KARTY","#fbbf24"]].map(([key,label,color])=>"<button type='button' data-top-filter='"+key+"' aria-pressed='"+(activeTopFilter===key)+"' style='flex:0 0 auto;min-height:42px;padding:8px 14px;border-radius:11px;border:1.5px solid "+color+";background:"+color+"20;color:"+color+";font-size:11px;font-weight:950;cursor:pointer;white-space:nowrap;box-shadow:0 2px 10px "+color+"18'>"+label+"</button>").join("")+"</div>";
    const renderMarketLines=(model,items,policy,group)=>items.map(([key,label])=>{
      const item=model?.models?.[key]||{},c=item.counts||{},s=item.status;
      const state=s==="SHADOW_VALIDATED"?"VALIDOVANÝ":s==="NOT_VALIDATED"?"NEPREŠIEL":"ZBIERA VZORKY";
      const color=s==="SHADOW_VALIDATED"?"#72e0b5":s==="NOT_VALIDATED"?"#ffadad":"#f4d28d";
      const detail="T "+fmt(c.train||0)+"/"+fmt(policy?.min_train_samples||500)+" · V "+fmt(c.validation||0)+"/"+fmt(policy?.min_validation_samples||300)+" · zápasy "+fmt(c.train_matches||0)+"/"+fmt(policy?.min_train_matches||100)+" + "+fmt(c.validation_matches||0)+"/"+fmt(policy?.min_validation_matches||50);
      return "<div style='display:flex;justify-content:space-between;gap:8px;align-items:center;padding:6px 8px;border:1px solid rgba(137,165,194,.14);border-radius:7px;background:rgba(9,19,31,.38)'><b style='font-size:10px;color:#dceafa'>"+group+" · "+label+"</b><span style='font-size:9px;color:"+color+"'>"+state+"</span><small style='font-size:9px;color:#8fa6bc'>"+detail+"</small></div>";
    }).join("");
    const marketReadiness="<details style='margin:8px 0 10px;border:1px solid rgba(137,165,194,.18);border-radius:9px;padding:8px 9px;background:rgba(9,19,31,.32)'><summary style='cursor:pointer;font-size:10px;font-weight:900;color:#d7e9f8'>ROHY A KARTY · VALIDÁCIA VŠETKÝCH 10 HRANÍC</summary><div style='display:grid;gap:5px;margin-top:8px'>"+
      renderMarketLines(cornersModel,[["UNDER_8_5","UNDER 8.5"],["UNDER_9_5","UNDER 9.5"],["UNDER_10_5","UNDER 10.5"],["UNDER_11_5","UNDER 11.5"]],cornersModel?.validation_policy,"ROHY")+
      renderMarketLines(cardsModel,[["UNDER_3_5","UNDER 3.5"],["UNDER_4_5","UNDER 4.5"],["UNDER_5_5","UNDER 5.5"],["OVER_2_5","OVER 2.5"],["OVER_3_5","OVER 3.5"],["OVER_4_5","OVER 4.5"]],cardsModel?.validation_policy,"KARTY")+
      "</div><div style='font-size:9px;color:#829bb2;margin-top:7px'>Flashscore · 5-minútové oneskorenie · rohy 55′–75′ · karty 55′–80′. Každá hranica sa validuje samostatne. U8.5 a U9.5 sa môžu zobraziť iba experimentálne; ostatné nevalidované hranice nevytvárajú TOP záznam.</div></details>";
    const liveAt=Date.parse(data.collected_at||""),ledgerAt=Date.parse(ledger?.updated_at||"");
    if(!ledger||!Number.isFinite(liveAt)||Date.now()-liveAt>8*60000||!Number.isFinite(ledgerAt)||Date.now()-ledgerAt>6*60000){
      panel.innerHTML=title+note+emptyFilterBar+marketReadiness+"<div style='padding:10px;border:1px solid #40536a;border-radius:9px;color:#f4d28d;font-size:11px'>Výber je pozastavený: čakám na čerstvé LIVE dáta a aktuálnu predikčnú históriu. Po obnovení dát sa zobrazia počty a filtrované príležitosti.</div>";applyTopFilter();return;
    }
    const live=new Map(usable.filter(x=>x.fx.ready).map(x=>[String(x.record.match?.id),x]));
    // Captured open market tips remain visible without fresh stats; new candidates still require fx.ready.
    const liveAny=new Map(usable.map(x=>[String(x.record.match?.id),x]));
    const latest=new Map();
    for(const row of ledger.predictions||[]){
      if(!["MODEL_25","MODEL_FT","MODEL_FT_69","FT_EARLY_45_55"].includes(row.target)||row.status!=="OPEN"||!["SHADOW_VALIDATED","EXPERIMENTAL"].includes(row.modelStatus)||!Number.isFinite(Number(row.modelProbability))||Number(row.modelProbability)<=0||Number(row.modelProbability)>=1||!Number.isFinite(Number(row.modelMinimumOdds))||Number(row.modelMinimumOdds)<=1||!Number.isFinite(Number(row.modelCalibrationError))||Number(row.modelCalibrationError)>(row.modelStatus==="EXPERIMENTAL"?0.5:0.08)||!Number.isFinite(Number(row.modelCalibrationMatchesWeight))||Number(row.modelCalibrationMatchesWeight)<8)continue;
      const id=String(row.matchId||"")+"|"+row.target,previous=latest.get(id);
      if(!previous||Number(row.createdAt)>Number(previous.createdAt))latest.set(id,row);
    }
    // Najviac jeden súčasne otvorený TOP záznam na zápas a model.
    // Po vyhodnotení predchádzajúceho tipu môže vzniknúť nová príležitosť; otvorený tip sa nikdy neduplikuje.
    const capturedEntries=topLedger?.entries||[];
    // Rozpoznanie modulu podľa targetu aj doplnkových polí: staršie TOP záznamy nemusia mať marketType.
    const topModuleForRecord=row=>{
      const target=String(row?.target||"").toUpperCase(),marketType=String(row?.marketType||"").toUpperCase(),label=String(row?.marketLabel||"").toUpperCase();
      if(target.startsWith("CORNERS")||marketType.includes("CORNER")||label.includes("ROH"))return "CORNERS";
      if(target.startsWith("CARDS")||marketType.includes("CARD")||label.includes("KART"))return "CARDS";
      if(target==="MODEL_25")return "EDGE25";
      if(target==="MODEL_FT")return "FT";
      if(target==="MODEL_FT_69")return "FT69";
      if(target==="FT_EARLY_45_55")return "FT_EARLY";
      return "";
    };
    const isTopMarketTarget=row=>["CORNERS","CARDS"].includes(topModuleForRecord(row));
    const alreadyCaptured=new Set(capturedEntries
      .filter(x=>x.status==="OPEN"&&!!topModuleForRecord(x))
      .map(x=>String(x.matchId||"")+"|"+x.target));
    const candidates=[],candidateKeys=new Set(),suppressed=[];
    const addCandidate=(row,current)=>{
      const m=current.record.match||{},minute=Number.parseInt(m.live_minute,10);
      if(!Number.isFinite(minute)||minute<1||minute>110)return;
      const deadline=Number(row.deadlineMinute),after=Number(row.actionableAfterMinute),createdRaw=row.createdAt,createdAt=typeof createdRaw==="number"?createdRaw:(Number.isFinite(Number(createdRaw))?Number(createdRaw):Date.parse(createdRaw)),rowAge=Date.now()-createdAt;
      if(!Number.isFinite(after)||!Number.isFinite(deadline)||deadline<=after||minute>deadline)return;
      if(!Number.isFinite(rowAge)||rowAge<0||(!row.fromTopLedger&&rowAge>8*60000))return;
      const p=Number(row.modelProbability),error=Number(row.modelCalibrationError),calibrationWeight=Number(row.modelCalibrationMatchesWeight),conservative=Number.isFinite(Number(row.conservativeProbability))?Number(row.conservativeProbability):Math.max(0.01,p-error);
      const experimental=row.modelStatus==="EXPERIMENTAL";
      if(!Number.isFinite(p)||p<=0||p>=1||!Number.isFinite(error)||error>(experimental?0.5:0.08)||!Number.isFinite(calibrationWeight)||calibrationWeight<8||!Number.isFinite(Number(row.modelMinimumOdds))||Number(row.modelMinimumOdds)<=1)return;
      const moduleForRow=topModuleForRecord(row),is25=moduleForRow==="EDGE25",isMarket=moduleForRow==="CORNERS"||moduleForRow==="CARDS";
      const market=isMarket?(row.marketLabel||row.target):is25?"GÓL V NASLEDUJÚCICH 25 MIN":moduleForRow==="FT_EARLY"?"FT EARLY · GÓL DO KONCA (45–55)":"OVER "+((Number(m.home_score)||0)+(Number(m.away_score)||0)+0.5).toFixed(1);
      const oddsKey=String(row.id||row.matchId+"|"+row.target)+"|"+(isMarket?row.target:is25?"GOAL_25_MIN":market.replace(/\s+/g,"_"));
      const entered=foundOdds.get(oddsKey)||"",enteredNum=Number(entered.replace(",",".")),ev=entered.trim()&&Number.isFinite(enteredNum)&&enteredNum>1?(enteredNum*conservative-1)*100:null;
      const min=Number(row.modelMinimumOdds);
      const groupId=String(row.matchId||"")+"|"+row.target;
      if(candidateKeys.has(groupId))return;
      candidateKeys.add(groupId);
      const fx=current.fx||{};
      const statsFreshness=Number.isFinite(Number(fx.age))?Number(fx.age):Infinity;
      const coreStats=Object.values(fx.values||{}).filter(value=>value&&Number.isFinite(Number(value.home))&&Number.isFinite(Number(value.away))).length;
      const occurrenceTime=row.fromTopLedger?Number(row.capturedAt||createdAt):Date.now();
      const priorUses=row.fromTopLedger?Number(row.priorUses||0):Number(topLedger?.priorUseCounts?.[groupId]||0);
      candidates.push({row,current,minute,conservative,after,deadline,target:row.target,market,oddsKey,entered,ev,min,statsFreshness,coreStats,activityReady:fx.delta?.ready===true,priorUses});
    };
    // Zobraziť už zachytené otvorené TOP tipy; register nesmie skryť aktívnu príležitosť.
    for(const entry of topLedger?.entries||[]){
      if(entry.status!=="OPEN"||!topModuleForRecord(entry))continue;
      const current=liveAny.get(String(entry.matchId||""));if(!current)continue;
      const score=String(entry.capturedScore||"0:0").split(":").map(Number);
      const row={...entry,fromTopLedger:true,id:entry.predictionId,createdAt:entry.capturedAt,startMinute:entry.capturedMinute,startHome:score[0],startAway:score[1],modelCalibrationError:entry.modelCalibrationError??entry.calibrationError,modelCalibrationMatchesWeight:entry.modelCalibrationMatchesWeight??entry.calibrationMatchesWeight,modelMinimumOdds:entry.modelMinimumOdds??entry.minimumOdds,modelProbability:entry.modelProbability,conservativeProbability:entry.conservativeProbability,modelStatus:entry.modelStatus||"SHADOW_VALIDATED",experimentalModel:entry.experimentalModel===true};
      addCandidate(row,current);
    }
    // Nové kandidáty iba ak zápas + model ešte nie sú v TOP registri.
    for(const row of latest.values()){
      const groupId=String(row.matchId||"")+"|"+row.target;
      const current=live.get(String(row.matchId||""));if(!current)continue;
      if(alreadyCaptured.has(groupId))continue;
      addCandidate(row,current);
    }
    // Prvé zobrazenie po načítaní feedu obsahuje iba FT; ostatné trhy sa doplnia následne.
    if(ftOnly){for(let i=candidates.length-1;i>=0;i--)if(!["MODEL_FT","MODEL_FT_69","FT_EARLY_45_55"].includes(candidates[i].target))candidates.splice(i,1);}
    // Optional manually entered odds must not distort model ranking.
    // Rank by conservative probability, calibration quality, then current Flashscore data quality.
    candidates.sort((a,b)=>
      Number(a.row.modelStatus==="EXPERIMENTAL")-Number(b.row.modelStatus==="EXPERIMENTAL")||
      b.conservative-a.conservative||
      Number(a.row.modelCalibrationError)-Number(b.row.modelCalibrationError)||
      Number(b.row.modelCalibrationMatchesWeight)-Number(a.row.modelCalibrationMatchesWeight)||
      a.statsFreshness-b.statsFreshness||
      Number(b.activityReady)-Number(a.activityReady)||
      b.coreStats-a.coreStats
    );
    const top=candidates;
    const cards=top.map((item,index)=>{
      const r=item.row,m=item.current.record.match||{},entered=item.entered,v=Number(entered.replace(",",".")),p=Number(r.modelProbability),fair=1/p,min=item.min,error=Number(r.modelCalibrationError),conservative=item.conservative;
      const ev=entered.trim()&&Number.isFinite(v)&&v>1?(v*conservative-1)*100:null;
      const meets=Number.isFinite(v)&&v>1&&v+1e-9>=min;
      const comparison=!entered.trim()?"<span class='ai-edge-odds-result neutral'>ČAKÁ NA TVOJ KURZ</span>":!Number.isFinite(v)||v<=1?"<span class='ai-edge-odds-result neutral'>NEPLATNÝ KURZ</span>":meets?"<span class='ai-edge-odds-result good'>KURZ DOSAHUJE MINIMUM · EV+ ODHAD</span>":ev>0?"<span class='ai-edge-odds-result neutral'>EV KLADNÉ, ALE KURZ POD BEZPEČNÝM MINIMOM</span>":"<span class='ai-edge-odds-result bad'>KURZ POD MINIMOM · EV NIE JE KLADNÉ</span>";
      const timing=item.minute<item.after?"ČAKÁ NA OKNO od "+item.after+"′":"OKNO AKTÍVNE";
      const color=meets?"#39d98a":ev!==null&&ev>0?"#f4d27a":"#f08b8b";
      const recordModule=topModuleForRecord(r);
      const horizon=(recordModule==="CORNERS"||recordModule==="CARDS")?(r.marketLabel||r.target):item.target==="MODEL_25"?"AI EDGE 25 · GÓL V NASLEDUJÚCICH 25 MIN":recordModule==="FT69"?"FT 69+ · GÓL DO KONCA RIADNEHO ČASU":recordModule==="FT_EARLY"?"FT EARLY · GÓL DO KONCA RIADNEHO ČASU (ZACHYTENIE 45′–55′)":"MODEL_FT · GÓL DO KONCA RIADNEHO ČASU";
      const fx=item.current.fx||{},statsQuality="ŠTATISTIKY "+(Number.isFinite(item.statsFreshness)?item.statsFreshness.toFixed(1)+" min":"—")+" · "+item.coreStats+"/10 ukazovateľov"+(item.activityReady?" · NOVÁ AKTIVITA Z MERANÍ":" · BEZ POROVNANIA MERANÍ");
      const marketHint=recordModule==="CORNERS"?"Model predikuje konečný súčet rohov v riadnom čase.":recordModule==="CARDS"?"Model predikuje konečný počet žltých kariet v riadnom čase.":recordModule==="FT69"?"Samostatne sledovaná skupina signálov od 69. minúty; pravdepodobnosť používa validovaný model trénovaný od 60. minúty.":recordModule==="FT_EARLY"?"Samostatný experimentálny model zachytený medzi 45. a 55. minútou; sleduje gól do konca riadneho času. Nie je to automatický tip.":item.target==="MODEL_25"?"Nie je to automaticky OVER do konca zápasu.":"Trh OVER podľa aktuálneho skóre.";
       const validationLabel=r.modelStatus==="EXPERIMENTAL"?"EXPERIMENTÁLNE · NEVALIDOVANÉ · NIE TIP":recordModule==="FT69"?"FT 69+ · PODSKUPINA MODELU 60+ · NIE SAMOSTATNE TRÉNOVANÝ MODEL":recordModule==="FT_EARLY"?"FT EARLY · SAMOSTATNÝ SHADOW MODEL · NIE AUTOMATICKÝ TIP":recordModule==="FT"&&item.min>=1.60&&item.min<1.75?"TESTOVACIE PÁSMO 1.60–1.74 · NIE AUTOMATICKÝ TIP":"SHADOW VALIDATED · NIE GARANCIA";
       const calibrationLabel="KALIBRÁCIA "+(error*100).toFixed(1)+" % · VZORKA "+fmt(r.modelCalibrationMatchesWeight)+" zápasov";
      const activityLabel=item.activityReady?"POROVNANIE MERANÍ DOSTUPNÉ":item.row.fromTopLedger&&(recordModule==="CORNERS"||recordModule==="CARDS")?"SLEDOVANÝ OTVORENÝ TIP · BEZ ČERSTVÝCH MERANÍ":"ČAKÁ NA ĎALŠIE MERANIE";
      const moduleKey=recordModule||"CARDS";
      const moduleClass=recordModule==="EDGE25"?"module-edge25":recordModule==="FT"?"module-ft":recordModule==="FT69"?"module-ft-69":recordModule==="FT_EARLY"?"module-ft-early":recordModule==="CORNERS"?"module-corners":"module-cards";
      const moduleColor=recordModule==="EDGE25"?"#38bdf8":recordModule==="FT"?"#a78bfa":recordModule==="FT69"?"#c084fc":recordModule==="FT_EARLY"?"#22d3ee":recordModule==="CORNERS"?"#34d399":"#fbbf24";
      const repeatRibbon=item.priorUses>0?"<span style='display:inline-flex;align-items:center;gap:4px;margin-left:6px;padding:3px 7px;border-radius:5px;background:linear-gradient(110deg,#facc15,#f59e0b);color:#241b05;font-size:9px;font-weight:1000;letter-spacing:.35px;white-space:nowrap;box-shadow:0 2px 8px rgba(250,204,21,.22)'>↻ OPAKOVANÝ · "+(item.priorUses+1)+". POUŽITIE</span>":"";
      return "<article data-top-module='"+moduleKey+"' class='ai-edge-match "+moduleClass+"' style='--module-color:"+moduleColor+";"+(item.priorUses>0?"border-color:rgba(250,204,21,.72);box-shadow:inset 3px 0 #facc15,0 8px 24px rgba(0,0,0,.16);":"")+"'><div class='ai-edge-match-head'><span>"+esc(m.home)+" – "+esc(m.away)+repeatRibbon+"</span><span>"+esc(m.live_minute)+"′ · "+esc(m.home_score)+":"+esc(m.away_score)+"</span></div><div class='ai-edge-match-sub'><b>"+esc(horizon)+"</b> · "+esc(m.competition||m.league||"")+"</div><div class='ai-edge-model-numbers'><b>"+(p*100).toFixed(1)+" %</b><span>MODEL</span><b>"+(conservative*100).toFixed(1)+" %</b><span>KONZERVATÍVNE</span><b style='color:#4ade80;text-shadow:0 0 10px rgba(74,222,128,.22)'>"+min.toFixed(2)+"</b><span style='color:#86efac;font-weight:900'>MIN. KURZ</span><b>"+fair.toFixed(2)+"</b><span>FÉROVÝ KURZ</span></div><details class='ai-edge-opportunity-details'><summary>DETAIL PRÍLEŽITOSTI</summary><div class='ai-edge-quality-line'>"+esc(validationLabel)+" · "+esc(calibrationLabel)+" · "+esc(activityLabel)+"</div><div class='ai-edge-model-time'>"+esc(statsQuality)+"</div><div class='ai-edge-model-time'>Zachytené: "+fmt(r.startMinute)+"′ pri skóre "+fmt(r.startHome)+":"+fmt(r.startAway)+" · "+esc(dateTime(r.createdAt))+" · okno "+fmt(item.after)+"′–"+fmt(item.deadline)+"′</div><div class='ai-edge-odds-check'><label>SKUTOČNÝ KURZ (NEPOVINNÝ)<input type='number' min='1.01' step='0.01' inputmode='decimal' placeholder='napr. 2.10' value='"+esc(entered)+"' data-ai-edge-odds='"+esc(item.oddsKey)+"' data-min-odds='"+min+"' data-conservative-probability='"+conservative+"'></label>"+comparison+"<span class='ai-edge-model-time' data-ev-output='' style='color:"+color+";font-weight:900'>"+(ev===null?"Odhadované EV: —":"Odhadované EV: "+(ev>=0?"+":"")+ev.toFixed(1)+" %")+"</span></div><div class='ai-edge-model-foot'>"+marketHint+" EV = (kurz × konzervatívna pravdepodobnosť) − 1. "+(r.modelStatus==="EXPERIMENTAL"?"Experimentálna P z oddeleného holdoutu; chyba kalibrácie môže byť vysoká. Férový aj minimálny kurz sú iba orientačné a nejde o validovaný tip.":"Modelová P po odpočítaní chyby kalibrácie; minimálny kurz obsahuje 5 % bezpečnostnú rezervu. Odhad nie je dôkaz ziskovosti.")+"</div></details></article>";
    }).join("");
    const summaryRows=["MODEL_25","MODEL_FT","MODEL_FT_69","FT_EARLY_45_55"].map(target=>{
      const isCorners=target==="CORNERS_UNDER",isCards=target==="CARDS_OU";
      const x=topLedger?.summary?.[target]||{},label=target==="MODEL_25"?"AI EDGE 25":target==="MODEL_FT"?"MODEL_FT 60+":target==="MODEL_FT_69"?"FT 69+ (podskupina 60+)":target==="FT_EARLY_45_55"?"FT EARLY 45–55":isCorners?"AI CORNERS UNDER":"AI CARDS OVER / UNDER";
      const decided=Number(x.decided||0),wins=Number(x.HIT||0),losses=Number(x.MISS||0),total=Number(x.total||0),open=Number(x.OPEN||0),unresolved=Number(x.UNRESOLVED||0);
      const readinessModel=(isCorners?cornersModel:isCards?cardsModel:target==="MODEL_25"?(model?.models?.["25"]||{}):target==="FT_EARLY_45_55"?{}:(lateFtModel?.model||{}))||{};
      const readinessCounts=readinessModel.counts||{},readinessPolicy=target==="MODEL_25"?(model?.validation_policy||{}):target==="MODEL_FT"?(lateFtModel?.validation_policy||{}):(readinessModel.validation_policy||{});
      const readyLines=Number(readinessModel.validated_lines||0),lineTotal=isCorners?4:6;
      const readinessStatus=target==="FT_EARLY_45_55"?"SEPARATE_SHADOW_TRACKING":isCorners||isCards?(readyLines===lineTotal?"SHADOW_VALIDATED":readyLines>0?"PARTIAL":readinessModel.status||"WARMUP"):readinessModel.status||"WARMUP";
      const readinessText=target==="FT_EARLY_45_55"?"ODDELENÉ SLEDOVANIE":isCorners||isCards?readyLines+"/"+lineTotal+" HRANÍC VALIDOVANÝCH":readinessStatus==="SHADOW_VALIDATED"?"SHADOW VALIDATED":readinessStatus==="NOT_VALIDATED"?"NOT VALIDATED":"WARMUP";
      const readinessDetail=target==="FT_EARLY_45_55"?"45′–55′ · päťminútový odstup · samostatná história a výsledky":isCorners||isCards?"Tréning: "+fmt(readinessModel.total_labeled_samples||0)+" vzoriek · "+fmt(readinessModel.total_labeled_matches||0)+" zápasov · samostatná validácia každej hranice":"Tréning: "+fmt(readinessCounts.train||0)+"/"+fmt(readinessPolicy.min_train_samples||500)+" vzoriek · "+fmt(readinessCounts.train_matches||0)+"/"+fmt(readinessPolicy.min_train_matches||100)+" zápasov | validácia: "+fmt(readinessCounts.validation||0)+"/"+fmt(readinessPolicy.min_validation_samples||300)+" vzoriek · "+fmt(readinessCounts.validation_matches||0)+"/"+fmt(readinessPolicy.min_validation_matches||50)+" zápasov";
      const hitRate=decided?wins/decided*100:null,roi=x.roi===null||x.roi===undefined?null:Number(x.roi),net=x.netProfit===null||x.netProfit===undefined?null:Number(x.netProfit),draw=x.maxDrawdown===null||x.maxDrawdown===undefined?null:Number(x.maxDrawdown);
      const positive=net!==null&&net>0,negative=net!==null&&net<0,accent=positive?"#48d69a":negative?"#ff7185":"#8eb5d8",roiColor=roi===null?"#9fb2c6":roi>0?"#48d69a":roi<0?"#ff7185":"#d8e5f2";
      const pct=hitRate===null?0:Math.max(0,Math.min(100,hitRate));
      const metric=(value,label,extra="")=>"<div style='min-width:0;padding:9px 10px;border:1px solid rgba(137,165,194,.15);background:rgba(9,19,31,.56);border-radius:10px'><div style='font-size:17px;line-height:1.15;font-weight:850;letter-spacing:-.3px;color:"+ (extra||"#e8f1fa")+";font-variant-numeric:tabular-nums'>"+value+"</div><div style='font-size:9px;line-height:1.35;color:#8fa6bc;margin-top:4px;text-transform:uppercase;letter-spacing:.65px'>"+label+"</div></div>";
      return "<article style='position:relative;overflow:hidden;border:1px solid rgba(125,164,199,.24);border-radius:14px;padding:13px;background:linear-gradient(145deg,rgba(27,48,69,.92),rgba(12,24,38,.96));box-shadow:0 8px 24px rgba(0,0,0,.16)'><div style='position:absolute;top:0;left:0;right:0;height:2px;background:linear-gradient(90deg,"+(target==="MODEL_25"?"#38bdf8":target==="FT_EARLY_45_55"?"#22d3ee":target==="CORNERS_UNDER"?"#34d399":target==="CARDS_OU"?"#fbbf24":"#a78bfa")+",transparent)'></div><div style='display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px'><div><div style='font-size:9px;color:#91a9bf;letter-spacing:1.2px;font-weight:800'>MODEL PERFORMANCE</div><div style='font-size:15px;font-weight:900;color:#edf6ff;margin-top:3px'>"+label+"</div></div><div style='font-size:10px;color:#9bb4ca;border:1px solid rgba(143,174,202,.2);border-radius:20px;padding:5px 8px;background:rgba(8,17,28,.42)'>1 UNIT / TIP</div></div><div style='display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:-3px 0 10px'><span style='font-size:9px;font-weight:900;letter-spacing:.5px;color:"+(readinessStatus==="SHADOW_VALIDATED"?"#72e0b5":readinessStatus==="NOT_VALIDATED"?"#ffadad":"#f4d28d")+";border:1px solid rgba(143,174,202,.2);border-radius:20px;padding:4px 7px;background:rgba(8,17,28,.42)'>"+readinessText+"</span><span style='font-size:9px;color:#9bb4ca'>"+readinessDetail+"</span></div><div style='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px'>"+metric(fmt(total),"zachytené v TOP")+metric(wins+" / "+losses,"HIT / MISS")+metric(roi===null?"—":(roi>0?"+":"")+fmt(roi)+" %","ROI",roiColor)+metric(net===null?"—":(net>0?"+":"")+fmt(net),"čistý výsledok · jednotky",accent)+metric(draw===null?"—":fmt(draw),"max. prepad · jednotky")+metric(hitRate===null?"—":fmt(hitRate)+" %","úspešnosť",hitRate===null?"#9fb2c6":hitRate>=50?"#48d69a":"#ffbd69")+"</div><div style='margin-top:11px'><div style='display:flex;justify-content:space-between;gap:8px;font-size:10px;color:#9bb1c6;margin-bottom:5px'><span>Úspešnosť rozhodnutých tipov</span><b style='color:#dceafa'>"+(hitRate===null?"bez vyhodnotenia":fmt(hitRate)+" %")+"</b></div><div style='height:5px;border-radius:8px;background:#26394c;overflow:hidden'><div style='height:100%;width:"+pct+"%;border-radius:8px;background:linear-gradient(90deg,#28b987,#77e2b6)'></div></div></div><div style='display:flex;flex-wrap:wrap;gap:6px;margin-top:10px'><span style='font-size:10px;color:#b9cadd;background:rgba(8,18,29,.55);border:1px solid rgba(143,174,202,.14);border-radius:7px;padding:5px 7px'>OPEN <b style='color:#f2d28a'>"+fmt(open)+"</b></span><span style='font-size:10px;color:#b9cadd;background:rgba(8,18,29,.55);border:1px solid rgba(143,174,202,.14);border-radius:7px;padding:5px 7px'>NEVYRIEŠENÉ <b style='color:#c5d5e4'>"+fmt(unresolved)+"</b></span><span style='font-size:10px;color:#b9cadd;background:rgba(8,18,29,.55);border:1px solid rgba(143,174,202,.14);border-radius:7px;padding:5px 7px'>VYHODNOTENÉ <b style='color:#dceafa'>"+fmt(decided)+"</b></span></div></article>";
    }).join("");
    const validatedCardLines=(cardsModel?.lines||[]).filter(line=>cardsModel?.models?.[line.key]?.status==="SHADOW_VALIDATED");
    const cardsLineRows=validatedCardLines.length&&topLedger?.summary?.CARDS_BY_LINE
      ?"<div style='margin-top:12px;padding-top:10px;border-top:1px solid rgba(137,165,194,.16)'><div style='font-size:10px;font-weight:900;letter-spacing:.7px;color:#dceafa;margin-bottom:8px'>AI CARDS · SAMOSTATNÝ VÝKON KAŽDEJ VALIDOVANEJ HRANICE</div><div style='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,245px),1fr));gap:9px'>"+validatedCardLines.map(line=>{const x=topLedger.summary.CARDS_BY_LINE[line.key]||{},decided=Number(x.decided||0),wins=Number(x.HIT||0),losses=Number(x.MISS||0),total=Number(x.total||0),open=Number(x.OPEN||0),unresolved=Number(x.UNRESOLVED||0),rate=decided?wins/decided*100:null,roi=x.roi===null||x.roi===undefined?null:Number(x.roi),net=x.netProfit===null||x.netProfit===undefined?null:Number(x.netProfit),draw=x.maxDrawdown===null||x.maxDrawdown===undefined?null:Number(x.maxDrawdown),roiColor=roi===null?"#9fb2c6":roi>0?"#48d69a":roi<0?"#ff7185":"#dceafa",netColor=net===null?"#9fb2c6":net>0?"#48d69a":net<0?"#ff7185":"#dceafa",pct=rate===null?0:Math.max(0,Math.min(100,rate)),metric=(value,label,color="#e8f1fa")=>"<div style='min-width:0;padding:8px 9px;border:1px solid rgba(137,165,194,.15);background:rgba(9,19,31,.56);border-radius:9px'><div style='font-size:16px;line-height:1.15;font-weight:850;color:"+color+";font-variant-numeric:tabular-nums'>"+value+"</div><div style='font-size:9px;color:#8fa6bc;margin-top:4px;text-transform:uppercase;letter-spacing:.55px'>"+label+"</div></div>";return "<article style='border:1px solid rgba(125,164,199,.24);border-radius:12px;padding:11px;background:linear-gradient(145deg,rgba(27,48,69,.92),rgba(12,24,38,.96))'><div style='display:flex;align-items:center;justify-content:space-between;gap:7px;margin-bottom:9px'><b style='font-size:13px;color:#f4d28a'>"+esc(line.side)+" "+fmt(line.line)+"</b><span style='font-size:9px;color:#70d8ae;border:1px solid rgba(72,214,154,.25);border-radius:20px;padding:4px 7px'>VALIDOVANÁ · 1 U</span></div><div style='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px'>"+metric(fmt(total),"TOP")+metric(wins+" / "+losses,"HIT / MISS")+metric(roi===null?"—":(roi>0?"+":"")+fmt(roi)+" %","ROI",roiColor)+metric(net===null?"—":(net>0?"+":"")+fmt(net),"ČISTÉ JEDNOTKY",netColor)+metric(draw===null?"—":fmt(draw),"MAX. PREPAD")+metric(rate===null?"—":fmt(rate)+" %","ÚSPEŠNOSŤ",rate===null?"#9fb2c6":rate>=50?"#48d69a":"#ffbd69")+"</div><div style='display:flex;justify-content:space-between;gap:6px;margin-top:8px;font-size:9px;color:#9fb2c6'><span>OPEN: <b style='color:#f2d28a'>"+fmt(open)+"</b></span><span>NEVYRIEŠENÉ: <b style='color:#dceafa'>"+fmt(unresolved)+"</b></span><span>VYHODNOTENÉ: <b style='color:#dceafa'>"+fmt(decided)+"</b></span></div><div style='height:4px;margin-top:7px;border-radius:8px;background:#26394c;overflow:hidden'><div style='height:100%;width:"+pct+"%;background:linear-gradient(90deg,#28b987,#77e2b6)'></div></div></article>";}).join("")+"</div></div>"
      :validatedCardLines.length?"<div style='margin-top:10px;color:#f4d28d;font-size:10px'>Samostatné výsledky hraníc sa zobrazia po ďalšom prepočte TOP registra.</div>":"";
    const cornerLines=cornersModel?.lines||[];
    const cornersLineRows=cornerLines.length&&topLedger?.summary?.CORNERS_BY_LINE
      ?"<div style='margin-top:12px;padding-top:10px;border-top:1px solid rgba(137,165,194,.16)'><div style='font-size:10px;font-weight:900;letter-spacing:.7px;color:#dceafa;margin-bottom:8px'>AI CORNERS UNDER · SAMOSTATNÝ VÝKON KAŽDEJ HRANICE</div><div style='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,245px),1fr));gap:9px'>"+cornerLines.map(line=>{const modelLine=cornersModel.models?.[line.key]||{},x=topLedger.summary.CORNERS_BY_LINE[line.key]||{},decided=Number(x.decided||0),wins=Number(x.HIT||0),losses=Number(x.MISS||0),total=Number(x.total||0),open=Number(x.OPEN||0),unresolved=Number(x.UNRESOLVED||0),rate=decided?wins/decided*100:null,roi=x.roi===null||x.roi===undefined?null:Number(x.roi),net=x.netProfit===null||x.netProfit===undefined?null:Number(x.netProfit),draw=x.maxDrawdown===null||x.maxDrawdown===undefined?null:Number(x.maxDrawdown),counts=modelLine.counts||{},roiColor=roi===null?"#9fb2c6":roi>0?"#48d69a":roi<0?"#ff7185":"#dceafa",netColor=net===null?"#9fb2c6":net>0?"#48d69a":net<0?"#ff7185":"#dceafa",pct=rate===null?0:Math.max(0,Math.min(100,rate)),status=modelLine.status==="SHADOW_VALIDATED"?"VALIDOVANÁ":modelLine.status==="NOT_VALIDATED"?"NEVALIDOVANÁ · EXPERIMENTÁLNA":"ZBIERA DÁTA",statusColor=modelLine.status==="SHADOW_VALIDATED"?"#70d8ae":"#f4d28a",metric=(value,label,color="#e8f1fa")=>"<div style='min-width:0;padding:8px 9px;border:1px solid rgba(137,165,194,.15);background:rgba(9,19,31,.56);border-radius:9px'><div style='font-size:16px;line-height:1.15;font-weight:850;color:"+color+";font-variant-numeric:tabular-nums'>"+value+"</div><div style='font-size:9px;color:#8fa6bc;margin-top:4px;text-transform:uppercase;letter-spacing:.55px'>"+label+"</div></div>";return "<article style='border:1px solid rgba(125,164,199,.24);border-radius:12px;padding:11px;background:linear-gradient(145deg,rgba(27,48,69,.92),rgba(12,24,38,.96))'><div style='display:flex;align-items:center;justify-content:space-between;gap:7px;margin-bottom:9px'><b style='font-size:13px;color:#f4d28a'>UNDER "+fmt(line.line)+"</b><span style='font-size:9px;color:"+statusColor+";border:1px solid rgba(143,174,202,.2);border-radius:20px;padding:4px 7px'>"+status+" · 1 U</span></div><div style='font-size:9px;color:#91a9bf;margin:-3px 0 8px'>Tréning "+fmt(counts.train||0)+" · validácia "+fmt(counts.validation||0)+" · zápasy "+fmt(counts.validation_matches||0)+"</div><div style='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px'>"+metric(fmt(total),"TOP")+metric(wins+" / "+losses,"HIT / MISS")+metric(roi===null?"—":(roi>0?"+":"")+fmt(roi)+" %","ROI",roiColor)+metric(net===null?"—":(net>0?"+":"")+fmt(net),"ČISTÉ JEDNOTKY",netColor)+metric(draw===null?"—":fmt(draw),"MAX. PREPAD")+metric(rate===null?"—":fmt(rate)+" %","ÚSPEŠNOSŤ",rate===null?"#9fb2c6":rate>=50?"#48d69a":"#ffbd69")+"</div><div style='display:flex;justify-content:space-between;gap:6px;margin-top:8px;font-size:9px;color:#9fb2c6'><span>OPEN: <b style='color:#f2d28a'>"+fmt(open)+"</b></span><span>NEVYRIEŠENÉ: <b style='color:#dceafa'>"+fmt(unresolved)+"</b></span><span>VYHODNOTENÉ: <b style='color:#dceafa'>"+fmt(decided)+"</b></span></div><div style='height:4px;margin-top:7px;border-radius:8px;background:#26394c;overflow:hidden'><div style='height:100%;width:"+pct+"%;background:linear-gradient(90deg,#28b987,#77e2b6)'></div></div></article>";}).join("")+"</div></div>"
      :cornerLines.length?"<div style='margin-top:10px;color:#f4d28d;font-size:10px'>Samostatné výsledky hraníc rohov sa zobrazia po ďalšom prepočte TOP registra.</div>":"";

    const onePer=topLedger?.summary?.ONE_PER_MATCH_PORTFOLIO||{},oneDecided=Number(onePer.decided||0),oneRate=oneDecided?Number(onePer.HIT||0)/oneDecided*100:null,oneRoi=onePer.roi===null||onePer.roi===undefined?null:Number(onePer.roi),oneNet=onePer.netProfit===null||onePer.netProfit===undefined?null:Number(onePer.netProfit),oneDraw=onePer.maxDrawdown===null||onePer.maxDrawdown===undefined?null:Number(onePer.maxDrawdown);
    const portfolioStats=onePer.total===undefined?"<p>Spoločná simulácia jedného vkladu na zápas sa doplní po najbližšom zbere dát.</p>":"<article style='border:1px solid rgba(57,230,165,.3);border-left:3px solid #39e6a5;border-radius:12px;padding:12px;margin-bottom:10px;background:linear-gradient(135deg,rgba(20,55,49,.55),rgba(12,24,38,.96))'><div style='font-size:10px;font-weight:950;letter-spacing:.8px;color:#8ce8c5'>SPOLOČNÉ PORTFÓLIO · MAX. 1 JEDNOTKA NA ZÁPAS</div><div style='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin-top:9px'><div style='font-size:16px;font-weight:900;color:#edf6ff'>"+fmt(onePer.total||0)+"<small style='display:block;font-size:9px;font-weight:600;color:#91a9bf'>započítané zápasy</small></div><div style='font-size:16px;font-weight:900;color:#edf6ff'>"+fmt(onePer.HIT||0)+" / "+fmt(onePer.MISS||0)+"<small style='display:block;font-size:9px;font-weight:600;color:#91a9bf'>HIT / MISS</small></div><div style='font-size:16px;font-weight:900;color:"+(oneRoi===null?"#9fb2c6":oneRoi>=0?"#48d69a":"#ff7185")+"'>"+(oneRoi===null?"—":(oneRoi>0?"+":"")+fmt(oneRoi)+" %")+"<small style='display:block;font-size:9px;font-weight:600;color:#91a9bf'>ROI · 1 U / ZÁPAS</small></div><div style='font-size:16px;font-weight:900;color:"+(oneNet===null?"#9fb2c6":oneNet>=0?"#48d69a":"#ff7185")+"'>"+(oneNet===null?"—":(oneNet>0?"+":"")+fmt(oneNet)+" j.")+"<small style='display:block;font-size:9px;font-weight:600;color:#91a9bf'>čistý výsledok</small></div><div style='font-size:13px;font-weight:850;color:#dceafa'>"+(oneDraw===null?"—":fmt(oneDraw)+" j.")+"<small style='display:block;font-size:9px;font-weight:600;color:#91a9bf'>maximálny prepad</small></div><div style='font-size:13px;font-weight:850;color:#dceafa'>"+fmt(onePer.duplicateSignalsSuppressed||0)+"<small style='display:block;font-size:9px;font-weight:600;color:#91a9bf'>ďalšie signály z rovnakých zápasov vyradené</small></div></div><div style='font-size:9px;line-height:1.5;color:#8fa5ba;margin-top:8px'>Počíta sa prvý zachytený signál v každom zápase naprieč všetkými TOP modulmi. OPEN a nevyriešené záznamy sa evidujú, ale nezapočítavajú do ROI. Kurz je uzamknutý modelový minimálny kurz, nie historický kurz kancelárie.</div></article>";
    const topStats="<details class='ai-edge-top-performance'><summary class='ai-edge-top-performance-summary'><div style='display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:0'><div><div style='font-size:9px;letter-spacing:1.5px;color:#8fa9c0;font-weight:850'>ANALYTICS · PERFORMANCE</div><div style='font-size:14px;font-weight:950;letter-spacing:.3px;color:#eff7ff;margin-top:3px'>📊 SAMOSTATNÉ VYHODNOTENIE TOP</div></div><span style='font-size:9px;color:#70d8ae;border:1px solid rgba(72,214,154,.25);background:rgba(29,126,91,.12);padding:5px 8px;border-radius:20px;white-space:nowrap'>FIXNÝ VKLAD 1 U</span></div></summary><div class='ai-edge-top-performance-content'>"+portfolioStats+"<div style='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,245px),1fr));gap:9px'>"+summaryRows+"</div>"+cardsLineRows+cornersLineRows+"<div style='font-size:10px;line-height:1.55;color:#8fa5ba;margin-top:11px;padding-top:9px;border-top:1px solid rgba(137,165,194,.13)'>Meranie sa začína od nasadenia TOP registra; staršie zaradenia sa spätne nedopočítavajú. Spoločné portfólio počíta najviac jeden signál na zápas naprieč všetkými TOP modulmi (prvý zachytený); individuálne štatistiky modulov zostávajú oddelené a môžu sa prekrývať. Simulácia používa uzamknutý individuálny minimálny kurz, nie skutočný historický kurz stávkovej kancelárie. ROI je preto hypotetické. História TOP sa uchováva trvalo.<div style='margin-top:5px;color:#748da4'>"+(topLedger?.updated_at?"Posledná aktualizácia: "+esc(dateTime(topLedger.updated_at)):"TOP register čaká na prvý beh kolektora.")+"</div></div></div></details>";
    const suppressedNote=!cards&&suppressed.length
      ?"<div style='padding:10px;border:1px solid rgba(244,210,125,.3);border-radius:9px;color:#f4d27d;font-size:11px'>Aktívne LIVE predikcie už majú v tomto zápase uzavretý TOP záznam. Pravidlo jedného tipu na zápas a model bráni duplicitnému zaradeniu: "+suppressed.slice(0,3).map(x=>esc(x.current.record.match?.home||x.prior.home)+" – "+esc(x.current.record.match?.away||x.prior.away)+" · prvý TOP "+fmt(x.prior.capturedMinute)+"′ · "+esc(x.prior.status)).join(" | ")+". Nový tip v tom istom zápase sa nevytvorí.</div>"
      :"";
    const model25=model?.models?.["25"]||{},ftModel=lateFtModel?.model||{},statusLabel=x=>x.status==="SHADOW_VALIDATED"?"SHADOW VALIDATED":x.status==="NOT_VALIDATED"?"NOT VALIDATED":"WARMUP";
    const readinessNote="AI EDGE 25: "+statusLabel(model25)+" ("+fmt(model25.counts?.validation||0)+"/"+fmt(model?.validation_policy?.min_validation_samples||300)+" validačných vzoriek) · FT: "+statusLabel(ftModel)+" ("+fmt(ftModel.counts?.validation||0)+"/"+fmt(lateFtModel?.validation_policy?.min_validation_samples||300)+" validačných vzoriek)";
    const noCandidate=cards||suppressedNote||"<div style='padding:10px;border:1px solid #40536a;border-radius:9px;color:#c3d2e1;font-size:11px'>Momentálne nie je kandidát, ktorý spĺňa validáciu, kalibráciu, čerstvosť dát a aktívne časové okno. "+esc(readinessNote)+". TOP sa neplní nasilu; po splnení podmienok sa príležitosti zobrazia automaticky.</div>";
    const filterItems=[["ALL","VŠETKY",top.length,"#d7e9f8"],["EDGE25","EDGE 25",top.filter(x=>topModuleForRecord(x.row)==="EDGE25").length,"#38bdf8"],["FT","FT 60+",top.filter(x=>topModuleForRecord(x.row)==="FT").length,"#a78bfa"],["FT69","FT 69+",top.filter(x=>topModuleForRecord(x.row)==="FT69").length,"#c084fc"],["FT_EARLY","FT EARLY 45–55",top.filter(x=>topModuleForRecord(x.row)==="FT_EARLY").length,"#22d3ee"],["CORNERS","ROHY",top.filter(x=>topModuleForRecord(x.row)==="CORNERS").length,"#34d399"],["CARDS","KARTY",top.filter(x=>topModuleForRecord(x.row)==="CARDS").length,"#fbbf24"]];
    const filterBar="<div style='font-size:9px;font-weight:900;letter-spacing:.8px;color:#9fb4ca;margin:9px 0 5px'>RÝCHLE PREPNUTIE MODULU</div><div aria-label='Filtrovanie TOP príležitostí' style='display:flex;gap:8px;overflow-x:auto;padding:4px 2px 10px;margin:0 0 8px;scrollbar-width:thin;-webkit-overflow-scrolling:touch'>"+filterItems.map(([key,label,count,color])=>"<button type='button' data-top-filter='"+key+"' aria-pressed='"+(activeTopFilter===key)+"' style='flex:0 0 auto;display:flex;align-items:center;gap:7px;min-height:42px;padding:8px 14px;border-radius:11px;border:1.5px solid "+color+";background:"+color+"20;color:"+color+";font-size:11px;font-weight:950;letter-spacing:.35px;cursor:pointer;white-space:nowrap;box-shadow:0 2px 10px "+color+"18'><span>"+label+"</span><span style='min-width:20px;padding:3px 6px;border-radius:7px;background:"+color+"30;color:#f5f9ff;text-align:center;font-variant-numeric:tabular-nums'>"+count+"</span></button>").join("")+"</div>";
    const liveCount=usable.length,readyCount=usable.filter(x=>x.fx?.ready===true).length,waitingCount=Math.max(0,liveCount-readyCount);
    const openCount=capturedEntries.filter(x=>x.status==="OPEN"&&!!topModuleForRecord(x)).length;
    const diagnostics="<div style='display:grid;grid-template-columns:repeat(auto-fit,minmax(115px,1fr));gap:6px;margin:8px 0 10px'>"+
      [["LIVE ZÁPASY",liveCount],["ČERSTVÉ ŠTATISTIKY",readyCount],["ČAKÁ NA MERANIA",waitingCount],["OTVORENÉ TOP TIPY",openCount]].map(([label,value])=>"<div style='padding:8px;border:1px solid rgba(137,165,194,.17);border-radius:9px;background:rgba(9,19,31,.45)'><div style='font-size:16px;font-weight:900;color:#e8f1fa;font-variant-numeric:tabular-nums'>"+fmt(value)+"</div><div style='font-size:9px;color:#8fa6bc;letter-spacing:.5px;margin-top:3px'>"+label+"</div></div>").join("")+
      "</div><div style='font-size:10px;color:#829bb2;line-height:1.45;margin-bottom:8px'>Čerstvé štatistiky = zápas prešiel aktuálnym filtrom použiteľnosti dát. Čakanie na merania nie je zamietnutie predikcie; model sa zobrazí až po splnení všetkých vlastných podmienok.</div>";
    const nextHtml=title+note+filterBar+marketReadiness+diagnostics+noCandidate+(topLedger?topStats:"<div style='margin-top:12px;padding:9px;color:#f4d28d;font-size:11px'>Samostatný TOP register sa ešte pripravuje; štatistika sa zobrazí po prvom úspešnom behu kolektora.</div>");
    // Druhá fáza dopĺňa modely. Ak jej výpočet v tom istom obnovení vráti prázdny zoznam,
    // nesmie zmazať FT karty, ktoré už prvá fáza úspešne vykreslila.
    if(cards){
      lastNonEmptyTopHtml=nextHtml;
      lastNonEmptyTopCycle=activeRefreshCycle;
    }else if(lastNonEmptyTopHtml&&lastNonEmptyTopCycle===activeRefreshCycle){
      panel.innerHTML=lastNonEmptyTopHtml;
      applyTopFilter();
      return;
    }
    panel.innerHTML=nextHtml;
    applyTopFilter();
  }

  function render(data,ledger,model,lateFtModel,cornersModel,cardsModel,topLedger,ftOnly=false,updateTop=true){
    const records=(data.records||[]).filter(r=>r.match?.source==="Flashscore"&&r.match.status==="live");
    const history=data.recent_history||[];
    const usable=records.map(r=>({record:r,fx:features(r.match,history,r.collected_at||data.collected_at)}));
    const withStats=usable.filter(x=>x.fx.hasCore).length;
    const fresh=usable.filter(x=>x.fx.ready).length;
    renderPredictionLedger(ledger);
    renderModelStatus(model,lateFtModel);
    if(updateTop)renderTopOpportunities(data,ledger,model,lateFtModel,cornersModel,cardsModel,usable,topLedger,ftOnly,true);
    $("ai-edge-metrics").innerHTML=[
      ["<b>"+fmt(records.length)+"</b>","LIVE zápasy"],
      ["<b>"+fmt(withStats)+"</b>","So štatistikami"],
      ["<b>"+fmt(fresh)+"</b>","Čerstvé merania"],
      ["<b>"+(data.collected_at?esc(date(data.collected_at)):"—")+"</b>","Posledný zber"]
    ].map(x=>'<div class="ai-edge-metric">'+x[0]+'<span>'+x[1]+'</span></div>').join("");
    const state=$("ai-edge-state");
    state.className="ai-edge-state "+(fresh?"good":"warn");
    state.textContent=fresh?"LIVE ANALÝZA AKTÍVNA · "+fresh+" zápasov s použiteľnými dátami":"LIVE FEED NAČÍTANÝ · čakám na čerstvé kompletné štatistiky";
    usable.sort((a,b)=>Math.max(b.fx.home,b.fx.away)-Math.max(a.fx.home,a.fx.away));
    $("ai-edge-live-list").innerHTML=usable.length?usable.map(({record,fx})=>{
      const m=record.match, h=band(fx.home,fx.ready),a=band(fx.away,fx.ready);
      const top=fx.home>fx.away?m.home:fx.away>fx.home?m.away:"Vyrovnaný tlak";
      const minute=m.live_minute??"—", score=(m.home_score??0)+":"+ (m.away_score??0);
      const horizonState=h=>{
        const item=model?.models?.[String(h)]||{},policy=model?.validation_policy||{},counts=item.counts||{};
        if(item.status==="SHADOW_VALIDATED"&&Array.isArray(item.weights)&&item.weights.length) return "Model tieňovo validovaný · pravdepodobnosť sa zapisuje pri vhodných LIVE dátach";
        if(item.status==="NOT_VALIDATED") return "Model nesplnil validačné kritériá · bez predikcie";
        return "Tréning / overovanie · "+fmt(counts.validation_matches||0)+"/"+fmt(policy.min_validation_matches||50)+" nezávislých zápasov";
      };
      const modelRow15=(ledger?.predictions||[]).find(p=>p.matchId===String(m.id)&&p.target==="MODEL_15");const modelRow25=(ledger?.predictions||[]).find(p=>p.matchId===String(m.id)&&p.target==="MODEL_25");const modelLine=(row,h)=>{if(!row||!Number.isFinite(Number(row.modelProbability)))return "<span class='ai-edge-badge neutral'>BEZ PREDIKCIE</span><span>"+esc(horizonState(h))+"</span>";const p=Number(row.modelProbability),fair=p>0&&p<1?(1/p).toFixed(2):"—",minimum=Number.isFinite(Number(row.modelMinimumOdds))?Number(row.modelMinimumOdds):null,minText=minimum===null?"—":minimum.toFixed(2),key=String(row.id||row.matchId+"|MODEL_"+h),entered=foundOdds.get(key)||"",enteredNum=Number(entered.replace(',','.')),comparison=!entered.trim()?"<span class='ai-edge-odds-result neutral'>Zadaj kurz, ktorý si našiel</span>":!Number.isFinite(enteredNum)||enteredNum<=1?"<span class='ai-edge-odds-result neutral'>Neplatný kurz</span>":minimum===null?"<span class='ai-edge-odds-result neutral'>Minimálny kurz nie je dostupný</span>":enteredNum+1e-9>=minimum?"<span class='ai-edge-odds-result good'>LIMIT SPLNENÝ · SHADOW</span>":"<span class='ai-edge-odds-result bad'>POD MINIMÁLNYM KURZOM</span>",after=Number(row.actionableAfterMinute??(Number(row.startMinute)+5)),until=Number(row.deadlineMinute),window=row.target==="MODEL_FT"?(Number.isFinite(after)?after+"′ – koniec riadneho času (+ nadstavenie)":"do konca riadneho času"):Number.isFinite(after)&&Number.isFinite(until)?after+"′ – "+until+"′":"—";return "<div class='ai-edge-model-prediction'><span class='ai-edge-badge shadow'>SHADOW · TIEŇOVÁ PREDIKCIA</span><div class='ai-edge-model-numbers'><b>"+(p*100).toFixed(1)+" %</b><span>pravdepodobnosť</span><b>"+fair+"</b><span>férový kurz</span><b>"+minText+"</b><span>minimálny kurz</span></div><div class='ai-edge-model-time'>Vygenerované: "+esc(dateTime(row.createdAt))+" · pri minúte "+fmt(row.startMinute)+"′ · skóre "+fmt(row.startHome)+":"+fmt(row.startAway)+"</div><div class='ai-edge-model-time'>"+(row.target==="MODEL_25"?"AI EDGE 25 · 25 minút po 5-minútovom buffri":row.target==="MODEL_15"?"AI EDGE 15 · 15 minút po 5-minútovom buffri":row.target==="MODEL_FT"?"MODEL FT · do konca riadneho času (+ nadstavenie)":"Časové okno podľa 5-minútového bufferu")+": <b>"+window+"</b> · rozhodovací okamih najskôr od "+(Number.isFinite(after)?after+"′":"—")+"</div><div class='ai-edge-odds-check'><label>DOPLNKOVÝ SKUTOČNÝ KURZ<input type='number' min='1.01' step='0.01' inputmode='decimal' placeholder='napr. 2.10' value='"+esc(entered)+"' data-ai-edge-odds='"+esc(key)+"' data-min-odds='"+(minimum===null?"":minimum)+"'></label>"+comparison+"</div><div class='ai-edge-model-foot'>Záznam: "+(row.status==="OPEN"?"čaká na vyhodnotenie":esc(row.status))+" · výstup modelu nie je pokyn na stávku ani potvrdená produkčná výhoda.</div></div>";};const f15=modelLine(modelRow15,15);const f25=modelLine(modelRow25,25);const selectorPreview=(row,h)=>row&&Number.isFinite(Number(row.modelProbability))?(h+" MIN · "+(Number(row.modelProbability)*100).toFixed(1)+" % SHADOW"):(h+" MIN · BEZ PREDIKCIE");const selectorSummary=selectorPreview(modelRow15,15)+" · "+selectorPreview(modelRow25,25);
      const statText=["SOT "+(fx.values.sot?fx.values.sot.home+":"+fx.values.sot.away:"—"),"strely "+(fx.values.shots?fx.values.shots.home+":"+fx.values.shots.away:"—"),"rohy "+(fx.values.corners?fx.values.corners.home+":"+fx.values.corners.away:"—"),"xG "+(fx.values.xg?fx.values.xg.home.toFixed(2)+":"+fx.values.xg.away.toFixed(2):"—"),"xGOT "+(fx.values.xgot?fx.values.xgot.home.toFixed(2)+":"+fx.values.xgot.away.toFixed(2):"—"),"v šestnástke "+(fx.values.box?fx.values.box.home+":"+fx.values.box.away:"—")].join(" · ");
      return '<article class="ai-edge-match"><div class="ai-edge-match-head"><span>'+esc(m.home)+' – '+esc(m.away)+'</span><span>'+esc(minute)+'′ · '+esc(score)+'</span></div><div class="ai-edge-match-sub">'+esc(m.competition||"")+' · dominantný tlak: '+esc(top)+'</div>'+
      '<div class="ai-edge-teamrow"><span>'+esc(m.home)+' · '+h[0]+'</span><b>'+fx.home+'/100</b></div><div class="ai-edge-bar"><i style="width:'+fx.home+'%"></i></div>'+
      '<div class="ai-edge-teamrow"><span>'+esc(m.away)+' · '+a[0]+'</span><b>'+fx.away+'/100</b></div><div class="ai-edge-bar"><i style="width:'+fx.away+'%;background:#f59e0b"></i></div>'+
      '<details class="ai-edge-selector-details"><summary><span>DETAIL PREDIKCIE</span><small>'+esc(selectorSummary)+'</small></summary><div class="ai-edge-forecast"><div><b>VÝHĽAD · 15 MIN</b>'+f15+'</div><div><b>VÝHĽAD · 25 MIN</b>'+f25+'</div></div></details>'+
      '<div class="ai-edge-note">'+esc(statText)+' · '+(fx.delta.ready?"nová aktivita za "+fx.delta.minutes.toFixed(1)+" min":"bez platného porovnania dvoch meraní")+' · štatistiky: '+(fx.age===null?"neznámy čas":Math.round(fx.age)+" min staré")+'</div></article>';
    }).join(""):'<p>Momentálne nie sú vo feede aktívne Flashscore zápasy.</p>';
    $("ai-edge-data-meta").innerHTML='<div><span>Zdroj</span><b>Flashscore LIVE · '+esc(data.data_status||"—")+'</b></div><div><span>História v LIVE feede</span><b>'+fmt(data.recent_history_count||history.length)+' snímok</b></div><div><span>Čerstvé štatistiky</span><b>'+fresh+' / '+records.length+'</b></div>';
    $("ai-edge-warning").textContent="Index tlaku je iba opis aktivity, nie pravdepodobnosť. AI EDGE SHADOW je experimentálna tieňová predikcia; každý horizont sa zobrazuje iba vtedy, keď prejde vlastnou validáciou a kalibračným filtrom. Zelené označenie znamená iba to, že ručne zadaný kurz dosahuje vypočítaný minimálny limit — nie potvrdenú stávkovú výhodu ani pokyn na podanie. Časové okno vychádza z päťminútového predpokladu oneskorenia.";
    $("ai-edge-updated").textContent="Feed: "+date(data.collected_at)+" · LIVE feed automaticky 60 s · TOP obnovíš tlačidlom";
    $("ai-edge-audit-status").textContent="LIVE analytika · trvalá história · bez kurzov";
  }
  let refreshInFlight=false;
  let topRefreshRequested=false;
  let activeRefreshCycle=0;
  let lastNonEmptyTopHtml=null;
  let lastNonEmptyTopCycle=0;
  function settleWithin(promise,ms,label){
    let timer;
    return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(label+" · timeout "+Math.round(ms/1000)+" s")),ms);})]).finally(()=>clearTimeout(timer));
  }
  async function refresh(updateTop=false){
    if(refreshInFlight){if(updateTop)topRefreshRequested=true;return;}
    refreshInFlight=true;
    activeRefreshCycle++;
    lastNonEmptyTopHtml=null;
    lastNonEmptyTopCycle=activeRefreshCycle;
    try{
      let feed;
      try{feed=await load();}catch(error){
        const state=$("ai-edge-state");if(state){state.className="ai-edge-state bad";state.textContent="LIVE DÁTA NEDOSTUPNÉ · "+(error?.message||"chyba LIVE feedu");}
        const panel=$("ai-edge-top-opportunities");if(updateTop&&panel)panel.innerHTML="<div style='display:flex;align-items:center;justify-content:space-between;gap:10px'><div style='font-size:13px;font-weight:900;color:#d7f2ff'>🎯 TOP LIVE PRÍLEŽITOSTI</div><button type='button' data-top-refresh style='flex:0 0 auto;border:1px solid rgba(56,189,248,.55);border-radius:9px;padding:8px 11px;background:rgba(56,189,248,.13);color:#8bdcff;font-size:10px;font-weight:900;cursor:pointer'>↻ AKTUALIZOVAŤ TOP</button></div><div style='padding:10px;color:#f4d28d;font-size:11px'>LIVE feed sa nepodarilo načítať. TOP zostáva bez zmeny; skús aktualizáciu neskôr.</div>";
        return;
      }
      if(feed.source!=="Flashscore"){
        const state=$("ai-edge-state");if(state){state.className="ai-edge-state bad";state.textContent="LIVE DÁTA NEDOSTUPNÉ · Zdroj nie je Flashscore";}
        return;
      }

      const panel=$("ai-edge-top-opportunities");
      if(updateTop&&panel)panel.innerHTML="<div style='display:flex;align-items:center;justify-content:space-between;gap:10px'><div style='font-size:13px;font-weight:900;color:#d7f2ff'>🎯 TOP LIVE PRÍLEŽITOSTI</div><button type='button' data-top-refresh style='flex:0 0 auto;border:1px solid rgba(56,189,248,.55);border-radius:9px;padding:8px 11px;background:rgba(56,189,248,.13);color:#8bdcff;font-size:10px;font-weight:900;cursor:pointer'>↻ AKTUALIZOVAŤ TOP</button></div><div style='padding:10px;color:#c5d7e8;font-size:11px'>⚡ Aktualizujem TOP · overujem FT podklady (limit 7 s)…</div>";

      // Priorita prvého vykreslenia: iba nevyhodnotené FT príležitosti a ich nevyhnutné dáta.
      const [ledgerResult,lateFtResult,topLedgerResult]=await Promise.allSettled([settleWithin(loadLedger(),7000,"FT história"),settleWithin(loadLateFTModel(),7000,"FT model"),settleWithin(loadTopLedger(),7000,"TOP register")]);
      const ledger=ledgerResult.status==="fulfilled"?ledgerResult.value:null;
      const lateFtModel=lateFtResult.status==="fulfilled"?lateFtResult.value:null;
      const topLedger=topLedgerResult.status==="fulfilled"?topLedgerResult.value:null;
      try{render(feed,ledger,null,lateFtModel,null,null,topLedger,true,updateTop);}catch(error){
        if(updateTop&&panel)panel.innerHTML="<div style='display:flex;align-items:center;justify-content:space-between;gap:10px'><div style='font-size:13px;font-weight:900;color:#d7f2ff'>🎯 TOP LIVE PRÍLEŽITOSTI</div><button type='button' data-top-refresh style='flex:0 0 auto;border:1px solid rgba(56,189,248,.55);border-radius:9px;padding:8px 11px;background:rgba(56,189,248,.13);color:#8bdcff;font-size:10px;font-weight:900;cursor:pointer'>↻ AKTUALIZOVAŤ TOP</button></div><div style='padding:10px;color:#f4d28d;font-size:11px'>FT sa nepodarilo zobraziť: "+esc(error?.message||"neznáma chyba")+".</div>";
      }

      // Až po zobrazení FT sa načítajú ostatné modely a doplnkové štatistiky.
      const [modelResult,cornersResult,cardsResult,simulationResult]=await Promise.allSettled([settleWithin(loadModel(),7000,"EDGE model"),settleWithin(loadMarketModel(CORNERS_MODEL,"FORWARD_ONLY_LIVE_CORNERS_UNDER_SHADOW"),7000,"model rohov"),settleWithin(loadMarketModel(CARDS_MODEL,"FORWARD_ONLY_LIVE_CARDS_SHADOW"),7000,"model kariet"),settleWithin(loadStrategy(),7000,"simulátor")]);
      const model=modelResult.status==="fulfilled"?modelResult.value:null;
      const cornersModel=cornersResult.status==="fulfilled"?cornersResult.value:null;
      const cardsModel=cardsResult.status==="fulfilled"?cardsResult.value:null;
      try{render(feed,ledger,model,lateFtModel,cornersModel,cardsModel,topLedger,false,updateTop);}catch(error){
        if(updateTop&&panel)panel.innerHTML="<div style='display:flex;align-items:center;justify-content:space-between;gap:10px'><div style='font-size:13px;font-weight:900;color:#d7f2ff'>🎯 TOP LIVE PRÍLEŽITOSTI</div><button type='button' data-top-refresh style='flex:0 0 auto;border:1px solid rgba(56,189,248,.55);border-radius:9px;padding:8px 11px;background:rgba(56,189,248,.13);color:#8bdcff;font-size:10px;font-weight:900;cursor:pointer'>↻ AKTUALIZOVAŤ TOP</button></div><div style='padding:10px;color:#f4d28d;font-size:11px'>Doplnenie modulov sa nepodarilo: "+esc(error?.message||"neznáma chyba")+".</div>";
      }
      if(simulationResult.status==="fulfilled")runStrategySimulation(simulationResult.value);
      else {const out=$("ai-edge-strategy-results");if(out)out.textContent="Simulátor je momentálne nedostupný: "+(simulationResult.reason?.message||"chyba načítania")+". LIVE výber kandidátov funguje nezávisle.";}
      const warnings=[];
      if(ledgerResult.status!=="fulfilled")warnings.push("história predikcií: "+(ledgerResult.reason?.message||"nedostupná"));
      if(lateFtResult.status!=="fulfilled")warnings.push("model gól do FT: "+(lateFtResult.reason?.message||"nedostupný"));
      if(modelResult.status!=="fulfilled")warnings.push("model: "+(modelResult.reason?.message||"nedostupný"));
      if(cornersResult.status!=="fulfilled")warnings.push("model rohov: "+(cornersResult.reason?.message||"nedostupný"));
      if(cardsResult.status!=="fulfilled")warnings.push("model kariet: "+(cardsResult.reason?.message||"nedostupný"));
      if(warnings.length){const meta=$("ai-edge-updated");if(meta)meta.textContent+=" · "+warnings.join(" · ");}
    }finally{
      refreshInFlight=false;
      if(topRefreshRequested){topRefreshRequested=false;refresh(true);}
    }
  }
  document.addEventListener("DOMContentLoaded",()=>{
    const topPanel=$("ai-edge-top-opportunities");
    const markTopInteraction=event=>{
      if(!topPanel || !event.target?.closest || !event.target.closest("#ai-edge-top-opportunities"))return;
      topPanelLastInteractionAt=Date.now();
      if(pendingTopPanelRender)scheduleTopPanelFlush();
    };
    document.addEventListener("click",event=>{
      markTopInteraction(event);
      const refreshButton=event.target.closest("[data-top-refresh]");
      if(refreshButton){
        if(refreshInFlight){topRefreshRequested=true;refreshButton.textContent="ČAKÁM…";return;}
        refreshButton.disabled=true;
        refreshButton.textContent="AKTUALIZUJEM…";
        refresh(true);
        return;
      }
      const filter=event.target.closest("[data-top-filter]");
      if(!filter)return;
      activeTopFilter=filter.dataset.topFilter||"ALL";
      applyTopFilter();
    },true);
    document.addEventListener("touchstart",markTopInteraction,{capture:true,passive:true});
    document.addEventListener("touchmove",markTopInteraction,{capture:true,passive:true});
    document.addEventListener("wheel",markTopInteraction,{capture:true,passive:true});
    document.addEventListener("focusin",markTopInteraction,true);
    document.addEventListener("focusout",event=>{
      if(event.target?.closest?.("#ai-edge-top-opportunities") && pendingTopPanelRender){
        topPanelLastInteractionAt=Date.now();
        scheduleTopPanelFlush();
      }
    },true);
    document.addEventListener("toggle",event=>{
      if(event.target?.closest?.("#ai-edge-top-opportunities") && !event.target.open && pendingTopPanelRender){
        topPanelLastInteractionAt=0;
        scheduleTopPanelFlush();
      }
    },true);
    document.addEventListener("input",event=>{const input=event.target.closest("[data-ai-edge-odds]");if(!input)return;const key=input.dataset.aiEdgeOdds;foundOdds.set(key,input.value);try{localStorage.setItem(ODDS_STORAGE_KEY,JSON.stringify(Object.fromEntries(foundOdds)));}catch{}const wrap=input.closest(".ai-edge-odds-check"),result=wrap?.querySelector(".ai-edge-odds-result");if(!result)return;const value=Number(input.value.replace(',','.')),minimum=Number(input.dataset.minOdds),conservative=Number(input.dataset.conservativeProbability),ev=input.value.trim()&&Number.isFinite(value)&&value>1&&Number.isFinite(conservative)?(value*conservative-1)*100:null,evOutput=wrap.querySelector("[data-ev-output]");if(evOutput){evOutput.textContent=ev===null?"Odhadované EV pri zadanom kurze: —":"Odhadované EV pri zadanom kurze: "+(ev>=0?"+":"")+ev.toFixed(1)+" % na vklad";evOutput.style.color=ev!==null&&value+1e-9>=minimum?"#39d98a":ev!==null&&ev>0?"#f4d27a":"#f08b8b";}if(!input.value.trim()){result.className="ai-edge-odds-result neutral";result.textContent="ČAKÁ NA TVOJ KURZ";}else if(!Number.isFinite(value)||value<=1){result.className="ai-edge-odds-result neutral";result.textContent="NEPLATNÝ KURZ";}else if(!Number.isFinite(minimum)||minimum<=1){result.className="ai-edge-odds-result neutral";result.textContent="MINIMÁLNY KURZ NIE JE DOSTUPNÝ";}else if(value+1e-9>=minimum){result.className="ai-edge-odds-result good";result.textContent="KURZ DOSAHUJE MINIMUM · EV+ ODHAD";}else if(ev!==null&&ev>0){result.className="ai-edge-odds-result neutral";result.textContent="EV KLADNÉ, ALE POD BEZPEČNÝM MINIMOM";}else{result.className="ai-edge-odds-result bad";result.textContent="KURZ POD MINIMOM · EV NIE JE KLADNÉ";}});$("ai-edge-sim-run")?.addEventListener("click",async()=>{try{runStrategySimulation(await loadStrategy());}catch(e){const out=$("ai-edge-strategy-results");if(out)out.textContent=e.message;}});refresh(true);window.setInterval(()=>refresh(false),60000);});
})();