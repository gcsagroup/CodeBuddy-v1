import { useEffect, useState } from 'react';
import { fetchCanonicalModelInfo, type CanonicalModelInfo } from '../utils/canonical';

// Capacity belongs to the backend model resolver. A previous selection or a
// frontend constant must never stand in for a pending authoritative response.
export function useModelCapacity(provider?: string | null, model?: string | null, nativeLimit?: number) {
  const key = JSON.stringify([provider, model]);
  const [result, setResult] = useState<{ key: string; nativeLimit?: number; info: CanonicalModelInfo | null } | null>(null);
  // Replay often delivers the same limit just after the resolver. Don't blank
  // a verified value or fetch it twice when the two agree.
  const matches = result?.key === key &&
    (result.nativeLimit === nativeLimit || result.info?.contextLimit === nativeLimit && nativeLimit != null);
  useEffect(() => {
    if (!provider || !model || matches) return;
    let current = true;
    void fetchCanonicalModelInfo(provider, model).then(info => {
      if (!current) return;
      const valid = info && info.provider === provider && info.model === model && info.contextLimit > 0;
      setResult({ key, nativeLimit, info: valid ? info : null });
    });
    return () => { current = false; };
  }, [provider, model, key, nativeLimit, matches]);
  return matches ? result.info : null;
}
