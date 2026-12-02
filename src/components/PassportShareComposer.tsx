import type { RefObject } from 'react';
import type { HoloPassportMode } from '../lib/passportHolo';

type Preset = { id: string; label: string; width: number; height: number };
type Props = {
  face: RefObject<HTMLDivElement>; mode: HoloPassportMode; onModeChange: (mode: HoloPassportMode) => void;
  rank: string; finish: string; preset: string; onPresetChange: (preset: string) => void;
  presets: Preset[]; modes: [HoloPassportMode, string][]; onClose: () => void;
  sample?: boolean; sourceKey?: string;
};
// Compatibility only for legacy component imports: no DOM capture, downloads or sharing.
export function PassportShareComposer(_props: Props) { return null; }
