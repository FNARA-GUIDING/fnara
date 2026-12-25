import type { ElementGrade } from '@fnara/contracts';
import type { Tone } from '../tone';

/** How safely an element is found again, in words. */
export const GRADES: Record<ElementGrade, { label: string; tone: Tone; dot?: 'full'; hint: string }> = {
  stable: { label: 'Stable', tone: 'success', dot: 'full', hint: 'It should stay easy to find.' },
  usable: { label: 'OK', tone: 'primary', hint: 'It can get lost when its text or label changes.' },
  fragile: { label: 'Fragile', tone: 'warning', hint: 'It can get lost when the page changes.' },
  missing: { label: 'Not found', tone: 'danger', hint: 'Pick it again.' },
};
