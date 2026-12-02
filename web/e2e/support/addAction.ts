import { expect, type Locator } from '@playwright/test';
import type { EimirIconName } from '../../src/components/EimirIcon';

export async function expectFloatingAddAction(action: Locator, dock: Locator) {
  await expect(action).toBeVisible();
  await expect(action).toHaveCSS('position', 'fixed');
  await expect(action).toHaveCSS('inline-size', '60px');
  await expect(action).toHaveCSS('block-size', '60px');
  await expect(action).toHaveCSS('border-radius', '16px');
  await expect(action.locator('.add-action-label')).toBeHidden();
  const plus = action.locator('.eimir-icon-hinzufuegen');
  await expect(plus).toBeVisible();
  await expect(plus).toHaveCSS('inline-size', '32px');
  await expect(plus).toHaveCSS('block-size', '32px');
  const [button, navigation] = await Promise.all([
    action.boundingBox(),
    dock.boundingBox(),
  ]);
  if (!button || !navigation)
    throw new Error('The add action and bottom navigation must be visible.');
  expect(button.width).toBeGreaterThanOrEqual(60);
  expect(button.height).toBe(button.width);
  expect(navigation.y - (button.y + button.height)).toBeGreaterThanOrEqual(8);
  expect(button.x + button.width).toBeLessThan(navigation.x + navigation.width);
  await expect(dock.locator('[data-floating-create]')).toHaveCount(0);
}

/** Overview creation stays at the trailing edge and wraps without overlapping its title. */
export async function expectOverviewActionPlacement(
  action: Locator,
  sameRow = false,
) {
  // Expanded web: the page's create action sits in the top bar instead.
  const inTopBar = await action.evaluate((element) =>
    Boolean(element.closest('.product-topbar')),
  );
  if (inTopBar) return;
  const geometry = await action.evaluate((element) => {
    const header = element.closest('.content-overview-heading');
    const title = header?.querySelector('h1');
    if (!header || !title)
      throw new Error('The action must belong to its overview heading.');
    return {
      header: header.getBoundingClientRect().toJSON(),
      title: title.getBoundingClientRect().toJSON(),
      action: element.getBoundingClientRect().toJSON(),
    };
  });
  expect(geometry.action.right).toBeCloseTo(geometry.header.right, 0);
  expect(geometry.action.left).toBeGreaterThanOrEqual(geometry.header.left);
  if (
    geometry.action.top < geometry.title.bottom &&
    geometry.title.top < geometry.action.bottom
  ) {
    expect(geometry.action.left).toBeGreaterThanOrEqual(geometry.title.right);
  } else {
    expect(sameRow).toBe(false);
    expect(geometry.action.top).toBeGreaterThanOrEqual(geometry.title.bottom);
  }
}

/** The approved composer tools replace Add pills while keeping visible labels and targets. */
export async function expectLabeledComposerTool(
  action: Locator,
  iconName: EimirIconName,
) {
  await expect(action).toBeVisible();
  await expect(action).toHaveAttribute('type', 'button');
  const label = action.locator('span').last();
  await expect(label).toBeVisible();
  await expect(action).toHaveAccessibleName(await label.innerText());
  const box = await action.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(48);
  expect(box?.height).toBeGreaterThanOrEqual(48);
  await expect(action.locator(`.eimir-icon-${iconName}`)).toBeVisible();
  await expect(action.locator(`.eimir-icon-${iconName}`)).toHaveAttribute(
    'aria-hidden',
    'true',
  );
}

