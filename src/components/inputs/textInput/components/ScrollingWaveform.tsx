import { createEffect, onCleanup } from 'solid-js';

// One bar per interval: new bars enter on the right and the history scrolls left.
const SAMPLE_INTERVAL_MS = 60;
const BAR_WIDTH = 2;
const BAR_GAP = 2;
const STEP = BAR_WIDTH + BAR_GAP;
// Quiet room to loud speech, in dBFS.
const FLOOR_DB = -55;
const CEILING_DB = -10;

const rmsToLevel = (rms: number): number => {
  const db = 20 * Math.log10(Math.max(rms, 1e-5));
  return Math.min(1, Math.max(0, (db - FLOOR_DB) / (CEILING_DB - FLOOR_DB)));
};

type ScrollingWaveformProps = {
  /** Live microphone input. Without one the waveform holds still. */
  analyser: AnalyserNode | null;
  color: string;
  height?: number;
};

export const ScrollingWaveform = (props: ScrollingWaveformProps) => {
  let canvas: HTMLCanvasElement | undefined;
  // Kept across analyser changes, so the waveform freezes rather than clears while
  // the last words are transcribed.
  const levels: number[] = [];

  createEffect(() => {
    const analyser = props.analyser;
    const color = props.color;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const element = canvas;

    const samples = analyser ? new Float32Array(analyser.fftSize) : null;
    let frame = 0;
    let lastSampleAt = performance.now();
    let peakRms = 0;

    const render = (now: number) => {
      if (analyser && samples) {
        analyser.getFloatTimeDomainData(samples);
        let sumOfSquares = 0;
        for (let i = 0; i < samples.length; i++) sumOfSquares += samples[i] * samples[i];
        // The loudest moment in each interval, so short syllables aren't missed.
        peakRms = Math.max(peakRms, Math.sqrt(sumOfSquares / samples.length));
        if (now - lastSampleAt >= SAMPLE_INTERVAL_MS) {
          levels.push(rmsToLevel(peakRms));
          peakRms = 0;
          lastSampleAt = now;
        }
      }

      const pixelRatio = window.devicePixelRatio || 1;
      const width = element.clientWidth;
      const height = element.clientHeight;
      if (element.width !== Math.round(width * pixelRatio)) element.width = Math.round(width * pixelRatio);
      if (element.height !== Math.round(height * pixelRatio)) element.height = Math.round(height * pixelRatio);

      const slots = Math.max(1, Math.floor(width / STEP));
      if (levels.length > slots) levels.splice(0, levels.length - slots);

      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      context.clearRect(0, 0, width, height);
      context.strokeStyle = color;
      context.lineCap = 'round';
      context.lineWidth = BAR_WIDTH;

      const middle = height / 2;
      const maxHalf = middle - BAR_WIDTH / 2;
      context.beginPath();
      // Right-aligned: slot 0 is the newest bar; empty slots draw as dots.
      for (let slot = 0; slot < slots; slot++) {
        const level = levels[levels.length - 1 - slot] ?? 0;
        const x = width - BAR_WIDTH / 2 - slot * STEP;
        const half = Math.max(0.01, level * maxHalf);
        context.moveTo(x, middle - half);
        context.lineTo(x, middle + half);
      }
      context.stroke();

      if (analyser) frame = window.requestAnimationFrame(render);
    };

    frame = window.requestAnimationFrame(render);
    onCleanup(() => window.cancelAnimationFrame(frame));
  });

  return <canvas ref={canvas} aria-hidden="true" style={{ display: 'block', width: '100%', height: `${props.height ?? 24}px` }} />;
};
