export const analyzePhase3Events = (samples, gridHeight) => {
  if (!Array.isArray(samples) || samples.length === 0) {
    throw new Error("Phase 3 event analysis requires diagnostic samples.");
  }
  if (!Number.isInteger(gridHeight) || gridHeight <= 0) {
    throw new Error("Phase 3 event analysis requires a positive grid height.");
  }
  const initial = samples[0];
  const bulgeThreshold = Number.isFinite(initial.maximumInterfaceHeight)
    ? initial.maximumInterfaceHeight + Math.max(2 / gridHeight, 0.002)
    : Number.POSITIVE_INFINITY;
  const bulgeIndex = samples.findIndex(
    (sample) => sample.maximumInterfaceHeight >= bulgeThreshold,
  );
  const neckIndex = samples.findIndex(
    (sample) =>
      Number.isFinite(sample.neckWidthFraction) &&
      sample.neckWidthFraction < 0.95,
  );

  let detachedIndex = -1;
  let longestDetachedRun = 0;
  let currentDetachedRun = 0;
  let currentDetachedStart = -1;
  let reconnectionCount = 0;
  let redetachmentCount = 0;
  const reconnectionIndexes = [];
  const redetachmentIndexes = [];
  let hasAcceptedDetachment = false;
  let currentlyAcceptedDetached = false;
  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index];
    const separationCandidate =
      Number.isFinite(sample.separationRowY) && sample.detachedWaxMass > 0;
    if (separationCandidate) {
      if (currentDetachedRun === 0) currentDetachedStart = index;
      currentDetachedRun += 1;
      longestDetachedRun = Math.max(longestDetachedRun, currentDetachedRun);
      if (currentDetachedRun >= 3 && !currentlyAcceptedDetached) {
        if (detachedIndex < 0) detachedIndex = currentDetachedStart;
        else if (hasAcceptedDetachment) {
          redetachmentCount += 1;
          redetachmentIndexes.push(currentDetachedStart);
        }
        currentlyAcceptedDetached = true;
        hasAcceptedDetachment = true;
      }
    } else {
      if (currentlyAcceptedDetached) {
        reconnectionCount += 1;
        reconnectionIndexes.push(index);
      }
      currentDetachedRun = 0;
      currentDetachedStart = -1;
      currentlyAcceptedDetached = false;
    }
  }

  const detachedSample = samples[detachedIndex];
  const riseIndex =
    detachedIndex < 0
      ? -1
      : samples.findIndex(
          (sample, index) =>
            index > detachedIndex &&
            Number.isFinite(sample.maximumInterfaceHeight) &&
            sample.maximumInterfaceHeight >=
              detachedSample.maximumInterfaceHeight + 1 / gridHeight,
        );
  return {
    bulgeIndex,
    neckIndex,
    detachedIndex,
    riseIndex,
    longestDetachedRun,
    reconnectionCount,
    redetachmentCount,
    reconnectionIndexes,
    redetachmentIndexes,
  };
};
