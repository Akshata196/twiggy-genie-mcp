"use client";

interface Props {
  name: string;
  qty: number;
  disabled: boolean;
  onSet: (qty: number) => void; // 0 removes the dish
}

export function Stepper({ name, qty, disabled, onSet }: Props) {
  return (
    <span className="stepper">
      <button type="button" disabled={disabled} aria-label={qty === 1 ? `Remove ${name}` : `One less ${name}`} onClick={() => onSet(qty - 1)}>−</button>
      <span aria-live="polite">{qty}</span>
      <button type="button" disabled={disabled} aria-label={`One more ${name}`} onClick={() => onSet(qty + 1)}>+</button>
    </span>
  );
}
