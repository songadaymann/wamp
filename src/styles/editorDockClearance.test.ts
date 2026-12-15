import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import postcss, { type Rule } from 'postcss';
import { describe, expect, it } from 'vitest';

const stylesRoot = fileURLToPath(new URL('./sections/', import.meta.url));

function parseRules(relativePath: string): Rule[] {
  const rules: Rule[] = [];
  postcss.parse(readFileSync(`${stylesRoot}${relativePath}`, 'utf8'), { from: relativePath })
    .walkRules(rule => { rules.push(rule); });
  return rules;
}

function declarations(rule: Rule): Record<string, string> {
  return Object.fromEntries(
    rule.nodes.flatMap(node => (node.type === 'decl' ? [[node.prop, node.value]] : [])),
  );
}

function firstPx(value: string | undefined): number {
  const match = value?.match(/(\d+(?:\.\d+)?)px/);
  return match ? Number(match[1]) : 0;
}

describe('desktop editor Publish clearance from fixed bell and menu', () => {
  it('reserves enough right gutter on the wide single-row editor top bar for #btn-activity-open and #menu-toggle', () => {
    const baseRules = parseRules('base.css');
    const activityRules = parseRules('modals/activity.css');
    const dockRules = parseRules('editor/dock-shell.css');

    const authPanel = baseRules.find(r => r.selectors.includes('#auth-panel') && declarations(r).right)!;
    const authTopline = baseRules.find(r => r.selectors.includes('.auth-panel-topline') && declarations(r).gap)!;
    const menuToggle = baseRules.find(r => r.selectors.includes('#menu-toggle') && declarations(r).width)!;
    const activityBell = activityRules.find(r => r.selectors.includes('.activity-bell') && declarations(r).width)!;

    const fixedRightBandPx =
      firstPx(declarations(authPanel).right) +
      firstPx(declarations(menuToggle).width) +
      firstPx(declarations(authTopline).gap) +
      firstPx(declarations(activityBell).width);

    const wideTopBar = dockRules.find(
      r => r.selectors.includes("body[data-editor-dock-shell='true'] .editor-shell-top")
        && r.parent?.type === 'atrule'
        && r.parent.name === 'layer',
    )!;
    const padding = declarations(wideTopBar).padding;
    // padding: top right bottom left -> extract the right track (second token / calc(...) value)
    const rightMatch = padding?.match(/^10px\s+(.+?)\s+10px\s+16px$/);
    const wideRightGutterPx = firstPx(rightMatch?.[1]);

    expect(fixedRightBandPx).toBeGreaterThanOrEqual(104);
    expect(wideRightGutterPx).toBeGreaterThanOrEqual(fixedRightBandPx + 8);
  });
});
