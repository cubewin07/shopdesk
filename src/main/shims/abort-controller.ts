// Stand-in for the `abort-controller` polyfill grammY loads (see vite.main.config.mts).
// node-fetch v2 accepts a signal only if its class is literally named "AbortSignal"; Node's own is.
export const AbortController = globalThis.AbortController;
export const AbortSignal = globalThis.AbortSignal;
export default AbortController;
