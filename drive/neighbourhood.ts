import {skirt,type Apron} from "./plinth.ts";
import { decodeLights, nearbyLights, lightPose, type Aim } from "./lamp-bearing.ts";
import lampFaces from "./lamp-facing.json";
import {shelter} from "./open-sided.ts";
import type { LobbyScreen } from "./entrance-court.ts";
import { regionalHeight } from "./settlements.ts";
import { farmGroup, structure } from "./structure-use.ts";
import { hedgeSites } from "./shrub-sites.ts";
import { understory } from "./understory.ts";
import { crownBase } from "./enclosure.ts";
import { mappedStops, stopSites } from "./stop-placements.ts";
import { stopSigns } from "./stop-signs.ts";
import { walkingLine } from "./walk-flow.ts";
import { walkingRoom } from "./walk-yield.ts";
import { routeStyle } from "./flow";
import { supportSurface } from "./footing.ts";
import { roadGrade } from "./verge";
import { loadFleet, parkFleet } from "./park-fleet";
import { parkedPose } from "./parked-pose";
import type { LandLevel } from "./land-contact";
import { walkLift } from "./walk-height.ts";
import { bridgeRails } from "./bridge";
import { footTraffic, footfall, passOffset } from "./street-life";
import { BRIDGE, NO_WALK } from "./street-profile";
import { plotWalls } from "./plot-wall";
import { nearPlots } from "./plot-layer";
import { applyShore, shoreStudy } from "./shore-material";
import { serviceLines } from "./service-lines";
import { bakeSkyline } from "./skyline";
import type { MirrorWall } from "./reflection-grid.ts";
import { localSky } from "./block-light.ts";
import { blockSurvey } from "./block-survey.ts";
import { roadSurvey } from "./road-areas";
import { gardens } from "./courtyard";
import { gardenBed, type Entrance, type Survey } from "./setback";
import { appearance } from "./frontage";
import { buildingSeed, elevation, shellHeight } from "./elevations";
import { galleryType, planterShelf, unitSite } from "./gallery-plan";
import { mountUnit } from "./split-system";
import { roofFinish } from "./roof-finish";
import { roofPlan } from "./roof-pitch";
import { roofSite } from "./rooftop";
import { nearRoot, rootSite, type Root } from "./root-contact";
import { bakeContact } from "./daylight";
import { parkingPlans, wheelStop, type ParkFrame, type ParkingLookup } from "./parking-layout";
import { entryLight, type EntryLight } from "./entry-light";
import type { Porch } from "./porch-light";
import type { RoomShell } from "./window-wash";
import { registerPorches } from "./emitters";
import { vegetationAt, coverAt, landRevision } from "./relief";
import { protectedLand } from "./cover";
import { wildPlants } from "./wild";
import { loadMeadow, plantEye } from "./meadow";
import * as T from "three";
import { preparing, streetImage } from "./drive-assets";
import { loadPlaces, points } from "../explore.ts";
import { packed } from "../locality.ts";
import { wet } from "./light";
import { amenityRows } from "../amenity-data.ts";
import { fixtureMaterials, furnish } from "./furniture";
import {
  fixtureIndex,
  nearbyFixtures,
  fittedFixtures,
} from "./furniture-sites.ts";
import { props } from "./props";
import { Batch } from "./palm";
import { motion } from "./window-motion.ts";
import { pedestrians, loadActors } from "./pedestrians";
import { shopfronts } from "./shopfront";
import { storeAt, entranceOn, doorwayStrip } from "./store-survey.ts";
import { fitFront, displayLamps } from "./storefront-plan.ts";
import { produce } from "./produce";
import pages from "./wayside.json";
import {
  treeLines,
  plantingClearance,
  type WaysideRow as Row,
} from "./tree-lines.ts";
type V = [number, number, number];
type Road = (t: number) => T.Vector3;
type Ground = (x: number, z: number) => number;
const unit = 69;
// Reuse the same GPU buffers across legs and mode switches.
let stops: ReturnType<typeof mappedStops> | undefined;
// Keep public institutions free of decorative domestic entrances. Shop
// categories come only from the independently validated building survey.
let institutions: { x: number; z: number }[] | undefined;
const cache = new Map<string, Promise<Row[]>>();
const lampAims = new WeakMap<Row, Aim>();
const lampRecords: Record<string, (number | string)[]> = lampFaces;
function streetPage(key: string) {
  if (!cache.has(key)) {
    cache.set(
      key,
      packed<Row[]>("wayside/" + key).then((rows) => {
        for (const [row, aim] of decodeLights(rows, lampRecords[key]))
          lampAims.set(row, aim);
        return rows;
      }).catch(() => []),
    );
    if (cache.size > 8) cache.delete(cache.keys().next().value!);
  }
  return cache.get(key)!;
}
function clean(group: T.Group, keep?: (material: T.Material) => boolean) {
  group.traverse((obj) => {
    if (obj instanceof T.Mesh) {
      obj.geometry.dispose();
      if (!keep?.(obj.material)) obj.material.dispose();
      if (obj instanceof T.InstancedMesh) obj.dispose();
    }
  });
  group.clear();
}

