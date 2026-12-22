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
  ['logo-icon.png', 'fb59c44f09ff1b0be9985451ace9ed7d6d00dc716c780013c036edd2277bea0a'],
  ['logo-icon-transparent.png', 'd23169e998f8fb0729f8a7d9b3d257429f77daa1ab94a89447d4dcab94b14636'],
  ['logo-full.png', '8939076922da9a9638c752d731fdaea25c98a4e0cf02a955bbd61028e5a1f6fe'],
  ['logo-full-transparent.png', 'd4b34cce9749f17f213ef63e187468454ea6af15d4326de358b89f262622547f'],
  ['og-image.png', '8a62ed7f65da33e15e3180e6758c9295ac8603960bdb3f4b0235a16e981e161b'],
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
