// Tiny sample files for the document tests (ticket 42). Built in memory: no
// sample document is ever committed (ARCHITECTURE.md §10.9; check:files).

/** A valid 1×1 PNG. */
export function tinyPng(): Uint8Array {
  return Uint8Array.from(
    Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"),
  );
}

/** A minimal PDF: its header, one empty object and the end marker. */
export function tinyPdf(text = "sample"): Uint8Array {
  return new TextEncoder().encode(`%PDF-1.4\n% invented sample: ${text}\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n`);
}

/** The start and end markers of a JPEG, around a few bytes. */
export function tinyJpeg(): Uint8Array {
  return Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
}

/** An HTML page, which no name can make an allowed file. */
export function htmlPage(): Uint8Array {
  return new TextEncoder().encode("<!doctype html><script>alert(1)</script>");
}

/** A PNG padded with zeros to `size` bytes. */
export function pngOfSize(size: number): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set(tinyPng().subarray(0, Math.min(size, 8)));
  return bytes;
}
