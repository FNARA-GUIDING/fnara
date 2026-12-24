import type { FlowType, GuideDraft, Repeat, Targeting } from '@fnara/contracts';

const everyone = (repeat: Repeat): Targeting => ({
  pages: [],
  people: { match: 'all', rules: [] },
  trigger: { type: 'page_load' },
  repeat,
  delaySeconds: 0,
  priority: 50,
});

/** What a new guide holds. All but the hotspot, which needs an element first, could be published as they are. */
export const STARTERS: { [T in FlowType]: GuideDraft<T> } = {
  tour: {
    targeting: everyone('until'),
    content: {
      showProgress: true,
      showBack: true,
      steps: [
        {
          id: 'welcome',
          placement: 'center',
          size: 'medium',
          dim: true,
          advance: { type: 'button' },
          onMissing: 'wait',
          blocks: [
            { type: 'heading', id: 'title', text: 'Welcome' },
            { type: 'text', id: 'body', text: 'Take a short tour to see how it works.' },
            { type: 'button', id: 'next', label: 'Next', style: 'primary', action: { type: 'next' } },
          ],
        },
      ],
    },
  },
  checklist: {
    targeting: everyone('until'),
    content: {
      title: 'Get started',
      corner: 'bottom-right',
      items: [{ id: 'first', title: 'Your first task', action: { type: 'none' }, doneWhen: { type: 'item_clicked' } }],
      finishedMessage: 'Well done! You finished every task.',
    },
  },
  announcement: {
    targeting: everyone('once'),
    content: {
      format: 'modal',
      size: 'medium',
      dismissible: true,
      blocks: [
        { type: 'heading', id: 'title', text: 'Something new' },
        { type: 'text', id: 'body', text: 'Tell people what changed and why it helps them.' },
        { type: 'button', id: 'done', label: 'Got it', style: 'primary', action: { type: 'done' } },
      ],
    },
  },
  hotspot: {
    targeting: everyone('until'),
    content: {
      hotspots: [
        {
          id: 'first',
          element: { selectors: [], grade: 'missing' },
          style: 'dot',
          side: 'right',
          openOn: 'click',
          keepAfterOpen: false,
          blocks: [{ type: 'text', id: 'body', text: 'Explain what this does.' }],
        },
      ],
    },
  },
  survey: {
    targeting: everyone('once'),
    content: {
      questions: [
        {
          id: 'recommend',
          type: 'nps',
          title: 'How likely are you to recommend us to a friend or colleague?',
          required: true,
          lowLabel: 'Not likely',
          highLabel: 'Very likely',
        },
        { id: 'reason', type: 'text', title: 'What is the main reason for your answer?', required: false },
      ],
      thankYou: 'Thank you! Your answers help us improve.',
    },
  },
  resource_center: {
    targeting: everyone('always'),
    content: {
      title: 'Help center',
      search: true,
      tabs: false,
      button: { label: 'Help', corner: 'bottom-right' },
      sections: [
        { type: 'articles', id: 'articles', title: 'Articles' },
        { type: 'updates', id: 'updates', title: "What's new" },
      ],
    },
  },
};
