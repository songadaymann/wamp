import {
  colorNumberToCssHex,
  colorNumberToCssRgba,
  colorNumberToCssRgb,
  getTilesetUiTheme,
} from '../../../config';
import type { EditorUiElements } from './elements';
import type { EditorInspectorState, EditorUiViewModel } from './model';
import { inspectorWindowLabel, isInspectorWindowMinimized } from '../inspectorWindows';
import { editorState } from '../../../config';
import { listRollingBallGraphics } from '../../../config/rollingBall';
import { triangleOrientId } from '../../../config/trianglePiece';
import { closeColorPopoverForElement } from '../colorPopover';
import { TRIANGLE_LAYER_REQUIRED_TITLE } from '../triangleTileEditor';
import { EDITOR_AUTO_EXPAND_EVENT } from '../uiEvents';

export function renderEditorUiViewModel(
  elements: EditorUiElements,
  doc: Document,
  viewModel: EditorUiViewModel,
): void {
  setValue(elements.roomTitleInput, viewModel.roomTitleValue);
  setValue(elements.roomPlayerHeartsSelect, String(viewModel.roomPlayerHearts ?? 1));
  setDisabled(elements.roomPlayerHeartsSelect, viewModel.saveDisabled);
  setValue(elements.coursePlayerHeartsSelect, String(viewModel.course.playerHearts ?? 1));
  setDisabled(elements.coursePlayerHeartsSelect, viewModel.course.pitsDisabled !== false);
  if (elements.roomCameraCenteredInput) {
    elements.roomCameraCenteredInput.checked = viewModel.roomCameraCentered === true;
    elements.roomCameraCenteredInput.disabled = viewModel.saveDisabled;
  }
  renderRoomVideo(elements, viewModel);
  if (elements.roomPitsDeadlyInput) {
    elements.roomPitsDeadlyInput.checked = viewModel.roomPitsAreDeadly === true;
    elements.roomPitsDeadlyInput.disabled = viewModel.saveDisabled;
  }
  if (elements.coursePitsDeadlyInput) {
    elements.coursePitsDeadlyInput.checked = viewModel.course.pitsAreDeadly === true;
    elements.coursePitsDeadlyInput.disabled = viewModel.course.pitsDisabled !== false;
  }
  setText(elements.roomCoordsEls, viewModel.roomCoordinatesText);
  elements.separatorEl?.classList.toggle('hidden', false);
  renderSaveStatus(doc, elements.saveStatusEls, viewModel);
  const collectibleHref = viewModel.saveStatusLinkText === 'View collectible'
    && viewModel.saveStatusLinkHref?.startsWith('/minted-room.html?') ? viewModel.saveStatusLinkHref : null;
  setHidden(elements.collectibleLink, !collectibleHref);
  if (collectibleHref) elements.collectibleLink?.setAttribute('href', collectibleHref);
  else elements.collectibleLink?.removeAttribute('href');
  setHidden(elements.publishNudgeRoot, !viewModel.publishNudgeVisible);
  setText(elements.publishNudgeTextEl, viewModel.publishNudgeText);
  setButtonText(elements.publishNudgeActionBtn, viewModel.publishNudgeActionText);
  resetSaveStatusTone(elements.saveStatusEls);
  setText(elements.zoomEls, viewModel.zoomText);

  setHidden(elements.backBtn, viewModel.backButtonHidden);
  setButtonText(elements.backBtn, viewModel.backButtonText);
  setButtonTitle(elements.backBtn, viewModel.backButtonTitle);
  setHidden(elements.playBtn, viewModel.playHidden);
  setHidden(elements.saveBtn, viewModel.saveHidden);
  setButtonText(elements.saveBtn, viewModel.saveButtonText);
  setButtonTitle(elements.saveBtn, viewModel.saveButtonTitle);
  setDisabled(elements.saveBtn, viewModel.saveDisabled);
  setHidden(elements.publishBtn, viewModel.publishHidden);
  setButtonText(elements.publishBtn, viewModel.publishButtonText);
  setButtonTitle(elements.publishBtn, viewModel.publishButtonTitle);
  setDisabled(elements.publishBtn, viewModel.publishDisabled);
  setAriaDisabled(elements.publishBtn, viewModel.publishButtonAriaDisabled);
  setHidden(elements.mintBtn, viewModel.mintHidden);
  setDisabled(elements.mintBtn, viewModel.mintDisabled);
  setButtonText(elements.mintBtn, viewModel.mintButtonText);
  setHidden(elements.refreshMetadataBtn, viewModel.refreshMetadataHidden);
  setDisabled(elements.refreshMetadataBtn, viewModel.refreshMetadataDisabled);
  setButtonText(elements.refreshMetadataBtn, viewModel.refreshMetadataButtonText);
  setHidden(elements.historyBtn, viewModel.historyHidden);
  setDisabled(elements.historyBtn, viewModel.historyDisabled);
  const historyTab = doc.querySelector<HTMLButtonElement>('[data-editor-room-action="history"]');
  if (historyTab) {
    historyTab.disabled = viewModel.historyDisabled;
    historyTab.classList.toggle('hidden', viewModel.historyHidden);
  }
  setHidden(elements.fitBtns, viewModel.fitHidden);

  renderGoalPanel(elements, viewModel);
  renderCourseGoalPanel(elements, viewModel);
}

