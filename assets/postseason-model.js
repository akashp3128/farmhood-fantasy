/* Pure, fail-closed Sleeper postseason proof. Bracket positions are never seeds. */
(function(root, factory) {
  const api = factory();
  root.FarmhoodPostseasonModel = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function() {
  'use strict';
  const SETTING_KEYS = ['start_week', 'leg', 'last_scored_leg', 'playoff_week_start', 'playoff_teams', 'playoff_round_type', 'playoff_seed_type', 'playoff_type', 'league_average_match', 'divisions'];
  const number = value => (typeof value === 'number' || typeof value === 'string' && value.trim() !== '') && Number.isFinite(Number(value)) ? Number(value) : null;
  const integer = value => Number.isInteger(number(value)) ? number(value) : null;
  const positive = value => integer(value) > 0 ? integer(value) : null;
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object || {}, key);
  const pairKey = (a, b) => [a, b].sort((x, y) => x - y).join(':');
  const settingsOf = input => input && (input.playoffSettings || input.settings || input.league && input.league.settings || input.snapshot && input.snapshot.playoffSettings) || {};
  function settingsProof(settings) {
    return Object.fromEntries(SETTING_KEYS.filter(key => own(settings, key)).map(key => [key, settings[key]]));
  }

  function format(input) {
    const value = input || {}, settings = settingsOf(value), snapshot = value.snapshot || value;
    const start = positive(settings.playoff_week_start), teams = positive(settings.playoff_teams);
    const result = {supported:false, regularSeasonWeeks:start == null ? null : start - 1, playoffWeekStart:start,
      endWeek:null, championshipEndWeek:null, rounds:null, roundWeeks:null, reason:null};
    const required = {start_week:1, playoff_teams:6, playoff_week_start:15, playoff_round_type:0, playoff_seed_type:0, playoff_type:0, league_average_match:0};
    const invalid = Object.keys(required).find(key => integer(settings[key]) !== required[key]);
    const divisionMetadata = value.metadata || value.league && value.league.metadata || snapshot.divisionMetadata || {};
    if (invalid) result.reason = 'Unsupported or unverified Sleeper setting: ' + invalid + '.';
    else if (own(settings, 'divisions') && integer(settings.divisions) !== 0 || Object.keys(divisionMetadata).some(key => /^division_\d/.test(key))) result.reason = 'Division-based postseason settings are not supported.';
    else if (own(snapshot, 'regularSeasonWeeks') && integer(snapshot.regularSeasonWeeks) !== 14) result.reason = 'The configured regular-season length does not match the verified playoff start.';
    else {
      // This deliberately supports only Farmhood's verified six-team, one-week profile.
      // Sleeper's public API docs do not publish mappings for the other enum values.
      Object.assign(result, {supported:true, regularSeasonWeeks:14, playoffWeekStart:15, endWeek:17, championshipEndWeek:17, rounds:3, roundWeeks:1});
    }
    return result;
  }

  function rosterProof(rows) {
    return (Array.isArray(rows) ? rows : []).map(row => {
      const settings = row && row.settings || {}, normalized = row || {};
      const unverified = own(normalized, 'recordVerified') && normalized.recordVerified !== true;
      const result = {rosterId:positive(own(normalized, 'rosterId') ? normalized.rosterId : normalized.roster_id),
        wins:unverified ? null : integer(own(normalized, 'wins') ? normalized.wins : settings.wins),
        losses:unverified ? null : integer(own(normalized, 'losses') ? normalized.losses : settings.losses),
        ties:unverified ? null : integer(own(normalized, 'ties') ? normalized.ties : settings.ties)};
      if (own(normalized, 'recordVerified')) result.recordVerified = normalized.recordVerified === true;
      return result;
    });
  }
  function rowProof(rows) {
    return (Array.isArray(rows) ? rows : []).map(row => {
      const value = row || {}, match = own(value, 'matchupId') ? value.matchupId : value.matchup_id;
      return {rosterId:positive(own(value, 'rosterId') ? value.rosterId : value.roster_id),
        matchupId:match == null ? null : positive(match), invalidMatchupId:match != null && positive(match) == null || value.invalidMatchupId === true,
        points:number(value.custom_points != null ? value.custom_points : value.points)};
    });
  }
  function bracketProof(rows) {
    if (!Array.isArray(rows)) return null;
    return rows.map(row => {
      const value = row || {};
      return Object.fromEntries(['m', 'r', 'p', 't1', 't2', 't1_from', 't2_from', 'w', 'l'].filter(key => own(value, key)).map(key => [key, value[key]]));
    });
  }
  function from(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const keys = Object.keys(value);
    if (keys.length !== 1 || !['w', 'l'].includes(keys[0]) || positive(value[keys[0]]) == null) return null;
    return {matchId:positive(value[keys[0]]), result:keys[0] === 'w' ? 'winner' : 'loser'};
  }
  function labelFor(bracket, round, placement) {
    if (bracket === 'consolation') {
      if (placement === 1) return 'Consolation Final';
      if (placement === 3) return 'Consolation Third Place';
      if (placement != null) return 'Consolation Placement';
      return round === 1 ? 'Consolation First Round' : 'Consolation Semifinal';
    }
    if (placement === 1) return 'Championship';
    if (placement === 3) return 'Third Place';
    if (placement != null) return 'Placement';
    return round === 1 ? 'First Round' : 'Semifinal';
  }
  function normalizeBracket(rows, bracket, ids, issues) {
    const nodes = [], byId = new Map();
    (rows || []).forEach(raw => {
      const id = positive(raw.m), round = positive(raw.r), placement = raw.p == null ? null : positive(raw.p);
      if (id == null || round == null || round > 3 || byId.has(id) || raw.p != null && placement == null) {
        issues.push('The ' + bracket + ' bracket contains an invalid or duplicate match.'); return;
      }
      const node = {matchId:id, bracketMatchId:id, round, placement, label:labelFor(bracket, round, placement), bracket, slots:[], winnerRosterId:positive(raw.w), advancingRosterId:positive(raw.w), loserRosterId:positive(raw.l), settled:false};
      ['t1', 't2'].forEach(key => {
        const value = raw[key], legacy = value != null && typeof value === 'object', explicit = own(raw, key + '_from');
        const source = explicit ? from(raw[key + '_from']) : legacy ? from(value) : null;
        const rosterId = legacy || value == null ? null : positive(value);
        if (explicit && !source || legacy && !from(value) || value != null && !legacy && (rosterId == null || !ids.has(rosterId)) || source && legacy && JSON.stringify(source) !== JSON.stringify(from(value))) issues.push('The ' + bracket + ' bracket contains an invalid team slot.');
        node.slots.push({rosterId:null, reportedRosterId:rosterId, from:source});
      });
      if (raw.w != null && (node.winnerRosterId == null || !ids.has(node.winnerRosterId)) || raw.l != null && (node.loserRosterId == null || !ids.has(node.loserRosterId)) || (node.winnerRosterId == null) !== (node.loserRosterId == null)) issues.push('The ' + bracket + ' bracket contains an invalid reported result.');
      nodes.push(node); byId.set(id, node);
    });
    if (nodes.length !== 7 || [1, 2, 3].some(round => nodes.filter(node => node.round === round).length !== (round === 2 ? 3 : 2)) || nodes.filter(node => node.placement === 1).length !== 1 || nodes.filter(node => node.placement === 3).length !== 1 || nodes.filter(node => node.placement === 5).length !== 1 || nodes.some(node => node.placement === 5 ? node.round !== 2 : node.placement != null && node.round !== 3)) issues.push('The ' + bracket + ' bracket does not match the supported six-team format.');
    const first = nodes.filter(node => node.round === 1), semifinals = nodes.filter(node => node.round === 2 && node.placement == null);
    const firstIds = new Set(first.map(node => node.matchId)), semifinalIds = new Set(semifinals.map(node => node.matchId));
    const direct = slot => !slot.from && slot.reportedRosterId != null;
    const fromEach = (node, result, allowed) => node && node.slots.length === allowed.size && node.slots.every(slot => slot.from && slot.from.result === result && allowed.has(slot.from.matchId)) && new Set(node.slots.map(slot => slot.from.matchId)).size === allowed.size;
    const semifinalFeeds = semifinals.flatMap(node => node.slots.filter(slot => slot.from).map(slot => slot.from));
    if (first.length !== 2 || first.some(node => node.placement != null || !node.slots.every(direct)) || semifinals.length !== 2 ||
      semifinals.some(node => node.slots.filter(direct).length !== 1 || node.slots.filter(slot => slot.from).length !== 1) ||
      semifinalFeeds.length !== 2 || semifinalFeeds.some(source => source.result !== 'winner' || !firstIds.has(source.matchId)) || new Set(semifinalFeeds.map(source => source.matchId)).size !== 2 ||
      !fromEach(nodes.find(node => node.placement === 5), 'loser', firstIds) ||
      !fromEach(nodes.find(node => node.placement === 1), 'winner', semifinalIds) ||
      !fromEach(nodes.find(node => node.placement === 3), 'loser', semifinalIds)) issues.push('The ' + bracket + ' bracket progression does not match the supported six-team roles.');
    const visiting = new Set(), visited = new Set();
    function resolve(node) {
      if (visited.has(node.bracketMatchId)) return;
      if (visiting.has(node.bracketMatchId)) { issues.push('The ' + bracket + ' bracket has a circular progression.'); return; }
      visiting.add(node.bracketMatchId);
      node.slots.forEach(slot => {
        if (!slot.from) { slot.rosterId = slot.reportedRosterId; return; }
        const prior = byId.get(slot.from.matchId);
        if (!prior || prior.round >= node.round) { issues.push('The ' + bracket + ' bracket has a missing or invalid progression source.'); return; }
        resolve(prior);
        if (prior.settled) {
          slot.rosterId = slot.from.result === 'winner' ? prior.winnerRosterId : prior.loserRosterId;
          if (slot.reportedRosterId != null && slot.reportedRosterId !== slot.rosterId) issues.push('The ' + bracket + ' bracket progression conflicts with its reported result.');
        }
      });
      const pair = node.slots.map(slot => slot.rosterId);
      if (pair[0] != null && pair[0] === pair[1]) issues.push('A bracket match contains the same roster twice.');
      if (node.winnerRosterId != null && node.loserRosterId != null) {
        node.settled = pair.every(id => id != null) && node.winnerRosterId !== node.loserRosterId && pair.includes(node.winnerRosterId) && pair.includes(node.loserRosterId);
        if (!node.settled) issues.push('A reported bracket winner or loser is not a verified participant.');
      }
      visiting.delete(node.bracketMatchId); visited.add(node.bracketMatchId);
    }
    nodes.forEach(resolve);
    const roots = nodes.flatMap(node => node.slots.filter(slot => !slot.from && slot.reportedRosterId != null).map(slot => slot.reportedRosterId));
    if (roots.length !== 6 || new Set(roots).size !== 6 || nodes.some(node => node.round > 2 && node.slots.some(slot => !slot.from))) issues.push('The ' + bracket + ' bracket has an invalid initial field.');
    [1, 2, 3].forEach(round => {
      const participants = nodes.filter(node => node.round === round).flatMap(node => node.slots.map(slot => slot.rosterId).filter(id => id != null));
      if (new Set(participants).size !== participants.length) issues.push('A roster appears in multiple matches in the same bracket round.');
    });
    return {nodes:nodes.sort((a, b) => a.round - b.round || a.bracketMatchId - b.bracketMatchId), roots};
  }

  function context(input) {
    const value = input || {}, rawSnapshot = value.snapshot || {}, rawSettings = settingsOf(rawSnapshot);
    const rosters = rosterProof(rawSnapshot.rosters), rows = rowProof(value.rows);
    const settings = settingsProof(rawSettings), currentWeek = positive(rawSnapshot.currentWeek == null ? settings.leg : rawSnapshot.currentWeek);
    const lastScoredWeek = integer(own(rawSnapshot, 'lastScoredWeek') ? rawSnapshot.lastScoredWeek : settings.last_scored_leg);
    const source = {fresh:value.source && value.source.fresh === true, fetchedAt:number(value.source && value.source.fetchedAt)};
    const snapshot = {leagueId:String(rawSnapshot.leagueId || ''), season:integer(rawSnapshot.season), status:rawSnapshot.status || null,
      currentWeek, regularSeasonWeeks:own(rawSnapshot, 'regularSeasonWeeks') ? rawSnapshot.regularSeasonWeeks : 14,
      lastScoredWeek, playoffSettings:settings, rosters, stale:rawSnapshot.stale === true};
    if (rawSnapshot.divisionMetadata) snapshot.divisionMetadata = rawSnapshot.divisionMetadata;
    if (own(rawSnapshot, 'weekVerified')) snapshot.weekVerified = rawSnapshot.weekVerified === true;
    const games = (Array.isArray(value.games) ? value.games : Object.values(value.games || {})).map(game => ({status:game && game.status || null}));
    const proof = {snapshot, week:positive(value.week == null ? currentWeek : value.week), rows, winners:bracketProof(value.winners), losers:bracketProof(value.losers), source, games};
    const rules = format(snapshot), week = proof.week, issues = [];
    const result = {schemaVersion:1, season:snapshot.season, leagueId:snapshot.leagueId, week, format:rules,
      bracketStatus:'awaiting', rawReady:false, eligible:false, phase:{key:'unverified', label:'Postseason data unverified'}, round:null, roundLabel:null,
      pairings:[], activeRosterIds:[], byes:[], byeEntries:[], idleRosterIds:[], brackets:{winners:[], consolation:[]},
      settlementProof:{lastScoredWeek, weekFinal:false}, source, issues, proof};
    const stop = (status, message) => { result.bracketStatus = status; if (message) issues.push(message); return result; };
    if (!rules.supported) return stop('invalid', rules.reason);
    if (currentWeek != null && currentWeek < rules.playoffWeekStart) return stop('preliminary', 'The regular season is still in progress; populated bracket rows are preliminary.');
    if (!source.fresh || source.fetchedAt == null || source.fetchedAt <= 0 || rawSnapshot.stale === true) return stop('unavailable', 'Fresh successful Sleeper postseason sources are required.');
    if (snapshot.weekVerified === false) return stop('invalid', 'The league week is unverified; the NFL calendar cannot establish postseason readiness.');
    const ids = new Set(rosters.map(row => row.rosterId));
    if (!snapshot.leagueId || snapshot.season == null || currentWeek == null || rosters.length !== 12 || ids.size !== 12 || ids.has(null) || rosters.some(row => [row.wins, row.losses, row.ties].some(count => count == null || count < 0))) return stop('invalid', 'The postseason league or roster identities are invalid.');
    if (!['in_season', 'complete'].includes(snapshot.status)) return stop('awaiting', 'The league is not in a verified postseason state.');
    if (rosters.some(row => row.wins + row.losses + row.ties !== rules.regularSeasonWeeks) || lastScoredWeek == null || lastScoredWeek < rules.regularSeasonWeeks) return stop('awaiting', 'Regular-season records and the final scoring marker are not synchronized.');
    if (!Array.isArray(proof.winners) || !Array.isArray(proof.losers)) return stop('unavailable', 'Both Sleeper bracket responses are required.');
    if (!proof.winners.length || !proof.losers.length) return stop('awaiting', 'Sleeper has not provided both postseason brackets.');
    const winnerBracket = normalizeBracket(proof.winners, 'winners', ids, issues), consolationBracket = normalizeBracket(proof.losers, 'consolation', ids, issues);
    const roots = winnerBracket.roots.concat(consolationBracket.roots);
    if (roots.length !== 12 || new Set(roots).size !== 12) issues.push('The championship and consolation fields do not cover twelve distinct league rosters.');
    if (issues.length) return stop('invalid');
    result.rawReady = true; result.bracketStatus = 'ready';
    result.brackets = {winners:winnerBracket.nodes, consolation:consolationBracket.nodes};
    if (week == null || week < rules.playoffWeekStart || week > rules.endWeek) { issues.push('The requested week is outside the supported postseason.'); return result; }
    if (week > currentWeek) { issues.push('A future week is not an eligible official postseason outlook.'); return result; }
    const round = week - rules.playoffWeekStart + 1;
    result.round = round; result.roundLabel = ['First Round', 'Semifinals', 'Championship Week'][round - 1];
    const expected = winnerBracket.nodes.concat(consolationBracket.nodes).filter(node => node.round === round);
    if (expected.some(node => node.slots.some(slot => slot.rosterId == null))) { issues.push('Official participants for the requested round are not resolved.'); return result; }
    const seen = new Set(), groups = new Map(), byRoster = new Map();
    rows.forEach(row => {
      if (row.rosterId == null || !ids.has(row.rosterId) || seen.has(row.rosterId) || row.invalidMatchupId) { issues.push('The weekly postseason roster rows are missing, duplicated, or invalid.'); return; }
      seen.add(row.rosterId); byRoster.set(row.rosterId, row);
      if (row.matchupId != null) { if (!groups.has(row.matchupId)) groups.set(row.matchupId, []); groups.get(row.matchupId).push(row); }
    });
    if (rows.length !== 12 || seen.size !== 12 || [...groups.values()].some(pair => pair.length !== 2) || groups.size !== expected.length) issues.push('The weekly feed does not contain exactly the verified postseason pairs.');
    const matches = new Map();
    groups.forEach((pair, matchupId) => {
      if (pair.length !== 2) return;
      const key = pairKey(pair[0].rosterId, pair[1].rosterId);
      if (matches.has(key)) issues.push('The weekly feed contains a duplicate roster pair.');
      matches.set(key, {pair, matchupId});
    });
    const pairings = expected.map(node => {
      const [rosterIdA, rosterIdB] = node.slots.map(slot => slot.rosterId), match = matches.get(pairKey(rosterIdA, rosterIdB));
      if (!match) { issues.push('A weekly opponent pair does not match the reported postseason bracket.'); return null; }
      const a = byRoster.get(rosterIdA), b = byRoster.get(rosterIdB);
      if (a.points == null || b.points == null) issues.push('Both official team scores must be finite; missing scores are not zero.');
      // In Sleeper's losers bracket, w can identify the advancing lower scorer
      // in a toilet bowl. Never reinterpret that advancement as a score win.
      if (node.bracket === 'winners' && node.settled && a.points != null && b.points != null && Math.round(a.points * 100) !== Math.round(b.points * 100) && node.winnerRosterId !== (a.points > b.points ? rosterIdA : rosterIdB)) issues.push('The reported bracket winner conflicts with the official weekly scores.');
      return {matchupId:match.matchupId, rosterIdA, rosterIdB, bracket:node.bracket, bracketMatchId:node.bracketMatchId,
        round, placement:node.placement, label:node.label, settled:node.settled, winnerRosterId:node.winnerRosterId, advancingRosterId:node.advancingRosterId,
        loserRosterId:node.loserRosterId, scoreA:a.points, scoreB:b.points};
    });
    if (lastScoredWeek >= week && pairings.some(pair => pair && !pair.settled)) issues.push('The final scoring marker and reported bracket results are not synchronized.');
    if (issues.length) return result;
    result.eligible = true; result.pairings = pairings;
    result.activeRosterIds = pairings.flatMap(pair => [pair.rosterIdA, pair.rosterIdB]).sort((a, b) => a - b);
    if (round === 1) {
      [winnerBracket, consolationBracket].forEach(bracket => {
        const first = new Set(bracket.nodes.filter(node => node.round === 1).flatMap(node => node.slots.map(slot => slot.rosterId)));
        bracket.nodes.filter(node => node.round === 2 && node.placement == null).forEach(node => node.slots.forEach(slot => {
          if (!slot.from && slot.rosterId != null && !first.has(slot.rosterId) && byRoster.get(slot.rosterId).matchupId == null) result.byeEntries.push({rosterId:slot.rosterId, bracket:node.bracket});
        }));
      });
    }
    result.byes = result.byeEntries.map(entry => entry.rosterId).sort((a, b) => a - b);
    result.idleRosterIds = [...ids].filter(id => !result.activeRosterIds.includes(id) && !result.byes.includes(id)).sort((a, b) => a - b);
    const final = lastScoredWeek >= week && pairings.every(pair => pair.settled);
    const started = pairings.some(pair => pair.scoreA !== 0 || pair.scoreB !== 0) || games.some(game => ['live', 'final', 'in_progress', 'complete', 'closed'].includes(game.status));
    result.settlementProof.weekFinal = final;
    result.phase = final ? {key:'final', label:'Week ' + week + ' · Final'} : started ? {key:'live', label:'Week ' + week + ' · Live'} : {key:'scheduled', label:'Week ' + week + ' · Awaiting kickoff'};
    return result;
  }
  return {format, context, settingsKeys:SETTING_KEYS.slice()};
});
