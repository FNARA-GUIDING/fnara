/** The words of the studio. English, like the dashboard. */
import type { StudioGuide } from '@fnara/contracts';
import type { State } from './session.js';

/** A warning shows when this much time is left. */
export const WARN_MINUTES = 5;

const AGAIN = 'Open the guide in the dashboard and choose “Open on your site” again.';

export const MESSAGES: Record<Exclude<State['name'], 'active'>, string> = {
  connecting: 'Opening the studio…',
  bad_link: `This link does not work. It was used already, has expired, or was made for another website. ${AGAIN}`,
  ended: `This session has ended: its time ran out, it was ended, or you no longer have access to the guide. ${AGAIN}`,
  // The browser does not tell a website that was refused from an API that is away.
  unreachable: 'Cannot reach Fnara. Check your connection and try again. It looks the same when this website is not among the allowed websites of the workspace.',
  not_set_up: 'The studio cannot start: the Fnara snippet on this website has no apiUrl.',
  ending: 'Ending the session…',
  not_ended: 'Fnara did not answer, so the session has not ended. Try again, or close the studio: the session then runs out by itself, and guides come back with the next page load.',
  left: 'The studio is closed. Guides come back with the next page load.',
  left_older: 'Closed. The studio session that this tab had before goes on with the next page load.',
};

export const minutesLeft = (endsAt: number) => Math.max(0, Math.ceil((endsAt - Date.now()) / 60_000));

export const timeLeft = (minutes: number) => (minutes > 1 ? `${minutes} minutes left` : 'Less than a minute left');

export const warning = (minutes: number) =>
  `This session ends ${minutes > 1 ? `in ${minutes} minutes` : 'in less than a minute'}. After that, open a new link from the dashboard.`;

/** What the draft may lack: it can be unfinished, and changed since the link was made. */
interface Parts {
  content?: { steps?: { id: string }[]; hotspots?: { id: string }[]; items?: { id: string; title?: string }[] };
}

const numbered = (name: string, list: { id: string }[] | undefined, id: string) => {
  const at = list?.findIndex((part) => part.id === id) ?? -1;
  return at < 0 ? `A ${name.toLowerCase()} that was removed` : `${name} ${at + 1}`;
};

/** What the element of this session is for. */
export function purpose({ guide, slot }: StudioGuide): string {
  const { content } = guide.draft as Parts;
  if (slot.kind === 'trigger') return 'The element that starts this guide';
  if (slot.kind === 'hotspot') return `${numbered('Hotspot', content?.hotspots, slot.hotspotId)}: where it sits`;
  if (slot.kind === 'item') {
    const title = content?.items?.find(({ id }) => id === slot.itemId)?.title;
    return `Checklist item${title ? ` “${title}”` : ''}: the element that completes it`;
  }
  const use = { element: 'the element it points at', reveal: 'the element to open first', skipWhen: 'the element that decides whether to skip it' };
  return `${numbered('Step', content?.steps, slot.stepId)}: ${use[slot.field]}`;
}
