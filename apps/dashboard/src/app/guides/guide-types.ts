import type { FlowType } from '@fnara/contracts';
import type { IconName } from '../ui/icon/icons';

export const GUIDE_TYPES: Record<FlowType, { label: string; icon: IconName }> = {
  tour: { label: 'Product tour', icon: 'guides' },
  checklist: { label: 'Checklist', icon: 'checklist' },
  hotspot: { label: 'Hotspots', icon: 'hotspot' },
  announcement: { label: 'Announcement', icon: 'megaphone' },
  survey: { label: 'Survey', icon: 'survey' },
  resource_center: { label: 'Resource center', icon: 'lifeBuoy' },
};
