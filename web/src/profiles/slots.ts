import type { Mix, State } from '../state/store';
import type { MixRecord, PrinterRecord, SlotRecord } from './records';
import { randomId } from '../random-id';
import { nextTray } from '../printers/feeds';

const NO_FILAMENTS: string[] = [];
const NO_MIXES: Record<number, Mix> = {};
const selected = (s: Pick<State, 'records' | 'printer'>) => s.printer ? s.records.printers.find((p) => p.id === s.printer && !p.archived) : undefined;
type Source = Pick<State, 'records' | 'printer'> & Partial<Pick<State, 'projectSlots'>>;
type ProjectSlots = NonNullable<State['projectSlots']>;
const owned = new WeakMap<ProjectSlots, Derived>();
function own(s: Source): Derived | undefined {
  const p = s.projectSlots;
  if (!p) return undefined;
  let out = owned.get(p);
  if (!out) owned.set(p, out = { ids: p.filaments.map(() => undefined), filaments: p.filaments, colours: p.colours, mixes: p.mixes as Record<number, Mix> });
  return out;
}

interface Derived { ids: (string | undefined)[]; filaments: string[]; colours: (string | undefined)[]; mixes: Record<number, Mix> }
const derived = new WeakMap<PrinterRecord, Derived>();
function derive(record: Pick<PrinterRecord, 'slots' | 'mixes'> & object): Derived {
  let out = derived.get(record as PrinterRecord);
  if (out) return out;
  const slots = record.slots.length ? record.slots : [{ id: undefined, filament: '' } as unknown as SlotRecord];
  const number = new Map(record.slots.map((slot, i) => [slot.id, i + 1]));
  const mixes: Record<number, Mix> = {};
  const ids: (string | undefined)[] = slots.map((slot) => slot.id), filaments = slots.map((slot) => slot.filament);
  for (const [k, m] of (record.mixes ?? []).entries()) {
    const components = m.components.map((id) => number.get(id) ?? 0);
    mixes[slots.length + k] = { components, ratios: m.ratios, gradient: m.gradient, perPart: m.perPart };
    ids.push(m.id);
    filaments.push(filaments[(components[0] ?? 1) - 1] ?? filaments[0]);
  }
  out = { ids, filaments, colours: [...slots.map((slot) => slot.colour), ...(record.mixes ?? []).map(() => undefined)], mixes };
  derived.set(record as PrinterRecord, out);
  return out;
}

function current(s: Source): Derived | undefined {
  const p = own(s);
  if (p) return p;
  const record = selected(s);
  return record ? derive(record) : undefined;
}

export function slotFilaments(s: Source): string[] {
  return current(s)?.filaments ?? NO_FILAMENTS;
}

export function slotIds(s: Source): (string | undefined)[] {
  return current(s)?.ids ?? [];
}

export const slotMixes = (s: Source): Record<number, Mix> => current(s)?.mixes ?? NO_MIXES;

export const slotColours = (s: Source): (string | undefined)[] => current(s)?.colours ?? [];

export function slotNozzles(s: Source): number[] {
  const nozzles = s.projectSlots?.nozzles ?? [];
  return slotFilaments(s).map((_, i) => nozzles[i] ?? 0);
}

export function jobNozzles(s: Source): number[] {
  const record = selected(s), count = Math.max(1, record?.nozzles.length ?? 1);
  if (record?.swap === 'toolheads') return slotFilaments(s).map((_, i) => Math.min(i, count - 1));
  return slotNozzles(s).map((n) => Math.min(Math.max(0, n), count - 1));
}

export function printerStrip(s: Pick<State, 'records' | 'printer'>): ProjectSlots | null {
  const record = selected(s);
  if (!record) return null;
  const d = derive(record), mixed = Object.keys(d.mixes).length > 0;
  const keep = d.filaments.flatMap((f, i) => mixed || f ? [i] : []);
  const at = keep.length ? keep : [0];
  return { filaments: at.map((i) => d.filaments[i] ?? ''), colours: at.map((i) => d.colours[i]), mixes: mixed ? d.mixes : {},
    nozzles: at.map((i) => record.slots[i] ? slotSide(record, i) : 0) };
}

