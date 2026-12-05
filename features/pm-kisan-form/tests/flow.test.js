import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PDFDocument } from 'pdf-lib';
import { candidateGroups, extractCandidates, applyCandidate, reviewedData } from '../src/mapping.js';
import { missingFields, normalize, printErrors } from '../src/validation.js';
import { exportFilledPdf } from '../src/pdf.js';
import { questions } from '../src/schema.js';
import { answers, syntheticCards } from './fixtures.js';

test('suggestions flag disagreements and require an explicit choice; voter match maps both fields', () => {
  const suggestions = Object.entries(syntheticCards).flatMap(([slot, lines]) => extractCandidates(lines.join('\n'), slot, 83));
  const groups = candidateGroups(suggestions);
  assert.deepEqual(groups.filter(g => g.conflict).map(g => g.id).sort(), ['address', 'name']);
  assert.equal(groups.find(g => g.id === 'aadhaar').items[0].value, '999900000000');
  assert.deepEqual(applyCandidate({}, 'cardNo', 'zzz 0000000'), { idProof: 'Voter ID', cardNo: 'ZZZ0000000' });
  assert.throws(() => applyCandidate({}, 'age', '35'));
  assert.equal(reviewedData(answers).family[0].relation, 'Child');
  assert.equal(reviewedData(answers).answers.accountAgain, undefined);
});

test('guided flow inserts rows, returns skipped conflicts and requires matching bank inputs', () => {
  assert.equal(missingFields({})[0].id, 'district');
  assert.equal(missingFields({ ...answers, landCount: '2' })[0].id, 'land.1.pattadar');
  assert.deepEqual(missingFields({ ...answers, 'land.0.dag': '' }, new Set(['land.0.dag'])), []);
  assert.deepEqual(missingFields(answers, new Set(), new Set(['dob'])).map(f => f.id), ['dob']);
  assert.deepEqual(missingFields({ ...answers, accountAgain: '000000000002' }).map(f => f.id), ['accountAgain']);
  assert.deepEqual(missingFields(answers), []);
  assert.equal(normalize(questions(answers).find(f => f.id === 'ex1'), 'ಇಲ್ಲ'), 'No');
  assert.equal(normalize(questions(answers).find(f => f.id === 'dob'), '೧೨/೬/೧೯೮೮'), '12/06/1988');
  assert.deepEqual(printErrors({ ...answers, name: 'ಮಾಯಾ' }).map(f => f.id), ['name']);
});

test('export retains the three original pages and appends overflow', async () => {
  const original = await readFile('registration form.pdf');
  const direct = await exportFilledPdf(original, answers);
  assert.equal((await PDFDocument.load(direct)).getPageCount(), 3);
  const overflow = { ...answers, landCount: '5' };
  for (let i = 1; i < 5; i++) {
    for (const [id, value] of Object.entries(answers).filter(([key]) => key.startsWith('land.0.'))) {
      overflow[id.replace('.0.', `.${i}.`)] = value;
    }
  }
  assert.equal((await PDFDocument.load(await exportFilledPdf(original, overflow))).getPageCount(), 4);
  await assert.rejects(exportFilledPdf(original, { ...answers, ex6: '' }));
});
