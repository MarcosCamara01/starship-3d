/** Wait between looks at whether the page is resting, ms. */
const POLL = 200;

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
/** Safari has no requestIdleCallback. */
const idle = () =>
  new Promise<void>((resolve) => {
    if ("requestIdleCallback" in window) requestIdleCallback(() => resolve());
    else setTimeout(resolve, 1);
  });

/**
 * Prepares heavy models one step at a time while the page rests, so opening one finds it built, compiled
 * and on the GPU. A model the visitor asks for early goes to the front and stops waiting for rest.
 */
export class Warmup<Id extends string> {
  private readonly ready = new Set<Id>();
  private urgent: Id | null = null;
  private wake: (() => void) | null = null;
  private stopped = false;

  constructor(
    private readonly order: readonly Id[],
    private readonly steps: readonly ((id: Id) => void | Promise<unknown>)[],
    private readonly isResting: () => boolean,
  ) {
    void this.run();
  }

  has(id: Id): boolean {
    return this.ready.has(id);
  }

  /** Starts two frames from now, so whatever the click opened is already moving on the compositor. */
  hurry(id: Id): void {
    if (this.has(id) || this.urgent === id) return;
    this.urgent = id;
    void nextFrame().then(nextFrame).then(() => this.wake?.());
  }

  stop(): void {
    this.stopped = true;
    this.wake?.();
  }

  private async run(): Promise<void> {
    for (;;) {
      const id = this.urgent ?? this.order.find((o) => !this.has(o));
      if (!id) return;
      for (const step of this.steps) {
        await this.opening();
        if (this.stopped) return;
        await step(id);
      }
      this.ready.add(id);
      if (this.urgent === id) this.urgent = null;
    }
  }

  private async opening(): Promise<void> {
    while (!this.stopped) {
      await new Promise<void>((resolve) => {
        this.wake = resolve;
        setTimeout(resolve, this.urgent ? 0 : POLL);
      });
      if (this.urgent) return;
      if (!this.isResting()) continue;
      await idle();
      if (this.isResting()) return;
    }
  }
}
