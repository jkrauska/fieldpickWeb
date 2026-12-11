// One hue per division; `soft` is the open-slot tint.
const PALETTE = [
  ["#2f7d4f", "#e3f1e8"],
  ["#2b6cb0", "#e2ecf7"],
  ["#b7791f", "#f8eedb"],
  ["#805ad5", "#ede7f9"],
  ["#c53030", "#f8e1e1"],
  ["#2c7a7b", "#ddf0f0"],
  ["#d53f8c", "#f9e2ee"],
  ["#4a5568", "#e7e9ee"],
  ["#975a16", "#f3e6d6"],
];

export function divisionColors(ids: string[]) {
  return Object.fromEntries(ids.map((id, i) => [id, { solid: PALETTE[i % PALETTE.length]![0], soft: PALETTE[i % PALETTE.length]![1] }]));
}
export type DivColors = ReturnType<typeof divisionColors>;
