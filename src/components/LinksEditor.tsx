/** @jsxImportSource preact */
import { useEffect, useState } from "preact/hooks";
import { getSessionToken, requireSession } from "../lib/session";
import {
  canSave,
  headingProblem,
  linkProblem,
  LINKS_FLAG,
  LINKS_PAGE,
  moveLink,
  moveSection,
  readSections,
  writeSections,
  type Link,
  type Section,
} from "../lib/links";

// The owner's editor for links.kaianolevine.com. The page reads the list from
// the API on every visit, so a save shows there at once, with no deploy. The
// API decides who may save (config.flags.write).

type Props = { apiBase: string };

const BTN =
  "rounded-full border border-white/15 bg-white/[0.03] px-4 py-1.5 text-sm text-slate-200 transition-colors hover:border-accent hover:text-accent disabled:pointer-events-none disabled:opacity-50";
const ICON =
  "h-9 w-9 shrink-0 rounded-md border border-white/10 text-sm text-slate-400 transition-colors hover:border-accent hover:text-accent disabled:pointer-events-none disabled:opacity-30";
const INPUT =
  "w-full min-w-0 rounded-md border border-white/15 bg-white/[0.03] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-accent focus:outline-none";

export default function LinksEditor({ apiBase }: Props) {
  const base = apiBase.replace(/\/$/, "");
  const [sections, setSections] = useState<Section[] | null>(null);
  /** The list as the API has it, to tell what is unsaved. */
  const [saved, setSaved] = useState("[]");
  const [status, setStatus] = useState("Loading…");
  const [saving, setSaving] = useState(false);
  /** Problems show once a save has been tried, not while a link is typed. */
  const [tried, setTried] = useState(false);

  const dirty = sections !== null && writeSections(sections) !== saved;

  async function load() {
    try {
      const res = await fetch(`${base}/v1/flags`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const flags: { name: string; value: string | null }[] = (await res.json()).data;
      const flag = flags.find((f) => f.name === LINKS_FLAG);
      const read = flag ? readSections(flag.value) : null;
      if (!read) {
        setStatus(`The saved list (${LINKS_FLAG}) could not be read, so it can't be edited here.`);
        return;
      }
      setSections(read);
      setSaved(writeSections(read));
      setStatus("");
    } catch {
      setStatus("Could not load the links. Reload to try again.");
    }
  }

  useEffect(() => {
    requireSession(apiBase).then(load);
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function edit(next: Section[]) {
    setSections(next);
    setStatus("");
  }

  async function save() {
    if (!sections) return;
    setTried(true);
    if (!canSave(sections)) {
      setStatus("Not saved: fix what is marked first.");
      return;
    }
    setSaving(true);
    setStatus("Saving…");
    const value = writeSections(sections);
    // A refusal stays on the page, unlike guardedFetch's: leaving would lose
    // the edits.
    try {
      const token = await getSessionToken();
      const res = await fetch(`${base}/v1/flags/${LINKS_FLAG}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token ?? ""}` },
        body: JSON.stringify({ enabled: true, value }),
      });
      if (res.ok) {
        setSections(readSections(value));
        setSaved(value);
        setTried(false);
        setStatus("Saved. The page shows it now.");
      } else if (res.status === 401) {
        setStatus("Not saved: you are signed out. Sign in from another tab, then save again.");
      } else if (res.status === 403) {
        setStatus("Not saved: your account may not change this page.");
      } else {
        setStatus(`Not saved: the API answered ${res.status}. Try again.`);
      }
    } catch {
      setStatus("Not saved: the API could not be reached. Try again.");
    }
    setSaving(false);
  }

  if (!sections) return <p class="text-sm text-slate-400" role="status">{status}</p>;

  const editSection = (index: number, change: Partial<Section>) =>
    edit(sections.map((s, i) => (i === index ? { ...s, ...change } : s)));
  const editLink = (section: number, index: number, change: Partial<Link>) =>
    editSection(section, {
      links: sections[section].links.map((l, i) => (i === index ? { ...l, ...change } : l)),
    });

  return (
    <form
      class="space-y-8"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {sections.map((section, s) => {
        const problem = tried ? headingProblem(sections, s) : null;
        return (
          <fieldset key={s} class="space-y-3" disabled={saving}>
            <legend class="sr-only">{section.heading || "No heading"}</legend>
            <div class="flex items-center gap-2">
              <input
                class={`${INPUT} font-mono uppercase tracking-widest`}
                aria-label="Heading"
                placeholder="No heading (shown first)"
                value={section.heading}
                onInput={(e) => editSection(s, { heading: e.currentTarget.value })}
              />
              <button class={ICON} type="button" aria-label={`Move section ${section.heading} up`} disabled={s === 0} onClick={() => edit(moveSection(sections, s, -1))}>
                ↑
              </button>
              <button class={ICON} type="button" aria-label={`Move section ${section.heading} down`} disabled={s === sections.length - 1} onClick={() => edit(moveSection(sections, s, 1))}>
                ↓
              </button>
              <button
                class={ICON}
                type="button"
                aria-label={`Remove section ${section.heading}`}
                title={section.links.length ? "Move or remove its links first" : undefined}
                disabled={section.links.length > 0}
                onClick={() => edit(sections.filter((_, i) => i !== s))}
              >
                ✕
              </button>
            </div>
            {problem && <p class="text-sm text-red-300">{problem}</p>}
            <ul class="space-y-3 border-l border-white/10 pl-4">
              {section.links.map((link, i) => {
                const wrong = tried ? linkProblem(link) : null;
                return (
                  <li key={i} class="space-y-1">
                    <div class="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                      <input
                        class={`${INPUT} sm:w-56 sm:shrink-0`}
                        aria-label="Name"
                        placeholder="Name"
                        value={link.label}
                        onInput={(e) => editLink(s, i, { label: e.currentTarget.value })}
                      />
                      <input
                        class={INPUT}
                        aria-label="Address"
                        placeholder="https://…"
                        inputMode="url"
                        autocapitalize="none"
                        spellcheck={false}
                        value={link.url}
                        onInput={(e) => editLink(s, i, { url: e.currentTarget.value })}
                      />
                      <button class={ICON} type="button" aria-label={`Move ${link.label} up`} disabled={s === 0 && i === 0} onClick={() => edit(moveLink(sections, s, i, -1))}>
                        ↑
                      </button>
                      <button class={ICON} type="button" aria-label={`Move ${link.label} down`} disabled={s === sections.length - 1 && i === section.links.length - 1} onClick={() => edit(moveLink(sections, s, i, 1))}>
                        ↓
                      </button>
                      <button class={ICON} type="button" aria-label={`Remove ${link.label}`} onClick={() => editSection(s, { links: section.links.filter((_, n) => n !== i) })}>
                        ✕
                      </button>
                    </div>
                    {wrong && <p class="text-sm text-red-300">{wrong}</p>}
                  </li>
                );
              })}
              <li>
                <button class="text-sm text-slate-400 transition-colors hover:text-accent" type="button" onClick={() => editSection(s, { links: [...section.links, { label: "", url: "" }] })}>
                  + Add link
                </button>
              </li>
            </ul>
          </fieldset>
        );
      })}
      <button class="text-sm text-slate-400 transition-colors hover:text-accent" type="button" disabled={saving} onClick={() => edit([...sections, { heading: "", links: [{ label: "", url: "" }] }])}>
        + Add section
      </button>
      <div class="flex flex-wrap items-center gap-3 border-t border-white/10 pt-6">
        <button class={BTN} type="submit" disabled={!dirty || saving}>
          Save
        </button>
        <a class={BTN} href={LINKS_PAGE} target="_blank" rel="noopener">
          View page ↗
        </a>
        <span class="text-sm text-slate-400" role="status">
          {status || (dirty ? "Unsaved changes." : "")}
        </span>
      </div>
    </form>
  );
}
