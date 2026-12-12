// Dictation (speech-to-text) and read-aloud (text-to-speech) for the chat, backed by
// the GenAI backend's /api/v1/speech endpoints.

import { stopActiveDictations } from './createDictation';
import { stopReadAloud } from './readAloudPlayer';

export { requestReadAloud } from './api';
export { createDictation } from './createDictation';
export type { DictationStatus } from './dictationClient';
export { clearReadAloudError, readAloudState, stopReadAloud, toggleReadAloud } from './readAloudPlayer';

/** For when the chat window closes: stops the audio and turns the microphone off. */
export const stopAllSpeech = (): void => {
  stopReadAloud();
  stopActiveDictations();
};
