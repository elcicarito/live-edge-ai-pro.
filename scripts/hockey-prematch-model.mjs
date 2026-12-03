import fs from "node:fs/promises";

const ARCHIVE = "data/hockey-flashscore-archive.json";
const UPCOMING = "data/hockey-flashscore-upcoming.json";
const OUTPUT = "data/hockey-flashscore-predictions.json";
const LINES = [4.5, 5.5, 6.5];
const MIN_LEAGUE_HISTORY = 8;
const MIN_PROBABILITY = 0.55;
const MIN_ODDS_FACTOR = 1.05;

const readJson = async (path, fallback) => {
  try { return JSON.parse(await fs.readFile(path, "utf8")); }
  catch { return fallback; }
};
const average = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
const poissonOver = (lambda, line) => {
  const max = Math.floor(line);
  let term = Math.exp(-lambda), cumulative = term;
  for (let k = 1; k <= max; k++) { term *= lambda / k; cumulative += term; }
  return Math.max(0.001, Math.min(0.999, 1 - cumulative));
};
const key = value => String(value || "").trim().toLocaleLowerCase();
const validFinished = match =>
  match?.status === "finished" &&
  match.final_result_confirmed === true &&
  Number.isFinite(Number(match.regulation_total_goals)) &&
  Number.isFinite(Date.parse(match.date || ""));

function addToHistory(match, leagueHistory, teamHistory) {
  const total = Number(match.regulation_total_goals);
  const league = String(match.league_slug || "unknown");
  if (!leagueHistory.has(league)) leagueHistory.set(league, []);
  leagueHistory.get(league).push(total);
  for (const teamName of [match.home?.name, match.away?.name]) {
    const team = key(teamName);
    if (!team) continue;
    if (!teamHistory.has(team)) teamHistory.set(team, []);
    teamHistory.get(team).push(total);
  }
}
function estimate(match, leagueHistory, teamHistory) {
  const league = leagueHistory.get(String(match.league_slug || "unknown")) || [];
  if (league.length < MIN_LEAGUE_HISTORY) return null;
  const leagueMean = average(league);
  const homeHistory = (teamHistory.get(key(match.home?.name)) || []).slice(-5);
  const awayHistory = (teamHistory.get(key(match.away?.name)) || []).slice(-5);
  const homeMean = homeHistory.length ? average(homeHistory) : leagueMean;
  const awayMean = awayHistory.length ? average(awayHistory) : leagueMean;
  const expectedTotal = 0.5 * leagueMean + 0.25 * homeMean + 0.25 * awayMean;
  return {
    expected_total_goals: Number(expectedTotal.toFixed(3)),
    league_history_matches: league.length,
    home_team_history_matches: (teamHistory.get(key(match.home?.name)) || []).length,
    away_team_history_matches: (teamHistory.get(key(match.away?.name)) || []).length,
    markets: LINES.map(line => {
      const probability = poissonOver(expectedTotal, line);
      const fairOdds = 1 / probability;
      return {
        market: `OVER ${line.toFixed(1)}`,
        line,
        probability: Number(probability.toFixed(5)),
        probability_pct: Number((probability * 100).toFixed(2)),
        fair_odds: Number(fairOdds.toFixed(3)),
        min_odds: Number((fairOdds * MIN_ODDS_FACTOR).toFixed(3)),
        candidate: probability >= MIN_PROBABILITY
      };
    })
  };
}

const archiveData = await readJson(ARCHIVE, { matches: [] });
const archive = Array.isArray(archiveData) ? archiveData : (archiveData.matches || []);
const finished = archive.filter(validFinished).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
const leagueHistory = new Map(), teamHistory = new Map();
const backtest = Object.fromEntries(LINES.map(line => [line, {
  line, eligible: 0, bets: 0, hits: 0, misses: 0, profit_units: 0
}]));

for (const match of finished) {
  const prediction = estimate(match, leagueHistory, teamHistory);
  if (prediction) {
    for (const market of prediction.markets) {
      const row = backtest[market.line];
      row.eligible++;
      if (!market.candidate) continue;
      row.bets++;
      const hit = Number(match.regulation_total_goals) > market.line;
      if (hit) { row.hits++; row.profit_units += market.min_odds - 1; }
      else { row.misses++; row.profit_units -= 1; }
    }
  }
  addToHistory(match, leagueHistory, teamHistory);
}
for (const row of Object.values(backtest)) {
  row.hit_rate_pct = row.bets ? Number((row.hits / row.bets * 100).toFixed(2)) : null;
  row.roi_pct = row.bets ? Number((row.profit_units / row.bets * 100).toFixed(2)) : null;
  row.profit_units = Number(row.profit_units.toFixed(3));
}

const upcomingData = await readJson(UPCOMING, { matches: [] });
const upcoming = (Array.isArray(upcomingData) ? upcomingData : (upcomingData.matches || []))
  .filter(match => Date.parse(match.date || "") > Date.now())
  .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));

