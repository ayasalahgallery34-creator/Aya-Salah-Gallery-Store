/**
 * Strict line-by-line product description splitter.
 * - Splits on explicit newlines (\n), bullet markers (•, -, *), and item separators (،, ;, ;, ,).
 * - Preserves decimal numbers and measurements intact (e.g., "2.6 لتر", "1.5 لتر", "18 سم", "1,500 وات").
 * - Never shifts words, sizes, or specs from one line onto another.
 */
export function splitDescriptionToLines(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const text = String(raw).replace(/\r\n?/g, '\n').trim();
  if (!text) return [];

  const result: string[] = [];

  for (const rawLine of text.split('\n')) {
    const trimmedLine = rawLine.trim();
    if (!trimmedLine) continue;

    // Split inline bullet markers that start a new distinct spec inside a single line.
    // Protect decimal dots (2.6) and hyphenated model codes (e.g. X-200 or 220-240).
    const bulletSplit = trimmedLine
      .replace(/\s+[•·▪▸]\s+/g, '\n')
      .replace(/\s+[–—]\s+/g, '\n')
      .replace(/\s+\*\s+/g, '\n')
      .replace(/\s+-\s+(?!\d)/g, '\n');

    for (const chunk of bulletSplit.split('\n')) {
      const cleanedChunk = chunk.trim();
      if (!cleanedChunk) continue;

      // Split on Arabic comma (،), semicolons (;/؛), or ASCII comma NOT between digits.
      const parts = cleanedChunk.split(/\s*(?:[،;؛]|(?<!\d),(?!\d))\s*/g);

      for (const part of parts) {
        // Strip leading bullet markers (•, ·, ▪, ▸, -, *, – , —) ONLY at the start of each item.
        const item = part.replace(/^(?:[•·▪▸*\-–—]+)\s*/g, '').trim();
        if (item) {
          result.push(item);
        }
      }
    }
  }

  return result;
}