function slotSide(record: PrinterRecord, i: number): number {
  const tray = record.slots[i]?.tray ?? '';
  if (tray === 'ext.R') return 1;
  const unit = /^ams(\d+)\./.exec(tray);
  return unit ? record.units?.[Number(unit[1])]?.nozzle ?? 0 : 0;
}

export function slotAt(s: Pick<State, 'records'>, printer: string, i: number): SlotRecord | undefined {
  return s.records.printers.find((p) => p.id === printer)?.slots[i];
}

export function mixAt(s: Pick<State, 'records'>, printer: string, i: number): Mix | undefined {
  const record = s.records.printers.find((p) => p.id === printer);
  return record ? derive(record).mixes[i] : undefined;
}

export interface Strip { ids: (string | undefined)[]; filaments: string[]; colours: (string | undefined)[]; mixes: Record<number, Mix>; nozzles?: number[] }

export function stripOfRecord(record: PrinterRecord): Strip {
  const d = derive(record);
  return { ids: [...d.ids], filaments: [...d.filaments], colours: [...d.colours], mixes: d.mixes };
}

export function stripOf(s: Source): Strip {
  const d = current(s);
  return d ? { ids: [...d.ids], filaments: [...d.filaments], colours: [...d.colours], mixes: d.mixes, nozzles: slotNozzles(s) } : { ids: [], filaments: [], colours: [], mixes: NO_MIXES, nozzles: [] };
}

export function projectOf(strip: Strip): ProjectSlots {
  return { filaments: [...strip.filaments], colours: [...strip.colours], mixes: strip.mixes as Record<number, unknown>,
    nozzles: strip.filaments.map((_, i) => strip.nozzles?.[i] ?? 0) };
}

export function documentStrip(doc: { printer?: string; profileSnapshots?: State['profileSnapshots']; filamentSlots?: unknown; slotColours?: unknown; mixes?: unknown; slotNozzles?: unknown }): Strip | null {
  if (Array.isArray(doc.filamentSlots)) return { ids: doc.filamentSlots.map(() => undefined), filaments: doc.filamentSlots.map(String), colours: Array.isArray(doc.slotColours) ? [...doc.slotColours] : [],
    mixes: doc.mixes && typeof doc.mixes === 'object' ? doc.mixes as Record<number, Mix> : NO_MIXES,
    nozzles: Array.isArray(doc.slotNozzles) ? doc.slotNozzles.map((n) => Number(n) || 0) : undefined };
  const printer = doc.profileSnapshots?.printer, slots = doc.profileSnapshots?.slots;
  return printer && printer.id === doc.printer ? stripOfRecord(slots ? { ...printer, slots } : printer) : null;
}

export function recordWithStrip(s: Pick<State, 'records' | 'printer'>, strip: Strip): PrinterRecord | undefined {
  const record = selected(s);
  if (!record) return undefined;
  const own = new Map(record.slots.map((slot) => [slot.id, slot]));
  const physical = strip.filaments.flatMap((_, i) => i in strip.mixes ? [] : [i]);
  const kept = physical.flatMap((i) => { const slot = strip.ids[i] && own.get(strip.ids[i]!); return slot ? [slot] : []; });
  const slots: SlotRecord[] = [];
  for (const i of physical) {
    const slot = strip.ids[i] ? own.get(strip.ids[i]!) : undefined;
    const tray = slot ? slot.tray : nextTray(record, [...kept, ...slots]);
    slots.push({ id: slot?.id ?? `slot:${randomId()}`, filament: strip.filaments[i] ?? '',
      ...(strip.colours[i] ? { colour: strip.colours[i] } : {}), ...(tray ? { tray } : {}) });
  }
  const mixes: MixRecord[] = Object.keys(strip.mixes).map(Number).sort((a, b) => a - b).map((k) => {
    const m = strip.mixes[k];
    return { id: strip.ids[k] ?? `mix:${randomId()}`, components: m.components.map((n) => slots[n - 1]?.id ?? ''), ratios: m.ratios, gradient: m.gradient, perPart: m.perPart };
  });
  const { mixes: _mixes, ...rest } = record;
  const next: PrinterRecord = { ...rest, slots, ...(mixes.length ? { mixes } : {}) };
  return JSON.stringify(next) === JSON.stringify(record) ? undefined : next;
}

export function withStrip<S extends Source>(s: S, strip: Strip): S {
  return { ...s, projectSlots: projectOf(strip) };
}
