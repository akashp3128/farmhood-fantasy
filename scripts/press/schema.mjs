import { assert, safeText, unique } from './utils.mjs';
import { gradePredictions } from './grading.mjs';
import { matchupWinner } from './lineage.mjs';

const stringField = (maxLength) => ({ type: 'string', maxLength });

export function incompleteOutlookNotice(matchup) {
  const reason = (matchup.missingGameStatusPlayers || []).length ? 'NFL game-status data' : 'remaining-projection data';
  return {
    headline: `${matchup.managerA} vs. ${matchup.managerB}: forecast pending`,
    analysis: `At capture, ${matchup.managerA} had ${Number(matchup.currentScoreA).toFixed(2)} points and ${matchup.managerB} had ${Number(matchup.currentScoreB).toFixed(2)}. An estimated final, winner lean and probability are withheld because ${reason} is incomplete.`,
    upsetPath: '',
    historyNote: ''
  };
}

// This is a deterministic data notice, not an attempted repair of model facts.
// The paid original stays in its recovery checkpoint for an auditable fallback.
export function applyIncompleteOutlookNotices(copy, snapshot, type) {
  const notices = [];
  if (type !== 'late-preview' || snapshot.forecastContext?.coveragePolicy !== 'partial-matchups-v1') return { copy, notices };
  const safe = structuredClone(copy), facts = new Map(snapshot.matchups.map((row) => [row.matchupId, row]));
  (safe.matchups || []).forEach((row) => {
    const matchup = facts.get(row.matchupId);
    if (matchup?.forecastStatus !== 'incomplete') return;
    Object.assign(row, incompleteOutlookNotice(matchup));
    notices.push({ matchupId: row.matchupId, reason: 'incomplete-forecast', replacement: 'verified-data-notice' });
  });
  return { copy: safe, notices };
}

function generatedProse(copy) {
  return [
    copy.title, copy.dek, ...(copy.lead || []), copy.pullQuote,
    copy.keyStat?.label, copy.keyStat?.value, copy.keyStat?.note,
    ...(copy.matchups || []).flatMap((row) => [row.headline, row.analysis, row.upsetPath, row.historyNote]),
    ...(copy.storylines || []).flatMap((row) => [row.title, row.body]),
    ...(copy.awards || []).flatMap((row) => [row.title, row.body])
  ].filter((value) => typeof value === 'string');
}

function assertCanonicalManagerSpellings(copy, managerNames) {
  const canonical = new Map(managerNames.map((name) => [name.replace(/[^a-z0-9]/gi, '').toLowerCase(), name]));
  generatedProse(copy).forEach((text) => {
    const words = text.match(/[A-Za-z0-9_]+/g) || [];
    for (let start = 0; start < words.length; start += 1) {
      for (let size = 1; size <= 3 && start + size <= words.length; size += 1) {
        const phrase = words.slice(start, start + size).join(' '), normalized = phrase.replace(/[^a-z0-9]/gi, '').toLowerCase();
        const expected = canonical.get(normalized);
        if (expected && phrase.toLowerCase() !== expected.toLowerCase()) {
          throw new Error(`Generated copy misspells canonical manager ${expected} as "${phrase}".`);
        }
      }
    }
  });
}

function receiptRows(snapshot, prediction) {
  const predictions = new Map((prediction?.predictions || []).map((row) => [Number(row.matchupId), row]));
  return snapshot.matchups.map((matchup) => {
    const pick = predictions.get(Number(matchup.matchupId));
    if (!pick?.predictedWinner) return null;
    const winner = matchupWinner(matchup);
    return {
      winner,
      predictedWinner: pick.predictedWinner,
      predictionCorrect: winner === pick.predictedWinner,
      projectedScoreA: pick.projectedScoreA,
      projectedScoreB: pick.projectedScoreB,
      finalScoreA: matchup.currentScoreA,
      finalScoreB: matchup.currentScoreB
    };
  }).filter(Boolean);
}

function assertRecapClaims(copy, snapshot, prediction) {
  const rows = receiptRows(snapshot, prediction), receipts = gradePredictions(rows);
  if (!receipts) return;
  const correct = Number(String(receipts.correctWinners).split('/')[0]), graded = Number(receipts.graded);
  generatedProse(copy).forEach((text) => {
    if (!/\b(?:forecast|pick|prediction|favorite|receipt|desk|accuracy)\b/i.test(text)) return;
    for (const match of text.matchAll(/\b(\d+)\s*(?:-\s*)?(?:for|of)\s*-?\s*(\d+)\b/gi)) {
      if (Number(match[2]) === graded) assert(Number(match[1]) === correct, `Generated prediction record ${match[0]} does not match ${correct}-for-${graded}.`);
    }
    for (const match of text.matchAll(/\b(\d+)\s*[-/]\s*(\d+)\b/g)) {
      const left = Number(match[1]), right = Number(match[2]);
      if (left + right === graded) assert(left === correct, `Generated prediction record ${match[0]} does not match ${correct}-${graded - correct}.`);
      if (right === graded) assert(left === correct, `Generated prediction receipt ${match[0]} does not match ${correct}/${graded}.`);
    }
    if (/\b(?:accuracy|hit rate|correct picks?|receipt rate)\b/i.test(text)) {
      for (const match of text.matchAll(/\b(\d{1,3})%/g)) {
        assert(Number(match[1]) === Number(String(receipts.winnerAccuracy).replace('%', '')), `Generated prediction accuracy ${match[0]} does not match ${receipts.winnerAccuracy}.`);
      }
    }
    for (const match of text.matchAll(/\b(\d{1,3})\s*\/\s*100\b/g)) {
      if (/\bgrade\b/i.test(text)) assert(`${match[1]}/100` === receipts.deskGrade, `Generated desk grade ${match[0]} does not match ${receipts.deskGrade}.`);
    }
  });

}

