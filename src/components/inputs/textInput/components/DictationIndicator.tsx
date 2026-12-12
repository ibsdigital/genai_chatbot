import { createEffect, createSignal, onCleanup } from 'solid-js';
import type { DictationStatus } from '@/utils/speech';
import { ScrollingWaveform } from './ScrollingWaveform';

// Warn when this little time is left before the server ends the dictation.
const WARN_REMAINING_SECONDS = 10;
const WARNING_COLOR = '#ED6C02';

const formatClock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

type DictationIndicatorProps = {
  analyser: AnalyserNode | null;
  color: string;
  maxSeconds: number | null;
  status: DictationStatus;
};

/** The live waveform and timer, shown in the input row while dictating. */
export const DictationIndicator = (props: DictationIndicatorProps) => {
  const [elapsed, setElapsed] = createSignal(0);
  const isListening = () => props.status === 'listening';

  createEffect(() => {
    if (!isListening()) return;
    setElapsed(0);
    const startedAt = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 250);
    onCleanup(() => window.clearInterval(timer));
  });

  const isEnding = () => !!props.maxSeconds && props.maxSeconds - elapsed() <= WARN_REMAINING_SECONDS;
  // The clock shows from the click: audio is held until the server is ready, so the
  // user can speak at once. Only finishing gets its own label.
  const label = () => (props.status === 'finishing' ? 'Finishing…' : formatClock(elapsed()));

  return (
    <div class="h-14 w-[120px] flex-shrink-0 flex items-center gap-2 pl-1">
      <div class="flex-1 min-w-0">
        <ScrollingWaveform analyser={props.analyser} color={props.color} />
      </div>
      <span
        class="flex-shrink-0 text-xs tabular-nums"
        style={{ color: isEnding() ? WARNING_COLOR : '#6b7280', 'min-width': '32px', 'text-align': 'right' }}
        aria-live="polite"
      >
        {label()}
      </span>
    </div>
  );
};
