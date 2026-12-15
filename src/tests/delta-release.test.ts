import { createHash } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { fetchReleaseBytes, latestRelease, type ReleaseFetch } from '../main/update/github-release';

const base = 'https://github.com/tyro668/sophron-cowork-desktop/releases';
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });
const sha = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

it('publishes delta asset metadata only when both manifest and pack checksums exist', async () => {
  const version = '10.2.0';
  const installer = `sophron-cn-${version}-mac-arm64.dmg`;
  const manifest = `sophron-cn-${version}-mac-arm64.delta.json.gz`;
  const pack = `sophron-cn-${version}-mac-arm64.delta.pack`;
  const sums = [
    `${sha('installer')}  ${installer}`,
    `${sha('manifest')}  ${manifest}`,
    `${sha('pack')}  ${pack}`,
  ].join('\n');
  const transport = vi
    .fn<ReleaseFetch>()
    .mockResolvedValueOnce(redirect(`${base}/tag/v${version}`))
    .mockResolvedValueOnce(redirect('https://release-assets.githubusercontent.com/sums'))
    .mockResolvedValueOnce(new Response(sums));
  const asset = await latestRelease('10.1.0', 'mac-arm64.dmg', transport);
  expect(asset).toEqual({
    version,
    name: installer,
    sha256: sha('installer'),
    delta: {
      manifest: { name: manifest, sha256: sha('manifest') },
      pack: { name: pack, sha256: sha('pack') },
    },
  });
});

it('omits delta metadata for Linux installers and releases without delta checksums', async () => {
  const sums = `${sha('deb')}  sophron-cn-10.2.0-linux-x64.deb`;
  const transport = vi
    .fn<ReleaseFetch>()
    .mockResolvedValueOnce(redirect(`${base}/tag/v10.2.0`))
    .mockResolvedValueOnce(redirect('https://release-assets.githubusercontent.com/sums'))
    .mockResolvedValueOnce(new Response(sums));
  const asset = await latestRelease('10.1.0', 'linux-x64.deb', transport);
  expect(asset?.delta).toBeUndefined();
});

it('fetches an exact byte range and validates the response length and checksum', async () => {
  const payload = Buffer.from('0123456789');
  const transport = vi.fn<ReleaseFetch>().mockResolvedValueOnce(
    new Response(payload.subarray(2, 5), {
      status: 206,
      headers: { 'content-length': '3' },
    })
  );
  await expect(
    fetchReleaseBytes('10.2.0', 'pack', {
      range: { start: 2, end: 4 },
      maxBytes: 3,
      timeout: 1000,
      fetcher: transport,
    })
  ).resolves.toEqual(Buffer.from('234'));
  expect(transport.mock.calls[0][1].headers).toEqual({ Range: 'bytes=2-4' });

  transport.mockResolvedValueOnce(new Response('full', { status: 200 }));
  await expect(
    fetchReleaseBytes('10.2.0', 'pack', {
      range: { start: 0, end: 2 },
      maxBytes: 4,
      timeout: 1000,
      fetcher: transport,
    })
  ).rejects.toThrow('Range not supported');

  transport.mockResolvedValueOnce(new Response('abc', { status: 200 }));
  await expect(
    fetchReleaseBytes('10.2.0', 'manifest', {
      sha256: '0'.repeat(64),
      maxBytes: 10,
      timeout: 1000,
      fetcher: transport,
    })
  ).rejects.toThrow('checksum mismatch');
});
