// video-worker.factory.ts
export function createVideoWorker(): Worker {
  return new Worker(new URL('./video-feeder.worker', import.meta.url));
}
