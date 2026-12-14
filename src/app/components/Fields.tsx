import { useEffect, useState } from 'preact/hooks';

/** Number input that allows an empty value (null) and decimal entry. */
export function NumberField(props: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  min?: number;
  max?: number;
  step?: string;
  id?: string;
}) {
  const [text, setText] = useState(props.value == null ? '' : String(props.value));
  useEffect(() => {
    const cur = text === '' ? null : Number(text);
    if (cur !== props.value) setText(props.value == null ? '' : String(props.value));
  }, [props.value]);
  return (
    <label class="field">
      <span>{props.label}</span>
      <input
        id={props.id}
        type="number"
        inputMode="decimal"
        min={props.min}
        max={props.max}
        step={props.step ?? 'any'}
        value={text}
        onInput={(e) => {
          const t = (e.target as HTMLInputElement).value;
          setText(t);
          const n = t === '' ? null : Number(t);
          props.onChange(n == null || Number.isNaN(n) ? null : n);
        }}
      />
    </label>
  );
}
