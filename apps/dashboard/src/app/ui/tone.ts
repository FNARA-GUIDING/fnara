/** What a color means. `waiting` is yellow: something was changed and waits to be published. */
export type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'waiting';

export const TINTS: Record<Tone, string> = {
  neutral: 'bg-surface-sunken text-ink-muted',
  primary: 'bg-primary-tint text-primary-ink',
  success: 'bg-success-tint text-success-ink',
  warning: 'bg-warning-tint text-warning-ink',
  danger: 'bg-danger-tint text-danger-ink',
  waiting: 'bg-beacon-tint text-beacon-ink',
};
