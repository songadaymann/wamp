import { editorState, updateEditorState } from '../../../config';
import { listRollingBallGraphics } from '../../../config/rollingBall';
import { triangleFlipFromOrient } from '../../../config/trianglePiece';
import { EditorColorPopover } from '../colorPopover';
import {
  INSPECTOR_WINDOWS_RESET_EVENT,
  inspectorWindowLabel,
  isInspectorWindowMinimized,
  setInspectorWindowMinimized,
} from '../inspectorWindows';
import { EDITOR_TOOL_CHOSEN_EVENT, refreshEditorUi } from '../uiEvents';
import type { EditorInspectorState, EditorUiBridgeActions } from './model';
import type { EditorUiElements } from './elements';
import { renderInspectorPanel } from './panels';

export function bindUtilityInspectorControls(host: {
  elements: EditorUiElements;
  actions: EditorUiBridgeActions;
  cleanupCallbacks: Array<() => void>;
  windowObj: Window;
  getInspectorState: () => EditorInspectorState | null;
}): void {
  const { elements, actions, cleanupCallbacks, windowObj } = host;
  const listen = <K extends keyof HTMLElementEventMap>(
    target: HTMLElement | null | undefined,
    type: K,
    handler: (event: HTMLElementEventMap[K]) => void,
  ) => {
    if (!target) return;
    target.addEventListener(type, handler);
    cleanupCallbacks.push(() => target.removeEventListener(type, handler));
  };

  const graphicSelect = elements.ballGraphicSelect;
  if (graphicSelect && graphicSelect.options.length === 0) {
    for (const graphic of listRollingBallGraphics()) {
      const option = graphicSelect.ownerDocument.createElement('option');
      option.value = graphic.id;
      option.textContent = graphic.name;
      graphicSelect.append(option);
    }
  }
  listen(elements.ballGraphicSelect, 'change', () => {
    const value = elements.ballGraphicSelect?.value;
    if (value) actions.onSetFocusedBallGraphic(value);
  });
  listen(elements.ballWeightInput, 'change', () => {
    const weight = Number(elements.ballWeightInput?.value);
    if (Number.isFinite(weight)) actions.onSetFocusedBallWeight(weight);
  });
  for (const button of elements.ballWeightPresetButtons) {
    listen(button, 'click', () => {
      const weight = Number(button.dataset.ballWeightPreset);
      if (Number.isFinite(weight)) actions.onSetFocusedBallWeight(weight);
    });
  }

  const handleInspectorMinimize = () => {
    const state = host.getInspectorState();
    if (!state) return;
    const windowInfo = inspectorWindowLabel(state);
    if (!windowInfo) return;
    setInspectorWindowMinimized(windowInfo.kind, !isInspectorWindowMinimized(windowInfo.kind));
    renderInspectorPanel(elements, state);
  };
  listen(elements.inspectorMinimizeButton, 'click', handleInspectorMinimize);
  const handleInspectorWindowsReset = () => {
    const state = host.getInspectorState();
    if (state) renderInspectorPanel(elements, state);
  };
  windowObj.addEventListener(INSPECTOR_WINDOWS_RESET_EVENT, handleInspectorWindowsReset);
  cleanupCallbacks.push(() => {
    windowObj.removeEventListener(INSPECTOR_WINDOWS_RESET_EVENT, handleInspectorWindowsReset);
  });

  const bindBallFlag = (
    checkbox: HTMLInputElement | null,
    apply: (enabled: boolean) => void,
  ) => {
    listen(checkbox, 'change', () => apply(checkbox?.checked === true));
  };
  bindBallFlag(elements.ballHurtEnemiesCheckbox, (enabled) => actions.onSetFocusedBallHurtEnemies(enabled));
  bindBallFlag(elements.ballHurtFriendliesCheckbox, (enabled) => actions.onSetFocusedBallHurtFriendlies(enabled));
  bindBallFlag(elements.ballHurtPlayerCheckbox, (enabled) => actions.onSetFocusedBallHurtPlayer(enabled));
  bindBallFlag(elements.ballPushableCheckbox, (enabled) => actions.onSetFocusedBallPushable(enabled));

  const colorPopover = new EditorColorPopover(
    {
      popover: elements.colorPopover,
      square: elements.colorPopoverSquare,
      hue: elements.colorPopoverHue,
      hex: null,
      dropper: elements.colorEyedropperButton,
    },
    () => undefined,
  );
  colorPopover.bind(cleanupCallbacks);
  const openColor = (anchor: HTMLButtonElement | null, current: string, apply: (hex: string) => void) => {
    if (!anchor) return;
    colorPopover.open(anchor, current, apply);
  };

  listen(elements.triangleFillSwatch, 'click', () => {
    openColor(elements.triangleFillSwatch, elements.triangleFillInput?.value ?? '#8A8F98', (hex) => actions.onSetFocusedTriangleFill(hex));
  });
  listen(elements.triangleStrokeSwatch, 'click', () => {
    openColor(elements.triangleStrokeSwatch, elements.triangleStrokeInput?.value ?? '#2C3138', (hex) => actions.onSetFocusedTriangleStroke(hex));
  });
  listen(elements.triangleFillInput, 'change', () => {
    actions.onSetFocusedTriangleFill(elements.triangleFillInput?.value ?? '');
  });
  listen(elements.triangleTileFillCheckbox, 'change', () => {
    actions.onSetFocusedTriangleTileFill(elements.triangleTileFillCheckbox?.checked === true);
  });
  listen(elements.triangleStrokeEnabled, 'change', () => {
    actions.onSetFocusedTriangleStrokeEnabled(elements.triangleStrokeEnabled?.checked === true);
  });
  listen(elements.triangleBackgroundEnabled, 'change', () => {
    actions.onSetFocusedTriangleBackgroundEnabled(elements.triangleBackgroundEnabled?.checked === true);
  });
  listen(elements.triangleSlopeOnlyCheckbox, 'change', () => {
    actions.onSetFocusedTriangleSlopeOnly(elements.triangleSlopeOnlyCheckbox?.checked === true);
  });
  listen(elements.triangleStrokeInput, 'change', () => {
    actions.onSetFocusedTriangleStroke(elements.triangleStrokeInput?.value ?? '');
  });
  listen(elements.triangleDeleteButton, 'click', () => {
    actions.onDeleteFocusedTriangle?.();
  });
  for (const button of elements.triangleModeButtons) {
    listen(button, 'click', () => {
      const targetPaint = button.dataset.triangleMode === 'paint';
      if (editorState.activeTool !== 'triangle') {
        actions.onSelectTool('triangle');
      }
      if (editorState.trianglePaintMode !== targetPaint) {
        if (actions.onSetTrianglePaintMode) {
          actions.onSetTrianglePaintMode(targetPaint);
        } else {
          updateEditorState({ trianglePaintMode: targetPaint });
        }
      }
      windowObj.dispatchEvent(new CustomEvent(EDITOR_TOOL_CHOSEN_EVENT, { detail: { tool: 'triangle' } }));
      refreshEditorUi(windowObj);
      actions.onRequestRender();
    });
  }
  const selectOrientButton = (button: HTMLButtonElement) => {
    const orient = button.dataset.triangleOrient;
    if (orient !== 'ne' && orient !== 'nw' && orient !== 'se' && orient !== 'sw') return;
    const flip = triangleFlipFromOrient(orient);
    actions.onSetTriangleOrientation(flip.flipX, flip.flipY);
  };
  elements.triangleOrientButtons.forEach((button, index) => {
    listen(button, 'click', () => selectOrientButton(button));
    listen(button, 'keydown', (event) => {
      const count = elements.triangleOrientButtons.length;
      if (count <= 1) return;
      let delta = 0;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') delta = 1;
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') delta = -1;
      else return;
      event.preventDefault();
      const next = elements.triangleOrientButtons[(index + delta + count) % count];
      if (!next) return;
      selectOrientButton(next);
      next.focus();
    });
  });
}
