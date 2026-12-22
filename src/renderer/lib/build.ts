/**
 * The Mac App Store build has no slot machine: Apple rates even one played with
 * worthless coins as simulated gambling (13+ at least, R18+ in Australia).
 */
export const STORE_BUILD = typeof window !== 'undefined' && window.glassbox?.appStore === true
