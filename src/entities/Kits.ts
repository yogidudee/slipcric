import type { Kit } from '../animation/CharacterRig';

const SKINS = [0xe0ac7e, 0xc68642, 0x8d5524, 0xf1c9a5, 0xa86e3c, 0x6b4423];
// invented squad
const NUMBERS = [4, 9, 11, 23, 27, 31, 45, 52, 63, 77, 8, 14];
const NAMES = ['HALVERN', 'OSTLER', 'DRAYCE', 'MERRIN', 'TALBRIC', 'VANTHE', 'KORREL', 'ASHDOWNE', 'PELLOW', 'RISKE', 'UMBRAY', 'CALDEN'];
const HAIR = [0x16110d, 0x2b1d12, 0x3b2a1a, 0x0d0d0f];

/** Fielding side: midnight navy with electric-lime trim. */
export function fielderKit(i: number, extra: Partial<Kit> = {}): Kit {
  return {
    jersey: 0x15335f,
    trim: 0xc8f31d,
    trousers: 0x10274a,
    skin: SKINS[i % SKINS.length],
    hair: HAIR[i % HAIR.length],
    shoes: 0xf2f2f2,
    cap: 0x0f2445,
    number: NUMBERS[i % NUMBERS.length],
    name: NAMES[i % NAMES.length],
    sponsor: 'KESTREL',
    build: 0.95 + ((i * 37) % 10) / 70,
    height: 0.97 + ((i * 53) % 10) / 160,
    ...extra,
  };
}

/** Batting side: burnt amber. */
/** Batting side: gold shirts, deep green helmets. */
export function batsmanKit(extra: Partial<Kit> = {}): Kit {
  return { jersey: 0xe9b824, trim: 0x143d2b, trousers: 0xe2b01f, skin: 0x9a6238, shoes: 0xf2f2f2, helmet: 0x143d2b, pads: true, gloves: 'batting', detail: 'high', number: 18, name: 'T. HALVERN', sponsor: 'VOLTA', ...extra };
}

export function umpireKit(): Kit {
  return { jersey: 0xa9c7e6, trim: 0x20242b, trousers: 0x191b20, skin: SKINS[3], hair: 0x8a8a8a, shoes: 0x111111, hat: true, build: 1.08 };
}
