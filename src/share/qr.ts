/**
 * Browser-local QR code rendering for the Share menu. No backend or external
 * QR service is ever contacted; the QR code is generated entirely in the
 * client from the canonical share URL.
 *
 * The implementation wraps `qrcode-generator` (MIT, zero runtime
 * dependencies), which auto-selects the smallest QR version that fits the
 * payload at error-correction level M. A URL that cannot fit in any QR
 * version raises {@link QrCapacityError}.
 */

import qrcode from "qrcode-generator";

/** Raised when the text cannot be encoded in any QR version. */
export class QrCapacityError extends Error {
  constructor() {
    super("The link is too long to encode as a QR code.");
    this.name = "QrCapacityError";
  }
}

/** Raised when QR generation fails for a reason other than capacity. */
export class QrGenerationError extends Error {
  constructor(message = "The QR code could not be generated.") {
    super(message);
    this.name = "QrGenerationError";
  }
}

/**
 * Maps a raw QR library failure to either a capacity error or a generic
 * generation error. `qrcode-generator` signals capacity overflow with the
 * string `"code length overflow. (…)"`; every other failure is treated as a
 * generic generation problem rather than misreported as "too long".
 */
export const classifyQrError = (error: unknown): Error => {
  if (typeof error === "string" && error.startsWith("code length overflow")) {
    return new QrCapacityError();
  }
  return new QrGenerationError();
};

/**
 * Renders `text` as an inline, scalable SVG string. Auto-selects the QR
 * version and uses error-correction level M. Throws {@link QrCapacityError}
 * when `text` exceeds the maximum QR capacity, and
 * {@link QrGenerationError} for any other generation failure.
 */
export const createQrSvg = (
  text: string,
  options: { cellSize?: number; margin?: number } = {},
): string => {
  const { cellSize = 4, margin = 2 } = options;
  try {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize, margin, scalable: true });
  } catch (error) {
    throw classifyQrError(error);
  }
};

/**
 * True when `hostname` is a loopback address that other devices cannot
 * normally reach (localhost, 127.x.x.x, or ::1). The caller can use this to
 * warn that a reachable LAN IP or hostname is required for cross-device use.
 */
export const isLoopbackHostname = (hostname: string): boolean => {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    normalized === "localhost" ||
    normalized === "::1" ||
    normalized.startsWith("127.")
  );
};
