export const originalColours = {
  "world":          "#9c1f1f",
  "nation":         "#9c891f",
  "business":       "#449c1f",
  "technology":     "#1f9c66",
  "sports":         "#1f689c",
  "entertainment":  "#421f9c",
  "health":         "#9c1f8b",
  "science":        "#68429c",
};

export const primaryColours = {
  "world":          "#FF0000",
  "nation":         "#FFFF00",
  "business":       "#40FF00",
  "technology":     "#00BFFF",
  "sports":         "#FF00FF",
  "entertainment":  "#0000FF",
  "health":         "#FF0080",
  "science":        "#D8D8D8",
};

export const rainbow = {
  "world":          "#FF0000",
  "nation":         "#FF8000",
  "business":       "#FFFF00",
  "technology":     "#00FF00",
  "entertainment":  "#00FF80",
  "sports":         "#0000FF",
  "science":        "#800080",
  "health":         "#808080",
};

export default originalColours;

/**
 * Suggest a default colour for a custom feed by index. Cycles through the
 * original palette first (so the first 8 feeds match the familiar NewsMap
 * colours), then generates evenly-spaced hues for additional feeds.
 *
 * @param {number} index
 * @returns {string} hex colour `#RRGGBB`
 */
export function suggestFeedColour(index) {
  const base = Object.values(originalColours);
  if (index < base.length) {
    return base[index];
  }

  // Evenly spaced hues using the golden-angle for good separation.
  const hue = (index * 137.508) % 360;
  return hslToHex(hue, 0.66, 0.37);
}

/**
 * @param {number} h hue 0-360
 * @param {number} s saturation 0-1
 * @param {number} l lightness 0-1
 */
function hslToHex(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;

  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else { r = c; b = x; }

  const toHex = v => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}
