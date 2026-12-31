import type { State } from '../state/store';
import { projectColour } from '../profiles/filament-colour';

export const filamentColor = (s: State, extruder: number): string => projectColour(s, extruder - 1);
