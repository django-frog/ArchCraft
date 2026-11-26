import { useSyncExternalStore } from 'react';

/**
 * Below this width the fixed service palette (16rem) and inspector (22rem)
 * leave too little canvas for the editor to be usable.
 */
export const MIN_DESKTOP_WIDTH = 1024;

const SMALL_SCREEN_QUERY = `(max-width: ${MIN_DESKTOP_WIDTH - 1}px)`;
const mediaQuery = window.matchMedia(SMALL_SCREEN_QUERY);

function subscribe(onStoreChange: () => void) {
  mediaQuery.addEventListener('change', onStoreChange);
  return () => mediaQuery.removeEventListener('change', onStoreChange);
}

function getSnapshot() {
  return mediaQuery.matches;
}

export function useIsSmallScreen() {
  return useSyncExternalStore(subscribe, getSnapshot);
}
