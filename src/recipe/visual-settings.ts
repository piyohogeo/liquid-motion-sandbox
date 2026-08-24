/**
 * Visual presentation settings. These are deliberately separate from physical
 * and numerical parameters: changing a color never changes solver state.
 *
 * HTML color inputs are sRGB; the solver converts them to linear RGB before
 * submitting them to the render shader.
 */

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface VisualSettings {
  /** Carrier liquid color, sRGB 0..1. */
  carrierColor: RgbColor;
  /** Wax-like liquid color, sRGB 0..1. */
  waxColor: RgbColor;
  /** Background color, sRGB 0..1. */
  backgroundColor: RgbColor;
  /** Optional interface contour color, sRGB 0..1. */
  interfaceColor: RgbColor;
  /** Contour opacity, 0..1. */
  contourOpacity: number;
  /** Contour width in display pixels. */
  contourWidthPx: number;
  /** Visual interface transition half-width, centered on phi=0.5. */
  visualEdge: number;
  /** Optional temperature tint strength, 0..1 (0 = off). */
  temperatureTint: number;
}

export type PalettePresetId = "classic" | "neon" | "monochrome";

export interface PalettePreset {
  id: PalettePresetId;
  label: string;
  settings: VisualSettings;
}

/** Converts a single linear channel (0..1) to sRGB (0..1). */
export const linearChannelToSrgb = (channel: number): number =>
  channel <= 0.0031308
    ? channel * 12.92
    : 1.055 * Math.pow(channel, 1 / 2.4) - 0.055;

/** Converts a linear RGB color (0..1) to sRGB (0..1). */
export const linearToSrgb = (color: RgbColor): RgbColor => ({
  r: linearChannelToSrgb(color.r),
  g: linearChannelToSrgb(color.g),
  b: linearChannelToSrgb(color.b),
});

/**
 * Phase 3 presentation baseline, expressed as the linear-RGB values the Phase
 * 3 shader rendered directly. The product default sRGB values below are their
 * linear-to-sRGB inverses, so the Phase 4 shader (which converts sRGB to
 * linear) reproduces the Phase 3 appearance exactly.
 */
const PHASE3_LINEAR_CARRIER: RgbColor = { r: 0.012, g: 0.018, b: 0.055 };
const PHASE3_LINEAR_WAX: RgbColor = { r: 1.0, g: 0.37, b: 0.06 };
const PHASE3_LINEAR_INTERFACE: RgbColor = { r: 0.84, g: 0.12, b: 0.78 };

/** Phase 3 presentation defaults — the product baseline appearance. */
export const DEFAULT_VISUAL_SETTINGS: VisualSettings = {
  carrierColor: linearToSrgb(PHASE3_LINEAR_CARRIER),
  waxColor: linearToSrgb(PHASE3_LINEAR_WAX),
  backgroundColor: linearToSrgb(PHASE3_LINEAR_CARRIER),
  interfaceColor: linearToSrgb(PHASE3_LINEAR_INTERFACE),
  contourOpacity: 0,
  contourWidthPx: 1.0,
  visualEdge: 0.5,
  temperatureTint: 0,
};

export const PALETTE_PRESETS: readonly PalettePreset[] = [
  {
    id: "classic",
    label: "Classic",
    settings: DEFAULT_VISUAL_SETTINGS,
  },
  {
    id: "neon",
    label: "Neon",
    settings: {
      carrierColor: { r: 0.04, g: 0.0, b: 0.12 },
      waxColor: { r: 0.05, g: 1.0, b: 0.75 },
      backgroundColor: { r: 0.04, g: 0.0, b: 0.12 },
      interfaceColor: { r: 1.0, g: 0.2, b: 0.9 },
      contourOpacity: 1.0,
      contourWidthPx: 1.25,
      visualEdge: 0.12,
      temperatureTint: 0,
    },
  },
  {
    id: "monochrome",
    label: "Monochrome",
    settings: {
      carrierColor: { r: 0.08, g: 0.08, b: 0.1 },
      waxColor: { r: 0.94, g: 0.94, b: 0.92 },
      backgroundColor: { r: 0.08, g: 0.08, b: 0.1 },
      interfaceColor: { r: 0.6, g: 0.6, b: 0.62 },
      contourOpacity: 1.0,
      contourWidthPx: 1.0,
      visualEdge: 0.3,
      temperatureTint: 0,
    },
  },
];

export const palettePreset = (id: PalettePresetId): PalettePreset => {
  const preset = PALETTE_PRESETS.find((candidate) => candidate.id === id);
  if (!preset) throw new Error(`Unknown palette preset: ${String(id)}`);
  return preset;
};

/** Converts a single sRGB channel (0..1) to linear RGB (0..1). */
export const srgbChannelToLinear = (channel: number): number =>
  channel <= 0.04045
    ? channel / 12.92
    : Math.pow((channel + 0.055) / 1.055, 2.4);

/** Converts an sRGB color (0..1) to linear RGB (0..1). */
export const srgbToLinear = (color: RgbColor): RgbColor => ({
  r: srgbChannelToLinear(color.r),
  g: srgbChannelToLinear(color.g),
  b: srgbChannelToLinear(color.b),
});

const clampChannel = (value: number): number => Math.min(1, Math.max(0, value));

export const clampRgb = (color: RgbColor): RgbColor => ({
  r: clampChannel(color.r),
  g: clampChannel(color.g),
  b: clampChannel(color.b),
});

/** Clamps and bounds a VisualSettings value. */
export const normalizeVisualSettings = (
  settings: VisualSettings,
): VisualSettings => ({
  carrierColor: clampRgb(settings.carrierColor),
  waxColor: clampRgb(settings.waxColor),
  backgroundColor: clampRgb(settings.backgroundColor),
  interfaceColor: clampRgb(settings.interfaceColor),
  contourOpacity: clampChannel(settings.contourOpacity),
  contourWidthPx: Math.min(4, Math.max(0, settings.contourWidthPx)),
  visualEdge: clampChannel(settings.visualEdge),
  temperatureTint: clampChannel(settings.temperatureTint),
});
