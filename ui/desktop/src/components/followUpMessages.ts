import { defineMessages } from '../i18n';

export const followUpMessages = defineMessages({
  title: { id: 'followUp.title', defaultMessage: 'Add new messages to the current task' },
  description: { id: 'followUp.description', defaultMessage: 'When off, messages wait until the current turn ends. Ctrl+Enter reverses this for one message.' },
  steer: { id: 'followUp.steer', defaultMessage: 'Steer' },
  queue: { id: 'followUp.queue', defaultMessage: 'Queue' },
  steerSend: { id: 'followUp.steerSend', defaultMessage: 'Steer the current task (Ctrl+Enter to queue)' },
  queuedSend: { id: 'followUp.queuedSend', defaultMessage: 'Queue for the next turn (Ctrl+Enter to steer)' },
  admitted: { id: 'followUp.admitted', defaultMessage: 'Received; waiting for the current task to process' },
  failed: { id: 'followUp.failed', defaultMessage: 'Could not save this preference. Please try again.' },
  loading: { id: 'followUp.loading', defaultMessage: 'Loading follow-up mode' },
  loadFailed: { id: 'followUp.loadFailed', defaultMessage: 'Could not read follow-up mode. Reopen chat settings and retry.' },
  retry: { id: 'followUp.retry', defaultMessage: 'Retry' },
  holdForEdit: { id: 'followUp.holdForEdit', defaultMessage: 'Keep for editing' },
  requeue: { id: 'followUp.requeue', defaultMessage: 'Not sent: queue this message instead' },
  unavailable: { id: 'followUp.unavailable', defaultMessage: 'This runtime does not support steering. Restart the updated preview, or queue this message instead.' },
  localPending: { id: 'followUp.localPending', defaultMessage: 'Unconfirmed local messages ({count})' },
  attachments: { id: 'followUp.attachments', defaultMessage: 'Attachments: {count}' },
});
