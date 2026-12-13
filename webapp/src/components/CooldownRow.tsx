import { formatSeconds, nearestStepIndex, stepsUpTo } from '../format';
import { SliderRow } from './ui';

/** Cooldown slider over a non-linear scale of human-friendly values. */
export function CooldownRow(props: { title: string; hint?: string; value: number; max: number; onChange: (seconds: number) => void }) {
  const steps = stepsUpTo(props.max);
  return (
    <SliderRow
      title={props.title}
      hint={props.hint}
      value={nearestStepIndex(steps, props.value)}
      min={0}
      max={steps.length - 1}
      format={index => formatSeconds(steps[index])}
      onChange={index => props.onChange(steps[index])}
    />
  );
}
