import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {EASY_BODIES, definitionBody} from '../core/definitions.mjs';
import {DIFFICULTY_LEVELS, HARD_WORDS, HARD_IDIOMS, EASY_IDIOMS, applyDifficulty, computeStarterCells} from '../core/difficulty.mjs';
import {expandCandidates} from '../core/expansion.mjs';
import {applyGameMode} from '../core/modes.mjs';
import {generateVerifiedEditions} from '../core/verified-bank.mjs';
import {assertPrintableReport, createReportPdf} from '../src/pdf.mjs';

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

test('EASY_BODIES household definitions are valid, concise, and non-leaking', () => {
 assert.ok(Object.keys(EASY_BODIES).length >= 65);
 for (const [word, body] of Object.entries(EASY_BODIES)) {
  assert.match(word, /^\p{Script=Han}{2,4}$/u);
  assert.equal(definitionBody(word), body);
  assert.ok(!body.includes(word), `${word} leaks itself`);
  assert.ok(body.endsWith('。'), `${word} missing period`);
  assert.ok(Array.from(body + '（' + word.length + '字）').length <= 60, `${word} too long`);
 }
});

test('easy, medium, and hard difficulty levels filter vocabulary and compute starter cells without breaking PDF parity', async () => {
 assert.throws(() => applyDifficulty(autoBank, 'impossible'));
 const regular = readFileSync(new URL('../dist/NotoSansTC-Regular.ttf', import.meta.url));
 const bold = readFileSync(new URL('../dist/NotoSansTC-Bold.ttf', import.meta.url));

 for (const diff of ['easy', 'medium', 'hard']) {
  const cfg = applyGameMode(autoBank, {mode: 'standard', topic: 'all', difficulty: diff});
  if (diff === 'easy') {
   assert.ok(cfg.packet.idioms.every(c => EASY_IDIOMS.has(c.word)));
   assert.ok(cfg.packet.news.candidates.every(c => !HARD_WORDS.has(c.word)));
  } else if (diff === 'medium') {
   assert.ok(cfg.packet.idioms.every(c => !HARD_IDIOMS.has(c.word)));
   assert.ok(cfg.packet.news.candidates.every(c => !HARD_WORDS.has(c.word)));
  }

  const report = generateVerifiedEditions(cfg.packet, {count: 2, seed: 12, attempts: 24, solverOptions: cfg.solverOptions});
  assert.equal(report.status, 'COMPLETE', `difficulty=${diff} failed to complete`);
  for (const ed of report.editions) {
   ed.starter_cells = computeStarterCells(ed, diff);
   if (diff === 'hard') assert.equal(ed.starter_cells.length, 0);
   if (diff === 'easy') assert.ok(ed.starter_cells.length >= 4);
   if (diff === 'medium') assert.ok(ed.starter_cells.length >= 1 && ed.starter_cells.length <= 2);

   // Ensure no entire entry is 100% pre-filled by starter_cells
   const starterSet = new Set(ed.starter_cells.map(p => p.row + ',' + p.col));
   for (const e of [...ed.player.clues.H, ...ed.player.clues.V]) {
    let revealed = 0;
    for (let i = 0; i < e.length; i++) {
     const r = e.row + (e.direction === 'V' ? i : 0);
     const c = e.col + (e.direction === 'H' ? i : 0);
     if (starterSet.has(r + ',' + c)) revealed++;
    }
    assert.ok(revealed < e.length, `entry ${e.direction}${e.number} completely revealed on ${diff}`);
   }
  }
  report.difficulty = {id: diff, label: DIFFICULTY_LEVELS[diff].label, shortLabel: DIFFICULTY_LEVELS[diff].shortLabel};
  assert.equal(assertPrintableReport(report), true);
  if (diff === 'easy') {
   const pdfBytes = await createReportPdf(report, {regular, bold});
   assert.ok(pdfBytes.byteLength > 10000);
  }
 }
});
