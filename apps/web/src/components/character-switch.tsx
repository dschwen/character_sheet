"use client";

export interface CharacterOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export function CharacterSwitch({
  selected,
  options,
  select,
}: {
  selected: string;
  options: readonly CharacterOption[];
  select: (value: string) => void;
}) {
  return (
    <label className="select-wrap">
      <span className="sr-only">Switch character</span>
      <select
        value={selected}
        onChange={(event) => {
          select(event.target.value);
        }}
      >
        {options.map(({ value, label, disabled }) => (
          <option key={value} value={value} disabled={disabled}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
