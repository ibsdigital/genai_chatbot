// Dictation state for one chat input, as Solid signals.

import { createSignal, onCleanup } from 'solid-js';

import { getAccessToken, getDictationSocketUrl } from './api';
import { DictationClient, DictationStatus } from './dictationClient';
import { isPcmRecordingSupported } from './pcmRecorder';

// Every dictation on the page, so closing the chat window can end them.
const activeClients = new Set<DictationClient>();

/** Finishes every dictation: the microphone turns off and the words so far are kept. */
export const stopActiveDictations = (): void => {
  activeClients.forEach((client) => void client.stop());
};

const formatDuration = (seconds: number | null): string => {
  if (!seconds) return 'a while';
  if (seconds % 60 === 0) {
    const minutes = seconds / 60;
    return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  }
  return `${seconds} seconds`;
};

interface CreateDictationOptions {
  apiHost: () => string | undefined;
  chatflowid: () => string | undefined;
  /** Text the recogniser has settled on; append it to the input. */
  onFinal: (text: string) => void;
}

export const createDictation = (options: CreateDictationOptions) => {
  const [analyser, setAnalyser] = createSignal<AnalyserNode | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [maxSeconds, setMaxSeconds] = createSignal<number | null>(null);
  const [notice, setNotice] = createSignal<string | null>(null);
  const [partial, setPartial] = createSignal('');
  const [status, setStatus] = createSignal<DictationStatus>('idle');
  const isSupported = isPcmRecordingSupported();

  let current: DictationClient | null = null;

  const release = (client: DictationClient) => {
    activeClients.delete(client);
    if (current === client) current = null;
  };

  /** Call directly from a click handler: the browser only allows audio after a gesture. */
  const start = () => {
    if (current) return;
    const apiHost = options.apiHost() ?? '';
    const chatflowid = options.chatflowid() ?? '';
    setError(null);
    setNotice(null);
    setPartial('');

    let sessionMaxSeconds: number | null = null;
    const isCurrent = () => current === client;

    const client: DictationClient = new DictationClient({
      getToken: () => getAccessToken(chatflowid),
      handlers: {
        onComplete: (reason) => {
          if (!isCurrent()) return;
          if (reason === 'max_duration') {
            setNotice(`Dictation stops after ${formatDuration(sessionMaxSeconds)}. Press the mic to continue.`);
          } else if (reason === 'idle_timeout') {
            setNotice('Dictation stopped because no audio was received.');
          } else if (reason === 'silence') {
            setNotice('Dictation stopped after a pause. Press the mic to continue.');
          }
        },
        onError: (message) => {
          if (isCurrent()) setError(message);
        },
        onFinal: (text) => {
          if (!isCurrent()) return;
          setPartial('');
          options.onFinal(text);
        },
        onPartial: (text) => {
          if (isCurrent()) setPartial(text);
        },
        onReady: (info) => {
          sessionMaxSeconds = info.maxSeconds;
          if (isCurrent()) setMaxSeconds(info.maxSeconds);
        },
        onStatus: (next) => {
          if (!isCurrent()) return;
          setStatus(next);
          setAnalyser(next === 'listening' ? client.analyser : null);
          if (next === 'idle') {
            setPartial('');
            release(client);
          }
        },
      },
      socketUrl: getDictationSocketUrl(apiHost),
    });
    current = client;
    activeClients.add(client);
    // The backend maps a browser locale to the nearest one it supports.
    void client.start(navigator.languages?.[0] || navigator.language || 'en-US');
  };

  /** Stops listening; the text recognised so far stays. */
  const stop = () => {
    void current?.stop();
  };

  /** Ends at once and ignores anything still in flight. Restoring the input is the caller's job. */
  const cancel = () => {
    const client = current;
    if (!client) return;
    release(client);
    client.cancel();
    setAnalyser(null);
    setError(null);
    setNotice(null);
    setPartial('');
    setStatus('idle');
  };

  onCleanup(() => {
    if (current) {
      const client = current;
      release(client);
      client.cancel();
    }
  });

  return {
    analyser,
    cancel,
    error,
    isActive: () => status() !== 'idle',
    isSupported,
    maxSeconds,
    notice,
    partial,
    start,
    status,
    stop,
  };
};
