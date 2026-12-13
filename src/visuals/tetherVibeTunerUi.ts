import {
  applyTetherVibePreset,
  getTetherVibeSettings,
  setTetherVibeSettings,
  subscribeTetherVibeSettings,
  type TetherVibePresetId,
  type TetherVibeSettings,
} from './tetherVibeSettings';

const STYLE_TAG_ID = 'wamp-tether-vibe-inline-style';
const OVERLAY_ATTR = 'data-tether-vibe-overlay';
const ROOT_ATTR = 'data-tether-vibe-tuner';

type NumericSettingKey = Exclude<keyof TetherVibeSettings, 'enabled' | 'preset'>;

interface SliderDef {
  key: NumericSettingKey;
  label: string;
}

const SLIDER_DEFS: readonly SliderDef[] = [
  { key: 'atmosphereDepth', label: 'Mood Depth' },
  { key: 'waterReflections', label: 'Reflections' },
  { key: 'waterlineGlow', label: 'Waterline / Falls' },
  { key: 'ripplesAndSplashes', label: 'Ripples & Splash' },
  { key: 'lightSpill', label: 'Light Spill' },
  { key: 'ambientMotes', label: 'Firefly Motes' },
  { key: 'vignette', label: 'Edge Vignette' },
  { key: 'crtScanlines', label: 'CRT Scanlines' },
];

const PRESET_BUTTONS: readonly { id: TetherVibePresetId; label: string }[] = [
  { id: 'tether', label: 'TETHER' },
  { id: 'deep', label: 'DEEP' },
  { id: 'subtle', label: 'SUBTLE' },
  { id: 'off', label: 'OFF' },
];

const TUNER_CSS = `
[${OVERLAY_ATTR}] {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 4;
  opacity: 0;
  transition: opacity 180ms ease-out;
  overflow: hidden;
}
[${OVERLAY_ATTR}="active"] {
  opacity: 1;
}
[${OVERLAY_ATTR}] .tv-vignette {
  position: absolute;
  inset: 0;
  background: radial-gradient(
    ellipse 80% 76% at 50% 50%,
    rgba(2, 6, 16, 0) 46%,
    rgba(2, 6, 16, calc(var(--tv-vignette, 0.58) * 0.52)) 84%,
    rgba(1, 3, 10, calc(var(--tv-vignette, 0.58) * 0.88)) 100%
  );
  box-shadow: inset 0 0 calc(var(--tv-vignette, 0.58) * 44px) rgba(0, 8, 22, calc(var(--tv-vignette, 0.58) * 0.65));
}
[${OVERLAY_ATTR}] .tv-scanlines {
  position: absolute;
  inset: 0;
  background: repeating-linear-gradient(
    to bottom,
    rgba(130, 220, 255, calc(var(--tv-crt, 0.42) * 0.04)) 0px,
    rgba(130, 220, 255, calc(var(--tv-crt, 0.42) * 0.04)) 1px,
    rgba(0, 0, 0, calc(var(--tv-crt, 0.42) * 0.16)) 1px,
    rgba(0, 0, 0, calc(var(--tv-crt, 0.42) * 0.16)) 3px
  );
  mix-blend-mode: overlay;
}
[${ROOT_ATTR}] {
  position: fixed;
  left: 12px;
  bottom: 12px;
  z-index: 45;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  color: #cbefff;
  user-select: none;
  pointer-events: auto;
}
[${ROOT_ATTR}][hidden] {
  display: none !important;
}
[${ROOT_ATTR}] .tv-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 6px;
  border: 1px solid rgba(112, 224, 255, 0.42);
  background: rgba(5, 11, 24, 0.86);
  color: #9ff3ff;
  font: inherit;
  letter-spacing: 0.06em;
  cursor: pointer;
  box-shadow: 0 0 14px rgba(32, 168, 255, 0.22), inset 0 0 8px rgba(72, 210, 255, 0.12);
}
[${ROOT_ATTR}] .tv-pill:hover {
  border-color: rgba(168, 242, 255, 0.8);
  color: #e6fbff;
}
[${ROOT_ATTR}] .tv-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: #6cf6ff;
  box-shadow: 0 0 8px #4ce8ff;
}
[${ROOT_ATTR}][data-vibe-enabled="0"] .tv-dot {
  background: #4d5c73;
  box-shadow: none;
}
[${ROOT_ATTR}] .tv-drawer {
  position: absolute;
  left: 0;
  bottom: 34px;
  width: 256px;
  padding: 10px 11px;
  border-radius: 8px;
  border: 1px solid rgba(100, 214, 255, 0.36);
  background: rgba(5, 10, 22, 0.94);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.65), 0 0 22px rgba(32, 160, 255, 0.18);
  backdrop-filter: blur(6px);
}
[${ROOT_ATTR}] .tv-drawer[hidden] {
  display: none !important;
}
[${ROOT_ATTR}] .tv-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  padding-bottom: 6px;
  border-bottom: 1px solid rgba(98, 198, 255, 0.18);
  color: #e2f9ff;
  letter-spacing: 0.08em;
}
[${ROOT_ATTR}] .tv-presets {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
  margin-bottom: 9px;
}
[${ROOT_ATTR}] .tv-preset-btn {
  padding: 4px 2px;
  border-radius: 4px;
  border: 1px solid rgba(98, 198, 255, 0.25);
  background: rgba(12, 22, 42, 0.82);
  color: #8ab8d6;
  font: inherit;
  font-size: 10px;
  cursor: pointer;
}
[${ROOT_ATTR}] .tv-preset-btn[data-active="1"] {
  border-color: #7eeeff;
  background: rgba(34, 134, 198, 0.34);
  color: #ebfcff;
  box-shadow: 0 0 8px rgba(72, 214, 255, 0.25);
}
[${ROOT_ATTR}] .tv-row {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 2px 8px;
  margin-bottom: 6px;
  align-items: center;
}
[${ROOT_ATTR}] .tv-row label {
  color: #9ccde6;
  font-size: 10px;
}
[${ROOT_ATTR}] .tv-val {
  color: #d8ff98;
  font-size: 10px;
  min-width: 28px;
  text-align: right;
}
[${ROOT_ATTR}] .tv-row input[type="range"] {
  grid-column: 1 / -1;
  width: 100%;
  height: 12px;
  accent-color: #63ecff;
  cursor: pointer;
  margin: 0;
}
[${ROOT_ATTR}] .tv-foot {
  margin-top: 6px;
  padding-top: 5px;
  border-top: 1px solid rgba(98, 198, 255, 0.14);
  color: #6c96b2;
  font-size: 9.5px;
  display: flex;
  justify-content: space-between;
  gap: 6px;
}
[${ROOT_ATTR}] .tv-room-badge {
  color: #9ff3ff;
}
`;

