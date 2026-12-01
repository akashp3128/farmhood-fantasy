# Farmhood Press generator

The public site reads approved JSON from `content/articles/`. Generation happens only in a trusted server-side environment; no AI credential is shipped to the browser.

## Local fact refresh

```sh
node scripts/press/generate.mjs --type preview --season 2026 --week 1 --snapshot-only
node scripts/press/validate.mjs
```

## AI draft generation

Set `OPENAI_API_KEY` in the server environment, then run:

```sh
node scripts/press/generate.mjs --type preview --season 2026 --week 1 --tone spicy
```

The generator uses the Responses API with strict Structured Outputs. Generated prose is merged with deterministic projections, probabilities, injury data and lineup snapshots before validation.

## Cost controls

- The default model is `gpt-5.6-terra`. `OPENAI_MODEL` can override it, but the selected model must have pricing configured in `config.mjs`.
- Each request has an immutable edition ceiling: Preview and Recap are capped at 2,600 output tokens and $0.07; Weekend Outlook is capped at 2,300 output tokens and $0.065. Before generation, OpenAI's token-count endpoint measures the exact input and blocks any request whose standard-tier worst case exceeds its ceiling. `PRESS_MAX_ESTIMATED_COST_USD` may lower a ceiling but can never raise it.
- A normal edition sends two featured starters per team plus every injured or swap-affected starter instead of every roster row. The late-outlook payload is even tighter: one leading locked player, one leading remaining player, and the injury/swap exceptions needed for context.
- A Preview and Recap each use one model request. Live scores, projections, injuries and Lineup Watch updates use Sleeper data and make no OpenAI request.
- A Weekend Outlook also uses one model request, but only as a recovery path when kickoff has already happened and no original Preview exists.
- Every article response that reports usage is written to `content/usage/ledger.json` immediately. Successful drafts are summarized in the workflow; an automatic paid response that fails before publication is pushed to a recovery branch and preserved as an artifact so scheduled retries cannot buy the same draft again.
- Re-running an existing edition exits successfully without contacting OpenAI. A locked original Preview can never be overwritten; its live follow-up belongs in Lineup Watch.
- Publication writes remain serialized because every edition updates the shared article index and usage ledger. Review locks are scoped to the same season, week and edition; Preview and Weekend Outlook conflict with each other for the same week. A failed Outlook cannot block another week, its results-only Recap, or unrelated deterministic waivers. Exact paid-attempt reservations remain protected even if their recovery PR was closed or branch removed. Recover that saved attempt rather than deleting a lock to buy it again. Blocked or unverifiable reviews fail visibly before any AI request.
- Only whitespace/case variations of an exact canonical manager handle are normalized in narrative fields before validation. Spelling changes, factual claims, IDs, structured subjects and award recipients are not repaired by guesswork. Corrections are logged in the saved checkpoint.
- Manual and automatic AI jobs reserve the exact edition before spending. Proven pre-request failures can release the unused reservation; requests that started but timed out keep the lock because their billing outcome is uncertain.

Use `--force` only to intentionally replace an existing unlocked draft. It does not override a locked original Preview, an immutable Weekend Outlook, an open Press review, or an unpublished Press branch.

## Late Weekend Outlook

If the Thursday game has already started and the week has no pregame Preview, choose **late-preview** in the workflow or run:

```sh
node scripts/press/generate.mjs --type late-preview --season 2026 --week 3 --tone spicy
```

The recovery edition is deliberately different from a normal Preview:

