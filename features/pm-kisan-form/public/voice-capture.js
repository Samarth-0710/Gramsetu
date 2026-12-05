class VoiceCapture extends AudioWorkletProcessor {
  process(inputs) {
    const block=inputs[0]?.[0];
    if (block) this.port.postMessage(block.slice());
    return true;
  }
}
registerProcessor('voice-capture',VoiceCapture);