function assertRecapAwards(copy, snapshot) {
  const highScore = Math.max(...snapshot.matchups.flatMap((row) => [Number(row.currentScoreA), Number(row.currentScoreB)]));
  const highManagers = new Set(snapshot.matchups.flatMap((row) => [
    Number(row.currentScoreA) === highScore ? row.managerA : null,
    Number(row.currentScoreB) === highScore ? row.managerB : null
  ]).filter(Boolean));
  (copy.awards || []).forEach((award) => {
    const claim = `${award.title || ''} ${award.body || ''}`;
    if (/\b(?:weekly|week\s+\d+|week[’']s|league[’']s)\s+(?:high|high scorer|scoring leader)|\bhighest\s+(?:team\s+)?score\b|\btop\s+(?:scorer|scoring team)\b|\bled the (?:week|league) in scoring\b|\boutscored the (?:entire )?league\b/i.test(claim)) {
      if (snapshot.postseason) assert(/\b(?:covered|active|verified)\s+playoff\s+matchups\b/i.test(claim) && !/\bleague\b/i.test(claim), 'Postseason scoring awards must be scoped to the covered playoff matchups, not the league.');
      assert(highManagers.has(award.recipient), `Generated weekly-high award names ${award.recipient}, but the verified leader is ${[...highManagers].join(' or ')}.`);
    }
  });
}

function assertResultsOnlyClaims(copy) {
  // Only a clear denial may mention a missing forecast. Strip those noun phrases
  // before rejecting all affirmative forecast, comparison and accuracy language.
  const noun = '(?:(?:original|published|pregame|pre-kickoff|weekend)\\s+)*(?:(?:preview|outlook)s?(?:\\s+forecasts?)?|(?:pick|prediction|forecast)s?)(?:\\s+(?:comparisons?|receipts?|grades?|accuracy))?|desk\\s+grade';
  const disclosure = new RegExp(`\\b(?:no|without|neither|not)\\s+(?:an?\\s+)?(?:${noun})(?:\\s*(?:,|or|nor|and)\\s*(?:${noun}))*`, 'gi');
  generatedProse(copy).forEach((text) => {
    const claims = text.replace(disclosure, '');
    assert(!/\b(?:predict(?:ed|ion|ions)?|forecast(?:s|ed|ing)?|project(?:ed|ion|ions)?|picks?|previews?|outlooks?|favou?r(?:ite|ites|ed|s)?|underdogs?|upsets?|receipts?|accuracy|correct\s+picks?|hit\s+rate|desk\s+grade)\b/i.test(claims), 'Results-only recap cannot invent predictions, projection comparisons, favorites, upsets, prediction receipts or a desk grade.');
  });
}

export function articleCopySchema(snapshot, type) {
  const matchupIds = snapshot.matchups.map((matchup) => matchup.matchupId);
  const managerNames = snapshot.teams.map((team) => team.manager);
  const factIds = unique([...(snapshot.factIds || []), ...snapshot.matchups.flatMap((matchup) => matchup.factIds)]);
  const matchupItem = {
    type: 'object',
    additionalProperties: false,
    properties: {
      matchupId: { type: 'integer', enum: matchupIds },
      headline: stringField(120),
      analysis: stringField(450),
      upsetPath: stringField(280),
      historyNote: stringField(220),
      factIds: { type: 'array', minItems: 1, maxItems: 6, items: { type: 'string', enum: factIds } }
    },
    required: ['matchupId', 'headline', 'analysis', 'upsetPath', 'historyNote', 'factIds']
  };
  const storylineItem = {
    type: 'object',
    additionalProperties: false,
    properties: {
      title: stringField(100),
      body: stringField(350),
      subjects: { type: 'array', minItems: 1, maxItems: 4, items: { type: 'string', enum: managerNames } },
      factIds: { type: 'array', minItems: 1, maxItems: 6, items: { type: 'string', enum: factIds } }
    },
    required: ['title', 'body', 'subjects', 'factIds']
  };
  const awardItem = {
    type: 'object',
    additionalProperties: false,
    properties: {
      title: stringField(80),
      recipient: { type: 'string', enum: managerNames },
      body: stringField(200),
      factIds: { type: 'array', minItems: 1, maxItems: 4, items: { type: 'string', enum: factIds } }
    },
    required: ['title', 'recipient', 'body', 'factIds']
  };
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      title: stringField(120),
      dek: stringField(220),
      lead: { type: 'array', minItems: 2, maxItems: 3, items: stringField(600) },
      pullQuote: stringField(150),
      keyStat: {
        type: 'object',
        additionalProperties: false,
        properties: { label: stringField(50), value: stringField(50), note: stringField(150) },
        required: ['label', 'value', 'note']
      },
      matchups: { type: 'array', minItems: matchupIds.length, maxItems: matchupIds.length, items: matchupItem },
      storylines: { type: 'array', minItems: 3, maxItems: 3, items: storylineItem },
      awards: { type: 'array', minItems: type === 'recap' ? 3 : 0, maxItems: type === 'recap' ? 5 : 0, items: awardItem }
    },
    required: ['title', 'dek', 'lead', 'pullQuote', 'keyStat', 'matchups', 'storylines', 'awards']
  };
}

