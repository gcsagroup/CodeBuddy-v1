// Lexical ranking proposes metadata candidates only; callers retain selection,
// visibility, loading and permission decisions.
export function searchMetadata(items, query, describe = item => item) {
  const terms = [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))];
  const scored = items.map(item => {
    const { name, description } = describe(item);
    let coverage = 0, score = 0;
    for (const term of terms) {
      const inName = name.toLowerCase().includes(term);
      const inDescription = description?.toLowerCase().includes(term);
      if (inName || inDescription) coverage++;
      score += (inName ? 3 : 0) + (inDescription ? 1 : 0);
    }
    return { item, name, coverage, score };
  });
  const bestCoverage = Math.max(0, ...scored.map(item => item.coverage));
  const bestScore = Math.max(0, ...scored.filter(item => item.coverage === bestCoverage).map(item => item.score));
  const matches = scored.filter(item => !terms.length ||
    (item.coverage > 0 && item.coverage === bestCoverage && item.score === bestScore))
    .sort((a, b) => a.name.localeCompare(b.name)).map(item => item.item);
  return { terms, matches };
}
