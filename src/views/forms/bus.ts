import { useSyncExternalStore } from 'react';
import type { ControlDef } from '../../data/types';

/** Зв'язок між активним конструктором форми/звіту та вкладкою стрічки «Формат». */
export interface DesignerBus {
  selection: ControlDef[];
  apply: (patch: Partial<ControlDef>) => void;
}

let bus: DesignerBus | null = null;
const listeners = new Set<() => void>();

export function setDesignerBus(b: DesignerBus | null) {
  bus = b;
  listeners.forEach((l) => l());
}

export function useDesignerBus() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => bus,
  );
}
