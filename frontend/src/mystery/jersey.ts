// Draws a team era's tank top as an SVG string (F14). The designs are data
// (scripts/mystery_kits.py, carried in each puzzle's day file); this file only
// knows how to draw the parts. Our own simplified artwork: plain lettering, and
// never a league or team logo.

type Color = string;

export type Kit = {
  /** Body. */
  b: Color;
  /** Neck: round or V. */
  n: "u" | "v";
  /** Trim bands around the neck and armholes, outer to inner. */
  t: Color[];
  /** Word: text, shape, ink, outline, optional second line. */
  w: [string, string, Color, Color | null, string?];
  /** Number: ink, outline, optional placement. */
  d: [Color, Color | null, string?];
  /** Side panels: a pattern name and its colours (and widths). */
  s: (string | number)[];
  /** Artwork layers: a pattern name and its colours. */
  a: string[][];
  /** The colours as named in the hint, body first. */
  c: [name: string, hex: Color][];
};

const rect = (x: number, y: number, w: number, h: number, c: Color) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`;
const shape = (d: string, c: Color) => `<path d="${d}" fill="${c}"/>`;
const line = (d: string, c: Color, w: number) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}"/>`;
const mirrored = (x: string) => `<g>${x}</g><g transform="matrix(-1 0 0 1 200 0)">${x}</g>`;
const times = (n: number, draw: (i: number) => string) => Array.from({ length: n }, (_, i) => draw(i)).join("");
/** A top-to-bottom gradient; `id` must be unique on the page. */
const gradient = (id: string, stops: string) => `<linearGradient id="${id}" x2="0" y2="1">${stops}</linearGradient>`;

const ARTWORK: Record<string, (id: string, ...c: Color[]) => string> = {
  pin: (_, c) => times(17, (i) => line(`M${20 + i * 10} 0V222`, c, 1)),
  fan: (_, c) => times(9, (i) => line(`M${64 + i * 9} 0Q${52 + i * 12} 90 ${32 + i * 17} 222`, c, 1.3)),
  lines: (_, ...c) => times(c.length, (i) => line(`M${34 + i * 22} 0V222`, c[i], 1.8)),
  drip: (_, c) =>
    times(
      8,
      (i) =>
        `<path d="M${30 + i * 20} ${70 + (i % 2) * 22}l3 62h-6zM${40 + i * 20} ${150 - (i % 3) * 14}l3 72h-6z" fill="${c}" opacity=".85"/>`,
    ),
  sash: (_, a, b) => shape("M0 120L200 226V252L0 146Z", a) + shape("M0 146L200 252V278L0 172Z", b),
  band: (_, a, b) => shape("M0 146L200 74V122L0 194Z", a) + line("M0 146L200 74M0 194L200 122", b, 3),
  dome: (_, a, b) =>
    shape("M10 150Q100 66 190 150V182Q100 104 10 182Z", a) + line("M10 150Q100 66 190 150M10 182Q100 104 190 182", b, 4),
  fade: (id, c) =>
    gradient(id, `<stop offset=".45" stop-color="${c}" stop-opacity="0"/><stop offset="1" stop-color="${c}"/>`) +
    rect(0, 0, 200, 222, `url(#${id})`),
  wings: (_, a, _b, c) =>
    mirrored(
      times(
        5,
        (i) =>
          `<path d="M96 ${166 + i * 9}Q${60 + i * 4} ${170 + i * 8} ${24 + i * 9} ${142 + i * 15}" fill="none" stroke="${i % 2 ? c : a}" stroke-width="${i % 2 ? 2.5 : 5}" stroke-linecap="round"/>`,
      ),
    ),
  peaks: (id, a, b, c) =>
    gradient(id, `<stop offset=".25" stop-color="${a}"/><stop offset=".95" stop-color="${c}"/>`) +
    shape("M0 138L34 106L48 116L74 84L88 96L104 70L122 94L136 84L160 112L172 102L200 134V222H0Z", `url(#${id})`) +
    shape("M74 84L88 96L78 108L70 98L56 108ZM104 70L122 94L110 92L104 104L96 90ZM136 84L160 112L144 104L134 110Z", b),
  skyline: (_, ...c) =>
    times(c.length, (i) => rect(0, 104 + i * 9, 200, 9.5, c[i])) +
    shape("M20 149V136L44 120L58 128L66 112H74V126L84 116H92V106H102V120L112 110H120V124L134 114L156 126L182 138V149Z", "#fff"),
  raglan: (_, c) => mirrored(times(2, (i) => line(`M${60 + i * 9} 0Q${62 + i * 9} 84 ${24 + i * 9} 176`, c, 4.5))),
  sun: (_, a, b) =>
    times(6, (i) => shape(`M0 ${142 + i * 7}L150 ${100 + i * 6}V${103 + i * 6}L0 ${147 + i * 7}Z`, a)) +
    shape("M152 74l8 20 20-8-8 20 20 12-22 6 4 22-18-12-14 18-4-22-22 0 14-16-14-16 22 0z", a) +
    `<circle cx="156" cy="114" r="15" fill="${b}"/>`,
  sun2: (_, a) =>
    line("M0 128L140 84M0 176L140 132", a, 2.5) +
    shape("M150 72l6 18 20-8-8 18 22 8-20 9 8 20-20-7-6 20-9-19-18 8 7-18-16-9 18-8-6-19 18 7z", a) +
    `<circle cx="157" cy="109" r="11" fill="#fff"/>`,
  oval: (_, a) => `<ellipse cx="100" cy="158" rx="50" ry="31" fill="none" stroke="${a}" stroke-width="2.5"/>`,
  disc: (_, a) => `<circle cx="100" cy="146" r="43" fill="none" stroke="${a}" stroke-width="5"/>`,
  swoosh: (_, a, b) => line("M52 132Q96 116 148 128", a, 6) + line("M56 138Q98 124 144 135", b, 2),
  yoke: (_, a, b) => rect(0, 0, 200, 68, a) + rect(0, 68, 200, 12, b),
  hoop: (_, a, b) => rect(0, 188, 200, 7, b) + rect(0, 195, 200, 9, a) + rect(0, 204, 200, 18, b),
  // Drawn over the trim instead (see jerseySvg).
  trees: () => "",
};

