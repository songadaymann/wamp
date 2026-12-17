import { assetUrl } from '../../assets/assetUrl';
import { EditorPhoneDock } from './editorPhoneDock';
import {
  editorState, updateEditorState,
  TILE_SIZE,
  type PaletteMode,
  type ToolName,
} from '../../config';
import {
  getSmartBrushDefinition,
  getSmartBrushesForTheme,
  listSmartThemeDefinitions,
  type SmartBrushDefinition,
  type SmartThemeId,
} from '../../autotiling/registry';
import type { SmartStyleId } from '../../autotiling/model';
import {
  EDITOR_SHELL_ESCAPE_REQUESTED_EVENT,
  EDITOR_SPAWN_PLACED_EVENT,
  EDITOR_TOOL_CHOSEN_EVENT,
  refreshEditorUi, subscribeEditorUi, EDITOR_CONTROL_STATE_KEYS,
  type EditorToolChosenDetail,
} from '../../scenes/editor/uiEvents';
import { applyEditorToolSelection } from '../../scenes/editor/editorToolSelection';
import { requestTriangleDeselect } from '../../scenes/editor/triangleSelectionRelease';
import { resumeTriangleTileSession } from '../../scenes/editor/triangleTileEditor';
import { EDITOR_SIDEBAR_RESIZED_EVENT } from './sidebarSections';
import { type EditorObjectScope, PaletteController } from './paletteController';
import {
  buildSmartPreviewTiles,
  getSmartPreviewSize,
} from './editorSmartPreview';

export const EDITOR_DOCK_PANEL_IDS = [
  'terrain',
  'stuff',
  'characters',
  'hazards',
  'deco',
  'goal',
  'room',
] as const;

export type EditorDockPanelId = (typeof EDITOR_DOCK_PANEL_IDS)[number];
export type EditorDockId = Exclude<EditorDockPanelId, 'goal' | 'room'> | 'markers';
export type EditorRoomSection = 'background' | 'video' | 'camera' | 'environment' | 'music' | 'sprite';
type EditorObjectPanelScope = Exclude<EditorObjectScope, 'all'>;

export interface EditorDockShellState {
  openPanel: EditorDockPanelId;
  activeDock: EditorDockId | null;
  roomSection: EditorRoomSection;
  markersOpen: boolean;
  shareOpen: boolean;
  spawnPlacementActive: boolean;
  triangleSidebar: boolean;
}

export type EditorDockShellAction =
  | { type: 'toggle-dock'; dock: EditorDockId }
  | { type: 'toggle-room' }
  | { type: 'open-goal' }
  | { type: 'toggle-share' }
  | { type: 'close-popovers' }
  | { type: 'set-room-section'; section: EditorRoomSection }
  | { type: 'start-spawn' }
  | { type: 'finish-spawn' }
  | { type: 'follow-tool'; tool: ToolName }
  | { type: 'deactivate' };

export const INITIAL_EDITOR_DOCK_SHELL_STATE: EditorDockShellState = {
  openPanel: 'terrain',
  activeDock: 'terrain',
  roomSection: 'background',
  markersOpen: false,
  shareOpen: false,
  spawnPlacementActive: false,
  triangleSidebar: false,
};

export function reduceEditorDockShellState(
  state: EditorDockShellState,
  action: EditorDockShellAction,
): EditorDockShellState {
  switch (action.type) {
    case 'toggle-dock': {
      if (action.dock === 'markers') {
        return {
          ...state,
          markersOpen: !state.markersOpen,
          shareOpen: false,
        };
      }
      return {
        ...state,
        openPanel: action.dock,
        activeDock: action.dock,
        triangleSidebar: false,
        markersOpen: false,
        shareOpen: false,
      };
    }
    case 'toggle-room':
      return {
        ...state,
        openPanel: 'room',
        activeDock: null,
        triangleSidebar: false,
        markersOpen: false,
        shareOpen: false,
      };
    case 'open-goal':
      return {
        ...state,
        openPanel: 'goal',
        activeDock: 'markers',
        triangleSidebar: false,
        markersOpen: false,
        shareOpen: false,
      };
    case 'follow-tool':
      return followToolDockState(state, action.tool);
    case 'toggle-share':
      return { ...state, shareOpen: !state.shareOpen, markersOpen: false };
    case 'close-popovers':
      return { ...state, markersOpen: false, shareOpen: false };
    case 'set-room-section':
      return { ...state, roomSection: action.section };
    case 'start-spawn':
      return {
        ...state,
        markersOpen: false,
        shareOpen: false,
        spawnPlacementActive: true,
      };
    case 'finish-spawn':
      return { ...state, spawnPlacementActive: false };
    case 'deactivate':
      return {
        ...INITIAL_EDITOR_DOCK_SHELL_STATE,
      };
  }
}

export function shouldSuppressEditorShellStatus(text: string): boolean {
  const normalized = text.trim().replace(/\s+/g, ' ');
  return /^Claimed by .+\.$/i.test(normalized)
    || /^(?:Recovered local(?: guest)? draft\. )?Draft only\. Not visible in the world until published\.$/i.test(normalized);
}

interface ObjectPanelMemory {
  category: string;
  search: string;
  scrollTop: number;
}

interface SpawnPlacementRestoreState {
  paletteMode: PaletteMode;
  selectedObjectId: string | null;
  activeTool: ToolName;
}