const previous = await readJson(OUTPUT, { predictions: [] });
const ledger = new Map((previous.predictions || []).map(item => [String(item.fixture_id), item]));
const finishedById = new Map(finished.map(match => [String(match.source_match_id || match.id), match]));
let newlyAdded = 0, settledNow = 0;

// Settle old locked predictions from the regulation-time result only.
for (const item of ledger.values()) {
  if (item.status === "settled") continue;
  const result = finishedById.get(String(item.fixture_id));
  if (!result || !Number.isFinite(Number(result.regulation_total_goals))) continue;
  item.status = "settled";
  item.settled_at = new Date().toISOString();
  item.regulation_total_goals = Number(result.regulation_total_goals);
  for (const market of item.markets || []) {
    const hit = item.regulation_total_goals > market.line;
    market.result = hit ? "HIT" : "MISS";
    market.profit_units = Number((hit ? market.min_odds - 1 : -1).toFixed(3));
  }
  settledNow++;
}

// Create one immutable forecast per upcoming fixture. Never rewrite its
// probability or minimum odds on later collector runs.
for (const fixture of upcoming) {
  const fixtureId = String(fixture.source_match_id || fixture.id || "");
  if (!fixtureId || ledger.has(fixtureId)) continue;
  const kickoff = Date.parse(fixture.date || "");
  const prior = finished.filter(match => Date.parse(match.date) < kickoff);
  const priorLeague = new Map(), priorTeams = new Map();
  for (const match of prior) addToHistory(match, priorLeague, priorTeams);
  const model = estimate(fixture, priorLeague, priorTeams);
  ledger.set(fixtureId, {
    fixture_id: fixtureId,
    fixture_name: fixture.name || `${fixture.home?.name || "?"} – ${fixture.away?.name || "?"}`,
    league_slug: fixture.league_slug || "unknown",
    league_name: fixture.league_name || fixture.league_slug || "Hokej",
    kickoff: fixture.date,
    source: "Flashscore",
    model_version: "HOCKEY_PREMATCH_BASELINE_1",
    created_at: new Date().toISOString(),
    status: model ? "open" : "insufficient_history",
    expected_total_goals: model?.expected_total_goals ?? null,
    history: model ? {
      league_matches: model.league_history_matches,
      home_team_matches: model.home_team_history_matches,
      away_team_matches: model.away_team_history_matches
    } : null,
    markets: model?.markets || []
  });
  newlyAdded++;
}

const predictions = [...ledger.values()].sort((a, b) => Date.parse(a.kickoff || 0) - Date.parse(b.kickoff || 0));
const settled = predictions.filter(item => item.status === "settled");
const simulatedProfit = settled.flatMap(item => item.markets || []).filter(market => market.result)
  .reduce((sum, market) => sum + Number(market.profit_units || 0), 0);
const settledBets = settled.flatMap(item => item.markets || []).filter(market => market.result).length;
const payload = {
  source: "Flashscore",
  updated_at: new Date().toISOString(),
  model_version: "HOCKEY_PREMATCH_BASELINE_1",
  method: "Chronological walk-forward Poisson baseline using only earlier regulation-time match totals, league averages and each team's previous five match totals.",
  policy: {
    minimum_league_history: MIN_LEAGUE_HISTORY,
    candidate_probability_pct: MIN_PROBABILITY * 100,
    minimum_odds_factor: MIN_ODDS_FACTOR,
    stake_units: 1,
    regulation_time_only: true,
    odds_note: "Minimum odds are theoretical model prices (fair odds × 1.05), not historical bookmaker quotes."
  },
  archive: {
    source: archiveData.source || "Flashscore",
    total_rows: archive.length,
    finished_confirmed: finished.length,
    first_match: finished[0]?.date || null,
    last_match: finished.at(-1)?.date || null
  },
  backtest: Object.values(backtest),
  upcoming_count: upcoming.length,
  predictions: predictions.slice(-3000),
  ledger_summary: {
    fixtures: predictions.length,
    open: predictions.filter(item => item.status === "open").length,
    insufficient_history: predictions.filter(item => item.status === "insufficient_history").length,
    settled_fixtures: settled.length,
    settled_bets: settledBets,
    simulated_profit_units: Number(simulatedProfit.toFixed(3)),
    simulated_roi_pct: settledBets ? Number((simulatedProfit / settledBets * 100).toFixed(2)) : null,
    newly_added: newlyAdded,
    newly_settled: settledNow
  }
};
await fs.writeFile(OUTPUT, JSON.stringify(payload, null, 2));
console.log("HOCKEY PREMATCH MODEL:", JSON.stringify({
  archive_matches: finished.length,
  upcoming_fixtures: upcoming.length,
  backtest: payload.backtest,
  ledger: payload.ledger_summary
}));
