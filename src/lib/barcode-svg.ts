/**
 * Pure TypeScript Code128-B Barcode Encoder & SVG Generator.
 * Zero external dependencies.
 * Outputs valid Code128-B bar modules, structured bar geometry for React SVG,
 * and self-contained SVG strings for iframe printing.
 */

// Code128 bar/space width patterns for values 0..106 (each is 6 digits except 106 which is 7 digits)
const CODE128_PATTERNS: readonly string[] = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312",
  "132212", "221213", "221312", "231212", "112232", "122132", "122231", "113222",
  "123122", "123221", "223211", "221132", "221231", "213212", "223112", "312131",
  "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321",
  "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121",
  "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321",
  "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224",
  "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114",
  "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112",
  "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113",
  "114311", "411113", "411311", "113141", "114131", "311141", "411131", "211412",
  "211214", "211232", "2331112",
];

const START_CODE_B = 104;
const STOP_CODE = 106;

export interface Code128Bar {
  x: number;
  width: number;
}

export interface EncodedCode128 {
  valid: boolean;
  value: string;
  codes: number[];
  bars: Code128Bar[];
  totalModules: number;
}

function sanitizeCode128B(input: string): string {
  const raw = String(input || "").trim();
  let clean = "";
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code >= 32 && code <= 126) {
      clean += raw[i];
    }
  }
  return clean || "TEENA-0001";
}

export function encodeCode128B(input: string): EncodedCode128 {
  const value = sanitizeCode128B(input);
  const codes: number[] = [START_CODE_B];
  let checksum = START_CODE_B;

  for (let i = 0; i < value.length; i++) {
    const charVal = value.charCodeAt(i) - 32;
    codes.push(charVal);
    checksum += charVal * (i + 1);
  }

  const checkDigit = checksum % 103;
  codes.push(checkDigit);
  codes.push(STOP_CODE);

  const bars: Code128Bar[] = [];
  let cursor = 0;

  for (const symbolCode of codes) {
    const pattern = CODE128_PATTERNS[symbolCode];
    if (!pattern) continue;
    for (let idx = 0; idx < pattern.length; idx++) {
      const width = Number(pattern[idx]);
      const isBar = idx % 2 === 0;
      if (isBar) {
        bars.push({ x: cursor, width });
      }
      cursor += width;
    }
  }

  return {
    valid: true,
    value,
    codes,
    bars,
    totalModules: cursor,
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface BarcodeSvgOptions {
  barHeight?: number;
  moduleWidth?: number;
  quietZoneModules?: number;
  showText?: boolean;
  fontSize?: number;
  background?: string;
  lineColor?: string;
  className?: string;
  fullWidth?: boolean;
}

export function renderBarcodeSvgString(
  text: string,
  options: BarcodeSvgOptions = {},
): string {
  const {
    barHeight = 44,
    moduleWidth = 1.6,
    quietZoneModules = 6,
    showText = true,
    fontSize = 11,
    background = "#FFFFFF",
    lineColor = "#111111",
    fullWidth = false,
  } = options;

  const encoded = encodeCode128B(text);
  const totalWidthModules = encoded.totalModules + quietZoneModules * 2;
  const svgWidth = Math.round(totalWidthModules * moduleWidth);
  const textPadding = showText ? fontSize + 6 : 2;
  const svgHeight = barHeight + textPadding + 4;

  const rects = encoded.bars
    .map(
      (b) =>
        `<rect x="${((b.x + quietZoneModules) * moduleWidth).toFixed(2)}" y="2" width="${(b.width * moduleWidth).toFixed(2)}" height="${barHeight}" fill="${escapeXml(lineColor)}" />`,
    )
    .join("");

  const labelEl = showText
    ? `<text x="${(svgWidth / 2).toFixed(1)}" y="${barHeight + fontSize + 3}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="${fontSize}" font-weight="600" letter-spacing="1" fill="${escapeXml(lineColor)}">${escapeXml(encoded.value)}</text>`
    : "";

  const widthAttr = fullWidth ? `width="100%"` : `width="${svgWidth}"`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgWidth} ${svgHeight}" ${widthAttr} role="img" aria-label="Barcode ${escapeXml(encoded.value)}" style="display:block;max-width:100%;height:auto;background:${escapeXml(background)};">${background !== "transparent" ? `<rect width="100%" height="100%" fill="${escapeXml(background)}" />` : ""}${rects}${labelEl}</svg>`;
}
