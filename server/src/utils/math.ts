export const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));
