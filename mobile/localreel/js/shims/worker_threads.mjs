// node:worker_threads: the engine draws captions on worker threads (render.mjs drawEarly); on the phone Swift draws.
export class Worker { constructor() { throw new Error('worker_threads is not available on this device: drawing is Swift\'s'); } }
export const isMainThread = true, parentPort = null, workerData = null;
export default { Worker, isMainThread, parentPort, workerData };
