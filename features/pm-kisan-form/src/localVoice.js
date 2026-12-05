export const silenceMs = 550;

export async function service(action, lang, body, signal) {
  const response = await fetch('/local-speech/' + action + '?lang=' + lang, { method: 'POST', body, signal });
  if (!response.ok) throw Error((await response.text()) || 'Speech synthesis unavailable');
  return response;
}

function encodeWavBase64(samples, sampleRate = 16000) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function recordAudioWav(signal, status, timeoutMs = 10000) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
  });
  let ctx;
  try {
    signal.throwIfAborted();
    ctx = new AudioContext({ sampleRate: 16000 });
    await ctx.audioWorklet.addModule('/voice-capture.js');
    await ctx.resume();
    signal.throwIfAborted();
    const node = new AudioWorkletNode(ctx, 'voice-capture');
    const mic = ctx.createMediaStreamSource(stream);
    const muted = ctx.createGain();
    muted.gain.value = 0;
    mic.connect(node).connect(muted).connect(ctx.destination);
    const chunks = [];
    let samples = 0;
    let lastSpeech = 0;
    let voiced = 0;
    let lastVoiceTime = 0;
    await new Promise((resolve, reject) => {
      const finish = () => {
        clearTimeout(timeout);
        node.port.onmessage = null;
        signal.removeEventListener('abort', abort);
      };
      const abort = () => {
        finish();
        reject(Error('Cancelled'));
      };
      const timeout = setTimeout(() => {
        finish();
        if (voiced > 480) resolve();
        else reject(Error('No speech detected. Check microphone access and retry.'));
      }, timeoutMs);
      signal.addEventListener('abort', abort, { once: true });
      status('Recording audio · microphone on');
      node.port.onmessage = ({ data }) => {
        chunks.push(data);
        samples += data.length;
        if (Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length) > 0.009) {
          voiced += data.length;
          lastSpeech = samples;
          lastVoiceTime = performance.now();
        }
        if ((voiced > 480 && samples - lastSpeech >= silenceMs * 16) || samples >= 16000 * 5.5) {
          finish();
          resolve();
        }
      };
    });
    stream.getTracks().forEach(t => t.stop());
    status('Recording & transcribing with Gemini...');
    const audio = new Float32Array(samples);
    let offset = 0;
    for (const chunk of chunks) {
      audio.set(chunk, offset);
      offset += chunk.length;
    }
    return {
      wavBase64: encodeWavBase64(audio, ctx.sampleRate || 16000),
      mimeType: 'audio/wav',
      end: lastVoiceTime,
    };
  } finally {
    stream.getTracks().forEach(t => t.stop());
    if (ctx) await ctx.close();
  }
}
