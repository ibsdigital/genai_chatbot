import { createEffect, createSignal, on, splitProps } from 'solid-js';
import { JSX } from 'solid-js/jsx-runtime';

type ShortTextInputProps = {
  ref: HTMLInputElement | HTMLTextAreaElement | undefined;
  onInput: (value: string) => void;
  fontSize?: number;
  disabled?: boolean;
} & Omit<JSX.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onInput'>;

const DEFAULT_HEIGHT = 56;

export const ShortTextInput = (props: ShortTextInputProps) => {
  const [local, others] = splitProps(props, ['ref', 'onInput']);
  const [height, setHeight] = createSignal(56);
  let textarea: HTMLTextAreaElement | undefined;

  // Grows with the text, up to the max-height class; past that it scrolls.
  const fitToContent = (element: HTMLTextAreaElement) => {
    if (element.value === '') {
      setHeight(DEFAULT_HEIGHT);
      return;
    }
    // Measure from zero height (the min-height class still applies), so scrollHeight is
    // the text's height. 'auto' would mean two rows and leave an empty line.
    element.style.height = '0px';
    const fitted = Math.max(DEFAULT_HEIGHT, element.scrollHeight);
    element.style.height = `${fitted}px`;
    setHeight(fitted);
    element.scrollTo(0, element.scrollHeight);
  };

  // @ts-expect-error: unknown type
  const handleInput = (e) => {
    if (props.ref) {
      fitToContent(e.currentTarget);
      local.onInput(e.currentTarget.value);
    }
  };

  // Text can also change without typing (dictation, input history): fit that too.
  createEffect(
    on(
      () => props.value,
      () => {
        if (textarea) fitToContent(textarea);
      },
      { defer: true },
    ),
  );

  // @ts-expect-error: unknown type
  const handleKeyDown = (e) => {
    // Handle Shift + Enter new line
    if (e.keyCode == 13 && e.shiftKey && !e.currentTarget.readOnly) {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.value += '\n';
      handleInput(e);
    }
  };

  return (
    <textarea
      ref={(element) => {
        textarea = element;
        // Solid hands a parent's ref to a component as a function.
        if (typeof local.ref === 'function') (local.ref as (element: HTMLTextAreaElement) => void)(element);
      }}
      class="focus:outline-none bg-transparent px-4 py-4 flex-1 w-full h-full min-h-[56px] max-h-[128px] text-input disabled:opacity-50 disabled:cursor-not-allowed disabled:brightness-100 "
      disabled={props.disabled}
      style={{
        'font-size': props.fontSize ? `${props.fontSize}px` : '16px',
        resize: 'none',
        height: `${props.value !== '' ? height() : DEFAULT_HEIGHT}px`,
      }}
      onInput={handleInput}
      onKeyDown={handleKeyDown}
      {...others}
    />
  );
};
