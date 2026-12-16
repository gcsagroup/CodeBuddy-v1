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
      onClick={onStop}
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
