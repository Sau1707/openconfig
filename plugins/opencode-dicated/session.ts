export { parseMessage, type Message, type Status } from "./desktop/protocol"

export function decodePCM(bytes: Buffer) {
  // Adapted from Uncode (Apache-2.0).
  return Float32Array.from(
    { length: Math.floor(bytes.length / 2) },
    (_, index) => bytes.readInt16LE(index * 2) / 32768,
  )
}
