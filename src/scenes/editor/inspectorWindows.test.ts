import { describe, expect, it } from 'vitest';
import { inspectorWindowLabel, type InspectorWindowSource } from './inspectorWindows';

const closed: InspectorWindowSource = {
  visible: false,
  ballVisible: false,
  rhythmVisible: false,
  noteVisible: false,
  triangleVisible: false,
  npcVisible: false,
  swordsmanVisible: false,
  policeVisible: false,
  containerVisible: false,
  pressureVisible: false,
  bossVisible: false,
};

describe('inspector option windows', () => {
  it('names the open object and stays closed when nothing is selected', () => {
    expect(inspectorWindowLabel(closed)).toBeNull();
    expect(inspectorWindowLabel({ ...closed, visible: true, ballVisible: true })).toEqual({
      kind: 'ball',
      title: 'Ball options',
    });
    expect(inspectorWindowLabel({ ...closed, visible: true, rhythmVisible: true })).toEqual({
      kind: 'rhythm',
      title: 'Rhythm options',
    });
    expect(inspectorWindowLabel({ ...closed, visible: true, noteVisible: true })).toEqual({
      kind: 'note',
      title: 'Note options',
    });
    expect(inspectorWindowLabel({
      ...closed,
      visible: true,
      npcVisible: true,
      bossVisible: true,
    })).toEqual({ kind: 'npc', title: 'NPC options' });
    expect(inspectorWindowLabel({ ...closed, visible: true, pressureVisible: true })).toEqual({
      kind: 'pressure',
      title: 'Plate options',
    });
    expect(inspectorWindowLabel({
      ...closed,
      visible: true,
      pressureVisible: true,
      pressureTitle: 'Portal options',
    })).toEqual({ kind: 'pressure', title: 'Portal options' });
  });
});
