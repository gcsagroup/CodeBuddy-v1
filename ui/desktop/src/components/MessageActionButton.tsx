import type { ReactNode } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/Tooltip';

export function MessageActionButton({
  label,
  hint = label,
  children,
  onClick,
  disabled,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Tooltip delayDuration={250}>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-background-secondary hover:text-text-primary focus-visible:ring-1 focus-visible:ring-border-active disabled:opacity-50"
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent sideOffset={5}>{hint}</TooltipContent>
    </Tooltip>
  );
}