const SIDES: Record<string, (...c: string[]) => string> = {
  /** Vertical stripes from the edge in: colour, width, colour, width. */
  panel: (...a) => {
    let x = 20;
    let out = "";
    for (let i = 0; i < a.length; i += 2) {
      const width = Number(a[i + 1]);
      out += i === 0 ? rect(0, 84, x + width + 0.4, 140, a[i]) : rect(x, 84, width + 0.4, 140, a[i]);
      x += width;
    }
    return mirrored(out);
  },
  taper: (a, b) =>
    mirrored(
      b
        ? shape("M10 86Q40 130 30 222H10Z", b) + shape("M10 86Q32 130 25 222H10Z", a)
        : shape("M10 86Q38 140 22 200H10Z", a),
    ),
  curve: (a, b) => mirrored(shape("M10 60Q62 84 40 130Q28 168 30 222H10Z", b) + shape("M10 60Q58 84 36 130Q24 168 26 222H10Z", a)),
  blocks: (...a) => mirrored(times(a.length, (i) => rect(10, 92 + (i * 120) / a.length, 26, 120 / a.length + 0.5, a[i]))),
  slash: (a, b) =>
    mirrored(
      rect(0, 84, 35, 140, a) +
        times(3, (i) => shape(`M35 ${112 + i * 20}L14 ${100 + i * 20}V${110 + i * 20}L35 ${122 + i * 20}Z`, b)),
    ),
  claw: (a) => mirrored(times(3, (i) => shape(`M${36 - i * 2} ${122 + i * 20}L10 ${104 + i * 20}V${118 + i * 20}Z`, a))),
  spear: (a, b) => mirrored(shape("M10 110L44 158L10 206Z", b) + shape("M10 122L38 158L10 194Z", a)),
  dashes: (a) => mirrored(times(8, (i) => rect(10, 108 + i * 12, 30 - i * 2.4, 4, a))),
  right: (...a) => times(a.length, (i) => rect(178 - (i + 1) * 6, 84, i ? 6.4 : 30, 140, a[i])),
  leftbar: (a, b) => rect(10, 84, 24, 140, a) + rect(34, 84, 5, 140, b),
};

const ink = (fill: Color, outline: Color | null, width: number) =>
  `fill="${fill}"` + (outline ? ` stroke="${outline}" stroke-width="${width}" paint-order="stroke" stroke-linejoin="round"` : "");

/** Width in average letters, so wide and narrow words both fit the chest. */
const letters = (text: string) =>
  [...text].reduce((sum, x) => sum + ("MW".includes(x) ? 1.45 : x === "I" ? 0.55 : x === " " ? 0.5 : 1), 0);

/** Straight words: x, y, largest size, width, transform. */
const STRAIGHT: Record<string, [number, number, number, number, string?]> = {
  flat: [100, 110, 32, 116],
  tilt: [100, 112, 35, 112, "rotate(-9 100 104) skewX(-10) translate(18 0)"],
  rise: [100, 112, 35, 118, "rotate(-5 100 104)"],
  left: [70, 136, 50, 60],
  band: [100, 146, 36, 120, "rotate(-19.5 100 134)"],
  lowflat: [100, 134, 33, 116],
  low: [100, 186, 34, 116],
  mid: [100, 160, 42, 128, "rotate(-6 100 150)"],
};

/** Curved words: path, largest size, width. */
const CURVED: Record<string, [string, number, number]> = {
  arch: ["M36 118Q100 88 164 118", 33, 118],
  bow: ["M36 142Q100 50 164 142", 31, 140],
  dome: ["M22 162Q100 108 178 162", 27, 120],
  high: ["M40 104Q100 78 160 104", 21, 126],
  ring: ["M56 150A44 44 0 0 1 144 150", 23, 150],
};

