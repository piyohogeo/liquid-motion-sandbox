export interface CompactInterfaceDiagnostics {
  maximumInterfaceHeight: number | null;
  neckWidthFraction: number | null;
  separationRowY: number | null;
  detachedWaxMass: number | null;
  /** Mass of the coherent elevated Wax cap above the bottom-connected stem. */
  coherentElevatedWaxMass: number;
  /**
   * Top of the coherent elevated Wax cap as a domain-height fraction measured
   * from the bottom (0 = bottom, 1 = top). Null when no coherent cap exists.
   */
  coherentElevatedWaxHeightFraction: number | null;
}

/**
 * A row is considered part of a coherent Wax structure when its integrated Wax
 * mass is at least this fraction of a full Wax row. Thin leading fragments
 * fall below this and are excluded from the coherent elevated cap.
 */
export const COHERENT_ROW_MASS_FRACTION = 0.05;

/**
 * A "neck" is an interior row whose Wax mass is below this fraction of a full
 * Wax row. Above this threshold the whole structure is treated as one fat
 * column (for example the flat layer before the bulge), so no distinct
 * elevated cap is reported.
 */
export const NECK_ROW_MASS_FRACTION = 0.5;

interface CoherentElevated {
  mass: number;
  heightFraction: number | null;
}

const analyzeCoherentElevated = (
  rowWaxMass: readonly number[],
  width: number,
  height: number,
  highestWaxRow: number,
  lowestWaxRow: number,
): CoherentElevated => {
  const rowThreshold = COHERENT_ROW_MASS_FRACTION * width;
  // The neck is the interior row (strictly between the top and bottom of the
  // connected structure) carrying the least Wax mass. This is where the rising
  // cap narrows away from the bottom layer and stem.
  let neckRow = -1;
  let neckMass = Number.POSITIVE_INFINITY;
  for (let y = highestWaxRow + 1; y < lowestWaxRow; y += 1) {
    const mass = rowWaxMass[y] ?? 0;
    if (mass < neckMass) {
      neckMass = mass;
      neckRow = y;
    }
  }
  // Without an interior row, or without a genuine narrowing (a fat column such
  // as the flat layer before the bulge), there is no distinct elevated cap.
  if (neckRow < 0 || neckMass >= NECK_ROW_MASS_FRACTION * width) {
    return { mass: 0, heightFraction: null };
  }
  // Largest coherent band strictly above the neck. Only bands whose rows all
  // exceed the coherent threshold count, so thin leading fragments are ignored.
  // The walk proceeds upward (decreasing y), so `currentTopRow` is refreshed on
  // every coherent row and ends at the top of the band.
  let bestMass = 0;
  let bestTopRow = -1;
  let currentMass = 0;
  let currentTopRow = -1;
  for (let y = neckRow - 1; y >= 0; y -= 1) {
    const mass = rowWaxMass[y] ?? 0;
    if (mass >= rowThreshold) {
      currentTopRow = y;
      currentMass += mass;
    } else if (currentMass > 0) {
      if (currentMass > bestMass) {
        bestMass = currentMass;
        bestTopRow = currentTopRow;
      }
      currentMass = 0;
      currentTopRow = -1;
    }
  }
  if (currentMass > bestMass) {
    bestMass = currentMass;
    bestTopRow = currentTopRow;
  }
  if (bestMass <= 0 || bestTopRow < 0) {
    return { mass: 0, heightFraction: null };
  }
  return {
    mass: bestMass,
    heightFraction: 1 - (bestTopRow + 0.5) / height,
  };
};

export const analyzeCompactInterfaceRows = (
  rows: Uint32Array,
  width: number,
  height: number,
): CompactInterfaceDiagnostics => {
  if (rows.length !== height * 2) {
    throw new Error("Compact row diagnostics have an unexpected size.");
  }
  let highestWaxRow = -1;
  let lowestWaxRow = -1;
  const rowWaxMass: number[] = new Array(height).fill(0);
  for (let y = 0; y < height; y += 1) {
    if ((rows[y * 2] ?? 0) > 0) {
      if (highestWaxRow < 0) highestWaxRow = y;
      lowestWaxRow = y;
    }
    rowWaxMass[y] = (rows[y * 2 + 1] ?? 0) / 65_535;
  }
  if (highestWaxRow < 0 || lowestWaxRow < 0) {
    return {
      maximumInterfaceHeight: null,
      neckWidthFraction: null,
      separationRowY: null,
      detachedWaxMass: 0,
      coherentElevatedWaxMass: 0,
      coherentElevatedWaxHeightFraction: null,
    };
  }
  let minimumDominantCount = width;
  let separationRow = -1;
  for (let y = highestWaxRow + 1; y < lowestWaxRow; y += 1) {
    const dominantCount = rows[y * 2] ?? 0;
    minimumDominantCount = Math.min(minimumDominantCount, dominantCount);
    if (dominantCount === 0 && separationRow < 0) separationRow = y;
  }
  let detachedWaxMass = 0;
  if (separationRow >= 0) {
    for (let y = 0; y < separationRow; y += 1) {
      detachedWaxMass += (rows[y * 2 + 1] ?? 0) / 65_535;
    }
  }
  const coherentElevated = analyzeCoherentElevated(
    rowWaxMass,
    width,
    height,
    highestWaxRow,
    lowestWaxRow,
  );
  return {
    maximumInterfaceHeight: 1 - (highestWaxRow + 0.5) / height,
    neckWidthFraction:
      highestWaxRow === lowestWaxRow ? 1 : minimumDominantCount / width,
    separationRowY: separationRow < 0 ? null : (separationRow + 0.5) / height,
    detachedWaxMass,
    coherentElevatedWaxMass: coherentElevated.mass,
    coherentElevatedWaxHeightFraction: coherentElevated.heightFraction,
  };
};
