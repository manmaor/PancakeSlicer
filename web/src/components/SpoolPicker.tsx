import { DropdownMenu as Menu } from 'radix-ui';
import { getState, toast, useStore } from '../state/store';
import { inkOn } from './SlotChip';
import { InLayer } from './PageLayer';
import { requestPreset } from './PresetCombo';
import { setProjectColour } from '../profiles/filament-colour';
import { slotFilaments } from '../profiles/slots';
import { filamentRecordId, spoolFor, useSpools, type Spool } from '../printers/spools';
import './menu.css';

export async function applySpool(slot: number, spool: Spool): Promise<boolean> {
  const s = getState();
  if (filamentRecordId(s, slotFilaments(s)[slot] ?? '') !== spool.filament) await requestPreset('filament', slot, spool.filament);
  if (filamentRecordId(getState(), slotFilaments(getState())[slot] ?? '') !== spool.filament) return false;
  try { setProjectColour(slot, spool.colour); return true; } catch (e) { toast('sidebar_failed', { detail: e instanceof Error ? e.message : String(e) }); return false; }
}

export function SpoolMark({ spool }: { spool: Spool | undefined }) {
  return spool ? <span className="spool-mark is-ok" role="img" aria-label={`Matches ${spool.name}`} title={`Matches ${spool.name}`}>✓</span>
    : <span className="spool-mark is-off" role="img" aria-label="No matching spool" title="No Bambuddy spool has this colour and profile">!</span>;
}

export function SpoolPicker({ slot, onApplied, disabled = false }: { slot: number; onApplied?: () => void; disabled?: boolean }) {
  const spools = useSpools();
  const match = useStore((s) => spoolFor(s, slot, spools)?.id);
  const current = spools.find((sp) => sp.id === match);
  return <Menu.Root>
    <Menu.Trigger asChild disabled={disabled}>
      <button type="button" className="spool-pick" aria-label={current ? `Spool: ${current.name}` : 'Pick a Bambuddy spool'}>
        <SpoolMark spool={current}/><span className="spool-pick-name">{current ? current.name : spools.length ? 'Pick a spool' : 'No spools synced'}</span>
      </button>
    </Menu.Trigger>
    <InLayer portal={Menu.Portal}>
      <Menu.Content className="orca-menu slot-menu spool-menu" data-menu-family="orca" align="start" sideOffset={4} collisionPadding={8}>
        {!spools.length && <Menu.Item className="menu-item" disabled><span className="orca-menu-label">No spools from Bambuddy yet</span></Menu.Item>}
        {spools.map((sp) => <Menu.Item key={sp.id} className="menu-item" data-current={sp.id === match ? '' : undefined} onSelect={() => void applySpool(slot, sp).then((ok) => { if (ok) onApplied?.(); })}>
          <span className="slot-chip" aria-hidden data-ink={inkOn(sp.colour)} style={{ backgroundColor: sp.colour }}/>
          <span className="orca-menu-label">{sp.name}</span>
        </Menu.Item>)}
      </Menu.Content>
    </InLayer>
  </Menu.Root>;
}