- It is available only while Sleeper reports the week as live.
- It is rejected if `pre.json`, an original Preview, or a locked original prediction exists.
- It freezes one immutable `content/snapshots/2026/week-NN/live.json` and writes `week-NN-late-preview.json` as a **Weekend Outlook**.
- Each matchup forecast is official points already scored plus projections only for starters whose games had not begun at capture time. Missing remaining projections make that matchup incomplete, so no winner or probability is claimed.
- A missing or unrecognized NFL game status is **unknown**, not a bye or an unstarted game. That team's remaining projection and estimated final are withheld; the affected matchup has no winner lean or probability. The article names the pending game-status data while retaining verified current scores. Unsafe lineup-swap suggestions are also excluded.
- One missing starter status no longer blocks five otherwise verified matchup reports. Before OpenAI is contacted, at least 80% of occupied starters must have recognized game statuses **and** at least 80% of matchups must have complete forecasts (five of this league's six). Broad feed outages still stop publication at zero generation cost. The validator independently recomputes coverage and every withheld forecast from the frozen starters; unavailable values may never be replaced with zero.
- An incomplete matchup uses a deterministic notice with captured official scores and the reason its forecast is unavailable, not AI-written winner or score claims. The original paid copy and notice substitutions remain auditable in the recovery checkpoint until the validated edition is saved. The other five matchup reports keep their generated journalism.
- Thursday's known results are disclosed as known state. The prompt and validator prohibit original-pick or hindsight-as-foresight language.
- Every late forecast has `receiptEligible: false`. It is never included in original-prediction accuracy, even after the week becomes final.
- It cannot be regenerated or replaced, including with `--force`. Manual runs still require review; the approved scheduled pipeline may publish its first validated copy automatically.
- A later Recap may use the frozen late-outlook lineage when no original Preview exists, but its receipts remain `null` and it does not publish `predictionCorrect` fields.

Do not create a synthetic `pre.json` after kickoff. The separate `live.json` snapshot is the audit trail proving when the outlook was captured and which scores were already known.

## Verified postseason editions

The approved format is six championship-bracket teams with one-week rounds: first round in Week 15, semifinals in Week 16, and championship/third place in Week 17. Preview, Weekend Outlook and Recap editions may cover these weeks. Automatic Waiver Wire reports remain limited to the 14-week regular season.

- Both official Sleeper brackets and the exact weekly opponent rows must agree before generation. A populated bracket during the regular season is preliminary, not an official playoff field. Unsupported settings, unresolved opponents, stale sources and missing scores stop before any AI request. Forecast editions additionally require a fresh successful player feed; a cached projection fallback cannot authorize a paid postseason forecast. Settled final recaps do not require usable projections.
- Capsules, prediction ledgers, lineup baselines and coverage gates contain only actual paired participants, including verified consolation and placement games. Byes and idle teams are disclosed separately and never receive invented opponents. The 80% projection/game-status safeguards are unchanged and apply to active participants only.
- A playoff Recap requires the official final-scoring marker and settled results for every covered bracket pairing. Roster wins/losses stop at the regular season and are never used to settle playoff weeks. A marker/bracket disagreement is unverified, not a live week or a reason to publish an older recap.
- Final winners-bracket results use official advancement, including an official tied-score result. The reported consolation bracket may advance the lower-scoring side, as observed in Farmhood's historical fixture. Capsules retain numeric scoring results separately from `advancingManager`; advancement must never be described as a higher-score win or inferred from an undocumented settings enum.
- Every snapshot freezes its source proof. The publication validator independently reconstructs the bracket/pairing/settlement context and checks exact article, lineup and prediction membership. Reused final snapshots must pass the same proof gate before token counting or generation. Existing regular-season archives keep their original validation contract.
- Scoring awards are explicitly scoped to the **covered playoff matchups**, not the entire league. Prediction lineage, immutable original/late forecasts, results-only restrictions, per-article costs and paid-attempt recovery protections remain unchanged.

## Weekly Waiver Wire

The waiver recap is a deterministic, zero-token Press edition generated from Sleeper's weekly transaction endpoint:

```sh
node scripts/press/generate-waivers.mjs --season 2026 --week 3
node scripts/press/validate.mjs
```

- It includes only `complete` transactions whose type is `waiver` or `free_agent` and whose Sleeper `leg` matches the requested week. Trades, pending claims and failed claims are excluded.
- Player IDs are resolved through Sleeper's full NFL player map once per weekly generation so an inactive or IR player being dropped is not lost. A verified NFL team code may fall back to a `<TEAM> D/ST` label; an unresolved non-defense player blocks publication.
- Roster IDs must resolve through the canonical `PRESS_CONFIG.rosterNames` mapping. An unknown manager blocks publication.
- Waiver bid, priority and claim-sequence values are published only when Sleeper supplies them. A recorded `$0` bid or priority `0` is preserved rather than treated as missing.
- The raw normalized record is frozen in `content/transactions/<season>/week-NN.json`; the public article is `content/articles/<season>/week-NN-waiver-recap.json` with type `week_waiver_recap` and edition `Waiver Wire`.
- All displayed transaction times use the league timezone, `America/Chicago` (Central time).
- The article copy contains only deterministic counts and verified add/drop facts. It makes no claim that a move was smart, bad, successful on the field or caused by information outside the transaction record.
- A zero-transaction week intentionally publishes a useful “No Completed Moves” report.
- Once either the weekly transaction snapshot or article exists, regeneration is blocked before any Sleeper or OpenAI request. The frozen Wednesday report is never silently rewritten by a later retry.
- Generation makes zero OpenAI requests and does not add an entry to the AI usage ledger.

## Automatic Central-time schedule

`.github/workflows/farmhood-press-auto.yml` publishes approved recurring editions directly to `main` after deterministic tests and publication validation:

- **Tuesday morning:** Recap at 9:07, 9:37 and a 10:07 recovery attempt.
- **Wednesday afternoon:** Waiver Wire at 2:07, 2:37 and a 3:07 recovery attempt.
- **Friday morning:** post-Thursday Weekend Outlook at 9:07, 9:37 and a 10:07 recovery attempt.

Every schedule uses the IANA timezone `America/Chicago`, so GitHub handles CST/CDT automatically. The off-minute attempts avoid the busiest top-of-hour scheduling window. Deterministic article IDs, immutable snapshots and pre-request planning make repeated attempts cost $0 after the first success.

The November 13 and 20, 2026 Friday runs reached the correct week but stopped before AI generation because one occupied starter lacked an NFL game status. Their unused reservations were released; the failures were not a credential, token-credit, scheduling, or Pages deployment problem. The partial-matchup safeguards above address that failure without guessing whether the missing player's game had started. Older completed weeks must not be backfilled as supposedly pregame forecasts.

The planner derives week numbers from Sleeper rather than calendar arithmetic. Tuesday targets the latest finalized week only; retries cannot silently buy a backlog of historical recaps. Older backfills require an explicit week. Wednesday and Friday use the current Sleeper leg. Friday never replaces an original Preview. An open review blocks only the conflicting edition, before any AI request.

If a finalized week never had a published forecast, its Recap uses explicit **results-only** mode: final scores and starter performances, no reconstructed predictions, no projection comparisons and no accuracy grades. A broken published forecast must still be repaired; it cannot be silently discarded. Existing locked original/late forecasts retain their strict source lineage.

An already-published edition is a zero-generation retry, but the automatic workflow still verifies GitHub Pages. This lets a later retry repair a failed deployment without purchasing another draft. If planning calls for a new article but generation produces none, the run fails visibly instead of reporting a successful empty publication.

Scheduled Recaps and Weekend Outlooks use at most one AI request each. The Waiver Wire is deterministic and uses zero AI tokens. Manual or forced generation remains review-only. A paid automatic failure creates a recovery branch before later retries, protecting the token spend from accidental duplication.

For GitHub, add `OPENAI_API_KEY` as a repository Actions secret and use the **Farmhood Press draft** workflow. The workflow opens a draft pull request; it does not publish directly. Review and merge that pull request to publish through the existing GitHub Pages deployment. The repository setting **Allow GitHub Actions to create and approve pull requests** must be enabled; the workflow creates review PRs but never approves them.

Choose **credential-test** for a zero-generation check of the secret and configured model. Choose **connection-test** for a tiny structured response that also confirms credits and generation readiness. Choose **generate** for a reviewed Preview, late-preview Weekend Outlook, deterministic Waiver Wire, or Recap draft. If a draft cannot be created—for example, another Press review is open, the requested edition already exists, the late-preview timing/lineage rules are not satisfied, or a Recap is not final—the workflow fails visibly with a zero-cost explanation instead of looking successful without producing anything.

## Publication health and safe recovery

The Press selects the expected edition by the verified league season/week, not by the newest archive entry. Current article files are identity-checked once. Old articles remain available through an explicit Archive banner or older-edition button; they are never silently presented as the current week's report.

- The status strip distinguishes Published, Pending, Overdue, Blocked, Not scheduled and Checking data. Deadlines use Chicago calendar time, including daylight saving time, and a 15-minute grace after the final retry. Stale or uncertain source data is shown separately and cannot establish an overdue target. Postseason recaps need independently verified bracket/weekly-score settlement.
- The existing lineup refresh reevaluates status. There is no new independent polling timer or paid generation request. The small `content/press/status.json` file is read once alongside the article index; missing status history is safe.
- A separate reporting job checks out fresh `main` and stages only the exact health file. Unvalidated article, prediction, snapshot, recovery and usage files from a failed paid attempt never enter a health-only commit. Each reporting run preserves a small sanitized diagnostic artifact; raw credentials and generated copy are excluded.
- An unsuccessful **final scheduled retry** creates or updates a single season/week/edition GitHub issue. A verified later publication resolves only that exact issue. GitHub email delivery depends on the owner's existing notification settings; no email service or new recipient is configured. Alerts never authorize a second paid attempt.
- If an article is already on `main` and only Pages failed, use **Re-run failed jobs** on the original automatic run after inspecting it. The planner detects the published identity, skips generation and can verify deployment without purchasing another article. A health-only build can repair the site while the original failed-deployment flag remains visible until a verified normal retry; the report deliberately does not declare recovery from a pending or unknown deployment.
- If a paid request began but no article was published, recover the existing checkpoint/reservation branch. Do not delete the reservation, use force, or buy a second response just to clear an alert. A pre-request failure with a proven unused reservation remains eligible for normal retries.
- Limits: an in-workflow reporter cannot prove that GitHub never triggered a schedule or that an entire runner was lost. The public deadline model can still show a missing edition when fresh league data establishes its target. An independent external uptime watcher is a separate future integration, not a guarantee made by this workflow.

For offline browser review, open `tests/postseason-preview.html` on the local server. It is explicitly marked as a 2025 historical test fixture, uses generic roster labels, and makes no Sleeper or OpenAI requests. It is not current league reporting.
