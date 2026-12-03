import fs from "node:fs/promises";

const ARCHIVE = "data/hockey-flashscore-archive.json";
const UPCOMING = "data/hockey-flashscore-upcoming.json";
const OUTPUT = "data/hockey-flashscore-predictions.json";
const MODEL_VERSION = "HOCKEY_PREMATCH_WF_4_OVER45_CALIBRATED";
const LINES = [4.5, 5.5, 6.5];
const MIN_LEAGUE_MATCHES = 12;
const TEAM_WINDOW = 10;
const TEAM_BLEND = 0.25;
const MIN_ODDS_EDGE = 1.10;
const MIN_CANDIDATE_PROBABILITY = 0.40;
const MIN_APPROVED_BETS = 200;
const MAX_PREDICTIONS = 3000;

const readJson = async (path, fallback) => {
  try { return JSON.parse(await fs.readFile(path, "utf8")); }
  catch { return fallback; }
};
const source = await readJson(ARCHIVE, { matches: [] });
const rawMatches = Array.isArray(source) ? source : (source.matches || []);
const all = rawMatches
  .filter(m => m?.status === "finished" && m.final_result_confirmed === true &&
    Number.isFinite(Number(m.regulation_home_goals)) &&
    Number.isFinite(Number(m.regulation_away_goals)) &&
    Number.isFinite(Date.parse(m.date || "")) && m.home?.name && m.away?.name)
  .map(m => ({ ...m, dateMs: Date.parse(m.date),
    hg: Number(m.regulation_home_goals), ag: Number(m.regulation_away_goals) }))
  .sort((a,b) => a.dateMs-b.dateMs);

const key = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const mean = xs => xs.length ? xs.reduce((a,b)=>a+b,0)/xs.length : 0;
const rateOver = (xs,line) => xs.length ? xs.filter(x=>x>line).length/xs.length : 0;

function addToHistory(m, leagueMap, teamMap) {
  const lk=String(m.league_slug||"unknown");
  if(!leagueMap.has(lk)) leagueMap.set(lk,[]);
  leagueMap.get(lk).push(m.hg+m.ag);
  for(const [team,scored,conceded] of [[m.home?.name,m.hg,m.ag],[m.away?.name,m.ag,m.hg]]) {
    const tk=key(team); if(!tk) continue;
    if(!teamMap.has(tk)) teamMap.set(tk,[]);
    teamMap.get(tk).push({scored,conceded,total:scored+conceded});
  }
}

function predict(m, leagueMap, teamMap) {
  const lh=leagueMap.get(String(m.league_slug||"unknown"))||[];
  if(lh.length<MIN_LEAGUE_MATCHES) return null;
  const leagueTotal=mean(lh), leagueTeam=leagueTotal/2;
  const h=(teamMap.get(key(m.home?.name))||[]).slice(-TEAM_WINDOW);
  const a=(teamMap.get(key(m.away?.name))||[]).slice(-TEAM_WINDOW);
  const homeAttack=h.length>=3?mean(h.map(x=>x.scored)):leagueTeam;
  const homeDefence=h.length>=3?mean(h.map(x=>x.conceded)):leagueTeam;
  const awayAttack=a.length>=3?mean(a.map(x=>x.scored)):leagueTeam;
  const awayDefence=a.length>=3?mean(a.map(x=>x.conceded)):leagueTeam;
  const expectedHome=.55*((homeAttack+awayDefence)/2)+.45*leagueTeam;
  const expectedAway=.55*((awayAttack+homeDefence)/2)+.45*leagueTeam;
  const expectedTotal=expectedHome+expectedAway;
  const teamTotals=[...h.map(x=>x.total),...a.map(x=>x.total)];
  const markets=LINES.map(line=>{
    const leagueProbability=rateOver(lh,line);
    const teamProbability=teamTotals.length?rateOver(teamTotals,line):leagueProbability;
    const probability=Math.max(.01,Math.min(.99,(1-TEAM_BLEND)*leagueProbability+TEAM_BLEND*teamProbability));
    const fair=1/probability;
    return {
      market:"OVER "+line.toFixed(1),line,
      probability_pct:+(probability*100).toFixed(2),
      fair_odds:+fair.toFixed(3),
      min_odds:+(fair*MIN_ODDS_EDGE).toFixed(3),
      candidate:probability>=MIN_CANDIDATE_PROBABILITY,
      league_probability_pct:+(leagueProbability*100).toFixed(2),
      team_probability_pct:+(teamProbability*100).toFixed(2)
    };
  });
  return {
    expected_home_goals:+expectedHome.toFixed(3),
    expected_away_goals:+expectedAway.toFixed(3),
    expected_total_goals:+expectedTotal.toFixed(3),
    league_history_matches:lh.length,
    home_team_history_matches:h.length,
    away_team_history_matches:a.length,
    markets
  };
}

