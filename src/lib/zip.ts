/** Puts files into one .zip without packing them smaller: quick, also with big files, and nothing extra is held in memory. */
const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
async function crc32(blob: Blob) {
  let c = 0xffffffff;
  for (let at = 0; at < blob.size; at += 4194304) for (const b of new Uint8Array(await blob.slice(at, at + 4194304).arrayBuffer())) c = TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
export async function makeZip(files: { name: string; blob: Blob }[]): Promise<Blob> {
  const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts: BlobPart[] = [], list: BlobPart[] = []; let at = 0, listed = 0;
  for (const f of files) {
    const name = new TextEncoder().encode(f.name), crc = await crc32(f.blob);
    // version, flags (names in UTF-8), stored, time, date, checksum, size twice, length of the name
    const common = new DataView(new ArrayBuffer(26)); [[0, 20], [2, 0x800], [4, 0], [6, time], [8, date]].forEach(([o, v]) => common.setUint16(o, v, true));
    common.setUint32(10, crc, true); common.setUint32(14, f.blob.size, true); common.setUint32(18, f.blob.size, true); common.setUint16(22, name.length, true);
    const local = new Uint8Array([0x50, 0x4b, 3, 4]); parts.push(local, common.buffer as ArrayBuffer, name, f.blob);
    const head = new Uint8Array([0x50, 0x4b, 1, 2, 20, 0]), tail = new DataView(new ArrayBuffer(14)); tail.setUint32(10, at, true);
    list.push(head, common.buffer as ArrayBuffer, tail.buffer as ArrayBuffer, name);
    at += 30 + name.length + f.blob.size; listed += 46 + name.length;
  }
  const end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, listed, true); end.setUint32(16, at, true);
  return new Blob([...parts, ...list, end.buffer as ArrayBuffer], { type: "application/zip" });
}
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