export function neighbourhood(
  scene: T.Scene,
  height: Ground,
  redraw: () => void,
) {
  const root = new T.Group(),
    fixed = new T.Group(),
    market = new T.Group(),
    moving = new T.Group(),
    plants = new T.Group();
  scene.add(root, plants);
  root.scale.setScalar(1 / unit);
  root.add(fixed, moving, market);
  const yard = gardens(root, redraw);
  const indirect = localSky(redraw);
  const surveyLight = blockSurvey();
  const enamel = stopSigns();
  const finishes = fixtureMaterials(redraw, wet);
  let dirty = true,
    alive = true,
    last = "",
    previous: Road | undefined,
    localRows: Row[] = [];
  const refresh = () => {
    if (alive) {
      dirty = true;
      redraw();
    }
  };
  for (const name of ["grove", "foliage"])
    streetImage("street/" + name + ".webp", "transparent", redraw);
  // Optional small blade models must never block the first street frame.
  let herbs: Awaited<ReturnType<typeof loadMeadow>> = [];
  void loadMeadow().then((plants) => {
    if (!alive || !plants.length) return;
    herbs = plants;
    refresh();
  });
  // Not a dependency of the first frame. The same fixed OSM catalogue
  // serves the ordinary search without loading the 3D renderer.
  let furnishings: ReturnType<typeof fixtureIndex> = [];
  let legacySeats = false;
  void amenityRows()
    .then((records) => {
      if (!alive) return;
      furnishings = fixtureIndex(records);
      refresh();
    })
    .catch(() => {
      if (!alive) return;
      legacySeats = true;
      refresh();
    });
  const trees = props(plants, "tree", refresh),
    lamps = props(plants, "street/road-lamp", refresh);
  // Use the second already packed island tree only when the nearby
  // estimates call for a broad crown. Isolated routes need not load it.
  let broad: ReturnType<typeof props> | undefined;
  const survey = roadSurvey(refresh);
  let parking: ParkingLookup | undefined;
  let requestedParking = false;
  let fleet: ReturnType<typeof parkFleet> | undefined;
  let parkingFrame: ParkFrame | undefined;
  const parkedCars = props(plants, "street/kei", refresh, true);
  const parkedHatch = props(plants, "street/hatch", refresh, true);
  const roofProps = {
    reservoir: props(plants, "street/reservoir", refresh),
    condenser: props(plants, "street/condenser", refresh),
    solar: props(plants, "street/solar", refresh),
  };
  let animate: ReturnType<typeof pedestrians> | undefined;
  let fruit: Awaited<ReturnType<typeof produce>> | undefined;
  const circle = document.createElement("canvas");
  circle.width = circle.height = 48;
  const ctx = circle.getContext("2d")!,
    gradient = ctx.createRadialGradient(24, 24, 0, 24, 24, 24);
  gradient.addColorStop(0, "#fff");
  gradient.addColorStop(1, "#fff0");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 48, 48);
  const contact = new T.MeshBasicMaterial({
    map: new T.CanvasTexture(circle),
    color: 0x201c22,
    transparent: true,
    depthWrite: false,
  });
  const people = Array.from({ length: 4 }, (_, i) =>
    streetImage("kokusai/walker" + i + ".webp", "transparent", redraw),
  );
  const doors = streetImage("entrances.webp", "#acafa9", redraw);
  preparing(
    loadActors()
      .then((data) => {
        if (!alive) return;
        animate = pedestrians(
          moving,
          () => 0,
          () => 0,
          () => false,
          contact,
          data,
          people,
          (model, phase, pose, color) =>
            motion.walker(model, phase, pose, color, ox, oz),
          redraw,
        );
        moving.children.at(-1)!.renderOrder = 12;
        refresh();
      })
      .catch(() => {}),
  );
  preparing(
    loadPlaces()
      .then(() => {
        stops ??= mappedStops(points);
        institutions ??= points
          .filter((p) => ["学校", "病院", "公共施設"].includes(p.kind))
          .map((p) => ({
            x: (((180 + p.lon) / 360) * 2048 - 1752) * 256 * unit,
            z:
              ((1 - Math.asinh(Math.tan((p.lat * Math.PI) / 180)) / Math.PI) *
                1024 -
                868) *
              256 *
              unit,
          }));
        refresh();
      })
      .catch(() => {}),
  );
  const terrain = nearPlots(refresh);
  let localPlots: ReturnType<typeof terrain.update> | undefined;
  let noFixtures: ReturnType<typeof protectedLand> | undefined;
  let cultivation: T.Vector2[][] = [];
  let localBuildings: { u: number; v: number }[] = [];
  const lampsNear: { u: number; v: number }[] = [];

  let pageRevision = 0;
  let request = "",
    fruitStarted = false;
  function startMarket() {
    if (fruitStarted) return;
    fruitStarted = true;
    produce(
      async (path) => streetImage(path.slice(2), "#755641", redraw),
      market,
    )
      .then((model) => {
        if (!alive) {
          clean(market);
          return;
        }
        fruit = model;
        refresh();
      })
      .catch(() => clean(market));
  }
  function requestPages(x: number, z: number) {
    const ids: string[] = [];
    for (
      let i = Math.floor((x - 600) / 8832);
      i <= Math.floor((x + 600) / 8832);
      i++
    )
      for (
        let j = Math.floor((z - 600) / 8832);
        j <= Math.floor((z + 600) / 8832);
        j++
      ) {
        const k = 3504 + i + "-" + (1736 + j);
        if (pages.includes(k)) ids.push(k);
      }
    const key = ids.join(",");
    if (request === key) return;
    request = key;
    preparing(Promise.all(ids.map(streetPage))).then((result) => {
      if (request === key && alive) {
        localRows = result.flat();
        pageRevision++;
        refresh();
        // Water and structures are usable immediately. The small shared
        // finish catalogue may arrive on a slow connection, or never.
        if (!localRows.some(r => r[0] === "coast")) return;
        void shoreStudy().then((table) => {
          if (!alive || request !== key || !table) return;
          let changed = false;
          for (let i = 0; i < ids.length; i++)
            if (applyShore(ids[i], result[i], table)) changed = true;
          if (changed) {
            localRows = result.flat();
            pageRevision++;
            refresh();
          }
        });
      }
    });
  }
  const admit = footTraffic();
  const occupied: number[] = [];
  const passage = walkingRoom();
  const habitat = (x: number, z: number) =>
    coverAt((x + ox) / unit, (z + oz) / unit);
  let ox = 0,
    oz = 0,
    fronts = 0,
    homes = 0;
  const roots: number[] = [];
  const walls: number[] = [],
    obstacles: number[] = [];
  function blocked(x: number, z: number, r: number) {
    for (let j = 0; j < walls.length; j += 4) {
      const a = walls[j],
        b = walls[j + 1],
        u = walls[j + 2] - a,
        v = walls[j + 3] - b;
      const t = T.MathUtils.clamp(
        ((x - a) * u + (z - b) * v) / (u * u + v * v || 1),
        0,
        1,
      );
      if ((x - a - u * t) ** 2 + (z - b - v * t) ** 2 < r * r) return true;
    }
    for (let j = 0; j < obstacles.length; j += 2)
      if ((x - obstacles[j]) ** 2 + (z - obstacles[j + 1]) ** 2 < r * r)
        return true;
    return false;
  }
  const ground = (x: number, z: number) =>
    height((x + ox) / unit, (z + oz) / unit) * unit;
  function detail(
    revision: number,
    local: Iterable<T.Mesh>,
    more: Iterable<T.Mesh>,
    cam: T.Camera,
    canvas: HTMLCanvasElement,
    at: Road,
    length: number,
    t: number,
    g: T.BufferGeometry,
    seconds: number,
    gridLevel?: LandLevel,
  ) {
    const cx = cam.position.x * unit,
      cz = cam.position.z * unit,
      station = length * t;
    plantEye.value.copy(cam.position);
    requestPages(cx, cz);
    const areas = survey(cx, cz);
    const widths = g.getAttribute("roadWidth"),
      count = widths.count / 2 - 1;
    const key = [
      revision,
      landRevision,
      Math.floor(cx / 42),
      Math.floor(cz / 42),
      (widths as T.BufferAttribute).version,
    ].join(":");
    const sample = (m: number) => {
      const t = m / length,
        p = at(t),
        f = at(t + 1 / length)
          .sub(at(t - 1 / length))
          .normalize();
      const k = T.MathUtils.clamp(Math.round(t * count), 0, count);
      return {
        m,
        x: p.x * unit - ox,
        z: p.z * unit - oz,
        dx: f.x,
        dz: f.z,
        y: g.userData.deck(t) * unit,
        w: widths.getX(2 * k),
        under: g.userData.under[k],
        tags: g.userData.tags[k] as number,
      };
    };
    if (dirty || previous !== at || last !== key) {
      dirty = false;
      if (previous !== at) parkingFrame = undefined;
      previous = at;
      last = key;
      ox = Math.round(cx);
      oz = Math.round(cz);
      root.position.set(ox / unit, 0, oz / unit);
      clean(fixed, finishes.owns);
      trees.clear();
      broad?.clear();
      lamps.clear();
      for (const model of Object.values(roofProps)) model.clear();
      let rooftops = 0, splitUnits = 0, deckUnits = 0;
      fruit?.reset();
      walls.length = obstacles.length = fronts = homes = 0;
      const trim = new Batch(),
        barriers: number[] = [];
      const boundary = (a: V, b: V) => {
        walls.push(a[0], a[2], b[0], b[2]);
        barriers.push(
          (a[0] + ox) / unit,
          (a[2] + oz) / unit,
          (b[0] + ox) / unit,
          (b[2] + oz) / unit,
        );
      };
      fixed.userData.walkWalls = barriers;
      const road: ReturnType<typeof sample>[] = [];
      for (
        let i = Math.max(0, Math.floor((station - 210) / 3));
        i * 3 <= Math.min(length, station + 210);
        i++
      )
        road.push(sample(i * 3));
      if (!road.length) road.push(sample(station));
      function nearest(x: number, z: number) {
        let distance = Infinity,
          p = road[0];
        for (const q of road) {
          const d = (x - q.x) ** 2 + (z - q.z) ** 2;
          if (d < distance) {
            p = q;
            distance = d;
          }
        }
        return { ...p, d: Math.sqrt(distance) };
      }
      // The ground around a stop can be lowered relative to the DEM.
      // Only fit street-facing details to it. The original roof datum stays put.
      let samples = 0;
      const land: LandLevel = (x, z) => {
        const y = gridLevel?.(ox + x, oz + z);
        if (y !== undefined) samples++;
        return y;
      };
      const frontGround = (x: number, z: number, q = nearest(x, z)) =>
        q.under ? ground(x, z) : (land(x, z) ?? roadGrade(ground(x, z), q));
      const nearby = (institutions ?? []).filter(
        (p) => Math.abs(p.x - ox) < 170 && Math.abs(p.z - oz) < 170,
      );
      let displaySources = 0;
      const fitted = { exact: 0, overlap: 0, point: 0, parapet: 0, mapped:0 };
      const entries: Entrance[] = [];
      const porches: EntryLight[] = [];
      const entrances: Porch[] = [], roomShells: RoomShell[] = [];
      const beds: T.Vector2[][] = [];
      const aprons: Apron[] = [];
      const shelves: Parameters<typeof yard.shelf>[0][] = [];
      let retail: ReturnType<typeof shopfronts> | undefined;
      const limit = innerWidth < 800 ? 78 : 103;
      const blocks = [...local, ...more];
      const buildings = blocks.flatMap((m) =>
        (m.userData.footprints as number[][]).map((b) => ({
          b,
          x: m.position.x * unit - ox,
          z: m.position.z * unit - oz,
        })),
      );
      const near = buildings.filter(
        ({ b, x, z }) =>
          Math.hypot((b[1] * unit) / 128 + x, (b[2] * unit) / 128 + z) <
          limit + 33,
      );
      // Allocate limited instance slots to nearby buildings first.
      const metres = unit / 128;
      const distance = ({ b, x, z }: (typeof near)[number]) =>
        (b[1] * metres + x) ** 2 + (b[2] * metres + z) ** 2;
      const sites = [] as {
        mirror: MirrorWall;
        ring: T.Vector2[];
        y: number;
        b: number[];
        d: number;
      }[];
      for (const { b, x: dx, z: dz } of near) {
        // Keep the plot reserved below. A canopy does not enclose a room,
        // reflect windows, block the horizon like a wall, or have a door.
        if (shelter(b)) continue;
        const ring: T.Vector2[] = [];
        for (let j = 1; j < b.length; j += 2)
          ring.push(
            new T.Vector2(
              dx + (b[j] * unit) / 128,
              dz + (b[j + 1] * unit) / 128,
            ),
          );
        const sign = T.ShapeUtils.isClockWise(ring) ? -1 : 1;
        const use = structure(b);
        if (use?.kind === 1) beds.push(ring);
        const height = shellHeight(regionalHeight(b));
        const floor = ground(ring[0].x, ring[0].y);
        const roof = floor + (use?.height ?? height);
        const rise = roofPlan(b)?.rise ?? 0;
        const seed = buildingSeed(b);
        const face = appearance(b, seed);
        const store = !use && !face.industrial ? storeAt(b) : undefined;
        const mirror = {
          ring, sign, seed, style: face, height: use?.height ?? height,
          rise, floor, kind: use?.kind,
        };
        if (!use && !face.industrial) roomShells.push(mirror);
        const porch = !use && entryLight(ring, sign, face, seed, height);
        if (porch) {
          porches.push(porch);
          // Use the same floor plane as the detailed shell. Steep lots and
          // buried entrances must not flood the opposite bank with light.
          if (Math.abs(floor - ground(porch.x, porch.z)) < 1.55)
            entrances.push({ ...porch, x: porch.x + ox, z: porch.z + oz, y: floor + 2.23 });
        }
        sites.push({
          ring, mirror,
          y: roof,
          b,
          d: distance({ b, x: dx, z: dz }),
        });
        const center = ring
          .reduce((a, b) => a.add(b), new T.Vector2())
          .multiplyScalar(1 / ring.length);
        let longest = 0, longestEdge = 0;
        let best = -Infinity,
          edge:
            | {
                x: number;
                z: number;
                w: number;
                y: number;
                index: number;
                width: number;
                angle: number;
                clear: number;
              }
            | undefined;
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i],
            c = ring[(i + 1) % ring.length],
            metres = a.distanceTo(c);
          if (metres > longest) {
            longest = metres;
            longestEdge = i;
          }
          walls.push(a.x, a.y, c.x, c.y);
          if(use)continue;
          if (!face.industrial && !face.schoolArea && !store && height >= 2.45) {
            const strip = skirt(a, c, sign, seed + i * 131, i === face.edge,
                               face.entrance === 2, porch || undefined);
            if (strip) aprons.push(strip);
          }
          if (store && !entranceOn(store, i, face.edge)) continue;
          const anchored = store?.anchor !== undefined;
          const strip = store && anchored ? doorwayStrip(store,ring,sign) : undefined;
          if (anchored && !strip) continue;
          const width = strip?.width ?? metres;
          if (width < 3.2 || width > 65) continue;
          const x = strip?.x ?? (a.x + c.x) * 0.5,
            z = strip?.z ?? (a.y + c.y) * 0.5;
          if (x * x + z * z > limit * limit) continue;
          const q = nearest(x, z);
          if (q.under || q.d > 34 || q.d < q.w * 0.5 + 1.3) continue;
          const nx = strip?.nx ?? (sign * (c.y - a.y)) / width,
            nz = strip?.nz ?? (sign * (a.x - c.x)) / width;
          const toward = ((q.x - x) * nx + (q.z - z) * nz) / q.d;
          if (toward < 0.55) continue;
          const score = width * 0.12 + toward * 10 - q.d;
          if (score <= best) continue;
          const w = Math.min(width - 0.12, store ? 15.4 : 13);
          const clear = Math.min(
            ...[-0.5, 0, 0.5].map((f) => {
              const k = nearest(x + nz * w * f, z - nx * w * f);
              return k.d - k.w / 2 - (k.w < 2.6 ? 0.36 : 1.86);
            }),
          );
          if (clear < 0.47) continue;
          edge = {
            index: i,
            width,
            x,
            z,
            w,
            angle: Math.atan2(nx, nz),
            clear,
            y: frontGround(x, z, q),
          };
          best = score;
        }
        if (!edge) continue;
        const { x, z, w, angle, clear, y } = edge,
          C = Math.cos(angle),
          S = Math.sin(angle);
        const pos = (u: number, v: number, k: number): V => [
          x + C * u + S * k,
          y + v,
          z - S * u + C * k,
        ];
        const envelope = height - rise;
        const base = roof - height - y;
        const top = base + envelope;
        const civic = nearby.some((p) =>
          (p.x - ox - center.x) ** 2 + (p.z - oz - center.y) ** 2 <
          Math.min(15, w * 0.5 + 5) ** 2,
        );
        const level = (u: number) => frontGround(x + C * u, z - S * u);
        const plan = store && fronts < 18 && fitFront(
          store, seed, w, clear, top, level, (f) => {
            if (f.kind === "fruit") startMarket();
            retail ??= shopfronts(
              doors, fixed, trim,
              (...args) => fruit?.arrange(...args),
              boundary, frontGround, redraw,
            );
            return retail.fit(pos, angle, f, (u, reach, bottom) => {
              // The fascia check samples three points. Sample the actual
              // fixing as well, including an inside corner or curved street.
              const [a, base, c] = pos(u, 0, 0);
              const street = nearest(a, c);
              if (street.under || street.d < street.w * .5 + (street.w < 2.6 ? .36 : 1.86) + reach + .09) return false;
              for (const k of [.19,reach*.59,reach]) {
                const [px,,pz]=pos(u,0,k);
                if (bottom + base - frontGround(px,pz) < 2.76 || blocked(px,pz,.128)) return false;
              }
              return true;
            });
          },
        );
        if (plan && store) {
          fronts++;
          fitted[store.match]++;
          if (plan.parapet) fitted.parapet++;
          if (store.anchor !== undefined) fitted.mapped++;
          for (const light of displayLamps(plan, x, y, z, angle)) {
            porches.push(light);
            entrances.push({ ...light, x: light.x + ox, z: light.z + oz });
            displaySources++;
          }
        } else if (homes < 66 && top > 2.9) {
          const slope = Math.abs(level(w * .5) - level(-w * .5));
          homes++;
          if (
            !store && !civic &&
            !face.schoolArea &&
            !face.industrial &&
            slope < 0.6 &&
            ![1, 3].includes(face.entrance)
          )
            entries.push({
              x,
              z,
              angle,
              w,
              clear,
              seed,
              home: face.family >= 2,
            });
          // Use the same face index, true (unclipped) span and height
          // as the wall rendered by city(). The footway can be lower.
          const { index, width } = edge;
          const wall = elevation(face, seed, index, width, height);
          const kind = galleryType(face, wall, seed, index, longestEdge, width, envelope);
          const ac = unitSite(face, wall, seed, width, envelope, base, clear, kind);
          if (ac) {
            const [ax, ay, az] = pos(ac.u, ac.y, .2);
            const q = nearest(ax, az);
            if (!q.under && ay - frontGround(ax, az, q) > 1.97 &&
                q.d - q.w / 2 > (q.w < 2.6 ? 1.05 : 2.52)) {
              mountUnit(trim, ac, pos, angle);
              splitUnits++;
              if (ac.onDeck) deckUnits++;
            }
          }
          if (kind && x*x+z*z < 57*57) {
            for (let floor = 1; floor < Math.min(wall.stories,5); floor++) {
              const shelf = planterShelf(wall,kind,seed,width,envelope,floor);
              if (!shelf) continue;
              const {u,floorY,centre} = shelf;
              const [x1,y1,z1] = pos(u,base+floorY,centre);
              shelves.push({...shelf,x:x1,y:y1,z:z1,angle});
            }
          }
          // A single downpipe outside the line of the window, held
          // against the service end. Do not float above a low corner.
          if (width <= 32 && width >= 4.3 && !face.schoolArea && (seed & 7) !== 0) {
            const u = -(ac?.side ?? 1) * (width / 2 - (wall.piers ? .30 : .145));
            const [dx,,dz] = pos(u,0,.067);
            const lo = frontGround(dx,dz) - y;
            if (top > lo + 1) {
              const tint = [0xc9c5b8,0xb8b9b3,0x918476,0xd6d6cc][seed % 4];
              trim.box(...pos(u, (top+lo)*.5, .059), .078, top-lo,.078,tint,angle);
              for (const h of [lo+.28,top-.22])
                trim.box(...pos(u,h,.055),.102,.044,.113,0x83817b,angle);
            }
          }
        }
      }
      const level = ground(0, 0);
      if (surveyLight.changed({x: ox, y: level, z: oz, sites, doors: entrances})) {
        const mirrorStats = bakeSkyline(ox, oz, level, sites);
        canvas.dataset.mirrorWalls = String(mirrorStats.walls);
        canvas.dataset.mirrorLinks = String(mirrorStats.overflow);
        canvas.dataset.mirrorDropped = String(mirrorStats.dropped);
        indirect.update(ox, level, oz, sites, entrances, roomShells);
      }
      // Weather changes are independent of the block. indirect.refresh()
      // still runs every frame, including a paused transition to night.
      canvas.dataset.lightBuilds = String(surveyLight.baked);
      canvas.dataset.lightReuses = String(surveyLight.reused);
      canvas.dataset.doorSites = String(entrances.length);
      registerPorches(fixed, entrances);
      canvas.dataset.mappedDoors = String(fitted.mapped);
      canvas.dataset.storeLights = String(displaySources);
      canvas.dataset.storeSigns = retail?.finish() ?? "";
      const caseCounts = retail?.signTypes();
      canvas.dataset.projectingSigns = String(caseCounts?.sleeves ?? 0);
      canvas.dataset.highSigns = String(caseCounts?.highSigns ?? 0);
      canvas.dataset.storeEvidence = [fitted.exact, fitted.overlap, fitted.point, fitted.parapet].join("/");
      const lots = blocks.flatMap((m) => (m.userData.lots || []) as number[][]);
      if (lots.length && !requestedParking) {
        requestedParking = true;
        void parkingPlans().then((lookup) => {
          if (!alive) return;
          parking = lookup;
          refresh();
          // Never delay immediate parked cars for the smaller distant ones.
          void loadFleet().then((shapes) => {
            if (!alive) {
              for (const g of Object.values(shapes)) g.dispose();
              return;
            }
            fleet = parkFleet(root, shapes, innerWidth < 800 ? 12 : 24);
            refresh();
          }).catch(() => { /* Only nearer cars available. */ });
        }).catch(() => { /* Retain the original single row where possible. */ });
      }
      const reserved = protectedLand();
      for (const { b, x, z } of buildings) {
        if (
          Math.abs(b[1] * metres + x) > 260 ||
          Math.abs(b[2] * metres + z) > 260
        )
          continue;
        const ring = [];
        for (let i = 1; i < b.length; i += 2)
          ring.push(x + b[i] * metres, z + b[i + 1] * metres);
        reserved.add([ring], 1.45, "building");
      }
      for (const lot of lots)
        reserved.add([lot.map((n, k) => n - (k % 2 ? oz : ox))], 0.6);
      for (const area of areas)
        reserved.add(
          area[4].map((ring) => ring.map((n, k) => n / 10 - (k % 2 ? oz : ox))),
          0.55,
          "rightOfWay",
        );
      const parcels = terrain.update(ox, oz, localRows);
      localPlots = parcels;
      noFixtures = reserved;
      // Several contiguous plastic roofs can look like a dense urban
      // block to the streetscape pass. Do not count them as houses.
      cultivation = beds;
      localBuildings = sites.filter(s => {
        const use=structure(s.b);
        return !use || (use.kind!==1 && use.kind!==5);
      }).map((s) => ({ u: s.ring[0].x, v: s.ring[0].y }));
      canvas.dataset.glasshouses=String(beds.length);
      lampsNear.length = 0;
      for (const [kind, u, v] of localRows)
        if (
          kind === "light" &&
          Math.abs(u - ox) < 220 &&
          Math.abs(v - oz) < 220
        )
          lampsNear.push({ u: u - ox, v: v - oz });
      pageRevision++;
      redraw();
      canvas.dataset.bridgeSpans = String(
        bridgeRails(trim, sample, station, length, !!g.userData.walk, boundary),
      );
      canvas.dataset.shore = String(parcels.edges);
      canvas.dataset.shoreSand = String(parcels.finish.sand);
      canvas.dataset.shoreRock = String(parcels.finish.rock);
      canvas.dataset.shoreHard = String(parcels.finish.hard);
      canvas.dataset.plots = String(parcels.surfaces);
      const fence = plotWalls(
        parcels.walls,
        ox,
        oz,
        ground,
        nearest,
        (x, z) =>
          !!g.userData.nearLane?.((x + ox) / unit, (z + oz) / unit, 0.4),
        boundary,
        fixed,
        trim,
        redraw,
        land,
      );
      canvas.dataset.plotWalls = String(fence.drawn);
      canvas.dataset.plotFences = String(fence.fences);
      canvas.dataset.plotHeights = String(fence.tagged);
      const nearbyPosts = nearbyLights(localRows, ox, oz);
      const fixtures = landscape(
        localRows,
        ox,
        oz,
        ground,
        nearest,
        trim,
        obstacles,
        legacySeats,
      );
      const compact = innerWidth < 800;
      const candidates = nearbyFixtures(furnishings, ox, oz, compact);
      const offsets = g.getAttribute("offsetM");
      const avenue = treeLines(localRows, ox, oz, innerWidth < 800 ? 120 : 146);
      const hedge = hedgeSites(localRows, ox, oz, innerWidth < 800 ? 76 : 96);
      const room = [];
      const { parkArea } = parcels;
      if (nearbyPosts.length || avenue.length || hedge.length || parkArea || candidates.length) {
        // Project a continuous camera corridor onto the local ground. The
        // direction, lateral offsets and final short step match the player.
        const endM = Math.min(length, station + 201);
        for (
          let m = Math.max(0, station - 201);
          ;
          m = Math.min(endM, m + 1.5)
        ) {
          const t = m / length,
            q = sample(m),
            u = t * count;
          const offset = T.MathUtils.lerp(
            offsets.getX(Math.floor(u) * 2),
            offsets.getX(Math.ceil(u) * 2),
            u % 1,
          );
          const dir = at((m + 2) / length).sub(at((m - 2) / length));
          const d = Math.hypot(dir.x, dir.z) || 1;
          room.push({
            x: q.x,
            z: q.z,
            w: q.w,
            eyeX: q.x + (dir.z * offset) / d,
            eyeZ: q.z - (dir.x * offset) / d,
          });
          if (m === endM) break;
        }
      }
      const clear = plantingClearance(room);
      function surface(x: number, z: number) {
        const q = nearest(x, z);
        if (q.d > q.w * 0.5 + 3.8 || q.under) return;
        const foot = supportSurface(g, q.m / length, x + ox, z + oz, q.y, unit);
        if (!foot) return;
        const lateral = q.dz * (x - q.x) - q.dx * (z - q.z);
        return foot.y + walkLift(g, q.m, lateral);
      }
      // OSM supplies positions. Use the local street or path for the arm,
      // and the actual sidewalk where available for the foot of the post.
      let posts = 0, oriented = 0, pathLights = 0;
      for (const { row, x, z } of nearbyPosts) {
        const p = nearest(x, z);
        const aim = lampAims.get(row);
        const pose = lightPose(aim, x, z, p);
        if (!pose || parcels.water(x, z) || blocked(x, z, .37)) continue;
        const u = row[1] / unit, v = row[2] / unit;
        if (g.userData.nearLane?.(u, v, .13) || !clear(x, z, .2, .83)) continue;
        const y = surface(x, z) ?? frontGround(x, z, p);
        if (!Number.isFinite(y)) continue;
        if (!lamps.place(u, (y - .027) / unit, v, pose.height, pose.yaw)) break;
        obstacles.push(x, z);
        posts++;
        if (aim) oriented++;
        if (aim?.scale === 1) pathLights++;
      }
      canvas.dataset.surveyLamps = String(posts);
      canvas.dataset.alignedLamps = String(oriented);
      canvas.dataset.pathLamps = String(pathLights);
      function protectedSite(
        x: number,
        z: number,
        mapped = false,
        cabinet = false,
      ) {
        if (parcels.water(x, z) || (!mapped && parcels.exposed(x, z))) return true;
        const u = (x + ox) / unit,
          v = (z + oz) / unit;
        const near = g.userData.nearLane;
        if (near?.(u, v, mapped ? 0.74 : 1.2)) return true;
        if (cabinet) {
          const q = nearest(x, z);
          if (q.w >= 5 && q.d < q.w / 2 + 1.12) return true;
        }
        return reserved.contains(x, z, mapped && !!near?.(u, v, 7.5), cabinet);
      }
      const rootPatches: Root[] = [];
      // Apply the same contact to both the close scanned model and the
      // batched trees. Only the drawing path that accepted the tree calls it.
      function meetGround(x: number, z: number, h: number, seed: number) {
        if (!nearRoot(x, z, h)) return;
        const q = nearest(x, z);
        const site = rootSite(x, z, h, seed, q.d - q.w * .5);
        if (site && !parcels.water(x, z) &&
            !g.userData.nearLane?.((x + ox) / unit, (z + oz) / unit, site.radius))
          rootPatches.push(site);
      }
      const wild = wildPlants(
        ox,
        oz,
        fixed,
        ground,
        nearest,
        parcels.at,
        parcels.site,
        parcels.canopyAt,
        avenue.filter(({ x, z }) => clear(x, z, 0.66, 1.89)),
        surface,
        protectedSite,
        blocked,
        (x, z, h, seed, level) => {
          const full = (seed >>> 21) % 3 === 1;
          if (full) broad ??= props(plants, "kokusai/tree", refresh);
          const place = (tree: typeof trees) =>
            tree.place(
              (x + ox) / unit,
              level / unit,
              (z + oz) / unit,
              h,
              x + ox,
            );
          const ok = (full && broad && place(broad)) || place(trees);
          if (ok) {
            obstacles.push(x, z);
            meetGround(x, z, h, seed);
          }
          return ok;
        },
        obstacles,
        redraw,
        herbs,
        land,
        parking
          ? lots.flatMap(ring => parking?.(ring)?.garden ?? []).filter(p =>
              Math.abs(p.x - ox) < 110 && Math.abs(p.z - oz) < 110 &&
              !g.userData.nearLane?.(p.x / unit, p.z / unit, .85))
          : [],
        parcels.peaks,
        reserved.nearBuilding,
        meetGround,
      );
      canvas.dataset.yardCrowns = String(wild.yardCrowns);
      canvas.dataset.yardMasks = String(parcels.masksReady);
      canvas.dataset.yardCrownPages = String(parcels.yardPages);
      canvas.dataset.parkCrowns = String(wild.parkCrowns);
      canvas.dataset.parkCrownPages = String(parcels.peakPages);
      canvas.dataset.lotGreen = String(wild.gardens);
      const shrubEdges: number[] = [];
      const low = understory({
        ox,
        oz,
        fixed,
        redraw,
        hedge,
        parkArea,
        ground,
        nearest,
        surface: (x, z) => surface(x, z) ?? land(x, z),
        clear,
        site: parcels.site,
        plot: parcels.at,
        canopy: parcels.canopyAt,
        reserved: protectedSite,
        busy: blocked,
        boundary: (a, b) => shrubEdges.push(a[0], a[2], b[0], b[2]),
      });
      canvas.dataset.hedgeSprays = String(low.hedges);
      canvas.dataset.parkSprays = String(low.patches);
      canvas.dataset.bladeGroups = String(wild.blades);
      canvas.dataset.canopy = String(wild.trees);
      canvas.dataset.greenSites = String(parcels.greens);
      canvas.dataset.canopyPages = String(parcels.canopyPages);
      canvas.dataset.crownHeights = String(wild.estimated);
      canvas.dataset.crownAnchors = String(wild.supported);
      canvas.dataset.groveModels = String(wild.closeTrees);
      canvas.dataset.mappedTrees = String(wild.points);
      canvas.dataset.rowTrees = String(wild.row);
      canvas.dataset.avenueModels = String(wild.models);
      canvas.dataset.sprigs = String(wild.low);
      canvas.dataset.servicePoles = String(
        serviceLines(
          trim,
          station,
          length,
          sample,
          sites,
          g.userData.utilities ?? [[], []],
          ox,
          oz,
          (x, z) => !blocked(x, z, 0.55),
          g.userData.nearLane,
          obstacles,
        ),
      );
      const furniture = fittedFixtures(candidates, {
        compact,
        surface,
        ground: frontGround,
        clear,
        blocked,
        underground: (x, z) => !!nearest(x, z).under,
        reserved: (x, z) => protectedSite(x, z, true, true),
        occupy: (x, z) => {
          obstacles.push(x, z);
        },
      });
      Object.assign(
        canvas.dataset,
        furnish(furniture, fixed, trim, low.bases, finishes.panels),
        { furnitureCandidates: candidates.length },
      );
      // Outside all measured footprints and mapped property uses. Check
      // *after* trees, utilities and plot walls so those always take precedence.
      const test: Survey = {
        ground: frontGround,
        occupied: blocked,
        nearest,
        excluded: (x, z) =>
          !!parcels.at(x, z) ||
          parcels.water(x, z) ||
          parcels.exposed(x, z) ||
          reserved.contains(x, z) ||
          !!g.userData.nearLane?.((x + ox) / unit, (z + oz) / unit, 0.8),
      };
      yard.begin();
      entries.sort((a, b) => a.x ** 2 + a.z ** 2 - b.x ** 2 - b.z ** 2);
      for (const e of entries) {
        if (yard.full) break;
        const bed = gardenBed(e, test, yard.capacity);
        if (!bed) continue;
        yard.arrange(bed);
        reserved.add([bed.corners], 0.13);
        obstacles.push(bed.x, bed.z);
        const c = bed.corners;
        for (let i = 0; i < c.length; i += 2) {
          const j = (i + 2) % c.length;
          boundary([c[i], bed.y, c[i + 1]], [c[j], bed.y, c[j + 1]]);
        }
      }
      // Prioritise the nearest qualifying balconies. Never displace
      // a surveyed feature or compete with the entry planting budget.
      shelves.sort((a, b) => a.x*a.x+a.z*a.z-b.x*b.x-b.z*b.z || a.key - b.key);
      const made = Math.min(shelves.length,innerWidth < 800 ? 10 : 19);
      for(let i=0;i<made;i++) {
        const q = shelves[i];
        yard.shelf(q);
        trim.box(q.x,q.y+q.ledge*.5,q.z,q.length,q.ledge,q.depth,
          [0xa56745,0x977261,0xaca491,0x96836d][q.key%4],q.angle);
        trim.box(q.x,q.y+q.ledge+.01,q.z,q.length*.97,.042,q.depth*.93,0x43352a,q.angle);
      }
      canvas.dataset.galleryPots = String(made);
      // Submitted walls know the exact ground and cut of their openings.
      // Use those anchors, without reprojecting from the local DEM.
      const lobbies: LobbyScreen[] = [];
      for (const m of blocks) {
        const x = m.position.x * unit - ox, z = m.position.z * unit - oz;
        for (const q of (m.userData.lobbyScreens ?? []) as LobbyScreen[]) {
          const u = x + q.x, v = z + q.z;
          if (u*u+v*v < 65*65) lobbies.push({...q,x:u,z:v});
        }
      }
      lobbies.sort((a,b)=>a.x*a.x+a.z*a.z-b.x*b.x-b.z*b.z || a.seed-b.seed);
      let screens = 0;
      for(const q of lobbies) {
        if (screens >= (innerWidth<800 ? 2:4) || !yard.lobby(q)) break;
        screens++;
      }
      canvas.dataset.lobbyScreens = String(screens);
      const stats = yard.flush();
      canvas.dataset.entryBeds = String(stats.beds);
      canvas.dataset.entryScreens = String(stats.panels);
      const bases = obstacles.slice();
      for (let i = 0; i < roots.length; i += 2)
        bases.push(roots[i] - ox, roots[i + 1] - oz);
      for (const { ring, y, b } of sites.slice().sort((a, b) => a.d - b.d)) {
        if (rooftops >= (innerWidth < 800 ? 16 : 30)) break;
        const seed = (Math.imul(b[1], 733) ^ Math.imul(b[2], 371)) >>> 0;
        if (structure(b)||(roofFinish(b)?.form ?? 0) >= 2) continue;
        const site = roofSite(ring, regionalHeight(b), seed);
        if (!site) continue;
        if (
          roofProps[site.kind].place(
            (site.x + ox) / unit,
            y / unit,
            (site.z + oz) / unit,
            site.h,
            site.yaw,
          )
        )
          rooftops++;
      }
      canvas.dataset.rooftops = String(rooftops);

      parkedCars.clear();
      parkedHatch.clear();
      fleet?.clear();
      const {
        visible, surveyed, parked, distant, inlay, frame,
        mapped, guided, inferred, plain, stoppers,
      } = bakeContact(
        ox,
        oz,
        walls,
        bases,
        low.bases.concat(wild.shrubBases),
        lots,
        areas,
        (x, z, yaw, seed, far, compact) => {
          const q = nearest(x, z);
          if (
            q.d < q.w * 0.5 + 4.5 ||
            blocked(x, z, 2.28) ||
            g.userData.nearLane?.((x + ox) / unit, (z + oz) / unit, 2.4)
          )
            return false;
          const dx = Math.sin(yaw),
            dz = Math.cos(yaw);
          const paint = [
            0xf9f6f1, 0x475865, 0xbec6ca, 0xa63d32, 0x25547c, 0xebe5d4,
          ][(seed >>> 6) % 6];
          const longer =
            !compact && (seed >>> 10) % 5 < 2 && q.d > q.w * 0.5 + 5 && !blocked(x, z, 2.7);
          const body = longer ? "hatch" : "kei";
          const pose = parkedPose(body, x, z, yaw, frontGround);
          if (!pose || (q.d < 15 && pose.y - q.y > 0.07)) return false;
          const placed = far
            ? fleet?.place(body, x, pose.y, z, yaw, pose.pitch, pose.roll, paint)
            : (longer ? parkedHatch : parkedCars).place(
              (x + ox) / unit,
              pose.y / unit,
              (z + oz) / unit,
              longer ? 1.54 : 1.79,
              yaw,
              pose.pitch,
              paint,
              0,
              0,
              pose.roll,
            );
          if (!placed) return false;
          // Use the vehicle's actual heading for a compact clearance
          // rectangle when roaming. Shared actors only use the centre marker.
          const a = longer ? 2.1 : 1.75,
            b = longer ? 0.86 : 0.77;
          const corner = (d: number, w: number) => [
            (x + ox + dx * d + dz * w) / unit,
            (z + oz + dz * d - dx * w) / unit,
          ];
          const corners = [
            corner(a, b),
            corner(a, -b),
            corner(-a, -b),
            corner(-a, b),
          ];
          for (let k = 0; k < 4; k++)
            barriers.push(...corners[k], ...corners[(k + 1) % 4]);
          obstacles.push(x, z);
          return body;
        },
        porches,
        parking,
        (x, z, yaw, seed) => {
          const q = nearest(x, z);
          if (
            q.d < q.w * .5 + 2.5 || blocked(x, z, 1.04) ||
            g.userData.nearLane?.((x + ox) / unit, (z + oz) / unit, 1.12)
          ) return false;
          return wheelStop(trim, x, z, yaw, seed, frontGround);
        },
        fleet?.capacity,
        parkingFrame,
        beds,
        rootPatches,
        aprons,
      );
      parkingFrame = frame;
      canvas.dataset.rootSites = String(rootPatches.length);
      canvas.dataset.footStrips = String(aprons.length);
      canvas.dataset.parkInlay = String(inlay);
      canvas.dataset.parkBackground = String(distant);
      canvas.dataset.lotPlans = parking ? "ready" : "base";
      canvas.dataset.lotMapped = String(mapped);
      canvas.dataset.lotGuided = String(guided);
      canvas.dataset.lotEstimated = String(inferred);
      canvas.dataset.lotPlain = String(plain);
      canvas.dataset.lotStops = String(stoppers);
      canvas.dataset.entryLights = String(porches.length);
      // Honour the actual hedge footprint for a walk. Do not darken the
      // ground as if it were a tall wall or obstruct paths with inferred plants.
      for (let i = 0; i < shrubEdges.length; i += 4)
        boundary(
          [shrubEdges[i], 0, shrubEdges[i + 1]],
          [shrubEdges[i + 2], 0, shrubEdges[i + 3]],
        );
      // Stop names come from places.bin. Resolve only after lane survey,
      // walls, plants and parking are known. No extra network load.
      const mouths = g.getAttribute("junction");
      const crossings = g.getAttribute("crossingM");
      const locations =
        !stops || !g.userData.nearLane
          ? []
          : stopSites(
              stops,
              ox,
              oz,
              road,
              (m) => {
                const k = 2 * Math.round((m / length) * count);
                return {
                  ...sample(m),
                  offset: offsets.getX(k),
                  junction: Math.max(mouths.getX(k), mouths.getY(k)),
                  crossing: crossings.getX(k),
                };
              },
              (x, z) => {
                if (
                  blocked(x, z, 0.8) ||
                  reserved.contains(x, z) ||
                  parcels.water(x, z) ||
                  g.userData.nearLane((x + ox) / unit, (z + oz) / unit, 0.36)
                )
                  return true;
                for (let i = 0; i < roots.length; i += 2)
                  if (
                    (roots[i] - ox - x) ** 2 + (roots[i + 1] - oz - z) ** 2 <
                    1.0
                  )
                    return true;
                return false;
              },
            );
      const stands = locations.flatMap((site) => {
        const { station: m, x, z, left } = site;
        const foot = supportSurface(
          g,
          m / length,
          x + ox,
          z + oz,
          sample(m).y,
          unit,
        );
        if (!foot) return [];
        foot.y += walkLift(g, m, left);
        obstacles.push(x, z);
        return [{ ...site, ...foot }];
      });
      const boards = enamel.mount(stands, fixed, trim, contact);
      canvas.dataset.stopBoards = String(boards ? stands.length : 0);
      canvas.dataset.stopShift = Math.max(
        0,
        ...stands.map((s) => s.moved),
      ).toFixed(3);
      canvas.dataset.stopPaint = "0";
      if (boards)
        boards.onAfterRender = () => {
          if (canvas.dataset.stopPaint !== "1") canvas.dataset.stopPaint = "1";
        };
      for (let i = 0; i < obstacles.length; i += 2) {
        const x = (obstacles[i] + ox) / unit,
          z = (obstacles[i + 1] + oz) / unit;
        barriers.push(x, z, x, z);
      }
      canvas.dataset.landContacts = String(samples);
      canvas.dataset.parking = String(visible);
      canvas.dataset.roadAreas = String(surveyed);
      canvas.dataset.parked = String(parked);
      passage.reset(walls, obstacles);
      const service = trim.p.length
        ? trim.mesh(finishes.trim(splitUnits), fixed)
        : undefined;
      canvas.dataset.unitPass = "0";
      if (service && splitUnits) service.onAfterRender = () => {
        if (canvas.dataset.unitPass !== "1") canvas.dataset.unitPass = "1";
      };
      Object.assign(canvas.dataset, {
        splitUnits: String(splitUnits),
        deckUnits: String(deckUnits),
        streetHomes: String(homes),
        streetShops: String(fronts),
        streetObjects: String(
          fixtures + posts + wild.points + wild.row + low.hedges + furniture.length,
        ),
      });
    }
    indirect.refresh();
    const windows = String(indirect.lamps);
    if (canvas.dataset.windowSources !== windows)
      canvas.dataset.windowSources = windows;
    const skySites = String(indirect.sites);
    if (canvas.dataset.skySites !== skySites)
      canvas.dataset.skySites = skySites;
    fruit?.frame(oz - cz, cx - ox);
    occupied.length = 0;
    motion.begin(cx, cam.position.y * unit, cz);
    for (const vehicle of g.userData.passing ?? []) {
      const view = vehicle.reflection;
      if (view)
        motion.add(
          vehicle.x, vehicle.y, vehicle.z,
          view.model, view.yaw, view.pitch, view.paint, view.height,
        );
    }
    const style = routeStyle(at(0));
    const n =
      animate?.(
        station,
        seconds,
        (m, side, dir, id) => {
          if (m < 1 || m > length - 1) return;
          const p = sample(m);
          if (
            p.under ||
            !!(p.tags & (BRIDGE | NO_WALK)) ||
            p.w >= 9 ||
            (p.w >= 2.6 && p.w < 4.5 && !g.userData.walk)
          )
            return;
          // A narrow footpath has room for one flow in either direction.
          if (id % 3 === 1 || (p.w < 2.6 && side === dir)) return;
          if (
            !admit(id, style, station, m, () =>
              !fronts && homes < 4 && farmGroup(cultivation,p.x,p.z)
                ? 0.035
                : footfall(p, habitat, homes, fronts),
            )
          )
            return;
          const walk = p.w < 2.6;
          const line = walkingLine(p.w, dir, m, id);
          const eyeX = cx - ox - p.x,
            eyeZ = cz - oz - p.z;
          const observer = side * (eyeX * p.dz - eyeZ * p.dx);
          const gap = Math.hypot(
            eyeX - side * line * p.dz,
            eyeZ + side * line * p.dx,
          );
          const preferred = passOffset(p.w, gap, observer, line);
          const offset = side * passage.nudge(p, side, preferred);
          const x = p.x + offset * p.dz,
            z = p.z - offset * p.dx;
          // Props are static in scene metres, while the viewer may roam.
          // Keep the final geometric checks for thin walls and tight bends.
          if (Math.hypot(cx - ox - x, cz - oz - z) < 0.55) return;
          if (blocked(x, z, 0.435)) return;
          // At bends and converging paths, avoid yielding two walkers on
          // top of one another even if they have different route stations.
          for (let j = 0; j < occupied.length; j += 2) {
            if ((x - occupied[j]) ** 2 + (z - occupied[j + 1]) ** 2 < 0.62 ** 2)
              return;
          }
          const base = supportSurface(g, m / length, x + ox, z + oz, p.y, unit);
          if (!base) return;
          // Pass the realised shoulder displacement, including avoidance.
          const left = (x - p.x) * p.dz - (z - p.z) * p.dx;
          base.y += walkLift(g, m, left);
          occupied.push(x, z);
          return {
            x,
            z,
            ...base,
            yaw: Math.atan2(p.dx * dir, p.dz * dir),
          };
        },
        style,
      ) ?? 0;
    canvas.dataset.streetPeople = String(n);
    const reflected = String(motion.count.value);
    if (canvas.dataset.reflectedActors !== reflected)
      canvas.dataset.reflectedActors = reflected;
  }
  // The same locally loaded coastline segments drive both panorama
  // sound and shoreline placement. Units for the former are metres.
  function shore(x: number, z: number, radius = 94) {
    let best = radius * radius,
      nearest:
        { x: number; z: number; inland: boolean; distance: number } | undefined;
    for (const [k, a, b, c, d] of localRows) {
      if (k !== "coast" || c === undefined || d === undefined) continue;
      const dx = c - a,
        dz = d - b;
      const t = T.MathUtils.clamp(
        ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz || 1),
        0,
        1,
      );
      const u = a + dx * t - x,
        v = b + dz * t - z,
        dist = u * u + v * v;
      if (dist >= best) continue;
      best = dist;
      nearest = {
        x: x + u,
        z: z + v,
        inland: v * dx - u * dz > 0,
        distance: Math.sqrt(best),
      };
    }
    return nearest;
  }
  return {
    detail,
    roots,
    get pageRevision() {
      return pageRevision;
    },
    fixtureBlocked(x: number, z: number) {
      const a = x * unit - ox,
        b = z * unit - oz;
      return (
        !noFixtures ||
        Math.abs(a) >= 182 ||
        Math.abs(b) >= 182 ||
        noFixtures.contains(a, b) ||
        !!localPlots?.water(a, b)
      );
    },
    verge(x: number, z: number, dx: number, dz: number) {
      const u = x * unit - ox,
        v = z * unit - oz;
      let density = 0;
      for (const point of localBuildings)
        if ((point.u - u) ** 2 + (point.v - v) ** 2 < 48 ** 2 && ++density >= 4)
          break;
      const plot =
        localPlots?.at(u + dx * 6, v + dz * 6) ||
        localPlots?.at(u + dx * 12, v + dz * 12) ||
        0;
      return {
        density,
        plot,
        cultivated: !plot && density < 3 && farmGroup(cultivation, u + 5 * dx, v + 5 * dz),
        sea: localPlots?.water(u, v),
        lamp: lampsNear.some((p) => (p.u - u) ** 2 + (p.v - v) ** 2 < 18 ** 2),
        reserved:
          Math.abs(u) < 182 &&
          Math.abs(v) < 182 &&
          !!noFixtures?.contains(u, v),
      };
    },
    shore,
    // Query the same live ground masks as the scene. The audio probe uses
    // map units, the local plot layer uses metres from the last rebuild.
    vegetation(x: number, z: number) {
      const a = x * unit - ox, b = z * unit - oz;
      const kind = localPlots?.site(a, b) ?? 0;
      if (kind >= 3 || localPlots?.water(a, b) || localPlots?.exposed(a, b)) return 0;
      const cover = vegetationAt(x, z, localPlots?.at(a, b));
      return kind === 1 && cover === 1 ? 4 : cover;
    },
    coastSide(p: T.Vector3, dir: T.Vector3) {
      const x = p.x * unit,
        z = p.z * unit;
      const coast = shore(x, z, 68);
      if (!coast?.inland) return 0;
      const cross = (coast.x - x) * dir.z - (coast.z - z) * dir.x;
      return Math.abs(cross) > Math.max(4, 0.61 * coast.distance)
        ? Math.sign(cross)
        : 0;
    },
    dispose() {
      alive = false;
      root.removeFromParent();
      plants.removeFromParent();
      terrain.dispose();
      parkedCars.dispose();
      parkedHatch.dispose();
      fleet?.dispose();
      trees.dispose();
      broad?.dispose();
      yard.dispose();
      surveyLight.clear();
      indirect.dispose();
      enamel.dispose();
      lamps.dispose();
      for (const model of Object.values(roofProps)) model.dispose();
      try {
        clean(fixed, finishes.owns);
      } finally {
        finishes.dispose();
      }
      clean(market);
      clean(moving);
      contact.map?.dispose();
      contact.dispose();
    },
  };
}

