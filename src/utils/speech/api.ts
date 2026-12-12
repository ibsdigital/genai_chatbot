// Calls to the backend's speech endpoints, with the visitor's token from lead capture.

import { getSessionStorageChatflow } from '@/utils';

export interface ReadAloudResponse {
  audio_url: string;
  /** The locale the answer is read in, e.g. "en-GB". */
  language: string;
  cached: boolean;
  /** Seconds until audio_url stops working. */
  expires_in: number;
}

// The first read of a long answer synthesizes several pieces of audio.
const READ_ALOUD_TIMEOUT_MS = 60000;

export const SESSION_EXPIRED_MESSAGE = 'Your session has expired. Refresh the page and try again.';

const trimHost = (apiHost: string): string => apiHost.replace(/\/$/, '');

export const getAccessToken = (chatflowid: string): string => getSessionStorageChatflow(chatflowid)?.token || '';

export const getDictationSocketUrl = (apiHost: string): string => {
  const path = '/api/v1/speech/dictation/stream';
  if (/^https?:\/\//.test(apiHost)) return `${trimHost(apiHost).replace(/^http/, 'ws')}${path}`;
  const { host, protocol } = window.location;
  return `${protocol === 'https:' ? 'wss' : 'ws'}://${host}${path}`;
};

const errorMessage = (status: number, data: unknown): string => {
  if (status === 401) return SESSION_EXPIRED_MESSAGE;
  if (status === 429) return 'Too many requests. Please wait a moment and try again.';
  const message = (data as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message ? message : 'Could not read this message aloud.';
};

/** `language` is the listener's locale; the backend picks the voice from the answer. */
export const requestReadAloud = async (apiHost: string, chatflowid: string, messageId: string, language?: string): Promise<ReadAloudResponse> => {
  const token = getAccessToken(chatflowid);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${trimHost(apiHost)}/api/v1/speech/read-aloud`, {
      body: JSON.stringify({ language, message_id: messageId }),
      headers,
      method: 'POST',
      signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(READ_ALOUD_TIMEOUT_MS) : undefined,
    });
  } catch {
    throw new Error('Could not reach the server. Please check your connection and try again.');
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(errorMessage(response.status, data));
  return data as ReadAloudResponse;
};
