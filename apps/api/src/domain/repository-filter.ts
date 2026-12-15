export interface FilterableRepository {
  readonly fullName: string;
  readonly canPush: boolean;
}

/**
 * Keeps only repositories the user can push to (releasing needs that) and, when
 * a query is given, those whose full name contains it. Case-insensitive.
 */
export function filterRepositories<T extends FilterableRepository>(
  repositories: readonly T[],
  query: string | undefined,
): T[] {
  const needle = (query ?? "").trim().toLowerCase();
  return repositories.filter(
    (repository) =>
      repository.canPush && (needle === "" || repository.fullName.toLowerCase().includes(needle)),
  );
}
