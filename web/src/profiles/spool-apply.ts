import { getState, subscribeStore, toast } from '../state/store';
import { requestPreset } from '../components/PresetCombo';
import { setProjectColour } from './filament-colour';
import { slotFilaments } from './slots';
import { filamentRecordId, type Spool } from '../printers/spools';

const holds = (slot: number, filament: string) => filamentRecordId(getState(), slotFilaments(getState())[slot] ?? '') === filament;

function settled(slot: number, filament: string, ms = 3000): Promise<boolean> {
  if (holds(slot, filament)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const stop = subscribeStore(() => { if (holds(slot, filament)) { stop(); clearTimeout(timer); resolve(true); } });
    const timer = setTimeout(() => { stop(); resolve(holds(slot, filament)); }, ms);
  });
}

export async function applySpool(slot: number, spool: Spool): Promise<boolean> {
  try { setProjectColour(slot, spool.colour); }
  catch (e) { toast('sidebar_failed', { detail: e instanceof Error ? e.message : String(e) }); return false; }
  if (!holds(slot, spool.filament)) await requestPreset('filament', slot, spool.filament);
  return settled(slot, spool.filament);
}
