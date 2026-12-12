import { Show, createEffect, onCleanup } from 'solid-js';
import { StopCircleIcon, VolumeIcon } from '../icons';
import { clearReadAloudError, readAloudState, requestReadAloud, stopReadAloud, toggleReadAloud } from '@/utils/speech';

type ReadAloudButtonProps = {
  /** The backend's external_chat_msg_id for the answer. */
  messageId: string;
  apiHost?: string;
  chatflowid: string;
  feedbackColor?: string;
  class?: string;
};

const defaultButtonColor = '#3B81F6';
const ERROR_VISIBLE_MS = 5000;

const LABELS = {
  idle: 'Read aloud',
  loading: 'Preparing audio… click to cancel',
  playing: 'Stop reading',
} as const;

export const ReadAloudButton = (props: ReadAloudButtonProps) => {
  const color = () => props.feedbackColor ?? defaultButtonColor;
  const status = () => {
    const current = readAloudState();
    return current.messageId === props.messageId ? current.status : 'idle';
  };
  const error = () => {
    const failure = readAloudState().error;
    return failure?.messageId === props.messageId ? failure.text : null;
  };

  createEffect(() => {
    if (!error()) return;
    const timer = setTimeout(clearReadAloudError, ERROR_VISIBLE_MS);
    onCleanup(() => clearTimeout(timer));
  });

  // Clearing the chat removes its answers, and with them the one being read.
  onCleanup(() => {
    if (readAloudState().messageId === props.messageId) stopReadAloud();
  });

  const handleClick = (event: MouseEvent) => {
    event.preventDefault();
    // Arguments are read now, in the click; the request runs only if nothing is cached.
    const request = requestReadAloud.bind(null, props.apiHost ?? '', props.chatflowid, props.messageId, navigator.language || undefined);
    toggleReadAloud(props.messageId, request);
  };

  return (
    <>
      <button
        type="button"
        class={
          'p-2 justify-center font-semibold focus:outline-none flex items-center transition-all filter hover:brightness-90 active:brightness-75 chatbot-button ' +
          (props.class ?? '')
        }
        style={{ background: 'transparent', border: 'none', color: color() }}
        title={LABELS[status()]}
        aria-label={LABELS[status()]}
        aria-pressed={status() !== 'idle'}
        onClick={handleClick}
      >
        <Show
          when={status() !== 'loading'}
          fallback={<div class="animate-spin rounded-full border-2 border-current border-t-transparent" style={{ width: '16px', height: '16px' }} />}
        >
          <Show when={status() === 'playing'} fallback={<VolumeIcon color={color()} />}>
            <StopCircleIcon color={color()} />
          </Show>
        </Show>
      </button>
      <Show when={error()}>
        <span class="text-xs text-red-600 ml-1" role="alert">
          {error()}
        </span>
      </Show>
    </>
  );
};
