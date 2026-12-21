import { useFaceColor } from './CoveeColors';
import { useCoveeEyes } from './useCoveeEyes';
import type { GlassOrbState } from './glassOrb/renderer';
import '../styles/coveeFace.css';

/** Raf's chat-bubble reference. Status text stays in AskCova, not in this graphic. */
export function CoveeFace({ state }: { state: GlassOrbState }) {
  const {color, saved} = useFaceColor();
  const gaze = useCoveeEyes(state, saved);
  return <div data-orb-renderer="mascot" data-orb-state={state} aria-hidden="true" className="covee-face">
    <svg viewBox="0 0 56 56" focusable="false">
      <path fill={color} d="M27.95 0C43.72 0 55.33 11.31 55.33 26C55.33 40.75 43.72 52 27.95 52Q24.15 52 20.46 51.02L7.33 55.52L9.14 44.99C3.69 40.23.43 33.56.43 26C.43 11.31 12.12 0 27.95 0Z"/>
      <g ref={gaze} className="covee-gaze" fill="#060F1C">
        <g className="covee-expression"><g className="covee-lids">
          <rect x="15.86" y="17.66" width="7.4" height="15.84" rx="3.7"/>
          <rect x="31.06" y="17.66" width="7.4" height="15.84" rx="3.7"/>
        </g></g>
        <path className="covee-grin" d="M15.4 28.2 Q19.55 19.6 23.7 28.2 M30.6 28.2 Q34.75 19.6 38.9 28.2" stroke="#060F1C" strokeWidth="4.6" strokeLinecap="round" fill="none"/>
      </g>
    </svg>
  </div>;
}