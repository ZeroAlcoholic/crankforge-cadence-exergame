/**
 * Bluetooth SIG Cycling Speed and Cadence (CSC) Measurement (0x2A5B) Parser.
 * Pure JS, zero DOM dependencies — shared across da1605-ble-recorder.html, game engine, and node:test.
 */

export const CSC_SERVICE_UUID = 0x1816;
export const CSC_MEASUREMENT_UUID = 0x2a5b;

const FLAG_WHEEL_PRESENT = 0x01;
const FLAG_CRANK_PRESENT = 0x02;

/**
 * Convert a DataView or Uint8Array to space-separated uppercase hex string.
 * @param {DataView|Uint8Array} input
 * @returns {string}
 */
export function toHexString(input) {
  const bytes =
    input instanceof Uint8Array
      ? input
      : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    if (i > 0) out += ' ';
    out += bytes[i].toString(16).padStart(2, '0').toUpperCase();
  }
  return out;
}

/**
 * Parse a raw 0x2A5B CSC Measurement notification payload.
 * @param {DataView|Uint8Array|ArrayBuffer} payload
 * @returns {{
 *   valid: boolean,
 *   error?: string,
 *   hex: string,
 *   flags?: number,
 *   hasWheel?: boolean,
 *   hasCrank?: boolean,
 *   wheelRevs?: number|null,
 *   wheelTime1024?: number|null,
 *   crankRevs?: number|null,
 *   crankTime1024?: number|null
 * }}
 */
export function parseCscMeasurement(payload) {
  let view;
  if (payload instanceof DataView) {
    view = payload;
  } else if (payload instanceof Uint8Array) {
    view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  } else if (payload instanceof ArrayBuffer) {
    view = new DataView(payload);
  } else {
    return { valid: false, error: 'Unsupported payload type', hex: '' };
  }

  const hex = toHexString(view);
  if (view.byteLength < 1) {
    return { valid: false, error: 'Empty payload', hex };
  }

  const flags = view.getUint8(0);
  const hasWheel = (flags & FLAG_WHEEL_PRESENT) !== 0;
  const hasCrank = (flags & FLAG_CRANK_PRESENT) !== 0;

  let offset = 1;
  let wheelRevs = null;
  let wheelTime1024 = null;
  let crankRevs = null;
  let crankTime1024 = null;

  if (hasWheel) {
    if (view.byteLength < offset + 6) {
      return { valid: false, error: 'Truncated wheel data', hex, flags };
    }
    wheelRevs = view.getUint32(offset, true);
    wheelTime1024 = view.getUint16(offset + 4, true);
    offset += 6;
  }

  if (hasCrank) {
    if (view.byteLength < offset + 4) {
      return { valid: false, error: 'Truncated crank data', hex, flags };
    }
    crankRevs = view.getUint16(offset, true);
    crankTime1024 = view.getUint16(offset + 2, true);
    offset += 4;
  }

  return {
    valid: true,
    hex,
    flags,
    hasWheel,
    hasCrank,
    wheelRevs,
    wheelTime1024,
    crankRevs,
    crankTime1024,
  };
}

/**
 * Encode a synthetic 0x2A5B crank-only packet (for simulator & unit tests).
 * @param {number} crankRevs uint16
 * @param {number} crankTime1024 uint16
 * @returns {DataView}
 */
export function encodeCscCrankPacket(crankRevs, crankTime1024) {
  const buf = new ArrayBuffer(5);
  const view = new DataView(buf);
  view.setUint8(0, FLAG_CRANK_PRESENT);
  view.setUint16(1, crankRevs & 0xffff, true);
  view.setUint16(3, crankTime1024 & 0xffff, true);
  return view;
}
