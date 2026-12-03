import fs from "node:fs/promises";

const ARCHIVE = "data/hockey-flashscore-archive.json";
const OUTPUT = "data/hockey-flashscore-predictions.json";
const LINES = [4.5, 5.5, 6.5];
const MIN_LEAGUE_MATCHES = 12;
const MIN_TEAM_MATCHES = 3;
const MIN_ODDS_EDGE = 1.05;
const MIN_CANDIDATE_PROBABILITY = 0.55;
const MAX_PREDICTIONS = 3000;

const source = JSON.parse(await fs.readFile(ARCHIVE, "utf8"));
const all = (Array.isArray(source) ? source : source.matches || [])
  .filter(m => m?.final_result_confirmed === true &&
    Number.isFinite(Number(m.regulation_home_goals)) &&
    Number.isFinite(Number(m.regulation_away_goals)) &&
    Number.isFinite(Date.parse(m.date || "")) &&
    m.home?.name && m.away?.name)
  .map(m => ({...m, dateMs: Date.parse(m.date),
    hg: Number(m.regulation_home_goals), ag: Number(m.regulation_away_goals)}))
  .sort((a,b) => a.dateMs-b.dateMs);

const key = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const mean = xs => xs.length ? xs.reduce((a,b)=>a+b,0)/xs.length : 0;
const poissonOver = (lambda,line) => {
  const max = Math.floor(line);
  let term=Math.exp(-lambda), cdf=term;
  for(let k=1;k<=max;k++){term*=lambda/k;cdf+=term;}
  return Math.max(.001,Math.min(.999,1-cdf));
};
const league = new Map(), teams = new Map();
const add = m => {
  const lk=String(m.league_slug||"unknown");
  if(!league.has(lk)) league.set(lk,[]);
  league.get(lk).push(m.hg+m.ag);
  for(const [team,scored,conceded] of [[m.home?.name,m.hg,m.ag],[m.away?.name,m.ag,m.hg]]) {
    const tk=key(team); if(!tk) continue;
    if(!teams.has(tk)) teams.set(tk,[]);
    teams.get(tk).push({scored,conceded,total:scored+conceded});
  }
};
const predict = m => {
  const lh=league.get(String(m.league_slug||"unknown"))||[];
  if(lh.length<MIN_LEAGUE_MATCHES) return null;
  const leagueTotal=mean(lh);
  const h=(teams.get(key(m.home?.name))||[]).slice(-10);
  const a=(teams.get(key(m.away?.name))||[]).slice(-10);
  const leagueTeam=leagueTotal/2;
  const homeAttack=h.length>=MIN_TEAM_MATCHES?mean(h.map(x=>x.scored)):leagueTeam;
  const homeDefence=h.length>=MIN_TEAM_MATCHES?mean(h.map(x=>x.conceded)):leagueTeam;
  const awayAttack=a.length>=MIN_TEAM_MATCHES?mean(a.map(x=>x.scored)):leagueTeam;
  const awayDefence=a.length>=MIN_TEAM_MATCHES?mean(a.map(x=>x.conceded)):leagueTeam;
  const expectedHome=.55*((homeAttack+awayDefence)/2)+.45*leagueTeam;
  const expectedAway=.55*((awayAttack+homeDefence)/2)+.45*leagueTeam;
  const expectedTotal=expectedHome+expectedAway;
  return {
    expected_home_goals:+expectedHome.toFixed(3),
    expected_away_goals:+expectedAway.toFixed(3),
    expected_total_goals:+expectedTotal.toFixed(3),
    league_history_matches:lh.length,
    home_team_history_matches:h.length,
    away_team_history_matches:a.length,
    markets:LINES.map(line=>{
      const p=poissonOver(expectedTotal,line), fair=1/p, min=fair*MIN_ODDS_EDGE;
      return {market:"OVER "+line.toFixed(1),line,probability_pct:+(p*100).toFixed(2),
        fair_odds:+fair.toFixed(3),min_odds:+min.toFixed(3),
        candidate:p>=MIN_CANDIDATE_PROBABILITY};
    })
  };
};

