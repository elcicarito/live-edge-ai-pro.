import fs from "node:fs/promises";

const API = process.env.FLASHSCORE_API || "http://127.0.0.1:8000";
const now = new Date().toISOString();
const paths = { current: "data/hockey-flashscore-current.json", archive: "data/hockey-flashscore-archive.json", history: "data/hockey-flashscore-history.jsonl" };
const headers = { accept: "application/json", "user-agent": "LIVE-EDGE-AI-PRO-HOCKEY/1.0", "cache-control": "no-cache" };
const get = async (path, params = {}) => {
  const url = new URL(path, API);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const response = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(45000) });
  if (!response.ok) throw new Error(`Flashscore ${path}: HTTP ${response.status}`);
  const data = await response.json();
  if (!data || typeof data !== "object") throw new Error(`Flashscore ${path}: invalid JSON`);
  return data;
};
const readJson = async (path, fallback) => { try { return JSON.parse(await fs.readFile(path, "utf8")); } catch { return fallback; } };
const readLines = async path => { try { return (await fs.readFile(path, "utf8")).split("\n").filter(Boolean).map(line => JSON.parse(line)); } catch { return []; } };
const safeName = value => String(value?.name || value?.short_name || value || "").trim();
const num = value => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(String(value).replace(",", ".").replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : null;
};
const allMatches = payload => (payload?.competitions || []).flatMap(group => (group?.matches || []).map(match => ({ ...match, competition: match.competition || group.competition })));
const periodNumber = value => {
  if (Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 3) return Number(value);
  const m = String(value || "").match(/(?:period|third|tretin[ay])\s*([1-3])|([1-3])(?:st|nd|rd)?\s*(?:period|third)/i);
  return m ? Number(m[1] || m[2]) : null;
};

const livePayload = await get("/matches/live", { sport: "hockey" });
const liveRows = allMatches(livePayload);

