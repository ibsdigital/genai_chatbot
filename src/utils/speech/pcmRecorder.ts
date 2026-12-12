// Captures the microphone as raw PCM for dictation: signed 16-bit little-endian,
// mono, 16 kHz, in ~100 ms frames. This matches what the backend forwards to AWS
// Transcribe, so the server never has to transcode.

const TARGET_SAMPLE_RATE = 16000;
const FRAME_SAMPLES = 1600; // 100 ms at 16 kHz = 3,200 bytes
const FLUSH_TIMEOUT_MS = 300;

// Runs on the audio rendering thread. Kept inline and loaded from a Blob URL so it
// needs no file under public/ and no bundler setup. The microphone runs at the
// device rate (usually 44.1 or 48 kHz); each output sample is the mean of the input
// samples it covers, which is enough low-pass filtering for speech recognition.
const WORKLET_SOURCE = `
class PcmRecorderProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const { frameSamples, targetSampleRate } = options.processorOptions;
    this.ratio = sampleRate / targetSampleRate;
    this.frameSamples = frameSamples;
    this.frame = new Int16Array(frameSamples);
    this.frameIndex = 0;
    this.consumed = 0;
    this.nextOutputAt = this.ratio;
    this.sum = 0;
    this.count = 0;
    this.port.onmessage = (event) => {
      if (event.data === 'flush') {
        if (this.frameIndex > 0) {
          const rest = this.frame.slice(0, this.frameIndex);
          this.port.postMessage(rest.buffer, [rest.buffer]);
          this.frameIndex = 0;
        }
        this.port.postMessage('flushed');
      }
    };
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    for (let i = 0; i < channel.length; i++) {
      this.sum += channel[i];
      this.count++;
      this.consumed++;
      if (this.consumed < this.nextOutputAt) continue;
      const mean = Math.max(-1, Math.min(1, this.sum / this.count));
      this.sum = 0;
      this.count = 0;
      this.nextOutputAt += this.ratio;
      this.frame[this.frameIndex++] = mean < 0 ? mean * 0x8000 : mean * 0x7fff;
      if (this.frameIndex === this.frameSamples) {
        this.port.postMessage(this.frame.buffer, [this.frame.buffer]);
        this.frame = new Int16Array(this.frameSamples);
        this.frameIndex = 0;
      }
    }
    return true;
  }
}
registerProcessor('pcm-recorder', PcmRecorderProcessor);
`;

export class MicrophoneError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MicrophoneError';
  }
}

export const isPcmRecordingSupported = (): boolean =>
  typeof window !== 'undefined' && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && typeof AudioWorkletNode !== 'undefined';

const toMicrophoneError = (error: unknown): MicrophoneError => {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return new MicrophoneError('Microphone access is blocked. Allow it in your browser settings and try again.');
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return new MicrophoneError('No microphone was found.');
  }
  if (name === 'NotReadableError') {
    return new MicrophoneError('The microphone is in use by another application.');
  }
  return new MicrophoneError('Could not start the microphone.');
};

export class PcmRecorder {
  private analyserNode: AnalyserNode | null = null;
  private context: AudioContext | null = null;
  private flushResolver: (() => void) | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private stream: MediaStream | null = null;
  private workletNode: AudioWorkletNode | null = null;

  /** For level meters; null until start() resolves. */
  get analyser(): AnalyserNode | null {
    return this.analyserNode;
  }

  /**
   * Call from a click handler: Safari only lets an AudioContext start during a user
   * gesture, so the context is created before the first await.
   */
  async start(onFrame: (frame: ArrayBuffer) => void): Promise<void> {
    const context = new AudioContext();
    this.context = context;

    let workletUrl: string | null = null;
    try {
      this.stream = await navigator.mediaDevices
        .getUserMedia({
          audio: {
            autoGainControl: true,
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
          },
        })
        .catch((error) => {
          throw toMicrophoneError(error);
        });
      this.assertNotStopped(context);

      workletUrl = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
      await context.audioWorklet.addModule(workletUrl);
      if (context.state === 'suspended') {
        await context.resume();
      }
      this.assertNotStopped(context);

      const source = context.createMediaStreamSource(this.stream);
      const analyser = context.createAnalyser();
      // ~20 ms of samples per read, enough for a steady loudness reading.
      analyser.fftSize = 1024;

      const workletNode = new AudioWorkletNode(context, 'pcm-recorder', {
        processorOptions: { frameSamples: FRAME_SAMPLES, targetSampleRate: TARGET_SAMPLE_RATE },
      });
      workletNode.port.onmessage = (event: MessageEvent<ArrayBuffer | string>) => {
        if (event.data === 'flushed') {
          this.flushResolver?.();
        } else if (event.data instanceof ArrayBuffer) {
          onFrame(event.data);
        }
      };

      // The worklet writes no output, so connecting it to the destination plays
      // silence; it only keeps the graph pulling audio through in every browser.
      source.connect(analyser);
      analyser.connect(workletNode);
      workletNode.connect(context.destination);

      this.source = source;
      this.analyserNode = analyser;
      this.workletNode = workletNode;
    } catch (error) {
      if (this.context === context) {
        await this.stop();
      } else {
        // stop() ran while we were waiting; it couldn't release a stream it
        // didn't have yet.
        this.stream?.getTracks().forEach((track) => track.stop());
        this.stream = null;
      }
      throw error instanceof MicrophoneError ? error : toMicrophoneError(error);
    } finally {
      if (workletUrl) URL.revokeObjectURL(workletUrl);
    }
  }

  private assertNotStopped(context: AudioContext): void {
    if (this.context !== context) {
      throw new MicrophoneError('Recording was stopped.');
    }
  }

  /** Delivers the partly filled last frame, so the final words aren't cut off. */
  async flush(): Promise<void> {
    const workletNode = this.workletNode;
    if (!workletNode) return;
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, FLUSH_TIMEOUT_MS);
      this.flushResolver = () => {
        window.clearTimeout(timer);
        resolve();
      };
      workletNode.port.postMessage('flush');
    });
    this.flushResolver = null;
  }

  async stop(): Promise<void> {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.source?.disconnect();
    this.analyserNode?.disconnect();
    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
    }
    const context = this.context;
    this.stream = null;
    this.source = null;
    this.analyserNode = null;
    this.workletNode = null;
    this.context = null;
    if (context && context.state !== 'closed') {
      await context.close().catch(() => undefined);
    }
  }
}
