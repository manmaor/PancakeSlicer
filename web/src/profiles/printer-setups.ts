import { getState, setState, subscribeStore, type State } from '../state/store';
import { printerStrip } from './slots';
import { project } from '../flow/project';
import { stripRecord } from './material-library';
import { adoptingLibrary, commitRecords } from './transactions';

export function saveSelectionStrip(s: State = getState()): void {
  if (s.profileLibraryLoad.state !== 'ready') return;
  const record = stripRecord(s);
  if (record) commitRecords([{ kind: 'printer', record }], { label: 'Printer setup', optimistic: true }).catch(() => {});
}

function ownFilaments(s: State): boolean {
  if (s.projectSlots || s.profileLibraryLoad.state !== 'ready' || project.get().value === 'opening') return false;
  const strip = printerStrip(s);
  if (strip) setState({ projectSlots: strip });
  return !!strip;
}

let watching = false;
export function watchPrinterSetups(): void {
  if (watching) return;
  watching = true;
  ownFilaments(getState());
  let previous = getState();
  subscribeStore(() => {
    const current = getState(), before = previous;
    previous = current;
    if (ownFilaments(current)) return;
    if (project.get().value === 'opening' || adoptingLibrary() || before.profileLibraryLoad.state !== 'ready' || current.projectPresets !== before.projectPresets || current.profileSnapshots !== before.profileSnapshots) return;
    if (current.printer === before.printer && current.process === before.process) return;
    saveSelectionStrip(current);
  });
}
