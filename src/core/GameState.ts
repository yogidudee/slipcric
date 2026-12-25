/** top-level screens */
export type AppState = 'menu' | 'calibrate' | 'play' | 'paused' | 'results';
/** life of one delivery while playing */
export type DeliveryState = 'between' | 'runup' | 'live' | 'hold';
