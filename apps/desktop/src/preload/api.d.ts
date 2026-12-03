import type { GbrApi } from '@gbr/shared';

declare global {
  interface Window {
    gbr: GbrApi;
  }
}
export {};