const league = new Map(), teams = new Map();
const historicalPredictions=[];
const audit=Object.fromEntries(LINES.map(line=>[line,{
  line,eligible:0,bets:0,hits:0,misses:0,profit_units:0,
  train:{bets:0,hits:0,misses:0,profit_units:0},
  validation:{bets:0,hits:0,misses:0,profit_units:0},
  holdout:{bets:0,hits:0,misses:0,profit_units:0}
}]));
// Chronological 60/20/20 split. The final holdout is diagnostic only and
// must never be used to approve/select a market.
const validationStart=all[Math.floor(all.length*.6)]?.dateMs ?? Infinity;
const holdoutStart=all[Math.floor(all.length*.8)]?.dateMs ?? Infinity;
let skipped=0;
for(let i=0;i<all.length;) {
  let j=i+1;
  while(j<all.length && all[j].dateMs===all[i].dateMs) j++;
  // Predict all fixtures at the same timestamp before adding any result from that timestamp.
  for(let k=i;k<j;k++) {
    const m=all[k], model=predict(m,league,teams);
    if(!model){skipped++;continue;}
    const total=m.hg+m.ag;
    const row={
      fixture_id:String(m.source_match_id||m.id),date:m.date,
      fixture_name:m.name||m.home.name+" – "+m.away.name,
      league_slug:m.league_slug||"unknown",league_name:m.league_name||m.league_slug||"Hokej",
      home:m.home.name,away:m.away.name,
      regulation_home_goals:m.hg,regulation_away_goals:m.ag,regulation_total_goals:total,
      expected_home_goals:model.expected_home_goals,expected_away_goals:model.expected_away_goals,
      expected_total_goals:model.expected_total_goals,
      history:{league_matches:model.league_history_matches,home_team_matches:model.home_team_history_matches,away_team_matches:model.away_team_history_matches},
      markets:model.markets.map(x=>{
        const hit=total>x.line;
        const profit=hit?x.min_odds-1:-1;
        const a=audit[x.line];
        a.eligible++;
        if(x.candidate){
          a.bets++;
          if(hit){a.hits++;a.profit_units+=profit;}else{a.misses++;a.profit_units-=1;}
          const bucket=m.dateMs<validationStart?a.train:(m.dateMs<holdoutStart?a.validation:a.holdout);
          bucket.bets++;
          if(hit){bucket.hits++;bucket.profit_units+=profit;}else{bucket.misses++;bucket.profit_units-=1;}
        }
        return {...x,result:hit?"HIT":"MISS",profit_units:+profit.toFixed(3),threshold_passed:x.candidate};
      })
    };
    historicalPredictions.push(row);
  }
  for(let k=i;k<j;k++) addToHistory(all[k],league,teams);
  i=j;
}

const summarize = r => {
  r.hit_rate_pct=r.bets?+(r.hits/r.bets*100).toFixed(2):null;
  r.roi_pct=r.bets?+(r.profit_units/r.bets*100).toFixed(2):null;
  r.profit_units=+r.profit_units.toFixed(3);
  return r;
};
for(const r of Object.values(audit)) {
  summarize(r);
  summarize(r.train);
  summarize(r.validation);
  summarize(r.holdout);
  r.train_bets=r.train.bets;
  r.train_roi_pct=r.train.roi_pct;
  r.validation_bets=r.validation.bets;
  r.validation_roi_pct=r.validation.roi_pct;
  r.holdout_bets=r.holdout.bets;
  r.holdout_roi_pct=r.holdout.roi_pct;
  // Approval uses development + validation only. Final holdout stays unseen.
  r.approved=(r.train.bets+r.validation.bets)>=MIN_APPROVED_BETS &&
    r.train.bets>=150 && r.validation.bets>=75 &&
    Number(r.train.roi_pct)>=2 && Number(r.validation.roi_pct)>=2;
}
const approvedLines=new Map(Object.values(audit).map(r=>[r.line,{
  approved:r.approved,bets:r.bets,roi_pct:r.roi_pct,
  train_roi_pct:r.train_roi_pct,
  validation_roi_pct:r.validation_roi_pct,validation_bets:r.validation_bets,
  holdout_roi_pct:r.holdout_roi_pct,holdout_bets:r.holdout_bets
}]));
for(const row of historicalPredictions) {
  for(const market of row.markets) {
    // Historical rows retain the original probability threshold only.
    // Upcoming picks additionally require train + validation approval.
    market.candidate=Boolean(market.threshold_passed);
    market.holdout_roi_pct=approvedLines.get(market.line)?.holdout_roi_pct??null;
    market.holdout_bets=approvedLines.get(market.line)?.holdout_bets??0;
  }
}

