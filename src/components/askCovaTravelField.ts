// The v6 material field in travel coordinates. A location q on the original
// sphere moves to x; each stop stores the reverse lookup needed by SVG's
// displacement sampler. The leading surface pulls farther and narrows more
// than the back. Two gradient rows encode the normal compression at any y.
const fieldImage = () => {
  const top: string[] = [], bottom: string[] = [];
  for (let i = 0; i <= 80; i++) {
    const q = (i - 40) / 20;
    const k = Math.min(1, Math.max(0, (q + .15) / 1.15));
    const front = k * k * (3 - 2 * k);
    const x = 1.405 * q + .46 * front, width = .88 - .17 * front;
    // Shader XY spans -1.32..1.32. Filter XY spans twice that width
    // and 1.5x that height, centered on the unwarped material.
    const offset = (x + 2.64) / 5.28;
    const red = .5 + (q - x) / 2.64;
    const g = 1.98 * (1 / width - 1) / 2.64;
    for (const [row, green] of [[top, .5 - g], [bottom, .5 + g]] as const) {
      row.push(`<stop offset="${Math.max(0, Math.min(1, offset)).toFixed(5)}" stop-color="rgb(${(100 * red).toFixed(3)}%,${(100 * green).toFixed(3)}%,0%)"/>`);
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="192" viewBox="0 0 256 192"><defs><linearGradient id="a">${top.join('')}</linearGradient><linearGradient id="b">${bottom.join('')}</linearGradient><linearGradient id="v" x2="0" y2="1"><stop stop-color="white" stop-opacity="0"/><stop offset="1" stop-color="white"/></linearGradient><mask id="m"><rect width="256" height="192" fill="url(#v)"/></mask></defs><rect width="256" height="192" fill="url(#a)"/><rect width="256" height="192" fill="url(#b)" mask="url(#m)"/></svg>`;
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
};
export const travelField = fieldImage();
