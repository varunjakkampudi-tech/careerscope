import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Brand photographs travel as tracked base64 text twins (*.jpg.b64) so
// text-only snapshot pushes carry the exact bytes; decoded JPEGs are
// generated local/build artefacts (gitignored), regenerated here before
// every dev/build run and verified against pinned digests.
const assets = [
  ['hero-mountains.jpg', 'b9b9d8bffa38e23e2765c4614cf9a4a1ff19bb95b09d53b5473d2a8499aff15f'],
  ['landing-team.jpg', 'b59fd029cbe847a81518b0a1c2ad9207cf3a51a8458248770832d97df4ba48c8'],
  ['landing-resume.jpg', 'bb183682d79bd1ac3340f27a67e73ff3205f0d79727082c6092e9e854f4c20ad'],
  ['landing-interview.jpg', 'd5301fc829cbc18dc9f9b1a5ef4c3716145d0e6d5b21d364b1490717ac7e5c38'],
  ['landing-focus.jpg', 'd0a150f2b38f07fdd1d94dc77ed980a3a8fb3e8ed8ff5a9b6bf999e06a85c1cf'],
  ['logo-icon.png', '5881b726ea106e7231237e7e4566eb74cb62abc705f300aa539d9abf6428fa29'],
  ['logo-icon-transparent.png', 'c45a9cced3349694ccbeaee72ab71656b3dca8e4fc9346318b1fd0144837caa5'],
  ['logo-full.png', 'd9e43d0ce30c515f4040526f1a5017404df691238fb55d666591d8eb7e23675b'],
  ['logo-full-transparent.png', 'dfaa492ad8e30d7bf47bf24aedabf5e13a77b69dad94d6f016b7475ab238b77d'],
  ['og-image.png', 'e3f82f2beba68db447ad4538a997cacf747ca4330f707d70e9ce22866b970219'],
];
export async function decodeBrandAssets(root) {
  for (const [name, sha256] of assets) {
    const encoded = await readFile(join(root, 'public', 'brand', `${name}.b64`), 'utf8');
    const decoded = Buffer.from(encoded.replace(/\s+/g, ''), 'base64');
    const digest = createHash('sha256').update(decoded).digest('hex');
    if (digest !== sha256) throw new Error(`${name}.b64 digest mismatch`);
    await writeFile(join(root, 'public', 'brand', name), decoded);
  }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await decodeBrandAssets(process.cwd());
}
