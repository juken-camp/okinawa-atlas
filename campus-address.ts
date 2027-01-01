import { catalog, type School } from "./catalog.ts";
import { neighbourhoods, tidyAddress, type Query } from "./address-labels.ts";
import { parseAddress } from "./address-search.ts";
import { schoolPoint } from "./explore.ts";

const fold = (s: string) => s.replaceAll("髙", "高").replaceAll("高等学校", "高校").toLowerCase();
let labels: { title: string; school: School }[] | undefined;
function schoolNames() {
  return labels ??= catalog.flatMap(school =>
    (school.isPrivate ? ["", "私立"] : ["", "県立", "沖縄県立"]).map(prefix =>
      ({ title: fold(prefix + school.name), school })),
  ).sort((a, b) => b.title.length - a.title.length);
}

function numbers(q: Query) {
  return [q.chome, ...q.tail].filter(Boolean).join("-");
}

function matches(school: School, street: string, q: Query) {
  const known = parseAddress(school.address);
  if (!known || !q.tail.length || q.key !== known.key || numbers(q) !== numbers(known))
    return false;
  if (q.county && !school.address.startsWith("沖縄県" + q.county)) return false;
  // The generic address parser may omit an organisation's postal code.
  const prefix = /^〒?(\d{3})-?(\d{4})/.exec(street);
  const zip = q.zip ?? (prefix && prefix[1] + prefix[2]);
  if (zip && zip !== school.contact.postal.replace("-", "")) return false;
  if (!q.chome || q.chome === known.chome) return true;
  // The directory uses hyphens. A parcel such as 新栄町6-18 does not
  // establish that 新栄町6丁目 exists. Check the local district list.
  const label = school.address.replace(/^沖縄県/, "").split(/\d/)[0] +
    "〇一二三四五六七八九"[q.chome] + "丁目";
  return neighbourhoods.some(p => p.name === label);
}

// Accept the whole school name and the whole published address, in either
// order. No nicknames, guessed house numbers, new coordinates or web calls.
// undefined leaves ordinary searches alone. null denotes a conflicting pair.
export function campusAddress(raw: string) {
  if (raw.length > 200 || !/高[校等]|髙[校等]/u.test(raw) ||
      !/[市町村郡]/u.test(raw) || !/[\d０-９]|丁目|番地|号/u.test(raw)) return;
  const text = fold(tidyAddress(raw)).replace(/(\d)\s+(?=\d)/g, "$1-").replace(/\s/g, "");
  for (const { title, school } of schoolNames()) {
    for (const label of [title, "(" + title + ")"]) {
      const value = text.startsWith(label) ? text.slice(label.length)
        : text.endsWith(label) ? text.slice(0, -label.length) : "";
      if (!value) continue;
      const street = tidyAddress(value.replace(/^,|,$/g, "").replace(/^\((.+)\)$/, "$1"));
      const q = parseAddress(street);
      if (!q?.tail.length) continue;
      if (!matches(school, street, q)) return null;
      return { ...schoolPoint(school.index), byAddress: true as const };
    }
  }
}
