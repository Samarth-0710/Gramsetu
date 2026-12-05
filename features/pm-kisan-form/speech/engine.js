const TTS_VOICES = {
  en: ['English (America)', 'en-us'],
  kn: ['Kannada', 'kn'],
  hi: ['Hindi', 'hi'],
  te: ['Telugu', 'te'],
};

let synthesis;

export async function synthesize(text, lang) {
  synthesis ??= import('@echogarden/espeak-ng-emscripten').then(async ({ default: init }) => {
    const module = await init();
    return new module.eSpeakNGWorker();
  });
  const engine = await synthesis;
  const [voiceName, voiceCode] = TTS_VOICES[lang] || TTS_VOICES.en;
  if (engine.set_voice(voiceName, voiceCode) !== 0) throw Error('Voice missing');
  engine.set_rate(185);
  const chunks = [];
  engine.synthesize(text, pcm => {
    chunks.push(Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength));
    return false;
  });
  const pcm = Buffer.concat(chunks);
  const wav = Buffer.alloc(44);
  wav.write('RIFF');
  wav.writeUInt32LE(36 + pcm.length, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  const rate = engine.get_samplerate();
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([wav, pcm]);
}
