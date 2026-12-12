// One dictation over the backend's WebSocket: streams microphone audio and reports
// transcript text as it arrives. Ported from the admin dashboard's dictation client.

import { SESSION_EXPIRED_MESSAGE } from './api';
import { MicrophoneError, PcmRecorder } from './pcmRecorder';

export type DictationStatus = 'connecting' | 'finishing' | 'idle' | 'listening';

export type DictationCompleteReason = 'client_stop' | 'idle_timeout' | 'max_duration' | 'silence';

export interface DictationHandlers {
  onComplete: (reason: DictationCompleteReason) => void;
  onError: (message: string) => void;
  /** Text the recogniser won't change any more; append it to the input. */
  onFinal: (text: string) => void;
  /** The current guess for the words being spoken; replaces the previous partial. */
  onPartial: (text: string) => void;
  onReady: (info: { language: string; maxSeconds: number }) => void;
  onStatus: (status: DictationStatus) => void;
}

export interface DictationClientOptions {
  handlers: DictationHandlers;
  socketUrl: string;
  /** The visitor's access token; empty if they have none. */
  getToken: () => string;
}

type ServerMessage =
  | { code: string; message: string; type: 'error' }
  | { language: string; max_seconds: number; type: 'ready' }
  | { reason: DictationCompleteReason; type: 'complete' }
  | { text: string; type: 'final' | 'partial' };

// "Listening" shows as soon as the microphone is live; audio captured before the
// server is ready is held and sent then, so the first words aren't lost. Past this,
// the connection is too slow to keep up.
const MAX_PENDING_FRAMES = 50; // 5 s
// The server sends its last results within a few seconds of the stop message.
const FINISH_TIMEOUT_MS = 15000;

const CLOSE_UNAUTHORIZED = 4401;

export class DictationClient {
  private finishTimer: number | null = null;
  private isClosed = false;
  private isReady = false;
  private pendingFrames: ArrayBuffer[] = [];
  private readonly recorder = new PcmRecorder();
  private socket: WebSocket | null = null;
  private status: DictationStatus = 'idle';
  private stopRequested = false;

  constructor(private readonly options: DictationClientOptions) {}

  get analyser(): AnalyserNode | null {
    return this.recorder.analyser;
  }

  /** Call from a click handler (see PcmRecorder.start). */
  async start(language: string): Promise<void> {
    this.setStatus('connecting');
    try {
      await this.recorder.start((frame) => this.handleFrame(frame));
      if (this.isClosed) return;
      // Don't wait for the server: the user can speak now (see MAX_PENDING_FRAMES).
      // The socket opens only now, so a slow permission prompt can't run out the
      // server's no-audio timeout.
      this.setStatus('listening');
      const token = this.options.getToken();
      if (!token) {
        this.fail(SESSION_EXPIRED_MESSAGE);
        return;
      }
      this.openSocket(token, language);
    } catch (error) {
      this.fail(error instanceof MicrophoneError ? error.message : 'Could not start dictation. Please try again.');
    }
  }

  /** Stops the microphone and waits for the last words to be transcribed. */
  async stop(): Promise<void> {
    if (this.isClosed || this.status === 'finishing') return;
    if (this.status === 'connecting') {
      // The microphone isn't live yet, so nothing was recorded.
      this.finish();
      return;
    }
    this.setStatus('finishing');
    await this.recorder.flush();
    await this.recorder.stop();
    if (this.isClosed) return;

    this.finishTimer = window.setTimeout(() => this.fail('Dictation took too long to finish. Please try again.'), FINISH_TIMEOUT_MS);
    if (this.isReady) {
      this.sendStop();
    } else {
      this.stopRequested = true;
    }
  }

  /** Ends immediately without reporting anything, e.g. when the input unmounts. */
  cancel(): void {
    if (this.isClosed) return;
    this.isClosed = true;
    this.teardown();
    this.status = 'idle';
  }

  private openSocket(token: string, language: string): void {
    const socket = new WebSocket(this.options.socketUrl);
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => {
      // The token goes in the first message, not the URL, so it stays out of logs.
      socket.send(JSON.stringify({ language, token, type: 'start' }));
    };
    socket.onmessage = (event: MessageEvent) => {
      if (typeof event.data === 'string') this.handleMessage(event.data);
    };
    // A failed connection fires onerror and then onclose; onclose reports it.
    socket.onclose = (event: CloseEvent) => this.handleClose(event);
    this.socket = socket;
  }

  private handleFrame(frame: ArrayBuffer): void {
    if (this.isClosed) return;
    if (this.isReady && this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(frame);
      return;
    }
    if (this.pendingFrames.length >= MAX_PENDING_FRAMES) {
      this.fail('Could not connect to the dictation service. Please try again.');
      return;
    }
    this.pendingFrames.push(frame);
  }

  private handleMessage(data: string): void {
    let message: ServerMessage;
    try {
      message = JSON.parse(data) as ServerMessage;
    } catch {
      return;
    }

    const { handlers } = this.options;
    switch (message.type) {
      case 'complete':
        // Report before going idle: idle is what ends the caller's session.
        handlers.onComplete(message.reason);
        this.finish();
        break;
      case 'error':
        this.fail(message.message);
        break;
      case 'final':
        handlers.onFinal(message.text);
        break;
      case 'partial':
        handlers.onPartial(message.text);
        break;
      case 'ready':
        this.isReady = true;
        this.pendingFrames.forEach((frame) => this.socket?.send(frame));
        this.pendingFrames = [];
        handlers.onReady({ language: message.language, maxSeconds: message.max_seconds });
        if (this.stopRequested) this.sendStop();
        break;
      default:
        // Newer servers may add message types; ignore them.
        break;
    }
  }

  private handleClose(event: CloseEvent): void {
    // A 'complete' or 'error' message has already ended the session normally.
    if (this.isClosed) return;
    this.fail(
      event.code === CLOSE_UNAUTHORIZED
        ? SESSION_EXPIRED_MESSAGE
        : this.isReady
          ? 'Lost connection to the dictation service. Please try again.'
          : 'Could not connect to the dictation service. Please try again.',
    );
  }

  private sendStop(): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'stop' }));
    }
  }

  private finish(): void {
    if (this.isClosed) return;
    this.isClosed = true;
    this.teardown();
    this.setStatus('idle');
  }

  private fail(message: string): void {
    if (this.isClosed) return;
    this.isClosed = true;
    this.teardown();
    this.options.handlers.onError(message);
    this.setStatus('idle');
  }

  private teardown(): void {
    if (this.finishTimer !== null) {
      window.clearTimeout(this.finishTimer);
      this.finishTimer = null;
    }
    this.pendingFrames = [];
    void this.recorder.stop();
    const socket = this.socket;
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
      socket.close(1000);
    }
  }

  private setStatus(status: DictationStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.options.handlers.onStatus(status);
  }
}