function wordSvg(id: string, [text, style, fill, outline, second]: Kit["w"]): string {
  const fit = (largest: number, width: number) => Math.min(largest, width / letters(text) / 0.44);
  let out = "";
  if (STRAIGHT[style]) {
    const [x, y, largest, width, transform] = STRAIGHT[style];
    const size = fit(largest, width);
    out = `<text x="${x}" y="${y}" font-size="${size}"${transform ? ` transform="${transform}"` : ""} ${ink(fill, outline, Math.min(5, size * 0.18))}>${text}</text>`;
  } else {
    const [path, largest, width] = CURVED[style];
    const size = fit(largest, width);
    out =
      `<path id="${id}-word" d="${path}" fill="none"/>` +
      `<text font-size="${size}" ${ink(fill, outline, Math.min(5, size * 0.18))}><textPath href="#${id}-word" startOffset="50%">${text}</textPath></text>`;
  }
  if (style === "ring") {
    out +=
      `<path id="${id}-ring" d="M50 150A50 50 0 0 0 150 150" fill="none"/>` +
      `<text font-size="23" fill="${fill}"><textPath href="#${id}-ring" startOffset="50%">PACERS</textPath></text>`;
  }
  if (second) out += `<text x="100" y="130" font-size="22" ${ink(fill, outline, 4)}>${second}</text>`;
  return out;
}

/** Number placements: x, y, size. */
const NUMBER_AT: Record<string, [number, number, number]> = {
  c: [100, 182, 74],
  r: [122, 178, 58],
  rr: [128, 136, 50],
  rs: [134, 152, 44],
  t: [104, 200, 58],
  tr: [135, 98, 36],
  tl: [66, 98, 38],
  m: [100, 163, 46],
  l: [100, 196, 62],
};

const TRIM_WIDTHS = [[10], [14, 6], [17, 10.5, 4.5]];

/** The mystery jersey: round neck and a question mark, with no word or artwork to give the team away. */
export function mysteryKit(colors: Color[]): Pick<Kit, "b" | "n" | "t" | "d" | "s" | "a"> {
  const [body, trim, accent = body] = colors;
  return { b: body, n: "u", t: [trim, accent, trim], d: ["#ffffff", trim === "#ffffff" ? "#141418" : trim], s: [], a: [] };
}

/** `id` must be unique on the page. Without a word, the big "?" version. */
export function jerseySvg(kit: Omit<Kit, "w" | "c"> & Partial<Pick<Kit, "w">>, number: string, id: string): string {
  const v = kit.n === "v";
  const edges =
    (v ? "M78 7Q79 34 100 62Q121 34 122 7" : "M78 7Q79 58 100 61Q121 58 122 7") + "M56 7Q62 76 19 93M144 7Q138 76 181 93";
  const outline = `M56 8Q66 4 78 8${v ? "Q79 34 100 62Q121 34 122 8" : "Q79 58 100 61Q121 58 122 8"}Q134 4 144 8Q138 76 178 92L174 212Q100 222 26 212L22 92Q62 76 56 8Z`;
  const [side, ...sideColors] = kit.s.map(String);
  const place = kit.d[2] ?? "c";
  const [x, y, size] = !kit.w ? [100, 172, 100] : kit.w[4] ? [100, 188, 64] : NUMBER_AT[place];
  const widths = TRIM_WIDTHS[kit.t.length - 1];
  return (
    `<svg viewBox="10 0 180 222" aria-hidden="true">` +
    `<clipPath id="${id}"><path d="${outline}"/></clipPath>` +
    shape(outline, kit.b) +
    `<g clip-path="url(#${id})">` +
    kit.a.map(([name, ...colors]) => ARTWORK[name](`${id}-art`, ...colors)).join("") +
    (side ? SIDES[side](...sideColors) : "") +
    kit.t.map((c, i) => line(edges, c, widths[i])).join("") +
    kit.a
      .filter(([name]) => name === "trees")
      .map(([, c]) => `<path d="${edges}" fill="none" stroke="${c}" stroke-width="6" stroke-dasharray="2.5 3"/>`)
      .join("") +
    `<path d="M122 0Q150 120 132 222H200V0Z" fill="#000" opacity=".09"/></g>` +
    `<g font-family="Big Shoulders Display,Impact,sans-serif" font-weight="900" text-anchor="middle">` +
    (kit.w ? wordSvg(id, kit.w) : "") +
    `<text x="${x}" y="${y}" font-size="${size}"${place === "t" ? ' transform="rotate(-12 104 180)"' : ""} ${ink(kit.d[0], kit.d[1], Math.max(3.5, size * 0.08))}>${number}</text></g>` +
    `<path d="${outline}" fill="none" stroke="#0f081c" stroke-width="2.5"/></svg>`
  );
}
