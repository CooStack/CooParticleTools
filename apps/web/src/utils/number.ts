export function safeNum(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function toInt(value: unknown, fallback = 0): number {
  return Math.trunc(safeNum(value, fallback));
}

export function formatFixedTrim(value: unknown, digits = 6): string {
  const n = safeNum(value, 0);
  if (Math.abs(n) < 1e-12) return "0";
  return n.toFixed(digits).replace(/0+$/g, "").replace(/\.$/, "");
}
