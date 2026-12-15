// Keep version and size suffixes visible when a long model name has to shrink.
export function ModelName({
  name,
  source,
  showSource = false,
}: {
  name: string;
  source?: string;
  showSource?: boolean;
}) {
  const chars = Array.from(name);
  const split = chars.length > 22 ? chars.length - 10 : chars.length;
  return (
    <span className="flex min-w-0 items-center gap-2" title={source ? name + ' · ' + source : name}>
      {split < chars.length && <span className="sr-only">{name}</span>}
      <span className="flex min-w-0" aria-hidden={split < chars.length || undefined}>
        <span className="truncate">{chars.slice(0, split).join('')}</span>
        {split < chars.length && (
          <span className="max-w-[80%] shrink-0 truncate">{chars.slice(split).join('')}</span>
        )}
      </span>
      {source && showSource && (
        <span className="ml-auto max-w-[40%] shrink-0 truncate text-xs text-control-muted">
          {source}
        </span>
      )}
    </span>
  );
}

export function connectionLabels(connections: { id: string; label: string }[]) {
  const seen = new Set<string>();
  const duplicate = new Set<string>();
  for (const { label } of connections) {
    if (seen.has(label)) duplicate.add(label);
    seen.add(label);
  }
  return new Map(
    connections.map(({ id, label }) => [id, duplicate.has(label) ? id + ' · ' + label : label])
  );
}
