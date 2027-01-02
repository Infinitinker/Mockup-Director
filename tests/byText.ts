/** The order of strings by their UTF-16 code units, the one `sort()` uses without a compare function. */

/** Compares two strings by their code units, the same on every machine (unlike `localeCompare`). */
export const byText = (a: string, b: string): number => Number(a > b) - Number(a < b);