/** Rendered geometry catches local surface overrides that component tests miss. */
export async function expectLabeledAddAction(
  action: Locator,
  iconName: EimirIconName = 'hinzufuegen',
) {
  await expect(action).toBeVisible();
  const appearance = await action.evaluate((element) => {
    const style = getComputedStyle(element);
    const bounds = element.getBoundingClientRect();
    // The design's action colour, resolved as the browser does (a production
    // build may shorten hex values).
    const probe = document.createElement('span');
    probe.style.backgroundColor = style
      .getPropertyValue('--color-action-primary')
      .trim();
    element.append(probe);
    const expected = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return {
      width: bounds.width,
      height: bounds.height,
      radius: Number.parseFloat(style.borderTopLeftRadius),
      background: style.backgroundColor,
      expected,
      label: element.getAttribute('aria-label'),
      title: element.getAttribute('title'),
      text: element.querySelector<HTMLElement>('.add-action-label')?.innerText,
      iconSize: getComputedStyle(
        element.querySelector('.button-icon') as Element,
      ).inlineSize,
      expectedIconSize: style.getPropertyValue('--add-action-icon').trim(),
    };
  });
  expect(appearance.width).toBeGreaterThanOrEqual(48);
  expect(appearance.height).toBeGreaterThanOrEqual(48);
  expect(appearance.width).toBeGreaterThan(appearance.height);
  expect(appearance.radius).toBeGreaterThanOrEqual(appearance.height / 2);
  expect(appearance.background).toBe(appearance.expected);
  expect(appearance.label).toBeTruthy();
  expect(appearance.title).toBe(appearance.label);
  expect(appearance.text).toBe(appearance.label);
  expect(appearance.iconSize).toBe(appearance.expectedIconSize);
  await expect(action.locator('.add-action-label')).toBeVisible();
  const icon = action.locator(`.button-icon.eimir-icon-${iconName}`);
  await expect(icon).toBeVisible();
  await expect(icon).toHaveAttribute('aria-hidden', 'true');
  await expect(icon).toHaveAttribute('focusable', 'false');
  expect(
    await icon.evaluate((element) => {
      const foreground = getComputedStyle(element).color;
      return [...element.querySelectorAll('path, rect, circle')].every(
        (part) => getComputedStyle(part).stroke === foreground,
      );
    }),
  ).toBe(true);
}

/** Labeled insertion may wrap, but input and action must never overlap. */
/** The round form of the one-line list entry field. */
export async function expectRoundAddAction(action: Locator, name: string) {
  await expect(action).toHaveAccessibleName(name);
  await expect(action.locator('.add-action-label')).toBeHidden();
  await expect(action.locator('.eimir-icon-hinzufuegen')).toBeVisible();
  const box = await action.boundingBox();
  if (!box) throw new Error('The add action must be visible.');
  expect(box.width).toBeGreaterThanOrEqual(48);
  expect(box.height).toBeCloseTo(box.width, 0);
}

export async function expectInlineAddLayout(input: Locator, action: Locator) {
  await expect(input).toBeVisible();
  await expect(action).toBeVisible();
  // Read both rectangles from one layout snapshot. Two separate reads can
  // straddle a frame of an opening sheet's translateY and report a vertical
  // overlap between rows that never overlap on screen.
  const [field, control] = await input.evaluate(
    (field, control) =>
      [field, control].map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y, width, height };
      }),
    await action.elementHandle(),
  );
  if (!field || !control) throw new Error('Add controls must be visible.');
  expect(field.width).toBeGreaterThanOrEqual(44);
  if (
    control.y < field.y + field.height &&
    field.y < control.y + control.height
  ) {
    expect(field.x + field.width).toBeLessThanOrEqual(control.x);
  } else {
    expect(control.y).toBeGreaterThanOrEqual(field.y + field.height);
  }
}

/** Short capture labels may reflow, but must never turn into vertical letters. */
export async function expectReadableActionLabel(action: Locator) {
  const label = action.locator('.add-action-label');
  await expectNaturalTextReflow(label, 2);
}

/** Measure rendered text fragments instead of assuming font line-height equals line boxes. */
export async function expectNaturalTextReflow(
  label: Locator,
  maxLines: number,
) {
  await expect(label).toBeVisible();
  const geometry = await label.evaluate((element) => {
    const splitWords: string[] = [];
    const lineTops = new Set<number>();
    const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (text.nextNode()) {
      const node = text.currentNode;
      for (const match of (node.textContent ?? '').matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const fragments = [...range.getClientRects()];
        for (const fragment of fragments)
          lineTops.add(Math.round(fragment.top));
        if (fragments.length > 1) splitWords.push(match[0]);
      }
    }
    const containers = [];
    for (
      let ancestor: Element | null = element;
      ancestor && containers.length < 8;
      ancestor = ancestor.parentElement
    ) {
      const style = getComputedStyle(ancestor);
      containers.push({
        className: ancestor.className.toString(),
        width: ancestor.getBoundingClientRect().width,
        font: style.font,
        padding: style.padding,
        gap: style.gap,
        flex: style.flex,
      });
    }
    return {
      lines: lineTops.size,
      splitWords,
      containers,
    };
  });
  expect(geometry.lines).toBeGreaterThan(0);
  expect(geometry.lines, JSON.stringify(geometry)).toBeLessThanOrEqual(
    maxLines,
  );
  expect(geometry.splitWords).toEqual([]);
}
