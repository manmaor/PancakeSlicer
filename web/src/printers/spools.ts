import { useSyncExternalStore } from 'react';
import { appUrl } from '../app-url';
import { serviceJson } from '../persist/service';
import { recordOf } from '../profiles/view';
import { slotFilaments, slotMixes } from '../profiles/slots';
import { filamentColor } from '../plater/filamentColor';
import type { State } from '../state/store';

export interface Spool { id: string; name: string; material: string; colour: string; filament: string; brand?: string; remaining?: number }
interface SpoolDoc { updated?: string; spools: Spool[] }

const NONE: Spool[] = [];
let spools: Spool[] = NONE, loaded = false, timer = 0;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export async function refreshSpools(): Promise<Spool[]> {
  try {
    const doc = await serviceJson<SpoolDoc>(appUrl('/api/spools'), undefined, true);
    const next = doc?.spools ?? NONE;
    if (JSON.stringify(next) !== JSON.stringify(spools)) { spools = next; changed(); }
    if (!loaded) { loaded = true; changed(); }
  } catch {
    if (!loaded) { loaded = true; changed(); }
  }
  return spools;
}

const focus = () => { void refreshSpools(); };
function subscribe(l: () => void) {
  listeners.add(l);
  if (listeners.size === 1) {
    void refreshSpools();
    timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refreshSpools(); }, 30000);
    window.addEventListener('focus', focus);
  }
  return () => {
    listeners.delete(l);
    if (!listeners.size) { clearInterval(timer); window.removeEventListener('focus', focus); }
  };
}

export const useSpools = () => useSyncExternalStore(subscribe, () => spools);
export const useSpoolsLoaded = () => useSyncExternalStore(subscribe, () => loaded);
export const currentSpools = () => spools;

const same = (a: string, b: string) => a.replace('#', '').slice(0, 6).toUpperCase() === b.replace('#', '').slice(0, 6).toUpperCase();
export const filamentRecordId = (s: State, key: string) => key ? recordOf(s, 'filament', key)?.id ?? key : '';

export function spoolFor(s: State, slot: number, list: Spool[] = spools): Spool | undefined {
  if (slotMixes(s)[slot]) return undefined;
  const id = filamentRecordId(s, slotFilaments(s)[slot] ?? ''), colour = filamentColor(s, slot + 1);
  return id ? list.find((sp) => sp.filament === id && same(sp.colour, colour)) : undefined;
}

export function slotMatches(s: State, list: Spool[] = spools): (Spool | undefined)[] {
  return slotFilaments(s).map((_, i) => spoolFor(s, i, list));
}
