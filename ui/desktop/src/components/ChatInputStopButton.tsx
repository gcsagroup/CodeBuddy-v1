import Stop from './ui/Stop';
import { Button } from './ui/button';

interface ChatInputStopButtonProps {
  label: string;
  onStop: () => void;
  stopping?: boolean;
}

export function ChatInputStopButton({ label, onStop, stopping }: ChatInputStopButtonProps) {
  return (
    <Button
      type="button"
      onClick={event => {
        // Stop replaces Send in place. Ignore the remaining clicks of the
        // same gesture, while keeping single clicks and keyboard activation immediate.
        if (event.detail <= 1) onStop();
      }}
      size="sm"
      shape="round"
      disabled={stopping}
      aria-busy={stopping}
      aria-label={label}
      title={label}
      className="composer-primary active:scale-95 disabled:opacity-100"
    >
      <span aria-hidden="true">
        <Stop />
      </span>
    </Button>
  );
}