const upcomingData=await readJson(UPCOMING,{matches:[]});
const upcoming=(Array.isArray(upcomingData)?upcomingData:(upcomingData.matches||[]))
  .filter(m=>Number.isFinite(Date.parse(m.date||"")) && Date.parse(m.date)>Date.now())
  .sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
const previous=await readJson(OUTPUT,{predictions:[],legacy_predictions:[]});
const previousRows=previous.predictions||previous.upcoming_predictions||[];
const legacy=new Map((previous.legacy_predictions||[]).map(item=>[String(item.fixture_id)+"|"+String(item.model_version),item]));
for(const item of previousRows) {
  if(item.model_version!==MODEL_VERSION) legacy.set(String(item.fixture_id)+"|"+String(item.model_version),item);
}
const currentLedger=new Map(previousRows.filter(item=>item.model_version===MODEL_VERSION).map(item=>[String(item.fixture_id),item]));
const finishedById=new Map(all.map(m=>[String(m.source_match_id||m.id),m]));
let newlyAdded=0,newlySettled=0,legacyNewlySettled=0;

function settle(item,result) {
  item.status="settled";
  item.regulation_total_goals=result.hg+result.ag;
  item.regulation_home_goals=result.hg;
  item.regulation_away_goals=result.ag;
  item.settled_at=new Date().toISOString();
  for(const market of item.markets||[]) {
    const hit=item.regulation_total_goals>market.line;
    market.result=hit?"HIT":"MISS";
    market.profit_units=+((hit?market.min_odds-1:-1)).toFixed(3);
  }
}
for(const item of [...currentLedger.values()]) {
  if(item.status==="settled") continue;
  const result=finishedById.get(String(item.fixture_id));
  if(result){settle(item,result);newlySettled++;}
}
for(const item of legacy.values()) {
  if(item.status==="settled") continue;
  const result=finishedById.get(String(item.fixture_id));
  if(result){settle(item,result);legacyNewlySettled++;}
}

// Estimates are immutable within a model version. A model-version change creates a new ledger.
for(const fixture of upcoming) {
  const fixtureId=String(fixture.source_match_id||fixture.id||"");
  if(!fixtureId || currentLedger.has(fixtureId)) continue;
  const kickoff=Date.parse(fixture.date);
  const priorLeague=new Map(),priorTeams=new Map();
  for(const m of all) if(m.dateMs<kickoff) addToHistory(m,priorLeague,priorTeams);
  const model=predict(fixture,priorLeague,priorTeams);
  if(!model) continue;
  const markets=model.markets.map(market=>{
    const validation=approvedLines.get(market.line);
    return {...market,
      candidate:Boolean(market.candidate && validation?.approved),
      validation_bets:validation?.validation_bets??0,
      validation_roi_pct:validation?.validation_roi_pct??null,
      holdout_bets:validation?.holdout_bets??0,
      holdout_roi_pct:validation?.holdout_roi_pct??null,
      full_backtest_roi_pct:validation?.roi_pct??null
    };
  });
  currentLedger.set(fixtureId,{
    fixture_id:fixtureId,fixture_name:fixture.name||fixture.home.name+" – "+fixture.away.name,
    league_slug:fixture.league_slug||"unknown",league_name:fixture.league_name||fixture.league_slug||"Hokej",
    kickoff:fixture.date,source:"Flashscore",model_version:MODEL_VERSION,
    created_at:new Date().toISOString(),status:"open",
    expected_home_goals:model.expected_home_goals,expected_away_goals:model.expected_away_goals,
    expected_total_goals:model.expected_total_goals,
    history:{league_matches:model.league_history_matches,home_team_matches:model.home_team_history_matches,away_team_matches:model.away_team_history_matches},
    markets
  });
  newlyAdded++;
}
const currentPredictions=[...currentLedger.values()].sort((a,b)=>Date.parse(a.kickoff||0)-Date.parse(b.kickoff||0)).slice(-MAX_PREDICTIONS);
const settled=currentPredictions.filter(item=>item.status==="settled");
const settledMarkets=settled.flatMap(item=>item.markets||[]).filter(m=>m.result);
const simulatedProfit=settledMarkets.reduce((sum,m)=>sum+Number(m.profit_units||0),0);
const legacyPredictions=[...legacy.values()].sort((a,b)=>Date.parse(a.kickoff||a.date||0)-Date.parse(b.kickoff||b.date||0)).slice(-MAX_PREDICTIONS);
const legacySettledMarkets=legacyPredictions.filter(x=>x.status==="settled").flatMap(x=>x.markets||[]).filter(x=>x.result);
const legacyProfit=legacySettledMarkets.reduce((sum,m)=>sum+Number(m.profit_units||0),0);

