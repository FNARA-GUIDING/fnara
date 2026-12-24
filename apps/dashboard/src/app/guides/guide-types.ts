import type { FlowType } from '@fnara/contracts';
import type { IconName } from '../ui/icon/icons';

/** In the order they are offered. `what` says in one line what each is for. */
export const GUIDE_TYPES: Record<FlowType, { label: string; icon: IconName; what: string }> = {
  tour: { label: 'Product tour', icon: 'guides', what: 'Walk someone through a task, one stop at a time.' },
  checklist: { label: 'Checklist', icon: 'checklist', what: 'A short list of first tasks with progress.' },
  hotspot: { label: 'Hotspots', icon: 'hotspot', what: 'Small beacons people open when they are curious.' },
  announcement: { label: 'Announcement', icon: 'megaphone', what: 'A message or a banner for news and notices.' },
  survey: { label: 'Survey', icon: 'survey', what: 'NPS, ratings and short questions.' },
  resource_center: { label: 'Resource center', icon: 'lifeBuoy', what: 'A help button with guides, articles and contact.' },
};
