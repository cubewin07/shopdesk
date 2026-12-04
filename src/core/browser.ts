/** Navigation of a shop's workspace view (Phase 2b). */
export type NavCommand = { kind: 'back' | 'forward' | 'reload' | 'stop' | 'home' } | { kind: 'go'; url: string };

export interface NavState {
  shopId: string;
  url: string;
  title: string;
  canGoBack: boolean;
  canGoForward: boolean;
  loading: boolean;
}