export function renderInspectorPanel(
  elements: EditorUiElements,
  state: EditorInspectorState,
): void {
  const windowInfo = inspectorWindowLabel(state);
  const minimized = windowInfo !== null && isInspectorWindowMinimized(windowInfo.kind);
  elements.inspectorRoot?.classList.toggle('is-minimized', minimized);
  if (elements.inspectorTitle) {
    elements.inspectorTitle.textContent = windowInfo?.title ?? 'Object options';
  }
  if (elements.inspectorMinimizeButton) {
    elements.inspectorMinimizeButton.setAttribute('aria-expanded', minimized ? 'false' : 'true');
    elements.inspectorMinimizeButton.setAttribute(
      'aria-label',
      minimized ? 'Expand object options' : 'Minimize object options',
    );
  }
  setHidden(elements.inspectorRoot, !state.visible || state.triangleVisible);
  const doc = elements.trianglePanel?.ownerDocument
    ?? elements.objectPaletteSection?.ownerDocument
    ?? elements.inspectorRoot?.ownerDocument;
  // Keep triangle options when a ramp is selected (object-mode / expanded-room parity),
  // and auto-expand the phone sheet when a ramp is newly pinned.
  const wasTrianglePinned = doc?.body.dataset.editorTrianglePinned === 'true';
  const trianglePinned = state.triangleVisible && state.pinned;
  if (doc) {
    if (trianglePinned) {
      doc.body.dataset.editorTrianglePinned = 'true';
      doc.body.dataset.editorTriangleOptions = 'true';
      if (
        !wasTrianglePinned
        && doc.body.dataset.deviceClass === 'phone'
        && doc.body.dataset.mobileEditorCollapsed === 'true'
      ) {
        doc.defaultView?.dispatchEvent(new Event(EDITOR_AUTO_EXPAND_EVENT));
      }
    } else {
      delete doc.body.dataset.editorTrianglePinned;
      if (!state.triangleVisible) {
        delete doc.body.dataset.editorTriangleOptions;
        delete doc.body.dataset.editorTriangleTileFill;
      }
    }
  }
  const showTriangleOptions = doc?.body.dataset.editorTriangleOptions === 'true' || state.triangleVisible;
  elements.objectPaletteSection?.classList.toggle(
    'hidden',
    editorState.paletteMode !== 'objects' && !showTriangleOptions,
  );
  setHidden(elements.pressurePanel, !state.pressureVisible);
  setText(elements.pressureStatus, state.pressureStatusText);
  setHidden(elements.pressureCoopRow, !state.pressureCoopVisible);
  if (elements.pressureCoopCheckbox) {
    elements.pressureCoopCheckbox.checked = state.pressureCoopChecked;
    elements.pressureCoopCheckbox.disabled = !state.pressureCoopVisible;
  }
  setHidden(elements.pressureConnectBtn, state.pressureConnectHidden);
  setDisabled(elements.pressureConnectBtn, state.pressureConnectDisabled);
  if (elements.pressureConnectBtn) {
    elements.pressureConnectBtn.title = state.pressureConnectTitle;
  }
  setHidden(elements.pressureClearBtn, state.pressureClearHidden);
  setDisabled(elements.pressureClearBtn, state.pressureClearDisabled);
  setHidden(elements.pressureDoneLaterBtn, state.pressureDoneLaterHidden);
  setHidden(elements.containerPanel, !state.containerVisible);
  setText(elements.containerStatus, state.containerStatusText);
  setDisabled(elements.containerClearBtn, state.containerClearDisabled);
  if (elements.containerClearBtn) {
    elements.containerClearBtn.title = state.containerClearTitle;
  }
  setHidden(elements.swordsmanPanel, !state.swordsmanVisible);
  setText(elements.swordsmanStatus, state.swordsmanStatusText);
  setValue(elements.swordsmanObjectiveModeSelect, state.swordsmanObjectiveModeValue);
  setDisabled(elements.swordsmanObjectiveModeSelect, state.swordsmanObjectiveModeDisabled);
  setValue(elements.swordsmanDefeatModeSelect, state.swordsmanDefeatModeValue);
  setDisabled(elements.swordsmanDefeatModeSelect, state.swordsmanDefeatModeDisabled);
  setHidden(elements.policePanel, !state.policeVisible);
  setText(elements.policeStatus, state.policeStatusText);
  setValue(elements.policeBehaviorModeSelect, state.policeBehaviorModeValue);
  setDisabled(elements.policeBehaviorModeSelect, state.policeBehaviorModeDisabled);
  setHidden(elements.policePatrolShootsRow, state.policePatrolShootsHidden);
  if (elements.policePatrolShootsCheckbox) {
    elements.policePatrolShootsCheckbox.checked = state.policePatrolShootsChecked;
    elements.policePatrolShootsCheckbox.disabled = !state.policeVisible;
  }
  setHidden(elements.npcPanel, !state.npcVisible);
  setHidden(elements.bossPanel, !state.bossVisible);
  setHidden(elements.bossHitsRow, !state.bossChecked);
  if (elements.bossCheckbox) {
    elements.bossCheckbox.checked = state.bossChecked;
    elements.bossCheckbox.disabled = !state.bossVisible;
  }
  setValue(elements.bossHitsInput, String(state.bossHitPointsValue));
  setDisabled(elements.bossHitsInput, !state.bossVisible || !state.bossChecked);
  setText(elements.bossHitsOutput, String(state.bossHitPointsValue));
  setText(elements.npcStatus, state.npcStatusText);
  setValue(elements.npcModeSelect, state.npcModeValue);
  setDisabled(elements.npcModeSelect, !state.npcVisible);
  setHidden(elements.npcPushableRow, state.npcPushableHidden);
  if (elements.npcPushableCheckbox) {
    elements.npcPushableCheckbox.checked = state.npcPushableChecked;
    elements.npcPushableCheckbox.disabled = !state.npcVisible;
  }
  setHidden(elements.npcJumpFallRow, state.npcJumpFallHidden);
  if (elements.npcJumpFallCheckbox) {
    elements.npcJumpFallCheckbox.checked = state.npcJumpFallChecked;
    elements.npcJumpFallCheckbox.disabled = !state.npcVisible;
  }
  if (elements.npcPlayerCollisionCheckbox) {
    elements.npcPlayerCollisionCheckbox.checked = state.npcPlayerCollisionChecked;
    elements.npcPlayerCollisionCheckbox.disabled = !state.npcVisible;
  }
  if (elements.npcFriendlyFireCheckbox) {
    elements.npcFriendlyFireCheckbox.checked = state.npcFriendlyFireChecked;
    elements.npcFriendlyFireCheckbox.disabled = !state.npcVisible;
  }
  setValue(elements.npcNameInput, state.npcNameValue);
  setValue(elements.npcDialogueInput, state.npcDialogueValue);
  setValue(elements.npcDefeatModeSelect, state.npcDefeatModeValue);
  setHidden(elements.ballPanel, !state.ballVisible);
  setText(elements.ballStatus, state.ballStatusText);
  setHidden(elements.ballGraphicRow, listRollingBallGraphics().length <= 1);
  setValue(elements.ballGraphicSelect, state.ballGraphicValue);
  setDisabled(elements.ballGraphicSelect, !state.ballVisible);
  if (document.activeElement !== elements.ballWeightInput) {
    setValue(elements.ballWeightInput, state.ballWeightValue);
  }
  setDisabled(elements.ballWeightInput, !state.ballVisible);
  const ballWeightNum = Number(state.ballWeightValue);
  for (const button of elements.ballWeightPresetButtons) {
    const preset = Number(button.dataset.ballWeightPreset);
    const active = Number.isFinite(ballWeightNum) && Math.abs(ballWeightNum - preset) < 0.01;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
    button.disabled = !state.ballVisible;
  }
  for (const [checkbox, checked] of [
    [elements.ballHurtEnemiesCheckbox, state.ballHurtEnemiesChecked],
    [elements.ballHurtFriendliesCheckbox, state.ballHurtFriendliesChecked],
    [elements.ballHurtPlayerCheckbox, state.ballHurtPlayerChecked],
    [elements.ballPushableCheckbox, state.ballPushableChecked],
  ] as const) {
    if (!checkbox) continue;
    checkbox.checked = checked;
    checkbox.disabled = !state.ballVisible;
  }
  setHidden(elements.rhythmPanel, !state.rhythmVisible);
  setText(elements.rhythmStatus, state.rhythmStatusText);
  setValue(elements.rhythmBeatDivisionSelect, state.rhythmBeatDivisionValue);
  setDisabled(elements.rhythmBeatDivisionSelect, !state.rhythmVisible);
  setHidden(elements.notePanel, !state.noteVisible);
  setText(elements.noteStatus, state.noteStatusText);
  setValue(elements.noteScaleDegreeSelect, state.noteScaleDegreeValue);
  setDisabled(elements.noteScaleDegreeSelect, !state.noteVisible);
  const noteEnabled = state.noteVisible && state.noteScaleDegreeValue !== 'off';
  setHidden(elements.noteInstrumentRow, !noteEnabled);
  setValue(elements.noteInstrumentSelect, state.noteInstrumentValue);
  setDisabled(elements.noteInstrumentSelect, !noteEnabled);
  setHidden(elements.noteAuditionRow, !noteEnabled);
  setDisabled(elements.noteAuditionButton, !noteEnabled);
  setHidden(elements.trianglePanel, !state.triangleVisible);
  setHidden(elements.triangleDeleteButton, !trianglePinned);
  setHidden(elements.triangleOrientPicker, !state.triangleVisible || state.trianglePaintMode);
  const triangleStatus = doc?.body.dataset.deviceClass === 'phone'
    ? state.triangleStatusText.replace(/\bClick\b/g, 'Tap')
    : state.triangleStatusText;
  setText(elements.triangleStatus, triangleStatus);
  const triangleToolActive = editorState.activeTool === 'triangle';
  for (const button of elements.triangleModeButtons) {
    const isPaint = button.dataset.triangleMode === 'paint';
    const active = triangleToolActive && state.trianglePaintMode === isPaint;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
  const selectedOrient = triangleOrientId(state.triangleFlipX, state.triangleFlipY);
  for (const button of elements.triangleOrientButtons) {
    const selected = button.dataset.triangleOrient === selectedOrient;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-checked', selected ? 'true' : 'false');
    button.tabIndex = selected ? 0 : -1;
  }
  if (document.activeElement !== elements.triangleFillInput) {
    setValue(elements.triangleFillInput, state.triangleFillValue);
  }
  if (document.activeElement !== elements.triangleStrokeInput) {
    setValue(elements.triangleStrokeInput, state.triangleStrokeValue);
  }
  if (elements.triangleFillSwatch) elements.triangleFillSwatch.style.background = state.triangleFillValue;
  if (elements.triangleStrokeSwatch) elements.triangleStrokeSwatch.style.background = state.triangleStrokeValue;
  const lockTitle = (layer: 'stroke' | 'background' | 'tile') => (
    state.triangleLayerLock === layer ? TRIANGLE_LAYER_REQUIRED_TITLE : ''
  );
  if (elements.triangleStrokeEnabled) {
    elements.triangleStrokeEnabled.checked = state.triangleStrokeEnabled;
    const label = elements.triangleStrokeEnabled.closest('label');
    if (label instanceof HTMLElement) {
      label.title = lockTitle('stroke');
      label.classList.toggle('is-locked', state.triangleLayerLock === 'stroke');
    }
  }
  if (elements.triangleBackgroundEnabled) {
    elements.triangleBackgroundEnabled.checked = state.triangleBackgroundEnabled;
    const label = elements.triangleBackgroundEnabled.closest('label');
    if (label instanceof HTMLElement) {
      label.title = lockTitle('background');
      label.classList.toggle('is-locked', state.triangleLayerLock === 'background');
    }
  }
  if (elements.triangleTileFillCheckbox) elements.triangleTileFillCheckbox.checked = state.triangleTileFillChecked;
  const tileLabel = elements.triangleTileFillCheckbox?.closest('label');
  if (tileLabel instanceof HTMLElement) {
    tileLabel.title = lockTitle('tile');
    tileLabel.classList.toggle('is-locked', state.triangleLayerLock === 'tile');
  }
  if (elements.triangleSlopeOnlyCheckbox) {
    elements.triangleSlopeOnlyCheckbox.checked = state.triangleSlopeOnlyChecked;
    elements.triangleSlopeOnlyCheckbox.disabled = !state.triangleSlopeOnlyEnabled;
    const label = elements.triangleSlopeOnlyCheckbox.closest('label');
    if (label instanceof HTMLElement) {
      label.title = state.triangleSlopeOnlyEnabled ? '' : 'Select more than one tile';
    }
  }
  const triangleTileFill = state.triangleVisible
    ? (state.triangleTileFillChecked ? 'on' : 'off')
    : null;
  if (typeof document !== 'undefined') {
    if (triangleTileFill) document.body.dataset.editorTriangleTileFill = triangleTileFill;
    else delete document.body.dataset.editorTriangleTileFill;
  }
  if (!state.triangleVisible) closeColorPopoverForElement(elements.colorPopover);
}

function renderGoalPanel(elements: EditorUiElements, viewModel: EditorUiViewModel): void {
  setValue(elements.goalTypeSelect, viewModel.goal.goalTypeValue);
  setDisabled(elements.goalTypeSelect, viewModel.goal.goalTypeDisabled);
  setHidden(elements.npcQuestTypeRow, viewModel.goal.npcQuestTypeHidden);
  setValue(elements.npcQuestTypeSelect, viewModel.goal.npcQuestTypeValue);
  setHidden(elements.goalContextNote, viewModel.goal.contextHidden);
  setText(elements.goalContextNote, viewModel.goal.contextText);
  setHidden(elements.timeLimitRow, viewModel.goal.timeLimitHidden);
  setDisabled(elements.timeLimitInput, viewModel.goal.timeLimitDisabled);
  setValue(elements.timeLimitInput, viewModel.goal.timeLimitValue);
  setHidden(elements.requiredCountRow, viewModel.goal.requiredCountHidden);
  setDisabled(elements.requiredCountInput, viewModel.goal.requiredCountDisabled);
  setValue(elements.requiredCountInput, viewModel.goal.requiredCountValue);
  setHidden(elements.survivalRow, viewModel.goal.survivalHidden);
  setDisabled(elements.survivalInput, viewModel.goal.survivalDisabled);
  setValue(elements.survivalInput, viewModel.goal.survivalValue);
  setHidden(elements.goalIntroRow, viewModel.goal.introTextHidden);
  setDisabled(elements.goalIntroInput, viewModel.goal.introTextDisabled);
  setValue(elements.goalIntroInput, viewModel.goal.introTextValue);
  setHidden(elements.markerControls, viewModel.goal.markerControlsHidden);
  setHidden(elements.placementHint, viewModel.goal.placementHintHidden);
  setText(elements.placementHint, viewModel.goal.placementHintText);
  setText(elements.summary, viewModel.goal.summaryText);
  setHidden(elements.placeStartBtn, viewModel.goal.placeStartHidden);
  setActive(elements.placeStartBtn, viewModel.goal.placeStartActive);
  setHidden(elements.placeExitBtn, viewModel.goal.placeExitHidden);
  setActive(elements.placeExitBtn, viewModel.goal.placeExitActive);
  elements.placeExitBtn?.classList.toggle('goal-marker-required', viewModel.goal.placeExitNeeded);
  setHidden(elements.addCheckpointBtn, viewModel.goal.addCheckpointHidden);
  setActive(elements.addCheckpointBtn, viewModel.goal.addCheckpointActive);
  setHidden(elements.placeFinishBtn, viewModel.goal.placeFinishHidden);
  setActive(elements.placeFinishBtn, viewModel.goal.placeFinishActive);
  elements.placeFinishBtn?.classList.toggle('goal-marker-required', viewModel.goal.placeFinishNeeded);
  setHidden(elements.linkNpcBtn, viewModel.goal.linkNpcHidden);
  setActive(elements.linkNpcBtn, viewModel.goal.linkNpcActive);
  setHidden(elements.placeNpcDestinationBtn, viewModel.goal.placeNpcDestinationHidden);
  setActive(elements.placeNpcDestinationBtn, viewModel.goal.placeNpcDestinationActive);
}

function renderCourseGoalPanel(elements: EditorUiElements, viewModel: EditorUiViewModel): void {
  setHidden(elements.courseRoot, !viewModel.course.visible);
  setHidden(elements.courseStatus, viewModel.course.statusHidden);
  setText(elements.courseStatus, viewModel.course.statusText);
  setHidden(elements.courseRoomStep, viewModel.course.roomStepText.length === 0);
  setText(elements.courseRoomStep, viewModel.course.roomStepText);
  setValue(elements.courseGoalTypeSelect, viewModel.course.goalTypeValue);
  setDisabled(elements.courseGoalTypeSelect, viewModel.course.goalTypeDisabled);
  setHidden(elements.courseTimeLimitRow, viewModel.course.timeLimitHidden);
  setDisabled(elements.courseTimeLimitInput, viewModel.course.timeLimitDisabled);
  setValue(elements.courseTimeLimitInput, viewModel.course.timeLimitValue);
  setHidden(elements.courseRequiredCountRow, viewModel.course.requiredCountHidden);
  setDisabled(elements.courseRequiredCountInput, viewModel.course.requiredCountDisabled);
  setValue(elements.courseRequiredCountInput, viewModel.course.requiredCountValue);
  setHidden(elements.courseSurvivalRow, viewModel.course.survivalHidden);
  setDisabled(elements.courseSurvivalInput, viewModel.course.survivalDisabled);
  setValue(elements.courseSurvivalInput, viewModel.course.survivalValue);
  setHidden(elements.courseMarkerControls, viewModel.course.markerControlsHidden);
  setHidden(elements.coursePlacementHint, viewModel.course.placementHintHidden);
  setText(elements.coursePlacementHint, viewModel.course.placementHintText);
  setText(elements.courseSummary, viewModel.course.summaryText);
  setHidden(elements.coursePlaceStartBtn, viewModel.course.placeStartHidden);
  setActive(elements.coursePlaceStartBtn, viewModel.course.placeStartActive);
  setHidden(elements.coursePlaceExitBtn, viewModel.course.placeExitHidden);
  setActive(elements.coursePlaceExitBtn, viewModel.course.placeExitActive);
  setHidden(elements.courseAddCheckpointBtn, viewModel.course.addCheckpointHidden);
  setActive(elements.courseAddCheckpointBtn, viewModel.course.addCheckpointActive);
  setHidden(elements.coursePlaceFinishBtn, viewModel.course.placeFinishHidden);
  setActive(elements.coursePlaceFinishBtn, viewModel.course.placeFinishActive);
}

export function setText(elements: HTMLElement | HTMLElement[] | null, text: string): void {
  const targets = Array.isArray(elements) ? elements : elements ? [elements] : [];
  for (const element of targets) {
    if (element.textContent !== text) {
      element.textContent = text;
    }
  }
}

export function renderRoomVideo(elements: EditorUiElements, viewModel: EditorUiViewModel): void {
  const trustLocked = viewModel.roomVideoLocked === true;
  const locked = viewModel.saveDisabled || viewModel.roomVideoHasVideo !== true || trustLocked;
  setValue(elements.roomVideoUrlInput, viewModel.roomVideoUrl ?? '');
  if (elements.roomVideoUrlInput) elements.roomVideoUrlInput.disabled = viewModel.saveDisabled || trustLocked;
  setText(elements.roomVideoStatus, viewModel.roomVideoStatus ?? '');
  elements.roomVideoOptions?.classList.toggle('hidden', viewModel.roomVideoHasVideo !== true);
  if (elements.roomVideoLoopInput) {
    elements.roomVideoLoopInput.checked = viewModel.roomVideoLoop === true;
    elements.roomVideoLoopInput.disabled = locked;
  }
  if (elements.roomVideoAutoplayInput) {
    elements.roomVideoAutoplayInput.checked = viewModel.roomVideoAutoplay === true;
    elements.roomVideoAutoplayInput.disabled = locked;
  }
  if (elements.roomVideoTriggerInput) {
    elements.roomVideoTriggerInput.checked = viewModel.roomVideoTrigger === true;
    elements.roomVideoTriggerInput.disabled = locked;
  }
  setValue(elements.roomVideoVolumeInput, String(viewModel.roomVideoVolume ?? 80));
  if (elements.roomVideoVolumeInput) elements.roomVideoVolumeInput.disabled = locked;
  setText(elements.roomVideoVolumeReadout, `${viewModel.roomVideoVolume ?? 80}%`);
  if (elements.roomVideoMuteMusicInput) {
    elements.roomVideoMuteMusicInput.checked = viewModel.roomVideoMuteMusic === true;
    elements.roomVideoMuteMusicInput.disabled = locked;
  }
  if (elements.roomVideoSnapInput) {
    elements.roomVideoSnapInput.checked = viewModel.roomVideoSnap === true;
    elements.roomVideoSnapInput.disabled = locked;
  }
  if (elements.roomVideoClearButton) {
    elements.roomVideoClearButton.disabled = viewModel.saveDisabled || viewModel.roomVideoHasVideo !== true;
  }
}

export function setValue(
  element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null,
  value: string,
): void {
  if (!element) {
    return;
  }

  if (element.ownerDocument.activeElement === element && element.value !== value) {
    return;
  }

  if (element.value !== value) {
    element.value = value;
  }
}

export function setDisabled(
  element: HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null,
  disabled: boolean,
): void {
  if (element && element.disabled !== disabled) {
    element.disabled = disabled;
  }
}

export function setAriaDisabled(element: HTMLElement | null, disabled: boolean): void {
  if (!element) {
    return;
  }

  if (disabled) {
    element.setAttribute('aria-disabled', 'true');
    return;
  }

  element.removeAttribute('aria-disabled');
}

export function setHidden(element: HTMLElement | HTMLElement[] | null, hidden: boolean): void {
  const targets = Array.isArray(element) ? element : element ? [element] : [];
  for (const target of targets) {
    target.classList.toggle('hidden', hidden);
  }
}

export function setActive(element: HTMLElement | null, active: boolean): void {
  if (element) {
    element.classList.toggle('active', active);
  }
}

export function setButtonText(element: HTMLButtonElement | null, text: string): void {
  if (!element) {
    return;
  }

  const labelTarget = element.querySelector<HTMLElement>('[data-button-label]');
  if (labelTarget) {
    if (labelTarget.textContent !== text) {
      labelTarget.textContent = text;
    }
    return;
  }

  if (element.textContent !== text) {
    element.textContent = text;
  }
}

export function setButtonTitle(element: HTMLButtonElement | null, title: string): void {
  if (!element) {
    return;
  }
  if (element.title !== title) {
    element.title = title;
  }
}

export function resetSaveStatusTone(elements: HTMLElement[]): void {
  for (const element of elements) {
    element.removeAttribute('data-overworld-tone');
  }
}

export function applyTilesetTheme(doc: Document, selectedTilesetKey: string): void {
  const root = doc.documentElement;
  const theme = getTilesetUiTheme(selectedTilesetKey);
  root.style.setProperty('--accent-cool', colorNumberToCssHex(theme.accentCool));
  root.style.setProperty('--accent-cool-rgb', colorNumberToCssRgb(theme.accentCool));
  root.style.setProperty('--accent-cool-soft', colorNumberToCssRgba(theme.accentCool, 0.18));
  root.style.setProperty('--accent-warm', colorNumberToCssHex(theme.accentWarm));
  root.style.setProperty('--accent-warm-rgb', colorNumberToCssRgb(theme.accentWarm));
  root.style.setProperty('--accent-warm-soft', colorNumberToCssRgba(theme.accentWarm, 0.18));
  root.style.setProperty('--accent-hot', colorNumberToCssHex(theme.accentHot));
  root.style.setProperty('--accent-hot-rgb', colorNumberToCssRgb(theme.accentHot));
  root.style.setProperty('--accent-hot-soft', colorNumberToCssRgba(theme.accentHot, 0.18));
  root.style.setProperty('--accent-alt', colorNumberToCssHex(theme.accentAlt));
  root.style.setProperty('--accent-alt-rgb', colorNumberToCssRgb(theme.accentAlt));
  root.style.setProperty('--accent-alt-soft', colorNumberToCssRgba(theme.accentAlt, 0.18));
  root.style.setProperty('--accent-soft', colorNumberToCssHex(theme.accentAlt));
}

function renderSaveStatus(
  doc: Document,
  elements: HTMLElement[],
  viewModel: EditorUiViewModel,
): void {
  for (const element of elements) {
    element.replaceChildren();

    const hasRichStatus =
      viewModel.saveStatusAccentText.length > 0 || viewModel.saveStatusLinkText.length > 0;
    element.classList.toggle('editor-save-status-rich', hasRichStatus);

    if (viewModel.saveStatusAccentText) {
      const accent = doc.createElement('span');
      accent.className = 'editor-save-status-accent';
      accent.textContent = viewModel.saveStatusAccentText;
      element.append(accent);
    }

    if (viewModel.saveStatusText) {
      if (element.childNodes.length > 0) {
        element.append(doc.createTextNode(' '));
      }
      element.append(doc.createTextNode(viewModel.saveStatusText));
    }

    if (viewModel.saveStatusLinkText && viewModel.saveStatusLinkHref) {
      if (element.childNodes.length > 0) {
        element.append(doc.createTextNode(' '));
      }
      const link = doc.createElement('a');
      link.className = 'editor-save-status-link';
      link.href = viewModel.saveStatusLinkHref;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = viewModel.saveStatusLinkText;
      element.append(link);
    }
  }
}
