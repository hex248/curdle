/** Every candle in the crypt, in metres: where its foot is, how thick and tall it is, and how much light it gives. */
export type Candle = { x: number; y: number; z: number; radius: number; height: number; power: number; floating?: boolean };

const candle = (x: number, y: number, z: number, radius: number, height: number, power: number, floating?: boolean): Candle => ({ x, y, z, radius, height, power, floating });

/** The bottom of a dish resting on the blood. */
const FLOAT = 0.002;
const ALTAR = 1.505;
const PLINTH = 0.28;

export const CANDLES: Candle[] = [
  // floating on the blood.
  candle(-2.05, FLOAT, 1.35, 0.075, 0.17, 1, true),
  candle(1.95, FLOAT, 0.7, 0.075, 0.17, 1, true),
  candle(-1.6, FLOAT, -3.4, 0.075, 0.17, 1, true),
  candle(1.85, FLOAT, -4.3, 0.075, 0.17, 1, true),
  candle(-2.72, FLOAT, 0.62, 0.06, 0.13, 0.6, true),
  candle(1.5, FLOAT, -0.55, 0.06, 0.13, 0.6, true),
  candle(-1.15, FLOAT, -6.6, 0.07, 0.15, 0.8, true),
  candle(1.25, FLOAT, -7.6, 0.07, 0.15, 0.8, true),
  // on the altar and beside it.
  candle(0.86, ALTAR, -11.6, 0.035, 0.44, 0.8),
  candle(-0.86, ALTAR, -11.6, 0.035, 0.36, 0.8),
  candle(-0.68, ALTAR, -11.5, 0.03, 0.2, 0.5),
  candle(0.7, ALTAR, -11.48, 0.03, 0.15, 0.5),
  candle(-1.75, 1.67, -10.6, 0.04, 0.34, 0.9),
  candle(1.75, 1.67, -10.6, 0.04, 0.28, 0.9),
  // at the feet of the piers.
  candle(-2.63, PLINTH, -1.38, 0.04, 0.2, 0.7),
  candle(2.63, PLINTH, -1.38, 0.04, 0.13, 0.7),
  candle(2.63, PLINTH, -4.88, 0.04, 0.17, 0.7),
  candle(-2.63, PLINTH, -4.88, 0.04, 0.1, 0.7),
  // on the tombs.
  candle(-4.45, 0.7, 0.35, 0.035, 0.22, 0.8),
  candle(4.45, 0.7, -2.9, 0.035, 0.2, 0.8),
];
