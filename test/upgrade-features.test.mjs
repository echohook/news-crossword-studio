import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {EXPERIENCED_DEFINITIONS,EXPERIENCED_PROFILE,experiencedEventBody} from '../core/experienced-definitions.mjs';
import {EXPANSION_IDIOMS} from '../core/expansion-definitions.mjs';
import {expandCandidates} from '../core/expansion.mjs';
import {MAX_EDITIONS,clueKey} from '../core/edition-policy.mjs';
import {GAME_MODES,GAME_TOPICS,applyGameMode,resolveGameConfig} from '../core/modes.mjs';
import {solve} from '../core/solver.mjs';
import {validatePuzzle} from '../core/validator.mjs';
import {gradeAnswers,createAnswerTemplate} from '../core/worksheet.mjs';
import {generateVerifiedEditions} from '../core/verified-bank.mjs';
import {assertPrintableReport,createReportPdf} from '../src/pdf.mjs';

function loadFixtureBank() {
 const base = JSON.parse(readFileSync(new URL('./fixtures/multi-weekly.json', import.meta.url), 'utf8'));
 const expanded = expandCandidates(base.news.events, base.news.candidates);
 const seenIdioms = new Set(base.idioms.map(c => c.word));
 base.news.candidates.push(...expanded.knowledge);
 base.idioms.push(...expanded.idioms.filter(c => !seenIdioms.has(c.word)));
 delete base.automation?.generation_check;
 return base;
}
const autoBank = loadFixtureBank();

test('expanded dictionary and idiom bank exceed target thresholds with unique non-leaking clues', () => {
 assert.ok(Object.keys(EXPERIENCED_DEFINITIONS).length >= 500);
 assert.ok(EXPANSION_IDIOMS.size >= 120);
 assert.equal(MAX_EDITIONS, 15);
 const seenClues = new Set();
 for (const [word, {body}] of Object.entries(EXPERIENCED_DEFINITIONS)) {
  assert.match(word, /^\p{Script=Han}{2,4}$/u);
  assert.ok(!body.includes(word), `${word} leaks into its own clue`);
  assert.ok(Array.from(body + '（' + word.length + '字）').length <= 60, `${word} clue exceeds 60 chars`);
  const ck = clueKey(body);
  assert.ok(!seenClues.has(ck), `duplicate clue key on ${word}`);
  seenClues.add(ck);
 }
});

test('multi-clause and extended-referent event clues extract clean reported statements without placeholders', () => {
 const c1 = experiencedEventBody({title: '因應寒流南下　氣象署發布全台低溫特報', fact_status: 'reported'}, {word: '氣象署', kind: '機關或組織'});
 assert.equal(c1, '據報導，因應寒流南下，某機關或組織發布全台低溫特報。');
 const c2 = experiencedEventBody({title: '人工智慧帶動先進製程需求持續成長', fact_status: 'reported'}, {word: '人工智慧', kind: '專業用語'});
 assert.equal(c2, '據報導，機器學習與生成技術帶動先進製程需求持續成長。');
 assert.ok(!c1.includes('氣象署') && !c2.includes('人工智慧'));
});

test('solver supports backtrack, preferConnected, and 210 reserveEntries while rejecting invalid types', () => {
 assert.throws(() => solve([{id: 'a', word: '台灣', event_id: 'e1'}], {backtrack: 'yes'}));
 assert.throws(() => solve([{id: 'a', word: '台灣', event_id: 'e1'}], {preferConnected: 1}));
 assert.throws(() => solve([{id: 'a', word: '台灣', event_id: 'e1'}], {reserveEntries: 211}));
 const cfg = applyGameMode(autoBank, {mode: 'mini', topic: 'all'});
 const res = generateVerifiedEditions(cfg.packet, {count: 2, seed: 11, attempts: 16, solverOptions: cfg.solverOptions});
 assert.equal(res.status, 'COMPLETE');
 assert.equal(res.generated_count, 2);
 for (const ed of res.editions) {
  assert.equal(ed.puzzle.expected.length, 6);
  assert.ok(validatePuzzle(ed.puzzle).valid);
 }
});

test('all five game modes and topic filters produce valid printable puzzles and interactive grading', async () => {
 assert.throws(() => resolveGameConfig({mode: 'unknown'}));
 assert.throws(() => resolveGameConfig({topic: 'unknown'}));
 // Pick the topic with the richest candidate pool in the rolling auto-news bank so CI never flakes on quiet news weeks
 const focusTopic = Object.keys(GAME_TOPICS)
  .filter(t => t !== 'all')
  .map(t => ({t, count: applyGameMode(autoBank, {mode: 'focus', topic: t}).packet.news.candidates.length}))
  .sort((a, b) => b.count - a.count)[0].t;
 // Also verify technology topic filter behavior deterministically regardless of rolling RSS volume
 const techFiltered = applyGameMode(autoBank, {mode: 'focus', topic: 'technology'});
 assert.equal(techFiltered.topicSpec.id, 'technology');
 assert.equal(techFiltered.packet.editorial_policy, undefined);
 assert.deepEqual(techFiltered.packet.mix, GAME_MODES.focus.mix);

 for (const [mode, topic] of [['standard', 'all'], ['mini', 'all'], ['challenge', 'all'], ['idiom', 'all'], ['focus', focusTopic]]) {
  const cfg = applyGameMode(autoBank, {mode, topic});
  const report = generateVerifiedEditions(cfg.packet, {count: 1, seed: 5, attempts: 24, solverOptions: cfg.solverOptions});
  assert.equal(report.status, 'COMPLETE', `failed mode=${mode} topic=${topic}`);
  assert.equal(assertPrintableReport(report), true);
  const puzzle = report.editions[0].puzzle;
  assert.equal(puzzle.expected.length, GAME_MODES[mode].mix.news + GAME_MODES[mode].mix.idiom);

  // Verify interactive play grading lifecycle (blank -> wrong -> full 100% solved)
  const blank = createAnswerTemplate(puzzle);
  const g0 = gradeAnswers(puzzle, blank);
  assert.equal(g0.solved, false);
  assert.equal(g0.answered, 0);

  const fullAnswers = [...report.editions[0].answers.clues.H, ...report.editions[0].answers.clues.V]
   .map(e => ({number: e.number, direction: e.direction, answer: e.answer}));
  const gSolved = gradeAnswers(puzzle, {schema_version: '1.0', worksheet_id: blank.worksheet_id, answers: fullAnswers});
  assert.equal(gSolved.status, 'GRADED');
  assert.equal(gSolved.solved, true);
  assert.equal(gSolved.score, 100);

  if (mode === 'challenge') {
   const regular = readFileSync(new URL('../dist/NotoSansTC-Regular.ttf', import.meta.url));
   const bold = readFileSync(new URL('../dist/NotoSansTC-Bold.ttf', import.meta.url));
   const pdfBytes = await createReportPdf(report, {regular, bold});
   assert.ok(pdfBytes.byteLength > 10000);
  }
 }
});
