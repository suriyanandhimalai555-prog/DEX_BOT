/**
 * Escapes SQL LIKE metacharacters so user input is matched literally. Prisma's `contains` /
 * `startsWith` / `endsWith` filters pass `%` and `_` through to LIKE/ILIKE unescaped, so a search
 * for "%" would otherwise match every row. Postgres uses backslash as the default LIKE escape.
 */
export function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, '\\$&');
}
