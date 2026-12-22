/** Product titles are shared by the chat header, sidebar and history. */
export function isPlaceholderTitle(title) {
  return title === 'New Session' || title === '新对话';
}

const titleFields = ['id', 'title', 'messageCount', 'globalConversation', 'readonlyHistory', 'userSetName', 'nativeSessionId'];

function needsTitle(session, provisional) {
  return session && !session.globalConversation && !session.readonlyHistory &&
    !session.userSetName && (isPlaceholderTitle(session.title) || (provisional && session.title === provisional));
}

// Only model-proposed titles pass through here. Never rewrite a user's rename.
function displayTitle(value) {
  if (typeof value !== 'string') return;
  let text = value.trim();
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      text = parsed.label ?? parsed.title;
    } catch { return; }
  }
  if (typeof text !== 'string') return;
  text = text.replace(/^\s*⏵[^\n]*/u, '').replace(/<!--progress:[^\r\n]*?-->/g, '').trim();
  if (!text || /<!--progress|^[{[]|[\r\n]/.test(text)) return;
  return text;
}

function applyTitle(saved, original, proposal, provisional) {
  const title = displayTitle(proposal);
  if (needsTitle(saved, provisional) && saved.nativeSessionId === original.nativeSessionId &&
      title && !isPlaceholderTitle(title)) {
    if (saved.title === title) return;
    saved.title = title;
    return saved.title;
  }
}

function firstRequest(users) {
  return users.filter(update => !update._meta?.goose?.scheduled && update.content?.type === 'text')
    .map(update => update.content.text).join('\n').trim().slice(0, 6000);
}

export function proposeFirstTurnTitle(host, original, users, updates, signal, early = false) {
  if (!needsTitle(original) || original.messageCount > 0 || signal.aborted) return;
  const user = firstRequest(users);
  if (!user) return;
  const assistant = early ? '' : updates.filter(update => update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text')
    .map(update => update.content.text).join('').trim().slice(0, 6000);
  // Intermediate tool narration cannot establish the outcome. Name the
  // requested topic immediately without treating progress as a final reply.
  try {
    return Promise.resolve(host.driver.generateTitle(original.id, { user, assistant, ...(early ? { topicOnly: true } : {}) }, signal)).catch(() => undefined);
  } catch {
    // Naming is optional metadata: synchronous adapter errors must not abort
    // the tool turn any more than a rejected model request would.
    return undefined;
  }
}

export async function nameFirstTurn(host, original, users, updates, signal, proposal, provisional) {
  try {
    const title = await (proposal ?? proposeFirstTurnTitle(host, original, users, updates, signal));
    if (signal.aborted || !title || isPlaceholderTitle(title)) return;
    let updated;
    await host.store.updateSession(original.id, saved => {
      if (!signal.aborted) updated = applyTitle(saved, original, title, provisional);
    });
    return updated;
  } catch { console.error('[session title] Could not project the first-turn title'); }
}

// Only the provisional title published by this turn may be replaced by its proposal.
export function firstTurnTitles(host, original, users, updates, signal, notify) {
  let provisional, pending;
  const user = needsTitle(original) && original.messageCount === 0 ? firstRequest(users) : '';
  async function publish(proposal) {
    const title = await nameFirstTurn(host, original, users, updates, signal, proposal, provisional);
    if (title && !signal.aborted) {
      try { notify(title); } catch { console.error('[session title] Could not notify client'); }
    }
    return title;
  }
  return {
    async preview() {
      if (!user || signal.aborted) return;
      try {
        const title = await host.driver.previewTitle?.(user);
        if (title) provisional = await publish(title);
      } catch { console.error('[session title] Could not preview the first request'); }
    },
    onTool() {
      if (!user || pending) return;
      const proposal = proposeFirstTurnTitle(host, original, users, updates, signal, true);
      if (proposal) pending = publish(proposal);
    },
    async finish() {
      if (!user) return;
      if (pending) await pending;
      else await nameFirstTurn(host, original, users, updates, signal, undefined, provisional);
    },
  };
}

export async function restoreMissingTitles(host) {
  const candidates = host.store.read(['sessions'], { sessionFields: titleFields }).sessions
    .filter(session => needsTitle(session) && session.messageCount > 0);
  if (!candidates.length) return;
  // The native title is already durable. Repair only the product projection,
  // without running inference, replaying work or reordering old chats.
  const native = await host.driver.listSessions();
  const titles = new Map(native.map(row => [row.sessionId, row.projections?.values?.title]));
  for (const original of candidates) {
    if (host.closing) break;
    if (!titles.has(original.id)) continue;
    let title = titles.get(original.id);
    if (!title) {
      // A cold session can lack a projection-cache entry after a crash.
      try {
        const history = await host.driver.history(original.id);
        title = history.events.findLast(event => event.type === 'session/title')?.data.title;
      } catch {
        console.error('[session title] Could not read the native title for', original.id);
        continue;
      }
    }
    if (title && !isPlaceholderTitle(title)) {
      let updated;
      await host.store.updateSession(original.id, saved => {
        const previous = saved.title;
        if (!host.closing) applyTitle(saved, original, title);
        if (saved.title !== previous) updated = saved.title;
      });
      if (updated) for (const connection of host.connections ?? []) {
        if (!connection.background) connection.notify('session/update', {
          sessionId: original.id, update: { sessionUpdate: 'session_info_update', title: updated },
        });
      }
    }
  }
}
