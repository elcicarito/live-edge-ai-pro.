import fs from "node:fs/promises";

const FILES = {
  upcoming: "data/hockey-flashscore-upcoming.json",
  archive: "data/hockey-flashscore-archive.json",
  standings: "data/hockey-flashscore-standings.json",
  previous: "data/hockey-league-power.json",
  output: "data/hockey-league-power.json"
};
const read = async (path, fallback) => { try { return JSON.parse(await fs.readFile(path, "utf8")); } catch { return fallback; } };
const round = (n, d=3) => Number(n.toFixed(d));
const mean = xs => xs.length ? xs.reduce((a,b)=>a+b,0)/xs.length : 0;
const norm = x => String(x || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const num = x => { const n=Number(x); return Number.isFinite(n) ? n : null; };
const LINES = [4.5,5.5,6.5];
const MIN_ODDS_FACTOR = 1.10;
const MIN_TEAM_GAMES = 3;
const MAX_LEDGER = 5000;

const [upcomingData, archiveData, standingsData, previousData] = await Promise.all([
  read(FILES.upcoming,{matches:[]}), read(FILES.archive,{matches:[]}),
  read(FILES.standings,{competitions:[]}), read(FILES.previous,{})
]);
const upcoming = (upcomingData.matches || []).filter(m => Date.parse(m.date || m.kickoff) > Date.now());
const archive = (Array.isArray(archiveData) ? archiveData : archiveData.matches || []).filter(m =>
  m.final_result_confirmed === true && num(m.regulation_home_goals) !== null &&
  num(m.regulation_away_goals) !== null
);
const competitions = standingsData.competitions || [];
const previousPredictions = previousData.forecasts || previousData.predictions || [];
const oldLedger = previousData.ledger || [];

function findTeam(rows, team) {
  const id = String(team?.id || "");
  const name = norm(team?.name);
  return rows.find(r => id && String(r.team?.id || r.team_id || "") === id) ||
    rows.find(r => norm(r.team?.name || r.team_name || r.name) === name) || null;
}
function rate(row, field, fallback, prior=5) {
  const gp=num(row?.matches_played), goals=num(row?.[field]);
  return gp !== null && gp > 0 && goals !== null ? (goals + fallback*prior)/(gp+prior) : fallback;
}
function pmf(k, lambda) {
  let f=1; for(let i=2;i<=k;i++) f*=i;
  return Math.exp(-lambda)*Math.pow(lambda,k)/f;
}
function scoreProbabilities(homeLambda, awayLambda) {
  const max=14, h=[], a=[];
  for(let i=0;i<=max;i++){h.push(pmf(i,homeLambda));a.push(pmf(i,awayLambda));}
  let home=0,draw=0,away=0;
  for(let i=0;i<=max;i++) for(let j=0;j<=max;j++){
    const p=h[i]*a[j]; if(i>j)home+=p; else if(i===j)draw+=p; else away+=p;
  }
  const total=home+draw+away;
  return {home:home/total,draw:draw/total,away:away/total};
}
function overProb(homeLambda, awayLambda, line) {
  const max=20; let under=0;
  for(let total=0;total<=Math.floor(line);total++){
    for(let h=0;h<=total;h++) under+=pmf(h,homeLambda)*pmf(total-h,awayLambda);
  }
  return Math.max(.001,Math.min(.999,1-under));
}
function flashscorePrice(fixture, side, line) {
  const markets=fixture.odds?.markets || [];
  const matches=[];
  for(const market of markets){
    const type=norm(market.bet_type), scope=norm(market.bet_scope);
    if(!/(over under|total|goals)/.test(type)) continue;
    if(!/(regular|60 min|60 minute|regulation)/.test(scope)) continue;
    for(const selection of market.selections || []){
      const pick=norm(selection.selection), handicap=num(selection.handicap), value=num(selection.value);
      if(pick===norm(side) && handicap!==null && Math.abs(handicap-line)<0.001 && value!==null && value>1 && selection.is_active!==false){
        matches.push({odds:value,bookmaker:market.bookmaker?.name||null,bet_scope:market.bet_scope});
      }
    }
  }
  matches.sort((a,b)=>b.odds-a.odds);
  return matches[0] || null;
}
function flashscore1x2(fixture) {
  const best={home:null,draw:null,away:null};
  for(const market of fixture.odds?.markets || []){
    const type=norm(market.bet_type), scope=norm(market.bet_scope);
    if(!/(1x2|match winner|winner)/.test(type) || !/(regular|60 min|60 minute|regulation)/.test(scope)) continue;
    for(const selection of market.selections || []){
      const side=norm(selection.selection), value=num(selection.value);
      const key=side.includes("home")?"home":side.includes("away")?"away":side.includes("draw")?"draw":null;
      if(key && value!==null && value>1 && selection.is_active!==false && (!best[key] || value>best[key].odds))
        best[key]={odds:value,bookmaker:market.bookmaker?.name||null,scope:market.bet_scope};
    }
  }
  return best;
}
function makeForecast(fixture) {
  const comp=competitions.find(c => c.league_slug===fixture.league_slug &&
    (!fixture.competition_link || c.tournament_link===fixture.competition_link)) ||
    competitions.find(c=>c.league_slug===fixture.league_slug);
  if(!comp) return null;
  const tables=comp.standings_by_type || {overall:comp.standings || []};
  const overall=tables.overall || comp.standings || [];
  const homeRows=tables.home?.length ? tables.home : overall;
  const awayRows=tables.away?.length ? tables.away : overall;
  const hOverall=findTeam(overall,fixture.home), aOverall=findTeam(overall,fixture.away);
  const hRow=findTeam(homeRows,fixture.home), aRow=findTeam(awayRows,fixture.away);
  if(!hOverall || !aOverall || !hRow || !aRow) return null;
  const leagueGF=mean(overall.map(r=>num(r.goals_for)!==null && num(r.matches_played)>0 ? num(r.goals_for)/num(r.matches_played) : null).filter(Number.isFinite));
  const leagueGA=mean(overall.map(r=>num(r.goals_against)!==null && num(r.matches_played)>0 ? num(r.goals_against)/num(r.matches_played) : null).filter(Number.isFinite));
  if(!leagueGF || !leagueGA) return null;
  const homeBase=mean(homeRows.map(r=>num(r.goals_for)!==null && num(r.matches_played)>0 ? num(r.goals_for)/num(r.matches_played) : null).filter(Number.isFinite)) || leagueGF;
  const awayBase=mean(awayRows.map(r=>num(r.goals_for)!==null && num(r.matches_played)>0 ? num(r.goals_for)/num(r.matches_played) : null).filter(Number.isFinite)) || leagueGF;
  const hGP=num(hRow.matches_played)||0, aGP=num(aRow.matches_played)||0;
  const homeGF=rate(hRow,"goals_for",homeBase), homeGA=rate(hRow,"goals_against",leagueGA);
  const awayGF=rate(aRow,"goals_for",awayBase), awayGA=rate(aRow,"goals_against",leagueGA);
  const expHome=Math.max(.15,Math.min(8,.50*homeGF+.30*awayGA+.20*homeBase));
  const expAway=Math.max(.15,Math.min(8,.50*awayGF+.30*homeGA+.20*awayBase));
  const probs=scoreProbabilities(expHome,expAway);
  const favorite=probs.home>probs.away ? "DOMÁCI" : probs.away>probs.home ? "HOSTIA" : "VYROVNANÉ";
  const winnerOdds=flashscore1x2(fixture);
  const markets=[];
  for(const line of LINES){
    const over=overProb(expHome,expAway,line);
    for(const [side,p] of [["OVER",over],["UNDER",1-over]]){
      const fair=1/p;
      const observed=flashscorePrice(fixture,side,line);
      const ev=observed ? (p*observed.odds-1)*100 : null;
      markets.push({
        market:side+" "+line.toFixed(1), side, line,
        probability_pct:round(p*100,2), fair_odds:round(fair,2),
        min_odds:round(fair*MIN_ODDS_FACTOR,2),
        candidate:p>=.50 && hGP>=MIN_TEAM_GAMES && aGP>=MIN_TEAM_GAMES,
        observed_odds:observed?.odds ?? null,
        observed_bookmaker:observed?.bookmaker ?? null,
        observed_odds_scope:observed?.bet_scope ?? null,
        observed_odds_captured_at:fixture.odds?.captured_at ?? null,
        ev_pct:ev===null?null:round(ev,2),
        actual_odds_candidate:Boolean(observed && p>=.50 && hGP>=MIN_TEAM_GAMES && aGP>=MIN_TEAM_GAMES && observed.odds>=fair*MIN_ODDS_FACTOR),
        odds_status:observed?"FLASHSCORE_REGULATION_ODDS_CAPTURED":"NO_MATCHING_REGULATION_ODDS"
      });
    }
  }
  const rankH=num(hOverall.rank), rankA=num(aOverall.rank);
  const ptsH=num(hOverall.points_per_match), ptsA=num(aOverall.points_per_match);
  return {
    model:"HOCKEY_LEAGUE_POWER_AI", status:"PREMATCH_SHADOW",
    standings_captured_at:comp.captured_at || null, season:comp.season || null,
    standings_type:(tables.home?.length && tables.away?.length)?"OVERALL_HOME_AWAY":"OVERALL_FALLBACK",
    expected_home_goals:round(expHome,2), expected_away_goals:round(expAway,2),
    expected_total_goals:round(expHome+expAway,2),
    regulation_1x2:{
      home_win_pct:round(probs.home*100,2),draw_pct:round(probs.draw*100,2),away_win_pct:round(probs.away*100,2),favorite,
      home_fair_odds:round(1/probs.home,2),draw_fair_odds:round(1/probs.draw,2),away_fair_odds:round(1/probs.away,2),
      home_min_odds:round(1/probs.home*MIN_ODDS_FACTOR,2),draw_min_odds:round(1/probs.draw*MIN_ODDS_FACTOR,2),away_min_odds:round(1/probs.away*MIN_ODDS_FACTOR,2),
      home_observed_odds:winnerOdds.home?.odds??null,draw_observed_odds:winnerOdds.draw?.odds??null,away_observed_odds:winnerOdds.away?.odds??null,
      bookmaker:winnerOdds.home?.bookmaker||winnerOdds.away?.bookmaker||winnerOdds.draw?.bookmaker||null
    },
    home_team:{rank:rankH,points_per_match:ptsH,games:hGP,goals_for_per_game:round(homeGF,2),goals_against_per_game:round(homeGA,2)},
    away_team:{rank:rankA,points_per_match:ptsA,games:aGP,goals_for_per_game:round(awayGF,2),goals_against_per_game:round(awayGA,2)},
    data_ready:hGP>=MIN_TEAM_GAMES && aGP>=MIN_TEAM_GAMES, markets
  };
}
const forecasts=previousPredictions.slice();
for(const fixture of upcoming){
  const model=makeForecast(fixture);
  if(!model) continue;
  const existing=forecasts.find(p=>String(p.fixture_id)===String(fixture.source_match_id||fixture.id));
  // Once saved, keep the exact pre-match estimate and odds snapshot immutable.
  if(existing) {
    const refreshedMarkets=(existing.markets||[]).map(oldMarket=>{
      const fresh=model.markets.find(x=>x.market===oldMarket.market);
      if(!fresh || fresh.observed_odds===null || fresh.observed_odds===undefined) return oldMarket;
      return {...oldMarket,observed_odds:fresh.observed_odds,observed_bookmaker:fresh.observed_bookmaker,
        observed_odds_scope:fresh.observed_odds_scope,observed_odds_captured_at:fresh.observed_odds_captured_at,
        ev_pct:fresh.ev_pct,actual_odds_candidate:fresh.actual_odds_candidate,odds_status:fresh.odds_status};
    });
    const index=forecasts.indexOf(existing);
    forecasts[index]={...existing,markets:refreshedMarkets,
      regulation_1x2:{...existing.regulation_1x2,
        home_observed_odds:model.regulation_1x2.home_observed_odds??existing.regulation_1x2?.home_observed_odds??null,
        draw_observed_odds:model.regulation_1x2.draw_observed_odds??existing.regulation_1x2?.draw_observed_odds??null,
        away_observed_odds:model.regulation_1x2.away_observed_odds??existing.regulation_1x2?.away_observed_odds??null,
        bookmaker:model.regulation_1x2.bookmaker??existing.regulation_1x2?.bookmaker??null},
      odds_last_updated_at:fixture.odds?.captured_at||existing.odds_last_updated_at||null};
    continue;
  }
  forecasts.push({
    fixture_id:String(fixture.source_match_id||fixture.id), fixture_name:fixture.name,
    league_slug:fixture.league_slug, league_name:fixture.league_name,
    kickoff:fixture.date, source:"Flashscore", created_at:new Date().toISOString(),
    status:"open", ...model
  });
}
const predMap=new Map();
for(const p of [...previousPredictions,...forecasts]) predMap.set(String(p.fixture_id),p);
const archiveById=new Map(archive.map(m=>[String(m.source_match_id||String(m.id||"").replace(/^flashscore-/,"")),m]));
const ledger=[...predMap.values()].map(p=>{
  const final=archiveById.get(String(p.fixture_id));
  if(!final) return p;
  const markets=(p.markets||[]).map(m=>{
    if(["HIT","MISS"].includes(m.result)) return m;
    const total=num(final.regulation_home_goals)+num(final.regulation_away_goals);
    const hit=m.side==="OVER" ? total>m.line : total<m.line;
    return {...m,result:hit?"HIT":"MISS",regulation_total_goals:total,
      profit_units:m.candidate?(hit?m.min_odds-1:-1):0,
      settlement:"REGULATION_60_MINUTES_ONLY"};
  });
  return {...p,status:"settled",regulation_home_goals:num(final.regulation_home_goals),
    regulation_away_goals:num(final.regulation_away_goals),
    regulation_total_goals:num(final.regulation_home_goals)+num(final.regulation_away_goals),
    settlement:"REGULATION_60_MINUTES_ONLY",markets};
}).slice(-MAX_LEDGER);
const backtest=LINES.flatMap(line=>["OVER","UNDER"].map(side=>{
  const all=ledger.flatMap(p=>(p.markets||[]).filter(m=>m.line===line&&m.side===side&&m.candidate&&["HIT","MISS"].includes(m.result)));
  const hits=all.filter(m=>m.result==="HIT").length;
  const profit=all.reduce((s,m)=>s+Number(m.profit_units||0),0);
  const actual=all.filter(m=>m.actual_odds_candidate && num(m.observed_odds)!==null);
  const actualHits=actual.filter(m=>m.result==="HIT").length;
  const actualProfit=actual.reduce((s,m)=>s+(m.result==="HIT"?Number(m.observed_odds)-1:-1),0);
  return {market:side+" "+line.toFixed(1),line,side,bets:all.length,hits,misses:all.length-hits,
    hit_rate_pct:all.length?round(hits/all.length*100,2):null,
    profit_units:round(profit,2),roi_pct:all.length?round(profit/all.length*100,2):null,
    actual_odds_bets:actual.length,actual_odds_hits:actualHits,
    actual_odds_profit_units:round(actualProfit,2),
    actual_odds_roi_pct:actual.length?round(actualProfit/actual.length*100,2):null,
    status:"SHADOW; MIN-ODDS ROI SIMULATED; ACTUAL-ODDS ROI ONLY WITH CAPTURED PRICE"};
}));
const leagueStats=[...new Set(ledger.map(p=>p.league_slug))].sort().flatMap(slug=>
  backtest.map(stat=>{
    const bets=ledger.filter(p=>p.league_slug===slug).flatMap(p=>(p.markets||[]).filter(m=>m.line===stat.line&&m.side===stat.side&&m.candidate&&["HIT","MISS"].includes(m.result)));
    const hits=bets.filter(m=>m.result==="HIT").length, profit=bets.reduce((s,m)=>s+Number(m.profit_units||0),0);
    const sample=ledger.find(p=>p.league_slug===slug);
    return {league_slug:slug,league_name:sample?.league_name,market:stat.market,bets:bets.length,hits,
      misses:bets.length-hits,profit_units:round(profit,2),
      roi_pct:bets.length?round(profit/bets.length*100,2):null};
  })
);
const payload={
  source:"Flashscore",updated_at:new Date().toISOString(),
  model:"HOCKEY_LEAGUE_POWER_AI",status:"SHADOW_ONLY",
  settlement:"60 minutes / regulation only; overtime and shootout goals excluded",
  stake_units:1,minimum_odds_factor:MIN_ODDS_FACTOR,
  odds_policy:"Flashscore odds are captured where a regulation-time market is available. Model-minimum ROI is simulated; actual-odds ROI is calculated separately only for eligible bets with a captured Flashscore price.",
  standings_updated_at:standingsData.updated_at||null,
  competitions_available:competitions.length,
  forecasts:ledger,ledger,backtest,league_backtest:leagueStats,
  data_quality:{forecast_count:forecasts.length,ledger_count:ledger.length,
    forecasts_with_standings:forecasts.filter(p=>p.data_ready).length,
    forecasts_with_real_odds:forecasts.filter(p=>(p.markets||[]).some(m=>num(m.observed_odds)!==null)).length}
};
await fs.writeFile(FILES.output,JSON.stringify(payload,null,2));
console.log("HOCKEY LEAGUE POWER AI",JSON.stringify({
  competitions:payload.competitions_available,forecasts:forecasts.length,
  settled:ledger.filter(p=>p.status==="settled").length,backtest
}));
