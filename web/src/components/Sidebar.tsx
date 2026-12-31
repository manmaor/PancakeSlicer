import { ProfileLibraryNotice } from './ProfileLibraryNotice';
import { openSlideOutEditor } from '../navigation';
import { preloadable } from '../preloadable';
import { nativeSurfaceSummary } from '../preview/explain-record';
import { Suspense, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { rememberRailLayout } from './rail-layout';
import { railWidthNow } from '../sidebar';
import { SidebarSkeleton } from './SidebarSkeleton';
import { toggleSidebar } from '../sidebar';
import { SettingsSkeleton } from './SettingsSkeleton';
import { inkOn } from './SlotChip';
import type { PresetType } from '../api/types';
import { effectiveMode, getState, printerPreset, setState, useStore, type State } from '../state/store';
import { profileInfo, recordOf, selectionValues } from '../profiles/view';
import type { PrinterRecord } from '../profiles/records';
import { valueAt } from '../multinozzle/config';
import { printerShortName } from '../profiles/Pickers';
import { addFilament, FilamentMenu, PlateTypeField, removeSlot } from '../profiles/SetupRows';
import { PresetCombo } from './PresetCombo';
import { ChangesMark, PresetActions, PrinterChangesMark } from '../profiles/PresetBar';
import { MenuButton, type MenuEntry } from './Menu';
import { Caret } from './Caret';
import { flushSavedPreferences, preferenceText, savePreferences, usePreference } from '../saved-preferences';
import { printerCover } from '../profiles/metadata';
import './settings.css';
import { Glyph, type GlyphName } from './Glyph';
import { AutoInputs } from '../profiles/AutoInputs';
import { PrinterLive } from '../printers/PrinterLive';
import { slotFilaments, slotMixes, slotNozzles } from '../profiles/slots';
import { editStrip } from '../profiles/slot-writes';
import { filamentColor } from '../plater/filamentColor';
import { EXTRUDERS_LIMIT } from '../plater/paint';
import { Dropdown } from './Dropdown';
import { SpoolPicker } from './SpoolPicker';
import { slotMatches, useSpools } from '../printers/spools';
import { useMachine } from '../flow/fsm';
import { project } from '../flow/project';
import { urlProject } from '../flow/routes';
import { RecordProblem } from '../profiles/RecordProblem';
const SettingsTab = preloadable(() => import('./SettingsTab').then(m => ({default: m.SettingsTab})));
void SettingsTab.preload().catch(() => {});

function RailSection({title, summary, meta, actions, className = '', children}: {title: string; summary?: ReactNode; meta?: ReactNode; actions?: ReactNode; className?: string; children: ReactNode}) {
  const folded = (usePreference('orca.rail_folded') ? preferenceText('orca.rail_folded')! : '').split(',').includes(title);
  const fold = () => {
    const rest = (preferenceText('orca.rail_folded') ?? '').split(',').filter(t => t && t !== title);
    savePreferences({'orca.rail_folded': (folded ? rest : [...rest, title]).join(',')});
    void flushSavedPreferences().catch(() => {});
  };
  return <section className={`rail-section ${className}${folded ? ' folded' : ''}`} aria-label={title}>
    <header className="rail-head">
      <h2 className="rail-title"><button type="button" className="rail-fold" aria-expanded={!folded} onClick={fold}>
        <Caret dir={folded ? 'right' : 'down'}/><span className="rail-title-text">{title}</span>{folded && summary && <span className="rail-summary">{summary}</span>}
      </button></h2>
      {meta}{actions && <div className="rail-actions">{actions}</div>}
    </header>
    {!folded && children}
  </section>;
}
const presetName = (type: PresetType, id: string | undefined) => (id ? profileInfo(getState(), type, id).name : '');
const printerRecord = (s: State) => recordOf(s, 'machine', s.printer) as PrinterRecord | undefined;
const hasPrinter = (s: State) => { const r = printerRecord(s); return !!r && !r.archived; };
function PrinterSummary() {
  const info = useStore(s => profileInfo(s, 'machine', s.printer)), machine = useStore(s => selectionValues(s, 'machine'));
  return <>{info.name ? printerShortName(info.name, machine.values, info.vendor ?? '') : ''}</>;
}
function RailAction({glyph, label, disabled, onClick}: {glyph: GlyphName; label: string; disabled?: boolean; onClick(): void}) {
  return <button type="button" className="icon-btn rail-act" aria-label={label} disabled={disabled} onClick={onClick}><Glyph name={glyph}/></button>;
}
const edit = (type: PresetType, name?: string) => name && openSlideOutEditor(type, name);

function PrinterSection() {
  const machine = useStore(printerPreset), name = useStore(s => s.printer), ready = useStore(hasPrinter);
  const [failedCover, setFailedCover] = useState<string>();
  const cover = ready && machine ? printerCover(machine.vendor, machine.config, machine.model) : undefined;
  return <RailSection title="Printer" summary={<PrinterSummary/>} meta={ready && <PrinterChangesMark/>} actions={<>
    <RailAction glyph="settings" label="Edit printer" disabled={!ready} onClick={() => edit('machine', name)}/>
    {ready && <SlotMenu/>}
    <RailAction glyph="back" label="Hide sidebar (Ctrl+\\)" onClick={() => toggleSidebar(true)}/>
  </>}>
    <div className="rail-row rail-printer">
      <div className="rail-lead">{cover && failedCover !== cover ? <img className="rail-cover" src={cover} alt="" loading="lazy" width={40} height={40} onError={() => setFailedCover(cover)}/> : <span className="rail-cover" aria-hidden="true"/>}<PrinterLive/></div>
      <div className="rail-printer-controls"><PresetCombo type="machine"/>{ready && <PlateTypeField bare/>}<RecordProblem kind="machine" id={name}/></div>
    </div>
    {ready && <SlotRows/>}
  </RailSection>;
}
const NOZZLE_SIDES = [{ value: '0', label: 'Left nozzle', short: 'Left' }, { value: '1', label: 'Right nozzle', short: 'Right' }];
const dualNozzle = (s: State) => { const r = printerRecord(s); return !!r && r.swap === 'ams' && r.nozzles.length === 2; };
const setNozzle = (at: number, nozzle: number) => editStrip((strip) => ({ ...strip, nozzles: strip.filaments.map((_, i) => (i === at ? nozzle : strip.nozzles?.[i] ?? 0)) }), 'Filament nozzle');

function SlotRows() {
  const slots = useStore(slotFilaments), mixes = useStore(slotMixes), physical = Math.max(1, slots.length - Object.keys(mixes).length), total = Math.max(1, slots.length);
  const [chosen, choose] = useState(0), at = Math.min(chosen, total - 1), mix = at >= physical ? mixes[at] : undefined;
  const PENDING = '\u0000';
  const types = useStore(s => slotFilaments(s).map((f, i) => { const v = selectionValues(s, 'filament', i); return f && v.state === 'ready' ? String(valueAt(v.values.filament_type, 0) ?? '') : PENDING; }).join('\n')).split('\n').map((t) => t === PENDING ? undefined : t);
  const names = useStore(s => slotFilaments(s).map((f) => f ? profileInfo(s, 'filament', f).name : '').join('\n')).split('\n');
  const colours = useStore(s => Array.from({ length: total }, (_, i) => filamentColor(s, i + 1)).join('\n')).split('\n');
  const dual = useStore(dualNozzle), nozzles = useStore(s => slotNozzles(s).join(',')).split(',').map(Number);
  const spools = useSpools(), matched = useStore(s => slotMatches(s, spools).map((m) => m?.id ?? '').join('\n')).split('\n');
  const group = useRef<HTMLDivElement>(null);
  const order = Array.from({ length: total }, (_, i) => i);
  const name = mix ? `Mix ${at + 1}` : `Filament ${at + 1}`;
  const addable = physical < EXTRUDERS_LIMIT, removable = !!mix || physical > 1;
  const tile = (i: number) => {
    const isMix = i >= physical, picked = isMix || !!slots[i], colour = picked ? colours[i] : undefined;
    const type = isMix ? 'Mix' : picked ? (types[i] === undefined ? '\u00a0' : types[i] || '\u2014') : 'Empty';
    return <button key={i} type="button" className="rail-tile" data-slot={i} aria-pressed={i === at} aria-label={`Filament ${i + 1}: ${isMix ? 'mix' : picked ? names[i] || type : 'empty'}${dual && !isMix ? `, ${nozzles[i] ? 'right' : 'left'} nozzle` : ''}${!isMix && picked ? matched[i] ? ', matches a spool' : ', no matching spool' : ''}`}
      tabIndex={i === at ? 0 : -1} onClick={() => choose(i)}>
      <span className={`rail-tile-swatch${colour ? '' : ' is-empty'}`} style={colour ? { backgroundColor: colour } : undefined} data-ink={colour ? inkOn(colour) : undefined}>
        <span className="rail-tile-n">{i + 1}</span>{!isMix && picked && <span className={`rail-tile-spool${matched[i] ? ' is-ok' : ''}`} aria-hidden="true">{matched[i] ? '✓' : ''}</span>}
      </span>
      <span className={`rail-tile-type${!picked ? ' is-off' : ''}`}>{type}</span>
      {dual && !isMix && <span className="rail-tile-left">{nozzles[i] ? 'R' : 'L'}</span>}
    </button>;
  };
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const next = order[(order.indexOf(at) + step + order.length) % order.length];
    choose(next);
    group.current?.querySelector<HTMLElement>(`.rail-tile[data-slot="${next}"]`)?.focus();
  };
  return <div ref={group} className="rail-slots" role="group" aria-label="Project filaments">
    <div className="rail-tiles" data-live={dual ? '' : undefined} onKeyDown={move}>
      <div className="rail-tile-group"><div className="rail-tile-row">{order.map(tile)}{addable && <button type="button" className="rail-tile rail-tile-add" aria-label="Add filament" onClick={addFilament}><Glyph name="plus"/></button>}</div></div>
    </div>
    <div className="rail-slot-edit">
      <div className="rail-edit-row">
        <span className="rail-slot-name" title={name}>{name}</span>
        {mix ? <>
          <span className="color-trigger" data-ink={inkOn(colours[at])} style={{ backgroundColor: colours[at], cursor: 'default' }} aria-hidden="true">{at + 1}</span>
          <span className="rail-mix-parts">Filaments {mix.components.join(' + ')}</span>
        </> : <PresetCombo type="filament" slot={at}/>}
        <span className="rail-tail">
          {mix ? <RailAction glyph="edit" label="Edit mixed filaments" onClick={() => setState({ appDialog: 'mixed' })}/>
            : <><ChangesMark type="filament" slot={at} compact/><RailAction glyph="settings" label={`Edit ${name}`} disabled={!slots[at]} onClick={() => edit('filament', slots[at])}/></>}
          {removable && <RailAction glyph="trash" label={`Remove ${name}`} onClick={() => removeSlot(at)}/>}
        </span>
      </div>
      {!mix && <div className="rail-edit-row">
        <span className="rail-slot-name">Spool</span>
        <SpoolPicker slot={at}/>
      </div>}
      {dual && !mix && <div className="rail-edit-row">
        <span className="rail-slot-name">Nozzle</span>
        <Dropdown className="combo" aria-label={`${name} nozzle`} value={String(nozzles[at] ? 1 : 0)} onValueChange={(v) => setNozzle(at, Number(v))} options={NOZZLE_SIDES}/>
      </div>}
    </div>
  </div>;
}
function SlotMenu() {
  const total = useStore(s => slotFilaments(s).length), physical = total - Object.keys(useStore(slotMixes)).length;
  const items: MenuEntry[] = [
    ...(physical < EXTRUDERS_LIMIT ? [{label: 'Add filament', action: addFilament}] : []),
    ...(physical > 1 ? [{label: `Remove filament ${physical}`, action: () => removeSlot(physical - 1)}] : []),
  ];
  return <FilamentMenu extra={items}/>;
}
const DETAIL = [['simple', 'Simple'], ['advanced', 'Advanced'], ['develop', 'Expert']] as const;
type Detail = (typeof DETAIL)[number][0];
function ViewChoices() {
  const mode = useStore(effectiveMode), detail: Detail = mode === 'developer' ? 'develop' : mode;
  const setDetail = (id: Detail) => { savePreferences({'orca.settings_detail': id, 'orca.developer_mode': '0'}); setState({uiMode: id, developerMode: false}); };
  const items: MenuEntry[] = DETAIL.map(([id, text]) => ({label: text, role: 'menuitemradio', checked: id === detail, action: () => setDetail(id)}));
  const label = DETAIL.find(([id]) => id === detail)?.[1] ?? 'Simple';
  return <>
    <span className="rail-menus"><MenuButton className="rail-menu" label={`Settings detail: ${label}`} items={items}>{label}<Caret/></MenuButton></span>
    <MenuButton className="icon-btn rail-act rail-menus-folded" label="View options" items={[{label: 'Detail', header: true}, ...items]}><Glyph name="view"/></MenuButton>
  </>;
}
function SliceSummary() {
  const summary = useStore(s => s.tab !== 'preview' && s.job.state === 'done' && !s.job.stale && s.job.status?.record ? nativeSurfaceSummary(s.job.status.record) : null);
  return summary ? <div className="engine-line" role="status">{summary}</div> : null;
}
export function Sidebar() {
  const ready = useStore(hasPrinter), process = useStore(s => s.process), processName = useStore(s => presetName('process', s.process));
  const loading = useStore(s => !s.api || s.profileLibraryLoad.state === 'loading');
  const opening = useMachine(project, (p) => p.value === 'blank' || p.value === 'opening') && !!urlProject();
  const aside = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = aside.current;
    if (!el) return;
    let timer = 0;
    const save = () => { clearTimeout(timer); timer = window.setTimeout(() => { if (el.querySelectorAll(':scope > section.rail-section').length > 1) rememberRailLayout(el, railWidthNow()); }, 500); };
    const sizes = new ResizeObserver(save);
    const watch = () => { sizes.disconnect(); sizes.observe(el); el.querySelectorAll(':scope > section.rail-section').forEach((section) => sizes.observe(section)); save(); };
    const sections = new MutationObserver(watch);
    sections.observe(el, { childList: true }); watch();
    return () => { clearTimeout(timer); sizes.disconnect(); sections.disconnect(); };
  }, [ready, loading, opening]);
  if ((!ready && loading) || opening) return <SidebarSkeleton/>;
  return <aside ref={aside} className="sidebar scroll-fade">
    <ProfileLibraryNotice/>
    <PrinterSection/>
    {ready && <>
      <RailSection title="Print settings" summary={processName} className="process-section" meta={<ChangesMark type="process"/>} actions={<><ViewChoices/><RailAction glyph="settings" label="Edit print settings" disabled={!process} onClick={() => edit('process', process)}/><PresetActions type="process"/></>}>
        <div className="rail-row rail-row-wide"><PresetCombo type="process"/></div>
        <AutoInputs/>
        <div className="process-panel"><Suspense fallback={<SettingsSkeleton/>}><SettingsTab type="process" compact hidePreset/></Suspense></div>
      </RailSection>
      <SliceSummary/>
    </>}
  </aside>;
}
