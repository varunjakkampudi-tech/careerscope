import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The dashboard hero photograph travels as a tracked base64 text twin
// (hero-mountains.jpg.b64) so text-only snapshot pushes carry the exact
// bytes; the decoded JPEG is a generated local/build artefact (gitignored),
// regenerated here before every dev/build run and verified against the
// pinned digest so a corrupted twin fails the build instead of shipping.
const heroSha256 = 'b9b9d8bffa38e23e2765c4614cf9a4a1ff19bb95b09d53b5473d2a8499aff15f';

export async function decodeBrandAssets(root) {
  const encodedPath = join(root, 'public', 'brand', 'hero-mountains.jpg.b64');
  const decodedPath = join(root, 'public', 'brand', 'hero-mountains.jpg');
  const encoded = await readFile(encodedPath, 'utf8');
  const decoded = Buffer.from(encoded.replace(/\s+/g, ''), 'base64');
  const digest = createHash('sha256').update(decoded).digest('hex');
  if (digest !== heroSha256) {
    throw new Error(
      `hero-mountains.jpg.b64 decoded digest ${digest} does not match the pinned digest`,
    );
  }
  await writeFile(decodedPath, decoded);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await decodeBrandAssets(process.cwd());
}
