import fs from "node:fs/promises";

const ARCHIVE = "data/hockey-flashscore-archive.json";
const UPCOMING = "data/hockey-flashscore-upcoming.json";
const LIVE_CURRENT = "data/hockey-flashscore-current.json";
const STANDINGS = "data/hockey-flashscore-standings.json";
const OUTPUT = "data/hockey-flashscore-predictions.json";
const readJsonOr = async (path, fallback) => {
  try { return JSON.parse(await fs.readFile(path, "utf8")); } catch { return fallback; }
};
// The previous output is the immutable source for fixtures that have crossed
// kickoff. Never calculate a new PREMATCH price from a live score.
const LINES = [4.5, 5.5, 6.5];
const MIN_LEAGUE_MATCHES = 12;
const TEAM_WINDOW = 10;
const LEAGUE_WEIGHT = 0.75;
const TEAM_WEIGHT = 0.25;
const MIN_ODDS_EDGE = 1.10;
const MIN_CANDIDATE_PROBABILITY = 0.40;
const MIN_TRAIN_BETS = 150;
const MIN_VALIDATION_BETS = 75;
const MIN_COMBINED_BETS = 200;
const MIN_SPLIT_ROI = 2;
// League-level approval is intentionally lower than the pooled legacy audit,
// but still requires meaningful chronological samples in both train and validation.
const MIN_LEAGUE_TRAIN_BETS = 80;
const MIN_LEAGUE_VALIDATION_BETS = 35;
const MIN_LEAGUE_COMBINED_BETS = 120;
const MIN_LEAGUE_SPLIT_ROI = 2;
const MAX_PREDICTIONS = 3000;

const archiveSource = JSON.parse(await fs.readFile(ARCHIVE, "utf8"));
const upcomingSource = JSON.parse(await fs.readFile(UPCOMING, "utf8"));
const previousOutput = await readJsonOr(OUTPUT, {});
const liveCurrentSource = await readJsonOr(LIVE_CURRENT, { matches: [] });
const standingsSource = await readJsonOr(STANDINGS, { competitions: [] });
const standingsCompetitions = Array.isArray(standingsSource.competitions) ? standingsSource.competitions : [];
const previousPredictions = Array.isArray(previousOutput.predictions) ? previousOutput.predictions : [];
const archiveRows = (Array.isArray(archiveSource) ? archiveSource : archiveSource.matches || [])
  .filter(m => m?.final_result_confirmed === true &&
    Number.isFinite(Number(m.regulation_home_goals)) &&
    Number.isFinite(Number(m.regulation_away_goals)) &&
    Number.isFinite(Date.parse(m.date || "")) &&
    m.home?.name && m.away?.name)
  .map(m => ({
    ...m,
    dateMs: Date.parse(m.date),
    hg: Number(m.regulation_home_goals),
    ag: Number(m.regulation_away_goals),
    total: Number(m.regulation_home_goals) + Number(m.regulation_away_goals)
  }))
  .sort((a, b) => a.dateMs - b.dateMs);

const upcomingRows = (Array.isArray(upcomingSource) ? upcomingSource : upcomingSource.matches || [])
  .filter(m => Number.isFinite(Date.parse(m.kickoff || m.date || "")) && m.home?.name && m.away?.name)
  .map(m => ({ ...m, dateMs: Date.parse(m.kickoff || m.date) }))
  .sort((a, b) => a.dateMs - b.dateMs);

