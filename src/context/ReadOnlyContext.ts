import { createContext, useContext } from 'react';

/** Shared by the canvas and custom nodes so no editor control stays actionable. */
export const ReadOnlyContext = createContext(false);

export function useReadOnly() {
  return useContext(ReadOnlyContext);
}
