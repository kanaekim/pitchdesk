import type { Settings } from "./db";

/**
 * Pitches must only use facts from Kathy's profile. This pulls the figures out of a
 * draft ($80m, 17, 125k, 75%…) and returns any that appear nowhere in the reference
 * text (her current profile, plus the show's own text so episode titles can be cited).
 * It's a warning shown in the queue, not a block.
 */

const FIGURE = /\$?\d[\d,]*(?:\.\d+)?\s?(?:%|k\b|m\b|b\b|million\b|billion\b|thousand\b)?/gi;

function normalize(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/,/g, "")
    .replace(/million/, "m")
    .replace(/billion/, "b")
    .replace(/thousand/, "k");
}

function figuresIn(text: string): string[] {
  return (text.match(FIGURE) ?? []).map((m) => normalize(m.trim())).filter(Boolean);
}

/** Digits only, so "$80m" and "80 million" and "80" all compare as 80. */
function core(fig: string): string {
  return fig.replace(/[^0-9.]/g, "");
}

export function profileReference(s: Settings): string {
  return [s.offer, s.proof, s.ask, s.topics, s.voice, s.signature, ...(s.subject_lines ?? [])].join("\n");
}

export function unknownFigures(draft: string, reference: string): string[] {
  const known = new Set(figuresIn(reference).map(core));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of draft.match(FIGURE) ?? []) {
    const fig = normalize(m.trim());
    const c = core(fig);
    if (!c || seen.has(fig)) continue;
    seen.add(fig);
    const hasMarker = /[$%kmb]/.test(fig);
    // Ignore bare 1-digit numbers ("2 things") unless they carry a $, % or unit.
    if (!hasMarker && c.replace(".", "").length < 2) continue;
    if (!known.has(c)) out.push(m.trim());
  }
  return out;
}
