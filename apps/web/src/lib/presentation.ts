export function signed(value: number): string {
  return value >= 0 ? `+${String(value)}` : String(value);
}

export function titleCase(value: string): string {
  return value
    .split(/[.-]/u)
    .map((part) => (part.length === 0 ? part : `${part.charAt(0).toUpperCase()}${part.slice(1)}`))
    .join(" ");
}
