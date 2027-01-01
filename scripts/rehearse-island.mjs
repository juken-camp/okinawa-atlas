// Used only by the disposable integrated build. Reject any unexpected
// host shape instead of silently running with two different height fields.
const sampler = "function height(x: number, z: number)";
const prepare = "const island = makeIsland(ride.area, scene, samples);";
const awaitIsland = "const terrain = await island;";
const direct = "const terrain = await makeIsland(ride.area, scene, samples);";
const cancel = "if (ended) return;";

export function attachReserve(code) {
  const parallel = code.includes(prepare);
  const ready = parallel ? awaitIsland : direct;
  const required = parallel ? [sampler, prepare, ready] : [sampler, ready];
  if (
    code.includes(parallel ? direct : awaitIsland) ||
    code.match(/\bmakeIsland\s*\(/g)?.length !== 1 ||
    required.some((fragment, i) =>
      code.split(fragment).length !== 2 ||
      (i && code.indexOf(fragment) < code.indexOf(required[i - 1]))
    ) ||
    !code.slice(code.indexOf(ready) + ready.length).trimStart().startsWith(cancel)
  ) throw Error("Geometry of the scene startup changed");

  // Keep the existing abort after the second await. The first check avoids
  // starting I/O if the user closed the ride during the island fetch.
  return code
    .replace(sampler, "function rawHeight(x: number, z: number)")
    .replace(ready, ready + `
  ${cancel}
  const height = ride.pilot ? rawHeight : await unified(
    rawHeight, ride.area, ride.route.path.map(({lon, lat}) => project(lon, lat))
  );
  console.info("road-lab height",height===rawHeight?"fallback":"active");`);
}
