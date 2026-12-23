export type ButtonAction =
  /** Tours only. On the last step it finishes the tour. */
  | { type: 'next' }
  /** Ends the flow as completed. */
  | { type: 'done' }
  /** Ends the flow as dismissed. */
  | { type: 'close' }
  | OpenPageAction
  | StartFlowAction;

export interface OpenPageAction {
  type: 'open_page';
  /** http(s), `mailto:`, `tel:` or a path that starts with one `/`. */
  url: string;
  newTab: boolean;
}

export interface StartFlowAction {
  type: 'start_flow';
  flowId: string;
}

/** All texts are plain text. Line breaks are kept, markup is never parsed. */
export type Block =
  | { type: 'heading'; id: string; text: string }
  | { type: 'text'; id: string; text: string }
  /** An empty `alt` marks a decorative picture. */
  | { type: 'image'; id: string; url: string; alt: string }
  /** `url` is a YouTube address, as pasted. */
  | { type: 'video'; id: string; url: string }
  /** Buttons that follow each other share a row. */
  | { type: 'button'; id: string; label: string; style: 'primary' | 'secondary'; action: ButtonAction }
  | { type: 'divider'; id: string };
