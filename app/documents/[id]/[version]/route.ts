import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getDocumentDownload } from "@/lib/db/documents";
import { contentDisposition, DOWNLOAD_CSP } from "@/lib/documents";

// Downloading one version of a document (ticket 42; ARCHITECTURE.md §10.9,
// §16, D29). Any signed-in, active user.
//
// The stored bytes are always sent as a download, never shown in the app:
// `Content-Disposition: attachment`, the stored media type (worked out from
// the file's bytes at upload), `X-Content-Type-Options: nosniff`, and a CSP
// that sandboxes the response and allows it nothing, so even a file a browser
// chose to open could not run script or reach the app. next.config.ts sets
// the same CSP for /documents/*. Not cached anywhere: documents are private.

export async function GET(_request: Request, { params }: RouteContext<"/documents/[id]/[version]">): Promise<Response> {
  // Signed-in, active accounts only (§10.6). Always first, outside any try.
  await requireUser();
  const { id, version } = await params;
  // Checks the ID and version itself; a malformed one is not found, as is a
  // missing version or a document on an archived parcel.
  const file = await getDocumentDownload(id, version);
  if (!file) notFound();
  return new Response(new Uint8Array(file.content), {
    status: 200,
    headers: {
      "Content-Type": file.mediaType,
      "Content-Length": String(file.content.byteLength),
      "Content-Disposition": contentDisposition(file.filename),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": DOWNLOAD_CSP,
      "Cache-Control": "private, no-store",
      // The SHA-256 stored at upload, so a download can be checked.
      "X-Content-SHA256": file.sha256,
    },
  });
}