export class TetherVibeDomShell {
  private overlayEl: HTMLDivElement | null = null;
  private rootEl: HTMLDivElement | null = null;
  private drawerEl: HTMLDivElement | null = null;
  private pillLabelEl: HTMLSpanElement | null = null;
  private roomBadgeEl: HTMLSpanElement | null = null;
  private presetButtons = new Map<TetherVibePresetId, HTMLButtonElement>();
  private sliderInputs = new Map<NumericSettingKey, HTMLInputElement>();
  private sliderValues = new Map<NumericSettingKey, HTMLSpanElement>();
  private drawerOpen = false;
  private visibleInPlay = false;
  private lastRoomBadge = '';
  private unsubscribe: (() => void) | null = null;
  private readonly onKeyDownBound: (event: KeyboardEvent) => void;

  constructor() {
    this.onKeyDownBound = (event) => this.handleKeyDown(event);
    this.mount();
  }

  setPlayVisible(visible: boolean): void {
    this.visibleInPlay = visible;
    if (this.rootEl) {
      this.rootEl.hidden = !visible;
    }
    if (!visible && this.drawerOpen) {
      this.drawerOpen = false;
      if (this.drawerEl) this.drawerEl.hidden = true;
    }
    this.syncOverlay(getTetherVibeSettings());
  }

  setRoomProfileLabel(label: string): void {
    if (label === this.lastRoomBadge) return;
    this.lastRoomBadge = label;
    if (this.roomBadgeEl) {
      this.roomBadgeEl.textContent = label;
    }
  }

  destroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.onKeyDownBound);
    }
    this.overlayEl?.remove();
    this.rootEl?.remove();
    this.overlayEl = null;
    this.rootEl = null;
    this.drawerEl = null;
    this.pillLabelEl = null;
    this.roomBadgeEl = null;
    this.presetButtons.clear();
    this.sliderInputs.clear();
    this.sliderValues.clear();
  }

  private mount(): void {
    if (typeof document === 'undefined') return;
    this.ensureStyleTag();

    const container = document.getElementById('game-container');
    if (container) {
      const overlay = document.createElement('div');
      overlay.setAttribute(OVERLAY_ATTR, 'idle');
      const vignette = document.createElement('div');
      vignette.className = 'tv-vignette';
      const scanlines = document.createElement('div');
      scanlines.className = 'tv-scanlines';
      overlay.append(vignette, scanlines);
      container.appendChild(overlay);
      this.overlayEl = overlay;
    }

    const root = document.createElement('div');
    root.setAttribute(ROOT_ATTR, '1');
    root.hidden = true;

    const drawer = document.createElement('div');
    drawer.className = 'tv-drawer';
    drawer.hidden = true;

    const head = document.createElement('div');
    head.className = 'tv-head';
    const title = document.createElement('span');
    title.textContent = 'TETHER // VIBE';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'tv-preset-btn';
    closeBtn.textContent = '×';
    closeBtn.style.padding = '1px 6px';
    closeBtn.addEventListener('click', () => this.toggleDrawer(false));
    head.append(title, closeBtn);
    drawer.appendChild(head);

    const presetsWrap = document.createElement('div');
    presetsWrap.className = 'tv-presets';
    for (const def of PRESET_BUTTONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tv-preset-btn';
      btn.textContent = def.label;
      btn.addEventListener('click', () => {
        applyTetherVibePreset(def.id);
      });
      this.presetButtons.set(def.id, btn);
      presetsWrap.appendChild(btn);
    }
    drawer.appendChild(presetsWrap);

    for (const slider of SLIDER_DEFS) {
      const row = document.createElement('div');
      row.className = 'tv-row';
      const label = document.createElement('label');
      label.textContent = slider.label;
      const valEl = document.createElement('span');
      valEl.className = 'tv-val';
      const input = document.createElement('input');
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.step = '2';
      input.addEventListener('input', () => {
        const nextVal = Number(input.value) / 100;
        setTetherVibeSettings({
          enabled: true,
          [slider.key]: nextVal,
        });
      });
      this.sliderInputs.set(slider.key, input);
      this.sliderValues.set(slider.key, valEl);
      row.append(label, valEl, input);
      drawer.appendChild(row);
    }

    const foot = document.createElement('div');
    foot.className = 'tv-foot';
    const hintSpan = document.createElement('span');
    hintSpan.textContent = '[V] tuner';
    const roomBadge = document.createElement('span');
    roomBadge.className = 'tv-room-badge';
    roomBadge.textContent = 'room: auto';
    foot.append(hintSpan, roomBadge);
    drawer.appendChild(foot);

    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'tv-pill';
    pill.title = 'Open Tether Vibe live tuner (V)';
    const dot = document.createElement('span');
    dot.className = 'tv-dot';
    const pillLabel = document.createElement('span');
    pillLabel.textContent = 'VIBE: TETHER';
    pill.append(dot, pillLabel);
    pill.addEventListener('click', () => this.toggleDrawer());

    root.append(drawer, pill);
    document.body.appendChild(root);

    this.rootEl = root;
    this.drawerEl = drawer;
    this.pillLabelEl = pillLabel;
    this.roomBadgeEl = roomBadge;

    this.syncUi(getTetherVibeSettings());
    this.unsubscribe = subscribeTetherVibeSettings((next) => this.syncUi(next));
    window.addEventListener('keydown', this.onKeyDownBound);
  }

  private ensureStyleTag(): void {
    const existing = document.getElementById(STYLE_TAG_ID);
    if (existing) {
      existing.textContent = TUNER_CSS;
      return;
    }
    const style = document.createElement('style');
    style.id = STYLE_TAG_ID;
    style.textContent = TUNER_CSS;
    document.head.appendChild(style);
  }

  private toggleDrawer(force?: boolean): void {
    this.drawerOpen = force ?? !this.drawerOpen;
    if (this.drawerEl) {
      this.drawerEl.hidden = !this.drawerOpen;
    }
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (!this.visibleInPlay) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key !== 'v' && event.key !== 'V') return;
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }
    this.toggleDrawer();
  }

  private syncUi(settings: TetherVibeSettings): void {
    if (this.rootEl) {
      this.rootEl.dataset.vibeEnabled = settings.enabled ? '1' : '0';
    }
    if (this.pillLabelEl) {
      this.pillLabelEl.textContent = settings.enabled
        ? `VIBE: ${settings.preset.toUpperCase()}`
        : 'VIBE: OFF';
    }
    for (const [id, btn] of this.presetButtons) {
      const isActive = (!settings.enabled && id === 'off') || (settings.enabled && settings.preset === id);
      btn.dataset.active = isActive ? '1' : '0';
    }
    for (const slider of SLIDER_DEFS) {
      const pct = Math.round(settings[slider.key] * 100);
      const input = this.sliderInputs.get(slider.key);
      if (input && input.value !== String(pct)) {
        input.value = String(pct);
      }
      const valEl = this.sliderValues.get(slider.key);
      if (valEl) {
        valEl.textContent = `${pct}%`;
      }
    }
    this.syncOverlay(settings);
  }

  private syncOverlay(settings: TetherVibeSettings): void {
    if (!this.overlayEl) return;
    const active =
      this.visibleInPlay &&
      settings.enabled &&
      (settings.vignette > 0.01 || settings.crtScanlines > 0.01);
    this.overlayEl.setAttribute(OVERLAY_ATTR, active ? 'active' : 'idle');
    this.overlayEl.style.setProperty('--tv-vignette', settings.vignette.toFixed(2));
    this.overlayEl.style.setProperty('--tv-crt', settings.crtScanlines.toFixed(2));
  }
}
