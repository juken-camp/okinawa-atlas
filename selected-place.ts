import { placeDistrict, safe, type Point } from "./explore.ts";
import { officeCaption } from "./office-caption.ts";
import { branchCaption } from "./place-hints.ts";
import { renamedBookmark } from "./place-book.ts";

export function selectedCaption(p?: Point) {
  if (
    !p ||
    p.school != null ||
    p.ref ||
    p.byAddress ||
    p.carExit ||
    renamedBookmark(p)
  )
    return "";
  return officeCaption(p) ?? branchCaption(p) ?? "";
}

// Scope IDs to each surface so a drive dialog can cover an open route.
// Explicitly reference the extra description. Exclude it from the implicit
// names of the buttons in the drive and commute pickers.
type Slot = "from" | "to" | "stop" | "commute" | "ride-from" | "ride-to";

function note(text: string, id?: string) {
  return (
    '<small class="selected-site"' +
    (id ? ' id="' + id + '" aria-hidden="true"' : "") +
    ">" +
    safe(text) +
    "</small>"
  );
}

export function endpointNote(p?: Point, slot?: Slot) {
  const text = selectedCaption(p);
  const id = text && slot ? "site-" + slot : "";
  return {
    describe: id ? ' aria-describedby="' + id + '"' : "",
    html: text ? note(text, id) : "",
  };
}

export function mapPlaceDetails(p: Point) {
  const label = selectedCaption(p);
  const office = label && p.kind === "公共施設";
  const kind = safe(p.kind) + (p.kind === "住所" ? "・代表点" : "");
  const area = safe(office ? label : placeDistrict(p));
  const district =
    "<small" +
    (office ? ' class="selected-site"' : "") +
    ">" +
    kind +
    "　" +
    area +
    "</small>";
  return district + (label && !office ? note(label) : "");
}