const key = value => String(value || "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const mean = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
const pct = value => Number((value * 100).toFixed(2));
const round = (value, digits = 3) => Number(value.toFixed(digits));

// WF7 shadow: Poisson distribution from league-isolated expected home/away goals.
// This is evaluated beside WF6 and cannot affect production candidates.
function poissonPmf(k, lambda) {
  let factorial = 1;
  for (let i = 2; i <= k; i++) factorial *= i;
  return Math.exp(-lambda) * Math.pow(lambda, k) / factorial;
}
function poissonOverProbability(expectedHome, expectedAway, line) {
  const lambda = Math.max(0.05, expectedHome + expectedAway);
  const maxGoals = 20;
  let underOrEqual = 0;
  for (let goals = 0; goals <= Math.floor(line); goals++) {
    // Convolution of independent home and away Poisson goal counts.
    let probability = 0;
    for (let homeGoals = 0; homeGoals <= goals; homeGoals++) {
      probability += poissonPmf(homeGoals, expectedHome) * poissonPmf(goals - homeGoals, expectedAway);
    }
    underOrEqual += probability;
  }
  return Math.max(0.001, Math.min(0.999, 1 - underOrEqual));
}

const leagueHistory = new Map();
const teamHistory = new Map();

function addResult(match) {
  const leagueKey = String(match.league_slug || "unknown");
  if (!leagueHistory.has(leagueKey)) leagueHistory.set(leagueKey, []);
  leagueHistory.get(leagueKey).push(match.total);

  for (const [team, scored, conceded] of [
    [match.home?.name, match.hg, match.ag],
    [match.away?.name, match.ag, match.hg]
  ]) {
    const teamKey = `${leagueKey}::${key(team)}`;
    if (!teamKey) continue;
    if (!teamHistory.has(teamKey)) teamHistory.set(teamKey, []);
    teamHistory.get(teamKey).push({ scored, conceded, total: scored + conceded });
  }
}

function predict(match) {
  const league = leagueHistory.get(String(match.league_slug || "unknown")) || [];
  if (league.length < MIN_LEAGUE_MATCHES) return null;

  const leagueTotal = mean(league);
  const leagueTeamGoals = leagueTotal / 2;
  const leagueTeamPrefix = String(match.league_slug || "unknown") + "::";
  const homeHistory = (teamHistory.get(leagueTeamPrefix + key(match.home?.name)) || []).slice(-TEAM_WINDOW);
  const awayHistory = (teamHistory.get(leagueTeamPrefix + key(match.away?.name)) || []).slice(-TEAM_WINDOW);

  const homeAttackRaw = homeHistory.length >= 3 ? mean(homeHistory.map(x => x.scored)) : leagueTeamGoals;
  const homeDefenceRaw = homeHistory.length >= 3 ? mean(homeHistory.map(x => x.conceded)) : leagueTeamGoals;
  const awayAttackRaw = awayHistory.length >= 3 ? mean(awayHistory.map(x => x.scored)) : leagueTeamGoals;
  const awayDefenceRaw = awayHistory.length >= 3 ? mean(awayHistory.map(x => x.conceded)) : leagueTeamGoals;
  const expectedHome = 0.55 * ((homeAttackRaw + awayDefenceRaw) / 2) + 0.45 * leagueTeamGoals;
  const expectedAway = 0.55 * ((awayAttackRaw + homeDefenceRaw) / 2) + 0.45 * leagueTeamGoals;

  const markets = LINES.map(line => {
    const wf7Probability = poissonOverProbability(expectedHome, expectedAway, line);
    const wf7FairOdds = 1 / wf7Probability;
    const wf7MinOdds = round(wf7FairOdds * MIN_ODDS_EDGE);
    const leagueProbability = league.filter(total => total > line).length / league.length;
    const teamTotals = [...homeHistory.map(x => x.total), ...awayHistory.map(x => x.total)];
    const teamProbability = teamTotals.length
      ? teamTotals.filter(total => total > line).length / teamTotals.length
      : leagueProbability;
    const probability = Math.max(0.001, Math.min(0.999,
      LEAGUE_WEIGHT * leagueProbability + TEAM_WEIGHT * teamProbability));
    const fairOdds = 1 / probability;
    const minOdds = round(fairOdds * MIN_ODDS_EDGE);
    return {
      market: "OVER " + line.toFixed(1),
      line,
      probability_pct: pct(probability),
      fair_odds: round(fairOdds),
      min_odds: minOdds,
      candidate: probability > MIN_CANDIDATE_PROBABILITY,
      threshold_passed: probability > MIN_CANDIDATE_PROBABILITY,
      league_probability_pct: pct(leagueProbability),
      team_probability_pct: pct(teamProbability),
      wf7_probability_pct: pct(wf7Probability),
      wf7_fair_odds: round(wf7FairOdds),
      wf7_min_odds: wf7MinOdds,
      wf7_candidate: wf7Probability > MIN_CANDIDATE_PROBABILITY
    };
  });

  return {
    expected_home_goals: round(expectedHome),
    expected_away_goals: round(expectedAway),
    expected_total_goals: round(expectedHome + expectedAway),
    history: {
      league_matches: league.length,
      home_team_matches: homeHistory.length,
      away_team_matches: awayHistory.length
    },
    markets
  };
}

const historicalPredictions = [];
let skippedInsufficientHistory = 0;
for (let i = 0; i < archiveRows.length;) {
  let j = i + 1;
  while (j < archiveRows.length && archiveRows[j].dateMs === archiveRows[i].dateMs) j++;

  // Predict every match at a shared kickoff before adding any result from that timestamp.
  for (let k = i; k < j; k++) {
    const match = archiveRows[k];
    const model = predict(match);
    if (!model) {
      skippedInsufficientHistory++;
      continue;
    }
    const markets = model.markets.map(market => {
      const hit = match.total > market.line;
      return {
        ...market,
        result: hit ? "HIT" : "MISS",
        profit_units: market.candidate ? (hit ? round(market.min_odds - 1) : -1) : 0
      };
    });
    historicalPredictions.push({
      fixture_id: String(match.source_match_id || match.id),
      date: match.date,
      fixture_name: match.name || match.home.name + " – " + match.away.name,
      league_slug: match.league_slug || "unknown",
      league_name: match.league_name || match.league_slug || "Hokej",
      home: match.home.name,
      away: match.away.name,
      regulation_home_goals: match.hg,
      regulation_away_goals: match.ag,
      regulation_total_goals: match.total,
      expected_home_goals: model?.expected_home_goals ?? wf8?.expected_home_goals ?? null,
      expected_away_goals: model?.expected_away_goals ?? wf8?.expected_away_goals ?? null,
      expected_total_goals: model?.expected_total_goals ?? wf8?.expected_total_goals ?? null,
      history: model?.history ?? null,
    wf8_shadow: wf8,
      markets
    });
  }

  for (let k = i; k < j; k++) addResult(archiveRows[k]);
  i = j;
}

function splitBoundaries(rows) {
  const groups = [];
  for (const row of rows) {
    const time = Number.isFinite(row.dateMs) ? row.dateMs : Date.parse(row.date);
    const last = groups[groups.length - 1];
    if (last && last.time === time) last.count++;
    else groups.push({ time, count: 1 });
  }
  const total = rows.length;
  const trainTarget = Math.floor(total * 0.60);
  const validationTarget = Math.floor(total * 0.80);
  let cumulative = 0, validationStart = null, holdoutStart = null;
  for (const group of groups) {
    if (validationStart === null && cumulative >= trainTarget) validationStart = group.time;
    if (holdoutStart === null && cumulative >= validationTarget) holdoutStart = group.time;
    cumulative += group.count;
  }
  return { validationStart, holdoutStart };
}

const splits = splitBoundaries(archiveRows);
const splitsByLeague = new Map(
  [...new Set(archiveRows.map(row => String(row.league_slug || "unknown")))]
    .map(slug => [slug, splitBoundaries(archiveRows.filter(row => String(row.league_slug || "unknown") === slug))])
);
function periodFor(row) {
  const time = Date.parse(row.date);
  const split = splitsByLeague.get(String(row.league_slug || "unknown")) || splits;
  if (time < split.validationStart) return "train";
  if (time < split.holdoutStart) return "validation";
  return "holdout";
}

const backtest = LINES.map(line => {
  const stats = {
    line, eligible: historicalPredictions.length, bets: 0, hits: 0, misses: 0,
    profit_units: 0, train_bets: 0, train_profit: 0,
    validation_bets: 0, validation_profit: 0,
    holdout_bets: 0, holdout_profit: 0
  };

  for (const row of historicalPredictions) {
    const market = row.markets.find(x => x.line === line);
    if (!market?.candidate) continue;
    stats.bets++;
    const hit = market.result === "HIT";
    if (hit) stats.hits++; else stats.misses++;
    stats.profit_units += market.profit_units;

    const period = periodFor(row);
    stats[period + "_bets"]++;
    stats[period + "_profit"] += market.profit_units;
  }

  stats.hit_rate_pct = stats.bets ? round(stats.hits / stats.bets * 100, 2) : null;
  stats.roi_pct = stats.bets ? round(stats.profit_units / stats.bets * 100, 2) : null;
  for (const period of ["train", "validation", "holdout"]) {
    const bets = stats[period + "_bets"];
    stats[period + "_roi_pct"] = bets ? round(stats[period + "_profit"] / bets * 100, 2) : null;
    delete stats[period + "_profit"];
  }
  stats.approved =
    stats.train_bets >= MIN_TRAIN_BETS &&
    stats.validation_bets >= MIN_VALIDATION_BETS &&
    stats.train_bets + stats.validation_bets >= MIN_COMBINED_BETS &&
    stats.train_roi_pct >= MIN_SPLIT_ROI &&
    stats.validation_roi_pct >= MIN_SPLIT_ROI;
  stats.profit_units = round(stats.profit_units);
  return stats;
});

// Independent approval and ROI for every league and market. No league borrows
// another league's team form, scoring baseline, validation split or approval.
const leagueBacktest = [...new Set(historicalPredictions.map(row => row.league_slug))]
  .sort()
  .flatMap(slug => {
    const rows = historicalPredictions.filter(row => row.league_slug === slug);
    const leagueName = rows[0]?.league_name || slug;
    return LINES.map(line => {
      const stats = {
        league_slug: slug, league_name: leagueName, line,
        eligible: rows.length, bets: 0, hits: 0, misses: 0, profit_units: 0,
        train_bets: 0, train_profit: 0,
        validation_bets: 0, validation_profit: 0,
        holdout_bets: 0, holdout_profit: 0
      };
      for (const row of rows) {
        const market = row.markets.find(item => item.line === line);
        if (!market?.candidate) continue;
        stats.bets++;
        if (market.result === "HIT") stats.hits++; else stats.misses++;
        stats.profit_units += market.profit_units;
        const period = periodFor(row);
        stats[period + "_bets"]++;
        stats[period + "_profit"] += market.profit_units;
      }
      stats.hit_rate_pct = stats.bets ? round(stats.hits / stats.bets * 100, 2) : null;
      stats.roi_pct = stats.bets ? round(stats.profit_units / stats.bets * 100, 2) : null;
      for (const period of ["train", "validation", "holdout"]) {
        const bets = stats[period + "_bets"];
        stats[period + "_roi_pct"] = bets ? round(stats[period + "_profit"] / bets * 100, 2) : null;
        delete stats[period + "_profit"];
      }
      stats.approved =
        stats.train_bets >= MIN_LEAGUE_TRAIN_BETS &&
        stats.validation_bets >= MIN_LEAGUE_VALIDATION_BETS &&
        stats.train_bets + stats.validation_bets >= MIN_LEAGUE_COMBINED_BETS &&
        stats.train_roi_pct >= MIN_LEAGUE_SPLIT_ROI &&
        stats.validation_roi_pct >= MIN_LEAGUE_SPLIT_ROI;
      stats.profit_units = round(stats.profit_units);
      return stats;
    });
  });
// WF7 shadow backtest: same chronological predictions and flat 1u settlement,
 // but probabilities come from a Poisson goal distribution. No promotion logic
 // can read the final holdout segment.
function buildShadowStats(rows, leagueSlug = null, leagueName = null) {
  return LINES.map(line => {
    const stats = {
      ...(leagueSlug ? { league_slug: leagueSlug, league_name: leagueName } : {}),
      line, eligible: rows.length, bets: 0, hits: 0, misses: 0, profit_units: 0,
      train_bets: 0, train_profit: 0, validation_bets: 0, validation_profit: 0,
      holdout_bets: 0, holdout_profit: 0
    };
    for (const row of rows) {
      const market = row.markets.find(item => item.line === line);
      if (!market?.wf7_candidate) continue;
      stats.bets++;
      const hit = market.result === "HIT";
      if (hit) stats.hits++; else stats.misses++;
      stats.profit_units += hit ? market.wf7_min_odds - 1 : -1;
      const period = periodFor(row);
      stats[period + "_bets"]++;
      stats[period + "_profit"] += hit ? market.wf7_min_odds - 1 : -1;
    }
    stats.hit_rate_pct = stats.bets ? round(stats.hits / stats.bets * 100, 2) : null;
    stats.roi_pct = stats.bets ? round(stats.profit_units / stats.bets * 100, 2) : null;
    for (const period of ["train", "validation", "holdout"]) {
      const bets = stats[period + "_bets"];
      stats[period + "_roi_pct"] = bets ? round(stats[period + "_profit"] / bets * 100, 2) : null;
      delete stats[period + "_profit"];
    }
    stats.approved_for_shadow_review = Boolean(leagueSlug) &&
      stats.train_bets >= MIN_LEAGUE_TRAIN_BETS &&
      stats.validation_bets >= MIN_LEAGUE_VALIDATION_BETS &&
      stats.train_bets + stats.validation_bets >= MIN_LEAGUE_COMBINED_BETS &&
      stats.train_roi_pct >= MIN_LEAGUE_SPLIT_ROI &&
      stats.validation_roi_pct >= MIN_LEAGUE_SPLIT_ROI;
    stats.profit_units = round(stats.profit_units);
    return stats;
  });
}
const wf7Backtest = buildShadowStats(historicalPredictions);
const wf7LeagueBacktest = [...new Set(historicalPredictions.map(row => row.league_slug))]
  .sort().flatMap(slug => {
    const rows = historicalPredictions.filter(row => row.league_slug === slug);
    return buildShadowStats(rows, slug, rows[0]?.league_name || slug);
  });

// Probability calibration is measured on every historical prediction, not only
// selected bets. This prevents candidate filtering from hiding over/under-confidence.
function calibrationStats(rows, line, period = null) {
  const observations = rows
    .filter(row => !period || periodFor(row) === period)
    .map(row => {
      const market = row.markets.find(item => item.line === line);
      return market ? {
        p: Math.max(0.001, Math.min(0.999, Number(market.wf7_probability_pct) / 100)),
        y: market.result === "HIT" ? 1 : 0
      } : null;
    })
    .filter(item => item && Number.isFinite(item.p));
  if (!observations.length) return { samples: 0, brier_score: null, log_loss: null, calibration_bins: [] };
  const brier = mean(observations.map(item => (item.p - item.y) ** 2));
  const logLoss = mean(observations.map(item => -(item.y * Math.log(item.p) + (1 - item.y) * Math.log(1 - item.p))));
  const bins = Array.from({ length: 10 }, (_, index) => {
    const low = index / 10;
    const high = (index + 1) / 10;
    const values = observations.filter(item => item.p >= low && (index === 9 ? item.p <= high : item.p < high));
    return values.length ? {
      range: (low * 100).toFixed(0) + "-" + (high * 100).toFixed(0) + "%",
      samples: values.length,
      mean_predicted_pct: round(mean(values.map(item => item.p)) * 100, 2),
      observed_hit_pct: round(mean(values.map(item => item.y)) * 100, 2)
    } : null;
  }).filter(Boolean);
  return {
    samples: observations.length,
    brier_score: round(brier, 5),
    log_loss: round(logLoss, 5),
    calibration_bins: bins
  };
}
const wf7Calibration = LINES.map(line => ({
  line,
  all: calibrationStats(historicalPredictions, line),
  train: calibrationStats(historicalPredictions, line, "train"),
  validation: calibrationStats(historicalPredictions, line, "validation"),
  holdout: calibrationStats(historicalPredictions, line, "holdout")
}));
const wf7LeagueCalibration = [...new Set(historicalPredictions.map(row => row.league_slug))]
  .sort().flatMap(slug => {
    const rows = historicalPredictions.filter(row => row.league_slug === slug);
    return LINES.map(line => ({
      league_slug: slug,
      league_name: rows[0]?.league_name || slug,
      line,
      all: calibrationStats(rows, line),
      train: calibrationStats(rows, line, "train"),
      validation: calibrationStats(rows, line, "validation"),
      holdout: calibrationStats(rows, line, "holdout")
    }));
  });

// WF8 Team Strength AI is prospective shadow-only. Current standings are never
// backfilled into historical fixtures; only future fixtures receive WF8 forecasts.
const standingsKey = value => String(value || "").normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const numberOrNull = value => { const n = Number(value); return Number.isFinite(n) ? n : null; };
function findStandingRow(rows, teamName) {
  const wanted = standingsKey(teamName);
  return (Array.isArray(rows) ? rows : []).find(row => standingsKey(row?.team?.name || row?.team_name || row?.name) === wanted) || null;
}
function standingRate(row, baseline, field, gamesField = "matches_played", priorGames = 5) {
  const games = numberOrNull(row?.[gamesField]);
  const goals = numberOrNull(row?.[field]);
  if (games === null || goals === null || games < 1) return { rate: baseline, games: 0, available: false };
  return { rate: (goals + baseline * priorGames) / (games + priorGames), games, available: true };
}
function buildWf8(match) {
  const slug = String(match.league_slug || "unknown");
  const competition = standingsCompetitions.find(item => String(item.league_slug) === slug && (!match.competition_link || item.tournament_link === match.competition_link))
    || standingsCompetitions.find(item => String(item.league_slug) === slug);
  if (!competition) return null;
  const tables = competition.standings_by_type || { overall: competition.standings || [] };
  const overall = tables.overall || competition.standings || [];
  const homeTable = tables.home || overall;
  const awayTable = tables.away || overall;
  const homeOverall = findStandingRow(overall, match.home?.name);
  const awayOverall = findStandingRow(overall, match.away?.name);
  const homeSplitRow = findStandingRow(homeTable, match.home?.name);
  const awaySplitRow = findStandingRow(awayTable, match.away?.name);
  const homeRow = homeSplitRow || homeOverall;
  const awayRow = awaySplitRow || awayOverall;
  const hasHomeAwayTables = Array.isArray(tables.home) && tables.home.length > 0 &&
    Array.isArray(tables.away) && tables.away.length > 0;
  const homeGames = numberOrNull(homeSplitRow?.matches_played) || 0;
  const awayGames = numberOrNull(awaySplitRow?.matches_played) || 0;
  const recentForm = row => (row?.recent_matches || []).filter(item => !item.is_upcoming && item.result).slice(-5)
    .map(item => item.result === "win" ? "W" : item.result === "loss" ? "L" : "D").join("");
  if (!homeOverall || !awayOverall) return null;
  const avgRate = (rows, field, fallback) => {
    const rates = (Array.isArray(rows) ? rows : []).map(row => {
      const gp = numberOrNull(row?.matches_played), goals = numberOrNull(row?.[field]);
      return gp > 0 && goals !== null ? goals / gp : null;
    }).filter(value => value !== null && Number.isFinite(value));
    return rates.length ? mean(rates) : fallback;
  };
  const overallScored = avgRate(overall, "goals_for", 2.8);
  const overallConceded = avgRate(overall, "goals_against", overallScored);
  const homeBaseline = avgRate(homeTable, "goals_for", overallScored);
  const awayBaseline = avgRate(awayTable, "goals_for", overallScored);
  const homeAttack = standingRate(homeRow, homeBaseline, "goals_for");
  const homeDefence = standingRate(homeRow, awayBaseline, "goals_against");
  const awayAttack = standingRate(awayRow, awayBaseline, "goals_for");
  const awayDefence = standingRate(awayRow, homeBaseline, "goals_against");
  const expectedHome = Math.max(0.1, Math.min(8, homeAttack.rate * (awayDefence.rate / Math.max(0.2, homeBaseline))));
  const expectedAway = Math.max(0.1, Math.min(8, awayAttack.rate * (homeDefence.rate / Math.max(0.2, awayBaseline))));
  const ready = hasHomeAwayTables && homeGames >= 3 && awayGames >= 3;
  const markets = LINES.map(line => {
    const probability = poissonOverProbability(expectedHome, expectedAway, line);
    const fair = 1 / probability;
    return {
      market: "OVER " + line.toFixed(1), line,
      wf8_probability_pct: pct(probability),
      wf8_fair_odds: round(fair),
      wf8_min_odds: round(fair * MIN_ODDS_EDGE),
      wf8_candidate: ready && probability > MIN_CANDIDATE_PROBABILITY,
      wf8_data_ready: ready
    };
  });
  return {
    model: "HOCKEY_TEAM_STRENGTH_WF8", status: "SHADOW_ONLY_PROSPECTIVE",
    standings_captured_at: competition.captured_at || null,
    standings_season: competition.season || null,
    expected_home_goals: round(expectedHome), expected_away_goals: round(expectedAway),
    expected_total_goals: round(expectedHome + expectedAway),
    home_team: { rank: homeOverall.rank ?? null, games_overall: homeOverall.matches_played ?? 0, games_home: homeGames, recent_form: recentForm(homeOverall), goals_for_per_game_home: round(homeAttack.rate), goals_against_per_game_home: round(homeDefence.rate) },
    away_team: { rank: awayOverall.rank ?? null, games_overall: awayOverall.matches_played ?? 0, games_away: awayGames, recent_form: recentForm(awayOverall), goals_for_per_game_away: round(awayAttack.rate), goals_against_per_game_away: round(awayDefence.rate) },
    data_ready: ready, markets
  };
}

const leagueStatsByKey = new Map(leagueBacktest.map(row => [row.league_slug + "::" + row.line, row]));
const wf7LeagueStatsByKey = new Map(wf7LeagueBacktest.map(row => [row.league_slug + "::" + row.line, row]));
const validationByLine = new Map(backtest.map(x => [x.line, x]));
for (const row of historicalPredictions) {
  for (const market of row.markets) {
    const stats = validationByLine.get(market.line);
    const wf7Stats = wf7Backtest.find(item => item.line === market.line);
    const wf7LeagueStats = wf7LeagueStatsByKey.get(row.league_slug + "::" + market.line);
    market.wf7_result = market.result;
    market.wf7_profit_units = market.wf7_candidate
      ? (market.result === "HIT" ? round(market.wf7_min_odds - 1) : -1) : 0;
    market.wf7_league_approved_for_shadow_review = Boolean(wf7LeagueStats?.approved_for_shadow_review);
    market.wf7_league_roi_pct = wf7LeagueStats?.roi_pct ?? null;
    market.wf7_holdout_roi_pct = wf7Stats?.holdout_roi_pct ?? null;
    market.holdout_roi_pct = stats.holdout_roi_pct;
    market.holdout_bets = stats.holdout_bets;
    market.full_backtest_roi_pct = stats.roi_pct;
    const leagueStats = leagueStatsByKey.get(row.league_slug + "::" + market.line);
    market.league_approved = Boolean(leagueStats?.approved);
    market.league_roi_pct = leagueStats?.roi_pct ?? null;
    market.league_holdout_roi_pct = leagueStats?.holdout_roi_pct ?? null;
    market.league_bets = leagueStats?.bets ?? 0;
    market.threshold_passed = market.candidate;
  }
}

const upcomingPredictions = [];
for (const match of upcomingRows) {
  const model = predict(match);
  const wf8 = buildWf8(match);
  if (!model && !wf8) continue;
  upcomingPredictions.push({
    fixture_id: String(match.source_match_id || match.id || ""),
    fixture_name: match.name || match.home.name + " – " + match.away.name,
    league_slug: match.league_slug || "unknown",
    league_name: match.league_name || match.league_slug || "Hokej",
    kickoff: match.kickoff || match.date,
    source: "Flashscore",
    model_version: model ? "HOCKEY_PREMATCH_WF_6_LEAGUE_SPECIFIC" : "HOCKEY_TEAM_STRENGTH_WF8_SHADOW",
    created_at: new Date().toISOString(),
    status: "open",
    expected_home_goals: model.expected_home_goals,
    expected_away_goals: model.expected_away_goals,
    expected_total_goals: model.expected_total_goals,
    history: model.history,
    markets: (model?.markets || []).map(market => {
      const stats = validationByLine.get(market.line);
      const leagueStats = leagueStatsByKey.get(String(match.league_slug || "unknown") + "::" + market.line);
      return {
        ...market,
        wf7_shadow_only: true,
        wf7_approved_for_shadow_review: Boolean(wf7LeagueStatsByKey.get(String(match.league_slug || "unknown") + "::" + market.line)?.approved_for_shadow_review),
        wf7_league_bets: wf7LeagueStatsByKey.get(String(match.league_slug || "unknown") + "::" + market.line)?.bets ?? 0,
        wf7_league_train_roi_pct: wf7LeagueStatsByKey.get(String(match.league_slug || "unknown") + "::" + market.line)?.train_roi_pct ?? null,
        wf7_league_validation_roi_pct: wf7LeagueStatsByKey.get(String(match.league_slug || "unknown") + "::" + market.line)?.validation_roi_pct ?? null,
        wf7_league_roi_pct: wf7LeagueStatsByKey.get(String(match.league_slug || "unknown") + "::" + market.line)?.roi_pct ?? null,
        threshold_candidate: market.candidate,
        candidate: Boolean(market.candidate && leagueStats?.approved),
        approved: Boolean(leagueStats?.approved),
        league_bets: leagueStats?.bets ?? 0,
        league_train_bets: leagueStats?.train_bets ?? 0,
        league_validation_bets: leagueStats?.validation_bets ?? 0,
        league_train_roi_pct: leagueStats?.train_roi_pct ?? null,
        league_validation_roi_pct: leagueStats?.validation_roi_pct ?? null,
        league_roi_pct: leagueStats?.roi_pct ?? null,
        league_holdout_bets: leagueStats?.holdout_bets ?? 0,
        league_holdout_roi_pct: leagueStats?.holdout_roi_pct ?? null,
        validation_bets: stats.validation_bets,
        validation_roi_pct: stats.validation_roi_pct,
        holdout_bets: stats.holdout_bets,
        holdout_roi_pct: stats.holdout_roi_pct,
        full_backtest_roi_pct: stats.roi_pct
      };
    })
  });
}

// Carry forward the exact last pre-kickoff snapshot for matches now LIVE.
// A live fixture without an earlier saved PREMATCH row is deliberately omitted:
// creating a forecast after kickoff would introduce score leakage.
const previousByFixtureId = new Map(previousPredictions.map(row => [String(row.fixture_id || ""), row]));
const finishedIds = new Set(archiveRows.map(row => String(row.source_match_id || row.id || "")));
const lockedLivePredictions = (liveCurrentSource.matches || []).flatMap(match => {
  const fixtureId = String(match.source_match_id || String(match.id || "").replace(/^flashscore-/, ""));
  if (!fixtureId || finishedIds.has(fixtureId)) return [];
  const saved = previousByFixtureId.get(fixtureId);
  if (!saved) return [];
  return [{
    ...saved,
    status: "locked_live",
    pre_match_locked: true,
    locked_at: saved.locked_at || saved.created_at,
    live_status_text: match.status_text || "LIVE",
    live_period: match.period ?? null,
    live_clock: match.clock || "",
    live_score: { home: match.home?.score ?? null, away: match.away?.score ?? null }
  }];
});
const publishedPredictions = [...upcomingPredictions, ...lockedLivePredictions]
  .filter((row, index, rows) => rows.findIndex(other => String(other.fixture_id) === String(row.fixture_id)) === index)
  .slice(0, MAX_PREDICTIONS);

// Prospective WF8 ledger. Historical standings are not reconstructed, so this
// model is scored only on forecasts saved before kickoff from now onward.
const wf8LedgerByFixture = new Map((previousOutput.wf8_shadow?.ledger || []).map(row => [String(row.fixture_id), row]));
for (const row of previousPredictions) {
  if (row?.wf8_shadow?.markets?.length) wf8LedgerByFixture.set(String(row.fixture_id), row);
}
for (const row of publishedPredictions) {
  if (row?.wf8_shadow?.markets?.length) wf8LedgerByFixture.set(String(row.fixture_id), row);
}
const wf8Ledger = [...wf8LedgerByFixture.values()].map(row => {
  const finalMatch = archiveRows.find(match => String(match.source_match_id || match.id || "") === String(row.fixture_id));
  const sourceMarkets = row.wf8_shadow?.markets || row.markets || [];
  const markets = sourceMarkets.map(market => {
    if (!finalMatch) return { ...market, result: "OPEN", profit_units: 0 };
    const hit = finalMatch.total > market.line;
    return { ...market, result: hit ? "HIT" : "MISS", profit_units: market.wf8_candidate ? (hit ? round(market.wf8_min_odds - 1) : -1) : 0 };
  });
  return { fixture_id: String(row.fixture_id), fixture_name: row.fixture_name, league_slug: row.league_slug,
    league_name: row.league_name, kickoff: row.kickoff, status: finalMatch ? "settled" : (row.status || "open"),
    standings_captured_at: row.wf8_shadow?.standings_captured_at || row.standings_captured_at || null,
    expected_home_goals: row.wf8_shadow?.expected_home_goals ?? row.expected_home_goals ?? null,
    expected_away_goals: row.wf8_shadow?.expected_away_goals ?? row.expected_away_goals ?? null,
    expected_total_goals: row.wf8_shadow?.expected_total_goals ?? row.expected_total_goals ?? null,
    regulation_total_goals: finalMatch?.total ?? row.regulation_total_goals ?? null, markets };
}).slice(-MAX_PREDICTIONS);
const wf8ProspectiveBacktest = LINES.map(line => {
  const bets = wf8Ledger.flatMap(row => row.markets.filter(market => market.line === line && market.wf8_candidate && ["HIT", "MISS"].includes(market.result)));
  const hits = bets.filter(market => market.result === "HIT").length;
  const profit = bets.reduce((sum, market) => sum + Number(market.profit_units || 0), 0);
  return { line, bets: bets.length, hits, misses: bets.length - hits,
    hit_rate_pct: bets.length ? round(hits / bets.length * 100, 2) : null,
    profit_units: round(profit), roi_pct: bets.length ? round(profit / bets.length * 100, 2) : null,
    status: "PROSPECTIVE_SHADOW_ONLY" };
});
const payload = {
  source: "Flashscore",
  updated_at: new Date().toISOString(),
  model_version: "HOCKEY_PREMATCH_WF_6_LEAGUE_SPECIFIC",
  method: "League-isolated chronological walk-forward model. Every league has its own scoring baseline, team histories, chronological train/validation/holdout split and market approval. Team histories are keyed by league plus team; no cross-league pooling. Only earlier confirmed regulation-time results are used; same-timestamp matches are grouped to prevent leakage.",
  policy: {
    probability_method: "Independent empirical league/team frequency blend per competition",
    league_probability_weight_pct: 75,
    team_probability_weight_pct: 25,
    team_window_matches: TEAM_WINDOW,
    minimum_league_history: MIN_LEAGUE_MATCHES,
    candidate_probability_pct: MIN_CANDIDATE_PROBABILITY * 100,
    minimum_odds_factor: MIN_ODDS_EDGE,
    stake_units: 1,
    approval_rule: "Each league and market is approved independently: at least 120 train+validation bets, at least 80 train and 35 validation bets, ROI of at least 2% in both. Final 20% holdout is report-only and never approves a market.",
    settlement: "60 minutes / regulation only; overtime and shootout goals excluded",
    odds_note: "Fair and minimum odds are model-derived reference prices, not historical bookmaker odds. ROI is a simulated flat 1-unit return at model minimum odds."
  },
  archive: {
    total_rows: (Array.isArray(archiveSource) ? archiveSource : archiveSource.matches || []).length,
    finished_confirmed: archiveRows.length,
    first_match: archiveRows[0]?.date || null,
    last_match: archiveRows.at(-1)?.date || null,
    historical_predictions_generated: historicalPredictions.length,
    skipped_insufficient_history: skippedInsufficientHistory,
    chronological_validation_start: splits.validationStart ? new Date(splits.validationStart).toISOString() : null,
    chronological_holdout_start: splits.holdoutStart ? new Date(splits.holdoutStart).toISOString() : null
  },
  backtest,
  league_backtest: leagueBacktest,
  wf8_shadow: {
    model: "Flashscore Team Strength AI using overall, home and away standings with shrinkage and Poisson totals",
    status: "PROSPECTIVE_SHADOW_ONLY_NO_HISTORICAL_STANDINGS",
    production_model_unchanged: "WF6",
    standings_source: "Flashscore",
    standings_updated_at: standingsSource.updated_at || null,
    competitions_available: standingsCompetitions.length,
    upcoming_predictions_with_standings: upcomingPredictions.filter(row => row.wf8_shadow?.data_ready).length,
    prospective_backtest: wf8ProspectiveBacktest,
    ledger: wf8Ledger
  },
  wf7_shadow: {
    model: "Poisson total-goals distribution using league-isolated expected home/away goals",
    status: "SHADOW_ONLY_NOT_PRODUCTION",
    production_model_unchanged: "WF6",
    approval_rule: "Same league-specific chronological train/validation sample thresholds; holdout is report-only and cannot approve.",
    backtest: wf7Backtest,
    league_backtest: wf7LeagueBacktest,
    calibration: wf7Calibration,
    league_calibration: wf7LeagueCalibration
  },
  league_models: [...new Set(archiveRows.map(row => String(row.league_slug || "unknown")))].map(slug => ({
    league_slug: slug,
    league_name: archiveRows.find(row => String(row.league_slug || "unknown") === slug)?.league_name || slug,
    confirmed_matches: archiveRows.filter(row => String(row.league_slug || "unknown") === slug).length,
    markets_approved: leagueBacktest.filter(row => row.league_slug === slug && row.approved).map(row => "OVER " + row.line.toFixed(1))
  })),
  upcoming_count: upcomingRows.length,
  live_prediction_count: lockedLivePredictions.length,
  predictions: publishedPredictions,
  historical_predictions: historicalPredictions.slice(-MAX_PREDICTIONS),
  legacy_predictions: [],
  ledger_summary: {
    historical_predictions: historicalPredictions.length,
    upcoming_predictions: upcomingPredictions.length,
    live_locked_predictions: lockedLivePredictions.length
  }
};

await fs.writeFile(OUTPUT, JSON.stringify(payload, null, 2));
console.log("HOCKEY PREMATCH WALK-FORWARD", JSON.stringify({
  model_version: payload.model_version,
  archive: payload.archive,
  backtest: payload.backtest,
  upcoming_count: payload.upcoming_count,
  upcoming_predictions: upcomingPredictions.length,
  live_locked_predictions: lockedLivePredictions.length,
  published_predictions: payload.predictions.length,
  output: OUTPUT
}));