// Upcoming fixtures are collected separately from LIVE snapshots. Only future
// start times are kept; this feed is used by the independent PREMATCH model.
const upcomingResults = await Promise.all([0, 1, 2].map(async day => {
  try { return await get("/matches", { sport: "hockey", day }); }
  catch (error) { console.log("HOCKEY FLASHSCORE UPCOMING:", day, error.message); return null; }
}));
const upcomingOk = upcomingResults.some(Boolean);
const upcomingMap = new Map();
for (const payload of upcomingResults.filter(Boolean)) {
  for (const row of allMatches(payload)) {
    const sourceId = String(row.id || "");
    const homeName = safeName(row.home), awayName = safeName(row.away);
    const kickoff = row.start_time || row.date || null;
    if (!sourceId || !homeName || !awayName || !kickoff || Date.parse(kickoff) <= Date.now()) continue;
    const fixture = {
      id: `flashscore-${sourceId}`, source: "Flashscore", source_match_id: sourceId,
      league_slug: String((row.competition?.name || "hockey").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")),
      league_name: row.competition?.name || "Hokej",
      competition_link: row.competition?.link || null,
      name: `${homeName} – ${awayName}`, date: kickoff, status: "scheduled",
      home: { id: row.home?.id || "", name: homeName },
      away: { id: row.away?.id || "", name: awayName },
      collected_at: now
    };
    upcomingMap.set(sourceId, fixture);
  }
}
// Capture current Flashscore bookmaker markets for the nearest fixtures only.
// Keep the request budget bounded; prices are timestamped and never backfilled.
const upcomingOddsTargets = [...upcomingMap.values()]
  .filter(fixture => Date.parse(fixture.date) <= Date.now() + 24 * 60 * 60 * 1000)
  .sort((a,b) => Date.parse(a.date) - Date.parse(b.date))
  .slice(0, 40);
const upcomingOddsResults = await Promise.all(upcomingOddsTargets.map(async fixture => {
  try {
    const payload = await get("/matches/odds", { match: fixture.source_match_id, geo: "SK" });
    return [fixture.source_match_id, { source: "Flashscore", geo: "SK", captured_at: now,
      bookmaker_count: payload.bookmaker_count || 0, market_count: payload.market_count || 0,
      markets: Array.isArray(payload.markets) ? payload.markets : [] }];
  } catch (error) {
    console.log("HOCKEY FLASHSCORE UPCOMING ODDS:", fixture.source_match_id, error.message);
    return [fixture.source_match_id, null];
  }
}));
const upcomingOddsById = new Map(upcomingOddsResults);
for (const fixture of upcomingMap.values()) fixture.odds = upcomingOddsById.get(fixture.source_match_id) || null;

const details = await Promise.all(liveRows.map(async row => {
  const sourceId = String(row.id || "");
  if (!sourceId) return null;
  let detail = {}, statData = {};
  try { detail = await get("/matches/details", { match: sourceId }); } catch (error) { console.log("HOCKEY FLASHSCORE DETAILS:", sourceId, error.message); }
  try { statData = await get("/matches/statistics", { match: sourceId }); } catch (error) { console.log("HOCKEY FLASHSCORE STATS:", sourceId, error.message); }
  let oddsData = null;
  try {
    if ((detail.available_tabs || []).includes("odds")) {
      const payload = await get("/matches/odds", { match: sourceId, geo: "SK" });
      oddsData = { source: "Flashscore", geo: "SK", captured_at: now,
        bookmaker_count: payload.bookmaker_count || 0, market_count: payload.market_count || 0,
        markets: Array.isArray(payload.markets) ? payload.markets : [] };
    }
  } catch (error) { console.log("HOCKEY FLASHSCORE LIVE ODDS:", sourceId, error.message); }
  const homeName = safeName(detail.home || row.home), awayName = safeName(detail.away || row.away);
  if (!homeName || !awayName) return null;
  const home = { id: detail.home?.id || row.home?.id || "", name: homeName, score: num(row.home_score ?? detail.home_score) };
  const away = { id: detail.away?.id || row.away?.id || "", name: awayName, score: num(row.away_score ?? detail.away_score) };
  // Keep full-match totals separate from individual period values.
  // The previous loop overwrote the top-level totals with the last period,
  // which could mislead downstream live models.
  const stats = { home: {}, away: {} }, statsByPeriod = [];
  let hasMatchTotals = false;
  for (const period of statData.periods || []) {
    const periodStats = [], periodHome = {}, periodAway = {};
    for (const group of period.groups || []) for (const stat of group.statistics || []) {
      const label = String(stat.name || "").trim();
      if (!label) continue;
      const h = stat.home_value ?? num(stat.home), a = stat.away_value ?? num(stat.away);
      const valueHome = h === null || h === undefined ? stat.home : h;
      const valueAway = a === null || a === undefined ? stat.away : a;
      if (valueHome !== null && valueHome !== undefined) periodHome[label] = valueHome;
      if (valueAway !== null && valueAway !== undefined) periodAway[label] = valueAway;
      periodStats.push({ category: group.category || null, label, home: valueHome ?? null, away: valueAway ?? null });
    }
    const periodName = String(period.period || "").trim().toLowerCase();
    if (/^(match|full match|total|full time)$/.test(periodName)) {
      Object.assign(stats.home, periodHome);
      Object.assign(stats.away, periodAway);
      hasMatchTotals = true;
    }
    statsByPeriod.push({ period: period.period ?? null, statistics: periodStats });
  }
  // If the source does not expose a match-total tab, do not pretend that
  // the latest period's figures are full-match totals. Period breakdown
  // remains available in stats_by_period for diagnostics and UI.
  const stage = String(row.stage || row.status || detail.stage || "LIVE");
  // The live match-list feed publishes completed period score lines. These
  // are distinct from statistics tabs and can safely identify progression.
  const rawPeriods = Array.isArray(row.periods) ? row.periods : (Array.isArray(detail.periods) ? detail.periods : []);
  const periodScores = rawPeriods.map((item, index) => ({
    name: String(item.name || item.period || `Period ${index + 1}`),
    home: num(item.home), away: num(item.away)
  }));
  // Period score lines are retained as evidence, but never treated as
  // proof of the currently active period: the feed may include partial lines.
  const explicitPeriod = periodNumber(detail.period ?? detail.current_period ?? row.period ?? row.current_period ?? stage);
  const period = explicitPeriod;
  const periodSource = explicitPeriod ? "match_status" : null;
  const rawClock = row.time ?? row.clock ?? detail.time ?? detail.clock ?? detail.status?.display_clock ?? "";
  const clock = typeof rawClock === "string" || typeof rawClock === "number" ? String(rawClock) : String(rawClock?.display || rawClock?.text || rawClock?.value || "");
  // Preserve a compact diagnostic of the actual live status payload. This lets
  // us add a precise period/clock parser later without guessing field names or
  // deriving the active period from completed-period score lines.
  const statusDiagnostics = {
    row_keys: Object.keys(row || {}).filter(key => /status|stage|period|time|clock|timer/i.test(key)),
    detail_keys: Object.keys(detail || {}).filter(key => /status|stage|period|time|clock|timer/i.test(key)),
    row_status: row.status ?? null,
    row_stage: row.stage ?? null,
    row_period: row.period ?? null,
    row_current_period: row.current_period ?? null,
    row_time: row.time ?? null,
    row_clock: row.clock ?? null,
    detail_status: detail.status ?? null,
    detail_stage: detail.stage ?? null,
    detail_period: detail.period ?? null,
    detail_current_period: detail.current_period ?? null,
    detail_time: detail.time ?? null,
    detail_clock: detail.clock ?? null
  };
  return {
    id: `flashscore-${sourceId}`, source: "Flashscore", source_match_id: sourceId,
    league_slug: String((detail.competition?.name || row.competition?.name || "hockey").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")),
    league_name: detail.competition?.name || row.competition?.name || "Hokej",
    name: `${homeName} – ${awayName}`, date: row.start_time || detail.start_time || null,
    status: "live", status_text: stage, period, period_source: periodSource, clock,
    status_diagnostics: statusDiagnostics,
    home, away, odds: oddsData, periods: { home: periodScores.map(p => p.home), away: periodScores.map(p => p.away) },
    period_scores: periodScores, stats, stats_by_period: statsByPeriod,
    available_tabs: detail.available_tabs || [], has_statistics: Boolean(detail.has_statistics || statsByPeriod.some(p => p.statistics.length)),
    collected_at: now
  };
}));
const matches = details.filter(Boolean);
if (liveRows.length && !matches.length) throw new Error("Flashscore returned LIVE hockey fixtures but none could be normalized; previous snapshot preserved.");
const current = {
  source: "Flashscore", collected_at: now, feed_state: matches.length ? "LIVE" : "NO_LIVE",
  live_count: matches.length, raw_live_count: liveRows.length,
  data_quality: {
    matches_with_period: matches.filter(match => match.period !== null).length,
    matches_with_explicit_period: matches.filter(match => match.period_source === "match_status").length,
    matches_with_period_score_lines: matches.filter(match => match.period_scores.length > 0).length,
    matches_with_clock: matches.filter(match => Boolean(match.clock)).length,
    matches_with_match_totals: matches.filter(match => Object.keys(match.stats.home).length || Object.keys(match.stats.away).length).length,
    matches_with_period_stats: matches.filter(match => match.stats_by_period.some(period => period.statistics.length)).length,
    matches_with_status_diagnostics: matches.filter(match => match.status_diagnostics).length,
    warning: "Statistics tabs and completed-period score lines are not used to infer the current period."
  },
  matches
};
await fs.mkdir("data", { recursive: true });
await fs.writeFile(paths.current, JSON.stringify(current, null, 2));
if (upcomingOk) {
  const upcomingMatches = [...upcomingMap.values()].sort((a,b) => Date.parse(a.date) - Date.parse(b.date));
  await fs.writeFile("data/hockey-flashscore-upcoming.json", JSON.stringify({
    source: "Flashscore", updated_at: now, count: upcomingMatches.length, matches: upcomingMatches
  }, null, 2));
}
// Capture current Flashscore competition standings independently from match results.
// Refresh each competition at most every six hours and preserve the last good table
// when Flashscore temporarily omits or rejects a standings response.
const standingsPath = "data/hockey-flashscore-standings.json";
const previousStandings = await readJson(standingsPath, { source: "Flashscore", competitions: [] });
const standingsByLeague = new Map((previousStandings.competitions || []).map(item => [`${item.league_slug}::${item.tournament_link}`, item]));
const competitionTargets = new Map();
for (const fixture of upcomingMap.values()) {
  const link = String(fixture.competition_link || "").trim();
  if (!link) continue;
  const slug = String(fixture.league_slug || "unknown");
  const targetKey = `${slug}::${link}`;
  const current = competitionTargets.get(targetKey) || { league_slug: slug, league_name: fixture.league_name, tournament_link: link, fixtures: 0 };
  current.fixtures++;
  if (!current.tournament_link) current.tournament_link = link;
  competitionTargets.set(targetKey, current);
}
const staleTargets = [...competitionTargets.values()]
  .filter(item => {
    const saved = standingsByLeague.get(`${item.league_slug}::${item.tournament_link}`);
    const lastAttempt = saved?.last_attempt_at || saved?.captured_at || "";
    return !saved || !Number.isFinite(Date.parse(lastAttempt)) ||
      Date.now() - Date.parse(lastAttempt) >= 6 * 60 * 60 * 1000;
  })
  .sort((a, b) => b.fixtures - a.fixtures)
  .slice(0, 30);
const standingsResults = await Promise.all(staleTargets.map(async target => {
  try {
    const tableTypes = ["overall", "home", "away"];
    const tableResults = await Promise.all(tableTypes.map(async type => {
      const payload = await get("/tournaments/standings", { tournament: target.tournament_link, type });
      return { type, payload, rows: Array.isArray(payload.standings) ? payload.standings : [] };
    }));
    const overall = tableResults.find(item => item.type === "overall");
    if (!overall?.rows.length) {
      const key = `${target.league_slug}::${target.tournament_link}`;
      const saved = standingsByLeague.get(key);
      if (saved) standingsByLeague.set(key, { ...saved, last_attempt_at: now, last_error: "Empty overall standings response" });
      else standingsByLeague.set(key, {
        league_slug: target.league_slug, league_name: target.league_name,
        tournament_link: target.tournament_link, captured_at: null,
        last_attempt_at: now, last_error: "Empty overall standings response",
        count: 0, standings: [], standings_by_type: {}
      });
      return { target, ok: false, count: 0 };
    }
    const tables = Object.fromEntries(tableResults.map(item => [item.type, item.rows]));
    standingsByLeague.set(`${target.league_slug}::${target.tournament_link}`, {
      league_slug: target.league_slug,
      league_name: overall.payload.name || target.league_name,
      tournament_link: target.tournament_link,
      tournament_id: overall.payload.id || null,
      stage_id: overall.payload.stage_id || null,
      season: overall.payload.season || null,
      table_type: "overall+home+away",
      title: overall.payload.title || null,
      captured_at: now,
      last_attempt_at: now,
      count: overall.rows.length,
      standings: overall.rows,
      standings_by_type: tables,
      table_counts: Object.fromEntries(tableResults.map(item => [item.type, item.rows.length]))
    });
    return { target, ok: true, count: overall.rows.length };
  } catch (error) {
    const key = `${target.league_slug}::${target.tournament_link}`;
    const saved = standingsByLeague.get(key);
    if (saved) standingsByLeague.set(key, { ...saved, last_attempt_at: now, last_error: error.message });
    else standingsByLeague.set(key, {
      league_slug: target.league_slug, league_name: target.league_name,
      tournament_link: target.tournament_link, captured_at: null,
      last_attempt_at: now, last_error: error.message,
      count: 0, standings: []
    });
    console.log("HOCKEY FLASHSCORE STANDINGS:", target.league_slug, error.message);
    return { target, ok: false, count: 0 };
  }
}));
const savedStandings = [...standingsByLeague.values()].sort((a, b) => String(a.league_name).localeCompare(String(b.league_name)));
await fs.writeFile(standingsPath, JSON.stringify({
  source: "Flashscore",
  updated_at: now,
  count: savedStandings.length,
  refreshed_this_run: standingsResults.filter(item => item.ok).length,
  competitions: savedStandings
}, null, 2));
console.log("FLASHSCORE HOCKEY STANDINGS:", JSON.stringify({
  competitions_saved: savedStandings.length,
  refreshed: standingsResults.filter(item => item.ok).length,
  failed_or_empty: standingsResults.filter(item => !item.ok).length,
  attempted: staleTargets.length
}));

const previousArchive = await readJson(paths.archive, { matches: [] });
const archiveMap = new Map((previousArchive.matches || []).map(match => [String(match.source_match_id || match.id), match]));
const historyRows = await readLines(paths.history);
for (const match of matches) {
  const key = String(match.source_match_id), old = archiveMap.get(key);
  archiveMap.set(key, old ? { ...old, ...match } : match);
  historyRows.push({ collected_at: now, match_id: key, match_name: match.name, stage: match.status_text, period: match.period, period_source: match.period_source || null, clock: match.clock || "", home_score: match.home.score, away_score: match.away.score, stats: match.stats, stats_by_period: match.stats_by_period });
}

// Pull recent finished fixtures directly from Flashscore. Store final scores
// separately from live snapshots; regulation totals are only emitted when all
// first three period scores are present and numeric (OT/SO excluded).
// Recent finished fixtures are refreshed every run. In addition, backfill one
// older calendar day per collector cycle, walking backwards up to 90 days.
// This gradually builds league-specific samples without issuing dozens of
// historical requests on every five-minute collection.
const backfillStatePath = "data/hockey-flashscore-backfill-state.json";
const backfillState = await readJson(backfillStatePath, { next_day: 3 });
const backfillDay = Number(backfillState.next_day) >= 3 && Number(backfillState.next_day) <= 90
  ? -Number(backfillState.next_day) : null;
const finishedDays = [...new Set([-2, -1, 0, ...(backfillDay === null ? [] : [backfillDay])])];
const finishedPayloads = await Promise.all(finishedDays.map(async day => {
  try { return { day, payload: await get("/matches", { sport: "hockey", day, status: "finished" }) }; }
  catch (error) { console.log("HOCKEY FLASHSCORE FINISHED:", day, error.message); return { day, payload: null }; }
}));
if (backfillDay !== null && finishedPayloads.some(item => item.day === backfillDay && item.payload)) {
  backfillState.next_day = Math.abs(backfillDay) + 1;
  backfillState.updated_at = now;
  await fs.writeFile(backfillStatePath, JSON.stringify(backfillState, null, 2));
}
let finishedAdded = 0, regulationTargets = 0;
for (const item of finishedPayloads.filter(x => x.payload)) {
  const payload = item.payload;
  for (const row of allMatches(payload)) {
    const sourceId = String(row.id || "");
    const homeName = safeName(row.home), awayName = safeName(row.away);
    const homeScore = num(row.home_score), awayScore = num(row.away_score);
    if (!sourceId || !homeName || !awayName || homeScore === null || awayScore === null) continue;
    const periods = Array.isArray(row.periods) ? row.periods : [];
    const firstThree = [1, 2, 3].map(n => periods.find(p => periodNumber(p.name || p.period) === n));
    const regulationValid = firstThree.every(p => p && num(p.home) !== null && num(p.away) !== null);
    const record = {
      id: `flashscore-${sourceId}`, source: "Flashscore", source_match_id: sourceId,
      league_slug: String((row.competition?.name || "hockey").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")),
      league_name: row.competition?.name || "Hokej", name: `${homeName} – ${awayName}`,
      date: row.start_time || null, status: "finished", status_text: row.stage || "Finished",
      home: { id: row.home?.id || "", name: homeName, score: homeScore },
      away: { id: row.away?.id || "", name: awayName, score: awayScore },
      periods: { home: periods.map(p => num(p.home)), away: periods.map(p => num(p.away)) },
      period_scores: periods.map(p => ({ name: p.name || null, home: num(p.home), away: num(p.away) })),
      final_result_confirmed: true,
      regulation_home_goals: regulationValid ? firstThree.reduce((sum,p) => sum + num(p.home), 0) : null,
      regulation_away_goals: regulationValid ? firstThree.reduce((sum,p) => sum + num(p.away), 0) : null,
      regulation_total_goals: regulationValid ? firstThree.reduce((sum,p) => sum + num(p.home) + num(p.away), 0) : null,
      collected_at: now
    };
    if (record.regulation_total_goals !== null) regulationTargets++;
    const old = archiveMap.get(sourceId);
    archiveMap.set(sourceId, old ? { ...old, ...record } : record);
    if (!old?.final_result_confirmed) finishedAdded++;
  }
}
const archiveMatches = [...archiveMap.values()].sort((a,b) => Date.parse(b.date || b.collected_at || 0) - Date.parse(a.date || a.collected_at || 0)).slice(0, 15000);
await fs.writeFile(paths.archive, JSON.stringify({ source: "Flashscore", updated_at: now, count: archiveMatches.length, matches: archiveMatches }, null, 2));
const retention = Date.now() - 7 * 24 * 60 * 60 * 1000;
const retained = historyRows.filter(row => Date.parse(row.collected_at || 0) >= retention).slice(-50000);
await fs.writeFile(paths.history, retained.map(row => JSON.stringify(row)).join("\n") + (retained.length ? "\n" : ""));
console.log("FLASHSCORE HOCKEY COLLECTOR:", JSON.stringify({ collected_at: now, raw_live_count: liveRows.length, live_count: matches.length, with_statistics: matches.filter(match => match.has_statistics).length, with_period: current.data_quality.matches_with_period, with_clock: current.data_quality.matches_with_clock, finished_added: finishedAdded, regulation_targets_available: regulationTargets, archive_count: archiveMatches.length, backfill_day: backfillDay, backfill_next_day: backfillState.next_day, history_snapshots_7d: retained.length }));
