/**
 * Whether a value can be the id of a row. Postgres answers with an error, and not with zero rows, to an id
 * that is not a UUID, so an address with a made-up id has to be "not found" before it is asked.
 */
export function isRowId(value: string): boolean {
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}
