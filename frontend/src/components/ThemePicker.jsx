import React, { useId, useSyncExternalStore } from "react";
import { THEMES, applyAccent, subscribeAccent, getAccent } from "../utils/theme.js";

export function ThemePicker() {
  // both pickers read the same value, so they never disagree
  const accent = useSyncExternalStore(subscribeAccent, getAccent);
  const group = useId(); // separate radio group per picker

  return (
    <fieldset className="theme-picker">
      <legend>Theme colour</legend>
      <p>Saved in this browser.</p>
      <div className="swatches">
        {THEMES.map(([name, hex]) => (
          <label key={hex} className="swatch" title={name}>
            <input
              type="radio"
              name={group}
              aria-label={name}
              checked={accent === hex}
              onChange={() => applyAccent(hex)}
            />
            <span style={{ background: hex }} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
