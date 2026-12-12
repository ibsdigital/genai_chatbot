import { JSX } from 'solid-js/jsx-runtime';
const defaultButtonColor = '#3B81F6';
/** A media-player stop: a filled square in a circle. */
export const StopCircleIcon = (props: JSX.SvgSVGAttributes<SVGSVGElement>) => (
  <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" width="24" height="24" viewBox="0 0 24 24" fill="none" {...props}>
    <circle cx="12" cy="12" r="10" stroke={props.color ?? defaultButtonColor} stroke-width="2" />
    <rect x="8.5" y="8.5" width="7" height="7" rx="1" fill={props.color ?? defaultButtonColor} />
  </svg>
);
