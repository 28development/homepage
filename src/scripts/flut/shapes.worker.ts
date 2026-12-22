/** Works out the forms away from the main thread, so the page stays free while it loads. */
import { build, type Job } from './shapes';

self.addEventListener('message', (event: MessageEvent<{ jobs: Job[]; budget: number; narrow: boolean }>) => {
  const { jobs, budget, narrow } = event.data;
  for (const job of jobs) {
    const built = build(job, budget, narrow);
    self.postMessage(built, { transfer: [built.data.buffer as ArrayBuffer] });
  }
});