type Nearest = (
  x: number,
  z: number,
) => {
  under?: number;
  w: number;
  d: number;
  y: number;
  dx: number;
  dz: number;
  x: number;
  z: number;
};
function landscape(
  rows: Row[],
  ox: number,
  oz: number,
  ground: Ground,
  nearest: Nearest,
  trim: Batch,
  obstacles: number[],
  legacySeats: boolean,
) {
  let used = 0;
  for (const [k, X, Z, A, B] of rows) {
    if (k === "light" || k === "tree" || k === "grove" || k === "coast" || k === "hedge")
      continue;
    const x = X - ox,
      z = Z - oz;
    if (Math.abs(x) > 160 || Math.abs(z) > 160) continue;
    const p = nearest(x, z);
    if (A === undefined || B === undefined) {
      if (p.d < p.w / 2 + 0.4) continue;
      const y = p.d < p.w / 2 + 2 ? p.y : ground(x, z),
        angle = Math.atan2(-p.dz, p.dx);
      if (legacySeats && k === "bench" && used < 80) {
        const block = (
          u: number,
          v: number,
          w: number,
          a: number,
          b: number,
          d: number,
          col: number,
        ) =>
          trim.box(
            x + u * Math.cos(angle) + w * Math.sin(angle),
            y + v,
            z - u * Math.sin(angle) + w * Math.cos(angle),
            a,
            b,
            d,
            col,
            angle,
          );
        for (let j = -2; j <= 2; j++)
          block(0, 0.43, j * 0.09, 1.68, 0.063, 0.079, 0x94552c);
        for (const s of [-0.64, 0.64]) {
          block(s, 0.2, 0, 0.092, 0.43, 0.42, 0x535958);
          block(s, 0.61, 0.21, 0.063, 0.59, 0.057, 0x535958);
        }
        for (let j = 0; j < 3; j++)
          block(0, 0.63 + j * 0.111, 0.2, 1.68, 0.096, 0.054, 0x915330);
        obstacles.push(x, z);
        used++;
      }
      continue;
    }
    const dx = A - X,
      dz = B - Z,
      len = Math.hypot(dx, dz),
      yaw = Math.atan2(-dz, dx);
    const steps = Math.ceil(len / 2.25);
    for (let j = 0; j < steps && used < 170; j++) {
      const u = x + (dx * (j + 0.5)) / steps,
        v = z + (dz * (j + 0.5)) / steps,
        q = nearest(u, v);
      if (q.d < q.w / 2 + 0.55 || Math.hypot(u, v) > 105) continue;
      const level = ground(u, v);
      const y = crownBase(q, 1.52, level, q.d < q.w / 2 + 2 ? q.y : level);
      if (y === undefined) continue;
      trim.box(u, y + 0.41, v, 0.111, 0.86, 0.106, 0x727c80, yaw);
      for (const h of [0.56, 0.76])
        trim.box(u, y + h, v, len / steps + 0.025, 0.16, 0.078, 0xc9ced1, yaw);
      trim.box(u, y + 0.89, v, 0.12, 0.09, 0.11, 0xe8ad39, yaw);
      used++;
    }
  }
  return used;
}
