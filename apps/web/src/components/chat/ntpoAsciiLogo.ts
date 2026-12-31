export const NTPO_ASCII_LOGO_COLS = 58;
export const NTPO_ASCII_LOGO_ROWS = 24;

export const NTPO_ASCII_DEFAULT_LIGHT = { x: -0.35, y: -0.45 } as const;

const SHADE_RAMP = " .:-=+*";

// Exact 2.5D normal grid sampled from assets/prod/logo.svg (rear stem = layer 1, front ribbon + dot = layer 2).
// Empty cells are '.'; occupied cells encode 4 chars: layer (1|2), coverage (1..9), nx (0..f), ny (0..f).
const ENCODED_ROWS =
  "..........................................................|..........................124316a2.2481............................|..........................123517b4.262422c2...........................|..........................123618b5.231825d4...........................|..........................122619c6.212b298421d3..........................|..........................132619c5..281824e5..........................|..........................1426199511c4.251928e5..........................|..........................1526199612d6.222c297624d3.........................|..........................1527199612d7..281a28e5.........................|..........................1727199613d7..242c297725d2........................|..........................1727199714d7...271a29b323d2.......................|....2232245125612761277127712771277125712481229121b2..........1827199715d7...222c293b29c323d2..................234127c2..|..232328412963298e277e277e257e257e256e266e277e287e296e296729812781259122c2......1927199715d7....232d294c29c525d3..............223225612661269226f7..|..2916294428e7..........233d255e285e295b299529812781259122c2..1524189516d7.....223d285e298929912791259124912281228122812281228123812481259227b82788246d2156236429d924dc..|..2919293b28d621c2............213d245e275e295c2979299428912681249121b311d3.......233d256e277e278e288e288e288e288e279e279e259e24ae22dc...2416298728ea...|..232c284e295c28a425a121c2.............213d245e266e296e295a2977299527a22591239121c2..................21322651296729cc22dc...|....253d295e294a299326a122c2...............232c265e286e295c2979298629a3289126812591239122c2..........224223612661296229ba28be22cd....|......253d285e294b29852891259122c2............143b13cc.222c246e277e296e296d297a2988298629a329912981298127812781278127812981298129712973298629aa29cc26dd......|........233d265e295e295b298529812781249122c2........17271976198215cb...224e236e257f277f287f297e296d298c298c298b298b298b299c299c29ad299e289e25ae21cd.......|...........233d255e286e295c2969299429812781259123c2....1925196619a517d8.........214e227f228f228f238f238f228f229e22cd...........|..............223d245e266e286e295c297a299529812881268124811982198319b417e7.............................|..................223d246e266e286e295d297b2978298729a629d717e8.............................|......................213d246e266e287f298f29ae24dc.............................|..........................................................";

interface LogoCell {
  readonly col: number;
  readonly layer: 1 | 2;
  readonly alpha: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
}

const DECODED_ROWS: ReadonlyArray<ReadonlyArray<LogoCell>> = ENCODED_ROWS.split("|").map(
  (encoded) => {
    const cells: Array<LogoCell> = [];
    let cursor = 0;
    for (let col = 0; col < NTPO_ASCII_LOGO_COLS; col += 1) {
      const ch = encoded[cursor];
      if (ch === ".") {
        cursor += 1;
        continue;
      }
      if (ch === undefined) break;
      const layer = ch === "2" ? 2 : 1;
      const alpha = Number.parseInt(encoded[cursor + 1] ?? "0", 10) / 9;
      const nx = Number.parseInt(encoded[cursor + 2] ?? "8", 16) / 7.5 - 1;
      const ny = Number.parseInt(encoded[cursor + 3] ?? "8", 16) / 7.5 - 1;
      const nz = Math.sqrt(Math.max(0.16, 1 - Math.min(0.84, nx * nx + ny * ny)));
      cells.push({ col, layer, alpha, nx, ny, nz });
      cursor += 4;
    }
    return cells;
  },
);

/** Pure 2.5D ASCII shading frame for a directional light vector `(lightX, lightY)`. */
export function renderNtpoAsciiLogoFrame(
  lightX: number = NTPO_ASCII_DEFAULT_LIGHT.x,
  lightY: number = NTPO_ASCII_DEFAULT_LIGHT.y,
): ReadonlyArray<string> {
  const clampedX = Math.max(-1, Math.min(1, lightX));
  const clampedY = Math.max(-1, Math.min(1, lightY));
  const lightZ = 0.82;
  const invLen = 1 / (Math.hypot(clampedX, clampedY, lightZ) || 1);
  const lx = clampedX * invLen;
  const ly = clampedY * invLen;
  const lz = lightZ * invLen;
  const maxIdx = SHADE_RAMP.length - 1;

  return DECODED_ROWS.map((cells) => {
    if (cells.length === 0) return " ".repeat(NTPO_ASCII_LOGO_COLS);
    const chars = Array<string>(NTPO_ASCII_LOGO_COLS).fill(" ");
    for (const cell of cells) {
      const dot = Math.max(0, cell.nx * lx + cell.ny * ly + cell.nz * lz);
      const spec = dot * dot * dot * dot * 0.34;
      const depthBias = cell.layer === 2 ? 0.16 : -0.1;
      const sweep = cell.col / NTPO_ASCII_LOGO_COLS;
      const sheen = Math.max(0, 1 - Math.abs(sweep - (clampedX * 0.45 + 0.5)) * 2.2) * 0.16;
      const shade = Math.max(
        0.06,
        Math.min(0.98, (dot * 0.72 + spec + sheen + depthBias) * (0.45 + 0.55 * cell.alpha)),
      );
      const index = Math.min(maxIdx, Math.max(1, Math.round(shade * maxIdx)));
      chars[cell.col] = SHADE_RAMP[index] ?? ".";
    }
    return chars.join("");
  });
}

/** Calm time-of-day greeting for the new-chat home hero. */
export function getNtpoHeroGreeting(hour: number, ko: boolean): string {
  const normalized = ((Math.floor(hour) % 24) + 24) % 24;
  if (normalized < 6) {
    return ko ? "이른 시간이네요. 무리하지 마세요." : "Early hours. Take it easy.";
  }
  if (normalized < 12) {
    return ko
      ? "좋은 아침이에요. 무엇부터 시작할까요?"
      : "Good morning. What should we start with?";
  }
  if (normalized < 18) {
    return ko ? "무엇을 해볼까요?" : "What can we work on?";
  }
  if (normalized < 22) {
    return ko ? "오늘 마무리할 작업이 있나요?" : "Wrapping anything up today?";
  }
  return ko ? "늦은 밤이네요. 천천히 진행해요." : "Late night. Let's take it steady.";
}
