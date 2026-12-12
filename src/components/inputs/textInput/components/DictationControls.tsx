import { Show } from 'solid-js';
import { TickIcon, XIcon } from '@/components/icons';
import type { DictationStatus } from '@/utils/speech';

type DictationControlsProps = {
  color: string;
  status: DictationStatus;
  onCancel: () => void;
  onDone: () => void;
};

/** Shown in place of the mic and send buttons while dictating. ✓ only finishes: the text is reviewed before sending. */
export const DictationControls = (props: DictationControlsProps) => {
  const isFinishing = () => props.status === 'finishing';

  return (
    <div class="h-14 flex items-center gap-1 pr-2 flex-shrink-0">
      <button
        type="button"
        class="w-9 h-9 rounded-full flex items-center justify-center transition-all hover:bg-gray-100 focus:outline-none"
        style={{ background: 'transparent', border: 'none', color: '#6b7280' }}
        title="Cancel (Esc)"
        aria-label="Cancel dictation"
        onClick={() => props.onCancel()}
      >
        <XIcon isCurrentColor />
      </button>
      <button
        type="button"
        class="w-9 h-9 rounded-full flex items-center justify-center text-white transition-all filter hover:brightness-90 focus:outline-none disabled:opacity-70 disabled:cursor-not-allowed"
        style={{ 'background-color': props.color, border: 'none' }}
        title={isFinishing() ? 'Finishing…' : 'Done (Enter)'}
        aria-label="Finish dictation"
        disabled={isFinishing()}
        onClick={() => props.onDone()}
      >
        <Show
          when={!isFinishing()}
          fallback={<div class="animate-spin rounded-full border-2 border-current border-t-transparent" style={{ width: '18px', height: '18px' }} />}
        >
          <TickIcon />
        </Show>
      </button>
    </div>
  );
};
