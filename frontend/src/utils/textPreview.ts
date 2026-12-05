/**
 * Builds a clean word-boundary preview without appending trailing ellipsis ("...").
 * Intended for UI slots that pair shortened previews with an explicit "See more" / "Show less" toggle.
 */
export function buildCleanTextPreview(
  rawText: string | undefined | null,
  maxChars = 110
): { preview: string; isLong: boolean } {
  const normalized = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!normalized || normalized.length <= maxChars) {
    return { preview: normalized, isLong: false };
  }

  const candidate = normalized.slice(0, maxChars);
  const lastSpace = candidate.lastIndexOf(' ');
  const cut =
    lastSpace > Math.floor(maxChars * 0.55) ? candidate.slice(0, lastSpace) : candidate;
  const cleaned = cut.replace(/[,;:\-–—.\s]+$/, '').trim();

  return {
    preview: cleaned || candidate.trim(),
    isLong: true,
  };
}
