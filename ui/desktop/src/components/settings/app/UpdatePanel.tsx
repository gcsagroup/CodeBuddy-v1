import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../../ui/dialog';
import { defineMessages, useIntl } from '../../../i18n';
import UpdateSection from './UpdateSection';
import { useRef } from 'react';

const messages = defineMessages({
  title: { id: 'productUpdate.panelTitle', defaultMessage: 'CodeBuddy update' },
  hint: { id: 'productUpdate.panelHint', defaultMessage: 'You can close this panel and keep working while the update downloads.' },
});

export function UpdatePanel({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const intl = useIntl();
  const opener = useRef<HTMLElement | null>(null);
  const title = useRef<globalThis.HTMLHeadingElement | null>(null);
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[85vh] overflow-y-auto text-text-primary sm:max-w-lg"
      onOpenAutoFocus={event => {
        opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        // Focusing an input inside a closed <details> opens it in Chromium.
        event.preventDefault();
        title.current?.focus();
      }}
      onCloseAutoFocus={event => {
        if (opener.current?.isConnected) { event.preventDefault(); opener.current.focus(); }
      }}>
      <DialogTitle ref={title} tabIndex={-1} className="outline-none">{intl.formatMessage(messages.title)}</DialogTitle>
      <DialogDescription>{intl.formatMessage(messages.hint)}</DialogDescription>
      <UpdateSection compact />
    </DialogContent>
  </Dialog>;
}
