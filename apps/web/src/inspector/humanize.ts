const ACRONYMS = new Set(['x', 'y', 'url', 'rgb', 'id']);

/** "charsPerSecond" -> "Chars per second". Known acronyms (X, Y, URL, RGB, ID) stay upper case. */
export function humanizeName(name: string): string {
  const words = name
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => (ACRONYMS.has(word.toLowerCase()) ? word.toUpperCase() : word.toLowerCase()));
  const [first, ...rest] = words;
  if (!first) return name;
  const head = ACRONYMS.has(first.toLowerCase()) ? first : first[0]?.toUpperCase() + first.slice(1);
  return [head, ...rest].join(' ');
}
