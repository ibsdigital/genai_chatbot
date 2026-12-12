// One audio element for the whole page, so starting one answer stops the one
// playing. Ported from the admin dashboard's read-aloud player.

import { createSignal } from 'solid-js';

import type { ReadAloudResponse } from './api';

export type ReadAloudStatus = 'idle' | 'loading' | 'playing';

export interface ReadAloudState {
  /** The message being prepared or played; null when idle. */
  messageId: string | null;
  status: ReadAloudStatus;
  /** The last failure, shown by the message it belongs to. */
  error: { messageId: string; text: string } | null;
}

interface CachedAudio {
  url: string;
  expiresAt: number;
}

// 10 ms of silence. Played inside the click, it lets Safari play the real audio
// after the request returns, which it otherwise blocks as autoplay.
const SILENT_WAV =
  'data:audio/wav;base64,UklGRnQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==';

// Request a fresh link this long before the old one expires.
const URL_EXPIRY_MARGIN_MS = 60_000;

const IDLE: ReadAloudState = { error: null, messageId: null, status: 'idle' };

// The audio element reported an error while loading or playing the link.
const PLAYBACK_FAILED = new Error('Could not play the audio. Please try again.');

const [state, setState] = createSignal<ReadAloudState>(IDLE);

/** What the page's player is doing; read it in components to follow along. */
export const readAloudState = state;

let audio: HTMLAudioElement | null = null;
let unlocked = false;
// Bumped by every play and stop; a request that returns after a newer one started
// is dropped.
let generation = 0;
const urls = new Map<string, CachedAudio>();

const cachedUrl = (messageId: string): string | undefined => {
  const cached = urls.get(messageId);
  if (cached && cached.expiresAt - URL_EXPIRY_MARGIN_MS > Date.now()) return cached.url;
  urls.delete(messageId);
  return undefined;
};

const fail = (messageId: string, error: unknown): void => {
  let text: string;
  if (error instanceof DOMException && error.name === 'NotAllowedError') {
    // The link is kept, so the next click plays it at once, inside the click.
    text = 'Your browser blocked the audio. Press play again.';
  } else {
    urls.delete(messageId); // Possibly an expired link: fetch a new one next time.
    text =
      error === PLAYBACK_FAILED || error instanceof DOMException
        ? PLAYBACK_FAILED.message
        : error instanceof Error && error.message
          ? error.message
          : 'Could not read this message aloud.';
  }
  setState({ error: { messageId, text }, messageId: null, status: 'idle' });
};

const getAudio = (): HTMLAudioElement => {
  if (!audio) {
    const element = new Audio();
    element.preload = 'auto';
    element.addEventListener('ended', () => {
      if (state().status === 'playing') stopReadAloud();
    });
    element.addEventListener('error', () => {
      const { messageId, status } = state();
      const src = element.getAttribute('src');
      // Only the answer's audio counts, not a cleared source or the silence.
      if (status === 'idle' || !messageId || !src || src === SILENT_WAV) return;
      generation += 1; // play() may still reject; this error is already handled.
      fail(messageId, PLAYBACK_FAILED);
    });
    audio = element;
  }
  if (!unlocked) {
    unlocked = true;
    audio.src = SILENT_WAV;
    audio.play().catch(() => undefined);
  }
  return audio;
};

export const stopReadAloud = (): void => {
  generation += 1;
  if (audio) {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }
  if (state().status !== 'idle') setState({ ...IDLE, error: state().error });
};

export const clearReadAloudError = (): void => {
  if (state().error) setState({ ...state(), error: null });
};

const play = async (messageId: string, request: () => Promise<ReadAloudResponse>): Promise<void> => {
  stopReadAloud();
  const started = generation;
  const element = getAudio();
  setState({ error: null, messageId, status: 'loading' });

  try {
    // A cached link plays at once, still inside the click.
    let url = cachedUrl(messageId);
    if (!url) {
      const response = await request();
      urls.set(messageId, { expiresAt: Date.now() + response.expires_in * 1000, url: response.audio_url });
      url = response.audio_url;
    }
    if (started !== generation) return;
    element.src = url;
    await element.play();
    if (started !== generation) return;
    setState({ error: null, messageId, status: 'playing' });
  } catch (error) {
    if (started !== generation) return;
    // A stop or a newer play interrupts play() with an AbortError; that is not a failure.
    if (error instanceof DOMException && error.name === 'AbortError') return;
    fail(messageId, error);
  }
};

/**
 * Starts reading `messageId`, or stops it if it is loading or playing. Must run
 * inside the click itself: browsers only start audio from a user gesture.
 */
export const toggleReadAloud = (messageId: string, request: () => Promise<ReadAloudResponse>): void => {
  if (state().messageId === messageId) {
    stopReadAloud();
  } else {
    void play(messageId, request);
  }
};
