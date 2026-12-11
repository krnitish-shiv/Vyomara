/** The twins' hologram point clouds: sculpted, deterministic, bounded, and different per twin. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { bustCloud, bustDistance, STRIDE } from '../src/renderer/src/features/twin-stage/hologram-geometry.ts';

test('each twin gets a deterministic cloud of surface points with unit normals, inside the bust bounds', () => {
  for (const twin of ['vyom', 'vyomara'] as const) {
    const { points: cloud, strands } = bustCloud(twin, 3000);
    assert.deepEqual(cloud, bustCloud(twin, 3000).points, 'the same twin always looks the same');
    assert.ok(strands.length / STRIDE >= 2 * 1000, `${twin}: glowing hair strands (${strands.length / STRIDE / 2} segments)`);
    const count = cloud.length / STRIDE;
    assert.ok(count > 3000, `${twin}: body, hair and dust points (${count})`);
    let hair = 0;
    for (let i = 0; i < count; i += 1) {
      const [x, y, z, nx, ny, nz, kind] = cloud.subarray(i * STRIDE, i * STRIDE + 7);
      assert.ok(Math.abs(x!) < 0.55 && y! > -0.1 && y! < 0.95 && Math.abs(z!) < 0.35, `${twin}: point ${i} in bounds`);
      assert.ok(Math.abs(Math.hypot(nx!, ny!, nz!) - 1) < 0.05, `${twin}: unit normal`);
      if (kind === 0) assert.ok(Math.abs(bustDistance({ female: twin === 'vyomara' }, x!, y!, z!)) < 0.004, 'body points lie on the surface');
      if (kind === 1) hair += 1;
    }
    assert.ok(hair > 1000, `${twin} has hair (${hair})`);
  }
});

test('the sculpt has a face: the nose stands out, the eye sockets are hollow, and Vyomara’s hair falls past the jaw', () => {
  const vyom = { female: false };
  assert.ok(bustDistance(vyom, 0, 0.5, 0.2) < 0.005, 'the nose tip is on or inside the surface');
  assert.ok(bustDistance(vyom, 0.048, 0.567, 0.175) > 0, 'an eye socket is empty space in front of the eye');
  const cloud = bustCloud('vyomara', 2000).points;
  let longHair = 0;
  for (let i = 0; i < cloud.length / STRIDE; i += 1) {
    if (cloud[i * STRIDE + 6] === 1 && cloud[i * STRIDE + 1]! < 0.35) longHair += 1;
  }
  assert.ok(longHair > 500, `strands reach below the jaw (${longHair})`);
});
