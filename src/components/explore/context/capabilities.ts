import { navigation } from '../../../navigation';

export const contextCapabilities = navigation
  .find((item) => item.id === 'explore')!
  .sections.find((item) => item.id === 'context')!.view.filters;
