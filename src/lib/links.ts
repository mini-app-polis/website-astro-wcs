// The links page's list, for the /admin/links editor. The API keeps it as one
// feature flag whose value is a JSON list of {label, url, group?}, in order
// (GET /v1/flags, PATCH /v1/flags/{name}), and saves whatever it is sent: a
// link it cannot use is only left off the page. So it is checked here first.

/** The flag that holds the list. */
export const LINKS_FLAG = "flags.pages.links.links";

/** The page the list is shown on. */
export const LINKS_PAGE = "https://links.kaianolevine.com";

// The API's limits (services/pages.py, PageLink).
export const LABEL_MAX = 80;
export const URL_MAX = 2000;
export const HEADING_MAX = 40;

export interface Link {
  label: string;
  url: string;
}

/** The links under one heading; "" for those under none. */
export interface Section {
  heading: string;
  links: Link[];
}

const asText = (value: unknown) => (typeof value === "string" ? value : "");

/**
 * The flag's value as sections, in the page's order: links without a heading
 * first, then each heading where its first link stands. Null when the value
 * is not a JSON list, so an editor never saves over one it could not read.
 */
export function readSections(value: string | null): Section[] | null {
  let list: unknown;
  try {
    list = JSON.parse(value?.trim() || "[]");
  } catch {
    return null;
  }
  if (!Array.isArray(list)) return null;
  const sections: Section[] = [];
  for (const item of list) {
    const heading = asText(item?.group).trim();
    let section = sections.find((s) => s.heading === heading);
    if (!section) {
      section = { heading, links: [] };
      if (heading) sections.push(section);
      else sections.unshift(section);
    }
    section.links.push({ label: asText(item?.label), url: asText(item?.url) });
  }
  return sections;
}

/** An address as typed, with https:// when it was left off. */
export function cleanUrl(typed: string): string {
  const url = typed.trim();
  return !url || /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
}

/** The sections as the flag's value; one without links is left out. */
export function writeSections(sections: Section[]): string {
  return JSON.stringify(
    sections.flatMap(({ heading, links }) =>
      links.map(({ label, url }) => ({
        label: label.trim(),
        url: cleanUrl(url),
        ...(heading.trim() ? { group: heading.trim() } : {}),
      })),
    ),
  );
}

/** What keeps a link off the page, or null. */
export function linkProblem({ label, url }: Link): string | null {
  if (!label.trim()) return "Needs a name.";
  if (label.trim().length > LABEL_MAX) return `The name is over ${LABEL_MAX} characters.`;
  const address = cleanUrl(url);
  if (!address) return "Needs an address.";
  if (!/^https:\/\/\S+$/.test(address) || !URL.canParse(address)) return "The address must be a working https:// link.";
  if (address.length > URL_MAX) return `The address is over ${URL_MAX} characters.`;
  return null;
}

/** What is wrong with a section's heading, or null. */
export function headingProblem(sections: Section[], index: number): string | null {
  const heading = sections[index].heading.trim();
  if (heading.length > HEADING_MAX) return `The heading is over ${HEADING_MAX} characters.`;
  if (sections.some((s, i) => i < index && s.heading.trim() === heading)) {
    return heading ? "There is already a section with this heading." : "Needs a heading: only one section can go without.";
  }
  return null;
}

/** Whether every link and heading can be shown. */
export function canSave(sections: Section[]): boolean {
  return sections.every((s, i) => !headingProblem(sections, i) && s.links.every((link) => !linkProblem(link)));
}

/** The sections with one moved up (-1) or down (1). */
export function moveSection(sections: Section[], index: number, by: -1 | 1): Section[] {
  const to = index + by;
  if (to < 0 || to >= sections.length) return sections;
  const moved = [...sections];
  [moved[index], moved[to]] = [moved[to], moved[index]];
  return moved;
}

/** The sections with a link moved up (-1) or down (1), into the next section at an edge. */
export function moveLink(sections: Section[], section: number, index: number, by: -1 | 1): Section[] {
  const moved = sections.map((s) => ({ ...s, links: [...s.links] }));
  const to = index + by;
  const from = moved[section].links;
  if (to >= 0 && to < from.length) {
    [from[index], from[to]] = [from[to], from[index]];
    return moved;
  }
  const next = moved[section + by];
  if (!next) return sections;
  const [link] = from.splice(index, 1);
  if (by < 0) next.links.push(link);
  else next.links.unshift(link);
  return moved;
}
