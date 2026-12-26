import { AxeBuilder as Axe } from '@axe-core/playwright';
import type { Page } from '@playwright/test';

/** Axe, once the page has stopped changing. In the middle of a color transition a text has a contrast that nobody gets to read. */
export default class AxeBuilder extends Axe {
  private readonly tested: Page;

  constructor(options: { page: Page }) {
    super(options);
    this.tested = options.page;
  }

  override async analyze() {
    // Endless animations, like a spinner, never finish.
    await this.tested.waitForFunction(() =>
      document.getAnimations().every(({ playState, effect }) => playState !== 'running' || effect?.getComputedTiming().endTime === Infinity),
    );
    return super.analyze();
  }
}
