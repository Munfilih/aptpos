type SearchableValue = string | number | null | undefined;

export const tokenizeSearchTerms = (value: string): string[] =>
  value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .match(/[\p{L}\p{N}]+/gu) ?? [];

export const matchesSearchTerms = (
  query: string,
  values: readonly SearchableValue[]
): boolean => {
  const queryTerms = tokenizeSearchTerms(query);
  if (queryTerms.length === 0) return false;

  const searchableTerms = values.flatMap((value) =>
    tokenizeSearchTerms(String(value ?? ''))
  );
  return queryTerms.every((queryTerm) =>
    searchableTerms.some((searchableTerm) => searchableTerm.includes(queryTerm))
  );
};
