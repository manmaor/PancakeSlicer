import type { State } from '../state/store';
import type { Config } from '../api/types';
import type { ProfileKey } from './identity';
import { recordOf } from './view';
import { sameRecord, type PrinterRecord } from './records';
import type { ProfileRecovery } from './ownership';

export type MaterialLibraryState = State;
export interface PrinterMaterialsPlan {
  printer: ProfileKey;
  filamentEdits: Record<ProfileKey, Config>;
  recoveries: ProfileRecovery[];
}


export function stripRecord(s: MaterialLibraryState): PrinterRecord | undefined {
  const record = recordOf(s, 'machine', s.printer) as PrinterRecord | undefined;
  if (!record || record.archived) return undefined;
  const { process: _p, ...rest } = record;
  const process = s.process ? recordOf(s, 'process', s.process)?.id ?? s.process : record.process;
  const next: PrinterRecord = { ...rest, ...(process ? { process } : {}) };
  return sameRecord(next, record) ? undefined : next;
}

export function planPrinterSwitch(s: MaterialLibraryState, printerKey: string): PrinterMaterialsPlan {
  const record = recordOf(s, 'machine', printerKey) as PrinterRecord | undefined;
  const result: PrinterMaterialsPlan = { printer: record?.id ?? printerKey,
    filamentEdits: s.filamentEdits, recoveries: [] };
  if (!record) result.recoveries.push({ type: 'machine', key: printerKey, reason: 'missing-owner' });
  for (const slot of record?.slots ?? []) if (slot.filament && !recordOf(s, 'filament', slot.filament))
    result.recoveries.push({ type: 'filament', key: slot.filament, reason: 'missing-profile' });
  return result;
}
