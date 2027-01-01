/** Finds figures in an answer that do not appear in the data the assistant was given. */
const FIGURE = /(?:Rs\.?|PKR)\s*-?\d[\d,]*(?:\.\d+)?(?:\s*(?:lakh|lac|crore|million|thousand|k)\b)?|-?\b\d{1,3}(?:,\d{2,3})+(?:\.\d+)?\b|-?\b\d+(?:\.\d+)?\s*(?:lakh|lac|crore|million|thousand)\b|-?\b\d{4,}(?:\.\d+)?\b/gi;
const SCALE: Record<string, number> = { thousand: 1e3, k: 1e3, lakh: 1e5, lac: 1e5, million: 1e6, crore: 1e7 };

function value(figure: string) {
  const word = /(lakh|lac|crore|million|thousand|k)$/i.exec(figure.trim())?.[1].toLowerCase();
  const digits = figure.replace(/rs\.?|pkr/gi, '').replace(/[^\d.]/g, '').replace(/^\.|\.$/g, '');
  return Math.abs(Number(digits) * (word ? SCALE[word] : 1));
}

export function unverifiedFigures(answer: string, sources: string[]): string[] {
  const known = new Set<number>();
  for (const source of sources) {
    for (const match of source.matchAll(/-?\d[\d,]*(?:\.\d+)?/g)) {
      const n = Math.abs(Number(match[0].replace(/,/g, '')));
      known.add(n);
      known.add(Math.round(n));
    }
  }
  const text = answer.replace(/\b\d{4}-\d{2}(-\d{2})?\b/g, ' ');
  const missing = (text.match(FIGURE) ?? []).filter((figure) => {
    const n = value(figure);
    // A bare year is not a money figure.
    if (/^\d{4}$/.test(figure) && n >= 1990 && n <= 2100) return false;
    return !known.has(n);
  });
  // Punctuation after a figure belongs to the sentence.
  return [...new Set(missing.map((m) => m.trim().replace(/[,.]+$/, '')))];
}
