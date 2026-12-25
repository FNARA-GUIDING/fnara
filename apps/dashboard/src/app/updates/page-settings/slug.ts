/** An address to start from: `Tidemark Café` gives `tidemark-cafe`. Empty when nothing in the name can be used. */
export function slugFrom(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 64)
    .replace(/^-|-$/g, '');
  return slug.length < 3 ? '' : slug;
}
