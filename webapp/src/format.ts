export function formatSeconds(seconds: number): string {
  if (seconds === 0) return 'нет';
  if (seconds < 60) return `${seconds} с`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} мин`;
  if (seconds < 86_400) return `${+(seconds / 3600).toFixed(1)} ч`;
  return `${+(seconds / 86_400).toFixed(1)} д`;
}

export const formatPercent = (value: number) => `${value}%`;

/** Slider stops for cooldowns: fine-grained at the low end, coarse at the top. */
export const COOLDOWN_STEPS = [
  0, 1, 2, 3, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 300, 600, 900, 1200, 1800, 2700, 3600, 7200, 10_800, 21_600,
  43_200, 86_400,
];

export function stepsUpTo(max: number): number[] {
  return COOLDOWN_STEPS.filter(step => step <= max);
}

export function nearestStepIndex(steps: number[], value: number): number {
  let best = 0;
  steps.forEach((step, index) => {
    if (Math.abs(step - value) < Math.abs(steps[best] - value)) best = index;
  });
  return best;
}