export function validateArticleCopy(copy, snapshot, type = 'preview', options = {}) {
  assert(copy && typeof copy === 'object', 'The model did not return an article object.');
  const expectedIds = snapshot.matchups.map((matchup) => matchup.matchupId).sort((a, b) => a - b);
  const actualIds = (copy.matchups || []).map((matchup) => matchup.matchupId).sort((a, b) => a - b);
  assert(JSON.stringify(actualIds) === JSON.stringify(expectedIds), 'Generated matchup IDs do not match the snapshot.');
  const factIds = new Set([...(snapshot.factIds || []), ...snapshot.matchups.flatMap((matchup) => matchup.factIds)]);
  const managerNames = new Set(snapshot.teams.map((team) => team.manager));
  const matchupById = new Map(snapshot.matchups.map((matchup) => [matchup.matchupId, matchup]));
  copy.matchups.forEach((item) => {
    const matchup = matchupById.get(item.matchupId);
    assert(matchup, `Unknown generated matchup: ${item.matchupId}.`);
    item.factIds.forEach((id) => assert(factIds.has(id), `Unknown fact ID in generated matchup copy: ${id}`));
    if (type === 'late-preview' && snapshot.forecastContext?.coveragePolicy === 'partial-matchups-v1' && matchup.forecastStatus === 'incomplete') {
      for (const [field, value] of Object.entries(incompleteOutlookNotice(matchup))) assert(item[field] === value, `Incomplete outlook matchup ${item.matchupId} must use the verified data notice for ${field}.`);
    }
  });
  (copy.storylines || []).flatMap((item) => item.factIds || []).forEach((id) => assert(factIds.has(id), `Unknown storyline fact ID: ${id}`));
  (copy.awards || []).flatMap((item) => item.factIds || []).forEach((id) => assert(factIds.has(id), `Unknown award fact ID: ${id}`));
  (copy.storylines || []).flatMap((item) => item.subjects || []).forEach((name) => assert(managerNames.has(name), `Unknown storyline manager: ${name}`));
  (copy.awards || []).forEach((item) => assert(managerNames.has(item.recipient), `Unknown award manager: ${item.recipient}`));
  const text = JSON.stringify(copy);
  assert(!/<\/?[a-z][^>]*>/i.test(text), 'Generated copy contains raw HTML.');
  assert(!/\b(?:nigger|faggot|retard)\b/i.test(text), 'Generated copy failed the editorial language gate.');
  assert(safeText(copy.title, 140).length >= 12, 'Generated headline is too short.');
  assertCanonicalManagerSpellings(copy, snapshot.teams.map((team) => team.manager));
  if (type === 'recap') {
    assertRecapAwards(copy, snapshot);
    if (options.lateForecast !== true && options.resultsOnly !== true) assertRecapClaims(copy, snapshot, options.prediction);
  }
  if (options.resultsOnly === true) {
    assert(type === 'recap', 'Results-only copy must be a recap.');
    assertResultsOnlyClaims(copy);
  }
  if (type === 'late-preview' || options.lateForecast === true) {
    const hindsightClaims=generatedProse(copy).join('\n').replace(/\b(?:no|not\s+(?:an?\s+)?|without\s+(?:an?\s+)?|never\s+had\s+(?:an?\s+)?|rather\s+than\s+(?:an?\s+)?)\s*(?:original\s+)?(?:pregame\s+)?(?:pick|prediction|forecast|preview)s?\b/gi,'');
    assert(!/\boriginal\s+(?:pregame\s+)?(?:pick|prediction|forecast|preview)s?\b/i.test(hindsightClaims), 'Late-outlook copy must not describe an original pick or prediction.');
    assert(!/\bpregame\s+(?:pick|prediction|forecast|preview)s?\b/i.test(hindsightClaims), 'Late-outlook copy must not imply it was published before kickoff.');
  }
  return copy;
}