const predictions=[];
const audit=Object.fromEntries(LINES.map(line=>[line,{line,eligible:0,bets:0,hits:0,misses:0,profit_units:0}]));
let skipped=0;
for(let i=0;i<all.length;) {
  let j=i+1;
  while(j<all.length && all[j].dateMs===all[i].dateMs) j++;
  // All matches at the same timestamp are predicted before any result at that timestamp is added.
  for(let k=i;k<j;k++) {
    const m=all[k], model=predict(m);
    if(!model){skipped++;continue;}
    const total=m.hg+m.ag;
    const row={fixture_id:String(m.source_match_id||m.id),date:m.date,
      fixture_name:m.name||m.home.name+" – "+m.away.name,
      league_slug:m.league_slug||"unknown",league_name:m.league_name||m.league_slug||"Hokej",
      home:m.home.name,away:m.away.name,regulation_home_goals:m.hg,
      regulation_away_goals:m.ag,regulation_total_goals:total,
      expected_home_goals:model.expected_home_goals,expected_away_goals:model.expected_away_goals,
      expected_total_goals:model.expected_total_goals,history:{
        league_matches:model.league_history_matches,
        home_team_matches:model.home_team_history_matches,
        away_team_matches:model.away_team_history_matches
      },
      markets:model.markets.map(x=>({...x,result:total>x.line?"HIT":"MISS",
        profit_units:+((total>x.line?x.min_odds-1:-1)).toFixed(3)}))};
    predictions.push(row);
    for(const market of row.markets) {
      const r=audit[market.line]; r.eligible++;
      if(!market.candidate) continue;
      r.bets++;
      if(market.result==="HIT"){r.hits++;r.profit_units+=market.profit_units;}
      else {r.misses++;r.profit_units-=1;}
    }
  }
  for(let k=i;k<j;k++) add(all[k]);
  i=j;
}
for(const r of Object.values(audit)) {
  r.hit_rate_pct=r.bets?+(r.hits/r.bets*100).toFixed(2):null;
  r.roi_pct=r.bets?+(r.profit_units/r.bets*100).toFixed(2):null;
  r.profit_units=+r.profit_units.toFixed(3);
}
const payload={
  source:"Flashscore",
  updated_at:new Date().toISOString(),
  model_version:"HOCKEY_PREMATCH_WF_1",
  method:"Chronological walk-forward Poisson model. Only earlier confirmed regulation-time results; same-timestamp matches are grouped to prevent leakage. League scoring baseline plus each team's last 10 goals-for/goals-against.",
  policy:{minimum_league_history:MIN_LEAGUE_MATCHES,minimum_team_history_for_team_adjustment:MIN_TEAM_MATCHES,
    candidate_probability_pct:MIN_CANDIDATE_PROBABILITY*100,minimum_odds_factor:MIN_ODDS_EDGE,
    stake_units:1,settlement:"60 minutes / regulation only; overtime and shootout goals excluded",
    odds_note:"Fair and minimum odds are model-derived reference prices, not historical bookmaker odds. ROI is a simulated flat 1-unit return at minimum odds."},
  archive:{total_rows:(Array.isArray(source)?source:source.matches||[]).length,
    finished_confirmed:all.length,first_match:all[0]?.date||null,last_match:all.at(-1)?.date||null,
    predictions_generated:predictions.length,skipped_insufficient_history:skipped},
  backtest:Object.values(audit),
  predictions:predictions.slice(-MAX_PREDICTIONS)
};
await fs.writeFile(OUTPUT,JSON.stringify(payload,null,2));
console.log("HOCKEY PREMATCH WALK-FORWARD",JSON.stringify({archive:payload.archive,backtest:payload.backtest,output:OUTPUT}));