const OBJECT_PANEL_DEFAULTS: Readonly<Record<EditorObjectScope, ObjectPanelMemory>> = {
  all: { category: 'all', search: '', scrollTop: 0 },
  stuff: { category: 'interactive', search: '', scrollTop: 0 },
  characters: { category: 'enemy', search: '', scrollTop: 0 },
  hazards: { category: 'hazard', search: '', scrollTop: 0 },
  deco: { category: 'decoration', search: '', scrollTop: 0 },
};

const PANEL_TITLES: Readonly<Record<EditorDockPanelId, string>> = {
  terrain: 'Terrain',
  stuff: 'Stuff',
  characters: 'Characters',
  hazards: 'Hazards',
  deco: 'Deco',
  goal: 'Goal',
  room: 'Room Setup',
};

export function editorDockDrawerTitle(state: EditorDockShellState): string {
  return state.triangleSidebar ? 'Triangle' : PANEL_TITLES[state.openPanel];
}

/** Dock changes that leave triangle editing, including Terrain and the object docks. */
export function editorShellReleasesTriangleSelection(
  previous: EditorDockShellState,
  next: EditorDockShellState,
): boolean {
  if (next.triangleSidebar) return false;
  if (previous.triangleSidebar && !next.triangleSidebar) return true;
  return previous.openPanel !== next.openPanel;
}

function followToolDockState(state: EditorDockShellState, tool: ToolName): EditorDockShellState {
  if (tool === 'triangle') {
    if (state.triangleSidebar && state.openPanel === 'terrain') return state;
    return {
      ...state,
      openPanel: 'terrain',
      activeDock: 'terrain',
      triangleSidebar: true,
      markersOpen: false,
      shareOpen: false,
    };
  }
  const leaveForTerrain = state.triangleSidebar
    || state.openPanel === 'room'
    || state.openPanel === 'goal';
  if (!leaveForTerrain) return state;
  if (!state.triangleSidebar && state.openPanel === 'terrain') return state;
  return {
    ...state,
    openPanel: 'terrain',
    activeDock: 'terrain',
    triangleSidebar: false,
    markersOpen: false,
    shareOpen: false,
  };
}

const GOAL_INSTRUCTIONS: Readonly<Record<string, string>> = {
  '': 'Remove the current goal. Players can still explore the room freely.',
  reach_exit: 'Place an exit and challenge players to reach it.',
  collect_target: 'Choose how many collectibles a player must gather before the goal completes.',
  collect_race: 'Set a collectible target and optional time limit for a fastest-time challenge.',
  defeat_all: 'The room completes after every goal-counting enemy is defeated.',
  checkpoint_sprint: 'Place a start, ordered checkpoints, and a finish for a timed route.',
  survival: 'Choose how long the player must survive.',
  npc_quest: 'Choose Protect, Escort, or Give, then link the NPC and any required destination.',
};

function cloneObjectMemory(memory: ObjectPanelMemory): ObjectPanelMemory {
  return { ...memory };
}

function isObjectPanel(panel: EditorDockPanelId): panel is EditorObjectPanelScope {
  return panel === 'stuff' || panel === 'characters' || panel === 'hazards' || panel === 'deco';
}

export function isEditorDockShellActive(doc: Document): boolean {
  return doc.body.dataset.appMode === 'editor';
}

