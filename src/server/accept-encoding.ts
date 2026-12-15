function accepts(header: string | null, encoding: string) {
  const encodings = new Map(
    (header || '')
      .toLowerCase()
      .split(',')
      .map((part) => {
        const [name, ...parameters] = part.trim().split(';');
        const weight = parameters
          .map((p) => p.trim())
          .find((p) => p.startsWith('q='));
        const q = weight ? Number(weight.slice(2)) : 1;
        return [name.trim(), Number.isFinite(q) && q >= 0 && q <= 1 ? q : 0];
      }),
  );
  return (encodings.get(encoding) ?? encodings.get('*') ?? 0) > 0;
}
export const acceptsGzip = (header: string | null) => accepts(header, 'gzip');
export const acceptsBrotli = (header: string | null) => accepts(header, 'br');
