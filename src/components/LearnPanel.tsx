import { BookOpen, CircleHelp } from 'lucide-react'
import type { EngineMeta } from '../studio/types'
import { ENGINES } from '../studio/catalog'
import { Section, OptionControl } from './ui'

function engineCard(engine: EngineMeta): string {
  return `${engine.shortName}: ${engine.description}`
}

export function LearnPanel({ onOpenHelp }: { onOpenHelp: () => void }) {
  return (
    <div className="right-scroll">
      <Section title="Quick start" defaultOpen>
        <ol>
          <li>Select an engine from the left panel.</li>
          <li>Drag on the canvas to seed, stir or paint.</li>
          <li>Use the right‑hand panels to tweak parameters, add post‑FX, change palettes.</li>
          <li>Press <kbd>H</kbd> to enter Show mode – the canvas fills the screen and big scene pads appear.</li>
          <li>Record a video (PNG still, PNG sequence ZIP, or MP4/WebM) and share a link.</li>
        </ol>
      </Section>

      <Section title="Engines" defaultOpen>
        <div className="learn-engine-grid">
          {ENGINES.map((engine) => (
            <div
              key={engine.id}
              className="learn-engine-card"
              style={{ borderColor: engine.accent }}
            >
              <strong>{engine.shortName}</strong>
              <p>{engine.description}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Live‑performance features" defaultOpen>
        <ul>
          <li><b>Show mode (H)</b> – hides all panels, full‑canvas canvas with A/B deck and scene‑queue.</li>
          <li><b>Blackout (B)</b> – overlays a black full‑screen overlay.</li>
          <li><b>Freeze (G)</b> – stops simulation stepping while keeping the current frame.</li>
          <li><b>Audio auto (U)</b> – toggles audio‑driven parameter modulation.</li>
          <li><b>A/B deck (D)</b> – crossfade between two saved scenes.</li>
          <li><b>Scene queue</b> – auto‑advance every N bars with optional palette cycling.</li>
          <li><b>MIDI Learn</b> – map CC knobs/faders and pads to any parameter or action.</li>
          <li><b>Output window (O)</b> – opens a second‑monitor popup with a clean stage view.</li>
        </ul>
      </Section>

      <Section title="More resources" defaultOpen>
        <p>
          <b>Documentation:</b> see the README and the built‑in <b>Help</b> modal (press the Circle‑ℹ️ button).
        </p>
        <p>
          <b>Keyboard shortcuts:</b> <kbd>Space</kbd> play/pause, <kbd>R</kbd> randomize, <kbd>M</kbd> mutate,
          <kbd>P</kbd> PNG still, <kbd>T</kbd> timeline, <kbd>A</kbd> animate, <kbd>F</kbd> fullscreen,
          <kbd>H</kbd> show mode, <kbd>B</kbd> blackout, <kbd>G</kbd> freeze, <kbd>D</kbd> fade A↔B,
          <kbd>O</kbd> output window, <kbd>U</kbd> audio auto, <kbd>1–6</kbd> switch engine,
          <kbd>⇧1–9</kbd> recall preset, <kbd>Esc</kbd> exit show mode.
        </p>
        <button
          className="btn primary"
          onClick={onOpenHelp}
        >
          <CircleHelp size={12} /> Open help modal
        </button>
      </Section>
    </div>
  )
}
