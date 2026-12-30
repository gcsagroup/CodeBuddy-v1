import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ModelInventoryNotice } from '../../src/components/ModelInventoryNotice';
import { IntlTestWrapper } from '../../src/i18n/test-utils';
import '../../src/styles/main.css';

function Fixture() {
  const [warnings, setWarnings] = useState<string[]>([]);
  const [connection, setConnection] = useState<'idle' | 'loading' | 'failed'>('idle');
  const warning = 'Example tool is unavailable';
  return (
    <main className="p-4">
      <ModelInventoryNotice
        extensionWarnings={warnings}
        notices={connection === 'idle' ? [] : [{
          providerId: 'fixture', providerName: 'Example provider', changes: [],
          loading: connection === 'loading', failed: connection === 'failed',
        }]}
        refresh={async () => setConnection('loading')}
      />
      <div className="flex flex-col items-start gap-3 ml-[440px]">
        <button onClick={() => setWarnings([warning, warning])}>Tool unavailable</button>
        <button onClick={() => setWarnings([])}>Tool recovered</button>
        <button onClick={() => setConnection('loading')}>Start refresh</button>
        <button onClick={() => setConnection('failed')}>Refresh failed</button>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<IntlTestWrapper><Fixture /></IntlTestWrapper>);
