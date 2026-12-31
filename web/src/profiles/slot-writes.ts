import { getState, setState, type State } from '../state/store';
import { undoable } from '../state/history';
import { projectOf, stripOf, type Strip } from './slots';
import type { FlushingRecord } from './records';

export function writeStrip(strip: Strip, label = 'Filaments', s: State = getState(), _flushing?: FlushingRecord): boolean {
  const next = projectOf({ ...strip, nozzles: strip.nozzles ?? stripOf(s).nozzles });
  if (JSON.stringify(next) !== JSON.stringify(getState().projectSlots)) undoable(label, () => setState({ projectSlots: next }));
  return true;
}

export const editStrip = (edit: (strip: Strip) => Strip, label?: string) => { writeStrip(edit(stripOf(getState())), label); };