function dispatchSelectChange(select: HTMLSelectElement, value: string): void {
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

export class EditorDockShellController {
  private state: EditorDockShellState = { ...INITIAL_EDITOR_DOCK_SHELL_STATE };
  private active = false;
  private stopStateUpdates: (() => void) | null = null;
  private readonly phoneDock: EditorPhoneDock;
  private lastDrawerTrigger: HTMLElement | null = null;
  private lastPopoverTrigger: HTMLElement | null = null;
  private lastStandardTheme: Exclude<SmartThemeId, 'water'> = 'forest';
  private terrainPaletteMode: Exclude<PaletteMode, 'objects'> = 'smart';
  private spawnRestoreState: SpawnPlacementRestoreState | null = null;
  private readonly objectPanelMemory = new Map<EditorObjectPanelScope, ObjectPanelMemory>(
    (['stuff', 'characters', 'hazards', 'deco'] as const).map((scope) => [
      scope,
      cloneObjectMemory(OBJECT_PANEL_DEFAULTS[scope]),
    ]),
  );
  private readonly previewImages = new Map<string, Promise<HTMLImageElement>>();

  constructor(
    private readonly paletteController: PaletteController,
    private readonly doc: Document = document,
  ) {
    this.phoneDock = new EditorPhoneDock(doc, () => this.finishSpawnPlacement(true),
      () => this.dispatch({ type: 'close-popovers' }));
  }

  init(): void {
    this.bindDockButtons();
    this.bindTopActions();
    this.bindDrawerControls();
    this.bindChoiceButtons();
    this.bindObjectMemory();
    this.bindGlobalEvents();
    this.syncActivation();
    this.renderSmartPicker();
    this.syncChoiceButtons();
    this.syncProxyActions();
  }

  destroy(): void {
    this.stopStateUpdates?.();
    this.stopStateUpdates = null;
  }

  private dispatch(action: EditorDockShellAction, trigger?: HTMLElement | null): void {
    const previous = this.state;
    if (isObjectPanel(previous.openPanel)) {
      this.rememberObjectPanel(previous.openPanel);
    }
    if (previous.openPanel === 'terrain' && !previous.triangleSidebar && editorState.paletteMode !== 'objects') {
      this.terrainPaletteMode = editorState.paletteMode;
    }

    this.state = reduceEditorDockShellState(previous, action);
    const drawerChanged = previous.openPanel !== this.state.openPanel
      || previous.triangleSidebar !== this.state.triangleSidebar;
    const popoverChanged = previous.markersOpen !== this.state.markersOpen
      || previous.shareOpen !== this.state.shareOpen;
    const leaveTriangleTool = previous.triangleSidebar
      && !this.state.triangleSidebar
      && editorState.activeTool === 'triangle';

    if (drawerChanged && this.state.openPanel) {
      this.lastDrawerTrigger = trigger ?? this.lastDrawerTrigger;
      this.preparePanel(this.state.openPanel);
    }
    if (this.state.triangleSidebar) this.ensurePaletteMode('tiles');
    if (!previous.triangleSidebar && this.state.triangleSidebar) resumeTriangleTileSession();
    if (popoverChanged && (this.state.markersOpen || this.state.shareOpen)) {
      this.lastPopoverTrigger = trigger ?? this.lastPopoverTrigger;
    }

    const explicitPanelSwitch = (action.type === 'toggle-dock' && action.dock !== 'markers')
      || action.type === 'toggle-room'
      || action.type === 'open-goal';
    const releasePinnedTriangle = explicitPanelSwitch
      && this.doc.body.dataset.editorTrianglePinned === 'true';
    if (releasePinnedTriangle) {
      delete this.doc.body.dataset.editorTrianglePinned;
    }

    if (explicitPanelSwitch || action.type === 'follow-tool') this.phoneDock.expand();
    this.syncDom();
    if (leaveTriangleTool) {
      applyEditorToolSelection('pencil');
      refreshEditorUi(this.doc.defaultView);
    }
    if (releasePinnedTriangle || editorShellReleasesTriangleSelection(previous, this.state)) {
      requestTriangleDeselect();
    }
    if (drawerChanged) {
      this.queueLayoutResize();
      if (this.state.openPanel) {
        this.focusDrawer();
      } else {
        this.lastDrawerTrigger?.focus({ preventScroll: true });
      }
    }
    if (popoverChanged && (this.state.markersOpen || this.state.shareOpen)) {
      this.focusOpenPopover();
    }
  }

  private bindDockButtons(): void {
    for (const button of this.doc.querySelectorAll<HTMLButtonElement>('[data-editor-dock]')) {
      button.addEventListener('click', () => {
        const dock = button.dataset.editorDock as EditorDockId | undefined;
        if (!dock || !this.active) return;
        this.dispatch({ type: 'toggle-dock', dock }, button);
      });
    }
  }

  private bindTopActions(): void {
    for (const button of this.doc.querySelectorAll<HTMLButtonElement>('[data-editor-shell-action]')) {
      button.addEventListener('click', () => {
        if (!this.active) return;
        switch (button.dataset.editorShellAction) {
          case 'back':
            this.clickExistingButton('btn-editor-back');
            break;
          case 'room':
            this.dispatch({ type: 'toggle-room' }, button);
            break;
          case 'share':
            this.dispatch({ type: 'toggle-share' }, button);
            break;
          case 'save':
            this.clickExistingButton('btn-save-draft');
            break;
          case 'test':
            this.clickExistingButton('btn-test-play');
            break;
          case 'publish':
            this.clickExistingButton('btn-publish-room');
            break;
          case 'fit':
            // More shares the live Fit control used by both editors.
            this.clickExistingButton('btn-fit-screen');
            break;
          default:
            break;
        }
      });
    }

    for (const button of this.doc.querySelectorAll<HTMLButtonElement>('[data-editor-share-action]')) {
      button.addEventListener('click', () => {
        if (!this.active) return;
        switch (button.dataset.editorShareAction) {
          case 'wampogram':
            this.clickExistingButton('btn-wamp-o-gram');
            this.dispatch({ type: 'close-popovers' });
            break;
          case 'copy':
            void this.copyRoomLink();
            break;
          case 'collect':
            this.getCollectActionTarget()?.click();
            this.dispatch({ type: 'close-popovers' });
            break;
          default:
            break;
        }
      });
    }
  }

  private bindDrawerControls(): void {
    this.doc.getElementById('btn-editor-markers-close')?.addEventListener('click', () => {
      this.dispatch({ type: 'close-popovers' });
      this.lastPopoverTrigger?.focus({ preventScroll: true });
    });

    this.doc.querySelector<HTMLButtonElement>('[data-editor-room-action="history"]')?.addEventListener('click', () => {
      if (!this.active) return;
      this.clickExistingButton('btn-room-history');
    });

    for (const button of this.doc.querySelectorAll<HTMLButtonElement>('[data-editor-room-section]')) {
      button.addEventListener('click', () => {
        const section = button.dataset.editorRoomSection as EditorRoomSection | undefined;
        if (!section || !this.active) return;
        if (section === 'music') {
          this.dispatch({ type: 'set-room-section', section });
          this.clickExistingButton('btn-editor-music-mode');
          return;
        }
        if (section === 'sprite') {
          this.dispatch({ type: 'set-room-section', section });
          this.clickExistingButton('btn-editor-sprite-mode');
          return;
        }
        this.dispatch({ type: 'set-room-section', section });
        this.prepareRoomSection(section);
        this.syncDom();
        this.queueLayoutResize();
      });
    }

    this.doc.getElementById('btn-editor-music-close')?.addEventListener('click', () => {
      if (!this.active) return;
      this.clickExistingButton('btn-editor-music-mode');
    });

    for (const button of this.doc.querySelectorAll<HTMLButtonElement>('[data-editor-marker-action]')) {
      button.addEventListener('click', () => {
        if (!this.active) return;
        if (button.dataset.editorMarkerAction === 'spawn') {
          this.beginSpawnPlacement();
          return;
        }
        this.dispatch({ type: 'open-goal' }, button);
      });
    }
  }

  private bindChoiceButtons(): void {
    const bindSelectButtons = (selector: string, selectId: string, dataKey: string) => {
      for (const button of this.doc.querySelectorAll<HTMLButtonElement>(selector)) {
        button.addEventListener('click', () => {
          const select = this.doc.getElementById(selectId) as HTMLSelectElement | null;
          const value = button.dataset[dataKey];
          if (!select || value === undefined) return;
          dispatchSelectChange(select, value);
          this.syncChoiceButtons();
        });
      }
    };

    bindSelectButtons('[data-goal-type-value]', 'goal-type-select', 'goalTypeValue');
    bindSelectButtons('[data-lighting-mode-value]', 'lighting-mode-select', 'lightingModeValue');
    bindSelectButtons('[data-weather-mode-value]', 'weather-mode-select', 'weatherModeValue');
  }

  private bindObjectMemory(): void {
    const search = this.doc.getElementById('object-search-input') as HTMLInputElement | null;
    search?.addEventListener('input', () => {
      if (!isObjectPanel(this.state.openPanel)) return;
      const memory = this.getObjectMemory(this.state.openPanel);
      memory.search = search.value;
    });
    this.doc.getElementById('object-grid')?.addEventListener('scroll', (event) => {
      if (!isObjectPanel(this.state.openPanel)) return;
      this.getObjectMemory(this.state.openPanel).scrollTop = (event.currentTarget as HTMLElement).scrollTop;
    });
    for (const button of this.doc.querySelectorAll<HTMLButtonElement>('.obj-cat-tab')) {
      button.addEventListener('click', () => {
        if (!isObjectPanel(this.state.openPanel)) return;
        this.getObjectMemory(this.state.openPanel).category = button.dataset.category ?? 'all';
      });
    }
  }

  private bindGlobalEvents(): void {
    const win = this.doc.defaultView;
    if (!win) return;

    const modeObserver = new win.MutationObserver(() => {
      this.syncActivation();
      this.syncProxyActions();
    });
    modeObserver.observe(this.doc.body, {
      attributes: true,
      attributeFilter: [
        'data-app-mode',
        'data-device-class',
        'data-editor-course-mode',
        'data-editor-draft-cleared',
        'data-editor-music-mode',
        'data-editor-music-ui-locked',
        'data-editor-sprite-mode',
        'data-editor-sprite-ui-locked',
        'data-editor-phone-inspector',
        'data-editor-phone-linking',
        'data-editor-triangle-pinned',
      ],
    });

    const saveStatus = this.doc.getElementById('editor-top-save-status');
    if (saveStatus) {
      new win.MutationObserver(() => this.syncRoutineStatusVisibility()).observe(saveStatus, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    }

    this.stopStateUpdates?.();
    this.stopStateUpdates = subscribeEditorUi(win, () => {
      if (editorState.smartTheme !== 'water') {
        this.lastStandardTheme = editorState.smartTheme;
      }
      this.renderSmartPicker();
      this.syncChoiceButtons();
      this.syncProxyActions();
    }, EDITOR_CONTROL_STATE_KEYS);
    win.addEventListener(EDITOR_TOOL_CHOSEN_EVENT, (event) => {
      if (!this.active) return;
      const tool = (event as CustomEvent<EditorToolChosenDetail>).detail?.tool ?? editorState.activeTool;
      this.dispatch({ type: 'follow-tool', tool: tool as ToolName });
    });
    win.addEventListener(EDITOR_SPAWN_PLACED_EVENT, () => {
      if (this.state.spawnPlacementActive) this.finishSpawnPlacement(false);
    });
    win.addEventListener(EDITOR_SHELL_ESCAPE_REQUESTED_EVENT, (event) => {
      const detail = event.detail;
      if (!this.active || detail.handled) return;
      if (this.state.spawnPlacementActive) {
        this.finishSpawnPlacement(true);
        detail.handled = true;
        return;
      }
      if (this.state.markersOpen || this.state.shareOpen) {
        this.dispatch({ type: 'close-popovers' });
        this.lastPopoverTrigger?.focus({ preventScroll: true });
        detail.handled = true;
        return;
      }
    });

    this.doc.addEventListener('pointerdown', (event) => {
      if (!this.active || (!this.state.markersOpen && !this.state.shareOpen)) return;
      const target = event.target as Node | null;
      const markers = this.doc.getElementById('editor-markers-popover');
      const share = this.doc.getElementById('editor-share-popover');
      const markersTrigger = this.doc.querySelector('[data-editor-dock="markers"]');
      const shareTrigger = this.doc.querySelector('[data-editor-shell-action="share"]');
      if (
        target
        && !markers?.contains(target)
        && !share?.contains(target)
        && !markersTrigger?.contains(target)
        && !shareTrigger?.contains(target)
      ) {
        this.dispatch({ type: 'close-popovers' });
      }
    });

    for (const targetId of [
      'btn-editor-back',
      'btn-test-play',
      'btn-save-draft',
      'btn-publish-room',
      'btn-mint-room',
      'btn-refresh-room-metadata',
    ]) {
      const target = this.doc.getElementById(targetId);
      if (target) {
        new win.MutationObserver(() => this.syncProxyActions()).observe(target, {
          attributes: true,
          attributeFilter: ['class', 'disabled', 'aria-disabled'],
        });
      }
    }
  }

  private syncActivation(): void {
    const shouldBeActive = isEditorDockShellActive(this.doc);
    if (shouldBeActive === this.active) {
      if (this.active) this.syncDom();
      return;
    }
    this.active = shouldBeActive;
    if (!this.active) this.phoneDock.sync();
    if (this.active) {
      this.doc.body.dataset.editorDockShell = 'true';
      this.moveEditorChromeIntoShell();
      this.preparePanel(this.state.openPanel);
      this.syncDom();
      this.queueLayoutResize();
      return;
    }

    if (this.state.spawnPlacementActive) this.finishSpawnPlacement(true);
    this.state = reduceEditorDockShellState(this.state, { type: 'deactivate' });
    this.paletteController.setObjectScope('all');
    this.restoreEditorChromeToGameContainer();
    delete this.doc.body.dataset.editorDockShell;
    delete this.doc.body.dataset.editorDrawerOpen;
    delete this.doc.body.dataset.editorShellPanel;
    delete this.doc.body.dataset.editorRoomSection;
    delete this.doc.body.dataset.editorSpawnPlacement;
    delete this.doc.body.dataset.editorTriangleOptions;
    delete this.doc.body.dataset.editorTrianglePinned;
    delete this.doc.body.dataset.editorTriangleTileFill;
    this.queueLayoutResize();
  }

  private moveEditorChromeIntoShell(): void {
    const title = this.doc.getElementById('room-title-section');
    const titleSlot = this.doc.getElementById('editor-shell-title-slot');
    const feedback = this.doc.getElementById('editor-room-feedback');
    const statusSlot = this.doc.getElementById('editor-shell-status-slot');
    if (title && titleSlot) titleSlot.append(title);
    if (feedback && statusSlot) statusSlot.append(feedback);
  }

  private restoreEditorChromeToGameContainer(): void {
    const gameContainer = this.doc.getElementById('game-container');
    const title = this.doc.getElementById('room-title-section');
    const feedback = this.doc.getElementById('editor-room-feedback');
    if (!gameContainer) return;
    if (feedback) gameContainer.prepend(feedback);
    if (title) gameContainer.prepend(title);
  }

  private syncDom(): void {
    if (!this.active) return;
    const courseMode = this.doc.body.dataset.editorCourseMode === 'true';
    const trianglePinned = this.doc.body.dataset.editorTrianglePinned === 'true';
    if (trianglePinned && (this.state.openPanel === 'room' || this.state.openPanel === 'goal')) {
      this.state = {
        ...this.state,
        openPanel: 'terrain',
        activeDock: 'terrain',
        markersOpen: false,
        shareOpen: false,
      };
    }
    this.doc.body.dataset.editorDrawerOpen = 'true';
    this.doc.body.dataset.editorShellPanel = this.state.openPanel;
    this.doc.body.dataset.editorRoomSection = this.state.roomSection;
    this.doc.body.dataset.editorSpawnPlacement = this.state.spawnPlacementActive ? 'true' : 'false';

    const sidebar = this.doc.getElementById('sidebar');
    sidebar?.setAttribute('aria-hidden', 'false');
    const drawerHeader = this.doc.getElementById('editor-drawer-header');
    drawerHeader?.setAttribute('aria-hidden', 'false');
    const drawerTitle = this.doc.getElementById('editor-drawer-title');
    if (drawerTitle) {
      drawerTitle.textContent = trianglePinned ? 'Triangle' : editorDockDrawerTitle(this.state);
    }
    if (this.state.triangleSidebar || trianglePinned) this.doc.body.dataset.editorTriangleOptions = 'true';
    else {
      // Inspector may keep triangle options open after an object-mode ramp pick.
      const trianglePanel = this.doc.getElementById('triangle-panel');
      const triangleOpen = Boolean(trianglePanel && !trianglePanel.classList.contains('hidden'));
      if (!triangleOpen) {
        delete this.doc.body.dataset.editorTriangleOptions;
        delete this.doc.body.dataset.editorTriangleTileFill;
      }
    }
    const back = this.doc.querySelector<HTMLButtonElement>('[data-editor-shell-action="back"]');
    const backLabel = back?.querySelector('span:last-child');
    if (backLabel) backLabel.textContent = courseMode ? 'Back to Setup' : 'Back to World';
    const publish = this.doc.querySelector<HTMLButtonElement>('[data-editor-shell-action="publish"]');
    const publishLabel = publish?.querySelector('span:last-child');
    if (publishLabel) publishLabel.textContent = courseMode ? 'Publish Cells' : this.doc.body.dataset.editorDraftCleared === 'true' ? 'Publish ✓' : 'Publish';

    for (const button of this.doc.querySelectorAll<HTMLButtonElement>('[data-editor-dock]')) {
      const dock = button.dataset.editorDock as EditorDockId;
      const selected = dock === 'markers'
        ? this.state.markersOpen || this.state.spawnPlacementActive || this.state.openPanel === 'goal'
        : this.state.activeDock === dock && !this.state.triangleSidebar;
      const expanded = dock === 'markers'
        ? this.state.markersOpen
        : this.state.openPanel === dock && !this.state.triangleSidebar;
      button.setAttribute('aria-pressed', selected ? 'true' : 'false');
      button.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    }

    const roomButton = this.doc.querySelector<HTMLButtonElement>('[data-editor-shell-action="room"]');
    roomButton?.setAttribute('aria-pressed', this.state.openPanel === 'room' ? 'true' : 'false');
    roomButton?.setAttribute('aria-expanded', this.state.openPanel === 'room' ? 'true' : 'false');
    const shareButton = this.doc.querySelector<HTMLButtonElement>('[data-editor-shell-action="share"]');
    shareButton?.setAttribute('aria-pressed', this.state.shareOpen ? 'true' : 'false');
    shareButton?.setAttribute('aria-expanded', this.state.shareOpen ? 'true' : 'false');

    this.syncPopover('editor-markers-popover', this.state.markersOpen);
    this.syncPopover('editor-share-popover', this.state.shareOpen);
    for (const button of this.doc.querySelectorAll<HTMLButtonElement>('[data-editor-room-section]')) {
      const active = button.dataset.editorRoomSection === this.state.roomSection;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    this.syncChoiceButtons();
    this.syncRoutineStatusVisibility();
    this.phoneDock.sync();
  }

  private syncRoutineStatusVisibility(): void {
    const status = this.doc.getElementById('editor-top-save-status');
    if (!status) return;
    status.classList.toggle(
      'editor-shell-status-suppressed',
      this.active && shouldSuppressEditorShellStatus(status.textContent ?? ''),
    );
  }

  private syncPopover(id: string, open: boolean): void {
    const popover = this.doc.getElementById(id);
    popover?.classList.toggle('hidden', !open);
    popover?.setAttribute('aria-hidden', open ? 'false' : 'true');
  }

  private preparePanel(panel: EditorDockPanelId): void {
    if (panel === 'terrain') {
      this.paletteController.setObjectScope('all');
      this.ensurePaletteMode(this.terrainPaletteMode);
      return;
    }
    if (isObjectPanel(panel)) {
      this.activateObjectPanel(panel);
      return;
    }
    this.paletteController.setObjectScope('all');
    if (panel === 'goal') {
      this.ensureFeaturePanel('goal');
      return;
    }
    this.prepareRoomSection(this.state.roomSection);
  }

  private prepareRoomSection(section: EditorRoomSection): void {
    if (section === 'environment') this.ensureFeaturePanel('lighting');
  }

  private ensureFeaturePanel(feature: 'goal' | 'lighting'): void {
    const button = this.doc.querySelector<HTMLButtonElement>(`[data-editor-feature="${feature}"]`);
    if (button?.getAttribute('aria-pressed') !== 'true') button?.click();
  }

  private ensurePaletteMode(mode: Exclude<PaletteMode, 'objects'> | 'objects'): void {
    if (editorState.paletteMode === mode) return;
    this.doc.querySelector<HTMLButtonElement>(`.palette-tab[data-mode="${mode}"]`)?.click();
  }

  private activateObjectPanel(panel: EditorObjectPanelScope): void {
    this.paletteController.setObjectScope(panel);
    this.ensurePaletteMode('objects');
    const memory = this.getObjectMemory(panel);
    const categoryButton = this.doc.querySelector<HTMLButtonElement>(`.obj-cat-tab[data-category="${memory.category}"]`);
    categoryButton?.click();
    const search = this.doc.getElementById('object-search-input') as HTMLInputElement | null;
    if (search && search.value !== memory.search) {
      search.value = memory.search;
      search.dispatchEvent(new Event('input', { bubbles: true }));
    }
    this.doc.defaultView?.requestAnimationFrame(() => {
      const grid = this.doc.getElementById('object-grid');
      if (grid) grid.scrollTop = memory.scrollTop;
    });
  }

  private rememberObjectPanel(panel: EditorObjectPanelScope): void {
    const memory = this.getObjectMemory(panel);
    const activeCategory = this.doc.querySelector<HTMLButtonElement>('.obj-cat-tab.active')?.dataset.category;
    if (activeCategory) memory.category = activeCategory;
    const search = this.doc.getElementById('object-search-input') as HTMLInputElement | null;
    if (search) memory.search = search.value;
    const grid = this.doc.getElementById('object-grid');
    if (grid) memory.scrollTop = grid.scrollTop;
  }

  private getObjectMemory(panel: EditorObjectPanelScope): ObjectPanelMemory {
    const existing = this.objectPanelMemory.get(panel);
    if (existing) return existing;
    const created = cloneObjectMemory(OBJECT_PANEL_DEFAULTS[panel]);
    this.objectPanelMemory.set(panel, created);
    return created;
  }

  private beginSpawnPlacement(): void {
    if (!this.spawnRestoreState) {
      this.spawnRestoreState = {
        paletteMode: editorState.paletteMode,
        selectedObjectId: editorState.selectedObjectId,
        activeTool: editorState.activeTool,
      };
    }
    this.state = reduceEditorDockShellState(this.state, { type: 'start-spawn' });
    this.phoneDock.collapse();
    updateEditorState({ paletteMode: 'objects' });
    updateEditorState({ selectedObjectId: 'spawn_point' });
    updateEditorState({ activeTool: 'pencil' });
    const instructions = this.doc.getElementById('editor-marker-instructions');
    if (instructions) instructions.textContent = 'Click the room to place the spawn point. Press Escape to cancel.';
    this.syncDom();
    refreshEditorUi(this.doc.defaultView);
    this.focusGameCanvas();
  }

  private finishSpawnPlacement(cancelled: boolean): void {
    const restore = this.spawnRestoreState;
    this.spawnRestoreState = null;
    if (restore) {
      updateEditorState({ paletteMode: restore.paletteMode });
      updateEditorState({ selectedObjectId: restore.selectedObjectId });
      updateEditorState({ activeTool: restore.activeTool });
    }
    this.state = reduceEditorDockShellState(this.state, { type: 'finish-spawn' });
    const instructions = this.doc.getElementById('editor-marker-instructions');
    if (instructions) {
      instructions.textContent = cancelled
        ? 'Spawn placement cancelled.'
        : 'Spawn placed. Your previous tool is active again.';
    }
    this.syncDom();
    refreshEditorUi(this.doc.defaultView);
  }

  private focusGameCanvas(): void {
    let best: HTMLCanvasElement | null = null;
    let area = 0;
    for (const canvas of this.doc.querySelectorAll<HTMLCanvasElement>('#game-container canvas')) {
      const nextArea = (canvas.clientWidth || canvas.width) * (canvas.clientHeight || canvas.height);
      if (nextArea > area) {
        best = canvas;
        area = nextArea;
      }
    }
    best?.focus({ preventScroll: true });
  }

  private focusDrawer(): void {
    this.doc.defaultView?.requestAnimationFrame(() => {
      const target = this.doc.body.dataset.editorPhoneDock === 'true'
        ? this.doc.querySelector<HTMLButtonElement>('[data-editor-dock][aria-pressed="true"]')
        : this.doc.getElementById('editor-drawer-header');
      target?.focus({ preventScroll: true });
    });
  }

  private focusOpenPopover(): void {
    this.doc.defaultView?.requestAnimationFrame(() => {
      const popover = this.state.markersOpen
        ? this.doc.getElementById('editor-markers-popover')
        : this.doc.getElementById('editor-share-popover');
      popover?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    });
  }

  private queueLayoutResize(): void {
    const win = this.doc.defaultView;
    if (!win) return;
    win.requestAnimationFrame(() => {
      win.dispatchEvent(new Event(EDITOR_SIDEBAR_RESIZED_EVENT));
      win.dispatchEvent(new Event('resize'));
    });
  }

  private clickExistingButton(id: string): void {
    const target = this.doc.getElementById(id) as HTMLButtonElement | null;
    if (!target || target.disabled) return;
    target.click();
  }

  private syncProxyActions(): void {
    const proxyTargets: ReadonlyArray<[string, string]> = [
      ['back', 'btn-editor-back'],
      ['test', 'btn-test-play'],
      ['save', 'btn-save-draft'],
      ['publish', 'btn-publish-room'],
      ['fit', 'btn-fit-screen'],
    ];
    for (const [action, targetId] of proxyTargets) {
      const proxy = this.doc.querySelector<HTMLButtonElement>(`[data-editor-shell-action="${action}"]`);
      const target = this.doc.getElementById(targetId) as HTMLButtonElement | null;
      if (proxy) proxy.disabled = !target || target.disabled;
    }
    const collect = this.doc.querySelector<HTMLButtonElement>('[data-editor-share-action="collect"]');
    const collectTarget = this.getCollectActionTarget();
    if (collect) {
      collect.disabled = !collectTarget || collectTarget.disabled;
      const label = collect.querySelector<HTMLElement>('[data-editor-share-label]');
      const labelText = collectTarget?.id === 'btn-refresh-room-metadata'
        ? 'Add/update artwork'
        : 'Collect & Lock';
      if (label) label.textContent = labelText;
      else collect.textContent = labelText;
    }
    this.phoneDock.sync();
  }

  private getCollectActionTarget(): HTMLButtonElement | null {
    const refresh = this.doc.getElementById('btn-refresh-room-metadata') as HTMLButtonElement | null;
    if (refresh && !refresh.classList.contains('hidden')) return refresh;
    const mint = this.doc.getElementById('btn-mint-room') as HTMLButtonElement | null;
    return mint && !mint.classList.contains('hidden') ? mint : null;
  }

  private async copyRoomLink(): Promise<void> {
    const status = this.doc.getElementById('editor-share-status');
    const href = this.doc.defaultView?.location.href ?? '';
    try {
      const clipboard = this.doc.defaultView?.navigator.clipboard;
      if (clipboard?.writeText) {
        await clipboard.writeText(href);
      } else {
        const input = this.doc.createElement('textarea');
        input.value = href;
        input.style.position = 'fixed';
        input.style.left = '-9999px';
        this.doc.body.append(input);
        input.select();
        this.doc.execCommand('copy');
        input.remove();
      }
      if (status) status.textContent = 'Room link copied.';
    } catch {
      if (status) status.textContent = 'Could not copy automatically. Use the address bar.';
    }
  }

  private syncChoiceButtons(): void {
    const sync = (selector: string, value: string, dataKey: string) => {
      for (const button of this.doc.querySelectorAll<HTMLButtonElement>(selector)) {
        const active = button.dataset[dataKey] === value;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
    };
    const goalSelect = this.doc.getElementById('goal-type-select') as HTMLSelectElement | null;
    const lightingSelect = this.doc.getElementById('lighting-mode-select') as HTMLSelectElement | null;
    const weatherSelect = this.doc.getElementById('weather-mode-select') as HTMLSelectElement | null;
    sync('[data-goal-type-value]', goalSelect?.value ?? '', 'goalTypeValue');
    sync('[data-lighting-mode-value]', lightingSelect?.value ?? 'off', 'lightingModeValue');
    sync('[data-weather-mode-value]', weatherSelect?.value ?? 'off', 'weatherModeValue');
    const instructions = this.doc.getElementById('goal-type-instructions');
    if (instructions) instructions.textContent = GOAL_INSTRUCTIONS[goalSelect?.value ?? ''] ?? GOAL_INSTRUCTIONS[''];
  }

  private renderSmartPicker(): void {
    const themeGrid = this.doc.getElementById('smart-theme-button-grid');
    const brushGrid = this.doc.getElementById('smart-brush-button-grid');
    if (!themeGrid || !brushGrid) return;

    const selectedTheme = editorState.smartTheme === 'water'
      ? this.lastStandardTheme
      : editorState.smartTheme;
    themeGrid.replaceChildren();
    for (const theme of listSmartThemeDefinitions().filter((candidate) => candidate.id !== 'water')) {
      const button = this.createSmartButton(theme.label, theme.defaultBrushId, theme.defaultStyleId);
      button.dataset.smartThemeId = theme.id;
      const active = theme.id === selectedTheme;
      button.classList.add('smart-theme-button');
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
      button.addEventListener('click', () => {
        const select = this.doc.getElementById('smart-theme-select') as HTMLSelectElement | null;
        if (select) {
          dispatchSelectChange(select, theme.id);
          this.renderSmartPicker();
        }
      });
      themeGrid.append(button);
    }

    const brushes = [
      ...getSmartBrushesForTheme(selectedTheme),
      getSmartBrushDefinition('water.tunnel'),
    ];
    brushGrid.replaceChildren();
    for (const brush of brushes) {
      const selectedStyle = brush.supportedStyleIds.includes(editorState.smartStyle)
        ? editorState.smartStyle
        : brush.supportedStyleIds[0];
      const label = brush.id === 'water.tunnel' ? 'Tunnel Backdrop' : brush.label;
      const button = this.createSmartButton(label, brush.id, selectedStyle);
      button.dataset.smartBrushId = brush.id;
      const active = brush.id === editorState.smartMaterial;
      button.classList.add('smart-brush-button');
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
      button.title = brush.description;
      button.addEventListener('click', () => {
        const select = this.doc.getElementById('smart-material-select') as HTMLSelectElement | null;
        if (select) {
          dispatchSelectChange(select, brush.id);
          this.renderSmartPicker();
        }
      });
      brushGrid.append(button);
    }
  }

  private createSmartButton(label: string, brushId: SmartBrushDefinition['id'], styleId: SmartStyleId): HTMLButtonElement {
    const button = this.doc.createElement('button');
    button.type = 'button';
    const canvas = this.doc.createElement('canvas');
    canvas.className = 'smart-preview-canvas';
    canvas.width = 160;
    canvas.height = 96;
    canvas.setAttribute('aria-hidden', 'true');
    const labelElement = this.doc.createElement('span');
    labelElement.textContent = label;
    button.append(canvas, labelElement);
    void this.drawSmartPreview(canvas, getSmartBrushDefinition(brushId), styleId);
    return button;
  }

  private async drawSmartPreview(
    canvas: HTMLCanvasElement,
    brush: SmartBrushDefinition,
    requestedStyleId: SmartStyleId,
  ): Promise<void> {
    const styleId = brush.supportedStyleIds.includes(requestedStyleId)
      ? requestedStyleId
      : brush.supportedStyleIds[0];
    const context = canvas.getContext('2d');
    if (!context) return;
    context.imageSmoothingEnabled = false;
    context.fillStyle = '#18161c';
    context.fillRect(0, 0, canvas.width, canvas.height);
    try {
      const size = getSmartPreviewSize(brush);
      const cellWidth = canvas.width / size.width;
      const cellHeight = canvas.height / size.height;
      for (const tile of buildSmartPreviewTiles(brush.id, styleId)) {
        const image = await this.loadPreviewImage(tile.path);
        if (!canvas.isConnected) return;
        context.save();
        context.translate(
          tile.x * cellWidth + (tile.flipX ? cellWidth : 0),
          tile.y * cellHeight + (tile.flipY ? cellHeight : 0),
        );
        context.scale(tile.flipX ? -1 : 1, tile.flipY ? -1 : 1);
        context.drawImage(
          image,
          tile.sourceX,
          tile.sourceY,
          TILE_SIZE,
          TILE_SIZE,
          0,
          0,
          cellWidth,
          cellHeight,
        );
        context.restore();
      }
    } catch {
      context.fillStyle = '#79ccde';
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
  }

  private loadPreviewImage(path: string): Promise<HTMLImageElement> {
    const existing = this.previewImages.get(path);
    if (existing) return existing;
    const created = new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(`Could not load ${path}`));
      image.src = assetUrl(path);
    });
    this.previewImages.set(path, created);
    return created;
  }
}

export function setupEditorDockShell(
  paletteController: PaletteController,
  doc: Document = document,
): EditorDockShellController {
  const controller = new EditorDockShellController(paletteController, doc);
  controller.init();
  return controller;
}
