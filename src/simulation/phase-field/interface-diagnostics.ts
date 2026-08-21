export interface CompactInterfaceDiagnostics {
  maximumInterfaceHeight: number | null;
  neckWidthFraction: number | null;
  separationRowY: number | null;
  detachedWaxMass: number | null;
}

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
  for (let y = 0; y < height; y += 1) {
    if ((rows[y * 2] ?? 0) > 0) {
      if (highestWaxRow < 0) highestWaxRow = y;
      lowestWaxRow = y;
    }
  }
  if (highestWaxRow < 0 || lowestWaxRow < 0) {
    return {
      maximumInterfaceHeight: null,
      neckWidthFraction: null,
      separationRowY: null,
      detachedWaxMass: 0,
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
  return {
    maximumInterfaceHeight: 1 - (highestWaxRow + 0.5) / height,
    neckWidthFraction:
      highestWaxRow === lowestWaxRow ? 1 : minimumDominantCount / width,
    separationRowY: separationRow < 0 ? null : (separationRow + 0.5) / height,
    detachedWaxMass,
  };
};