const payload={
  source:"Flashscore",updated_at:new Date().toISOString(),model_version:MODEL_VERSION,
  method:"Chronological walk-forward empirical OVER probability. Probability = 75% prior league frequency + 25% combined last-10 team-match frequency; only confirmed regulation-time results before kickoff. Same-timestamp matches are grouped to prevent leakage. Market approval uses chronological 60% train + 20% validation; final 20% holdout is report-only and never approves a market.",
  policy:{
    probability_method:"Empirical league/team frequency blend",
    league_probability_weight_pct:75,team_probability_weight_pct:25,team_window_matches:TEAM_WINDOW,
    minimum_league_history:MIN_LEAGUE_MATCHES,candidate_probability_pct:MIN_CANDIDATE_PROBABILITY*100,
    minimum_odds_factor:MIN_ODDS_EDGE,stake_units:1,
    approval_rule:"At least 200 train+validation bets, at least 150 train and 75 validation bets, ROI of at least 2% in both. Final 20% holdout is report-only and never used for approval.",
    settlement:"60 minutes / regulation only; overtime and shootout goals excluded",
    odds_note:"Fair and minimum odds are model-derived reference prices, not historical bookmaker odds. ROI is a simulated flat 1-unit return at model minimum odds."
  },
  archive:{
    total_rows:rawMatches.length,finished_confirmed:all.length,
    first_match:all[0]?.date||null,last_match:all.at(-1)?.date||null,
    historical_predictions_generated:historicalPredictions.length,
    skipped_insufficient_history:skipped,
    chronological_validation_start:validationStart===Infinity?null:new Date(validationStart).toISOString(),
    chronological_holdout_start:holdoutStart===Infinity?null:new Date(holdoutStart).toISOString()
  },
  backtest:Object.values(audit).map(r=>({
    line:r.line,eligible:r.eligible,bets:r.bets,hits:r.hits,misses:r.misses,
    profit_units:r.profit_units,hit_rate_pct:r.hit_rate_pct,roi_pct:r.roi_pct,
    train_bets:r.train_bets,train_roi_pct:r.train_roi_pct,
    validation_bets:r.validation_bets,validation_roi_pct:r.validation_roi_pct,
    holdout_bets:r.holdout_bets,holdout_roi_pct:r.holdout_roi_pct,
    approved:r.approved
  })),
  upcoming_count:upcoming.length,
  predictions:currentPredictions,
  historical_predictions:historicalPredictions.slice(-MAX_PREDICTIONS),
  legacy_predictions:legacyPredictions,
  ledger_summary:{
    fixtures:currentPredictions.length,open:currentPredictions.filter(item=>item.status==="open").length,
    settled_fixtures:settled.length,settled_bets:settledMarkets.length,
    simulated_profit_units:+simulatedProfit.toFixed(3),
    simulated_roi_pct:settledMarkets.length?+(simulatedProfit/settledMarkets.length*100).toFixed(2):null,
    newly_added:newlyAdded,newly_settled:newlySettled,
    previous_model_fixtures:legacyPredictions.length,
    previous_model_settled:legacySettledMarkets.length,
    previous_model_profit_units:+legacyProfit.toFixed(3),
    previous_model_newly_settled:legacyNewlySettled
  }
};
await fs.writeFile(OUTPUT,JSON.stringify(payload,null,2));
console.log("HOCKEY PREMATCH WALK-FORWARD",JSON.stringify({
  archive:payload.archive,upcoming:upcoming.length,backtest:payload.backtest,
  ledger:payload.ledger_summary
}));
