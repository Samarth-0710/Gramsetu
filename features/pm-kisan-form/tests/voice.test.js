import assert from 'node:assert/strict';
import test from 'node:test';
import { command, readback } from '../src/commands.js';
import { concisePrompt, formatSpeechError } from '../src/voice.js';

test('yes is an applicant answer until a provisional value is being confirmed', () => {
  assert.equal(command('Yes.', false), undefined);
  assert.equal(command('yes', true), 'confirm');
  assert.equal(command('ok', true), 'confirm');
  assert.equal(command('confirm', true), 'confirm');
  assert.equal(command('haudu', true), 'confirm');
  assert.equal(command('sare', true), 'confirm');
  assert.equal(command('no', true), 'correct');
  assert.equal(command('retry', true), 'correct');
  assert.equal(command('illa', true), 'correct');
  assert.equal(command('ledu', true), 'correct');
  assert.equal(command('ಇಲ್ಲ', true), 'correct');
  assert.equal(command('ಹಿಂದೆ', false), 'back');
  assert.equal(readback('0019', 'en'), 'zero zero one nine');
  assert.equal(readback('01', 'kn'), 'ಸೊನ್ನೆ ಒಂದು');
});

test('formatSpeechError covers mic and SpeechRecognition failure codes clearly', () => {
  assert.match(formatSpeechError('not-allowed'), /not-allowed/i);
  assert.match(formatSpeechError('NotAllowedError'), /not-allowed/i);
  assert.match(formatSpeechError('service-not-allowed'), /service-not-allowed/i);
  assert.match(formatSpeechError('audio-capture'), /audio-capture/i);
  assert.match(formatSpeechError('NotFoundError'), /NotFoundError/i);
  assert.match(formatSpeechError('no-speech'), /no-speech/i);
  assert.match(formatSpeechError('network'), /network/i);
  assert.match(formatSpeechError('missing-api', 'te-IN'), /SpeechRecognition unsupported.*te-IN/i);
  assert.equal(concisePrompt('Number of family members to list (0–50)'), 'Number of family members to list');
  assert.equal(concisePrompt('Aadhaar number (if available)?'), 'Aadhaar number?');
});
