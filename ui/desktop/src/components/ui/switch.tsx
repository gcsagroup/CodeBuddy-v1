import * as React from 'react';
import * as SwitchPrimitives from '@radix-ui/react-switch';
import { cn } from '../../utils';

export const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root> & {
    variant?: 'default' | 'mono';
    busy?: boolean;
  }
>(({ className, variant: _variant, busy = false, disabled, ...props }, ref) => (
  <SwitchPrimitives.Root
    disabled={disabled || busy}
    aria-busy={busy || undefined}
    className={cn(
      'peer inline-flex h-[16px] w-[28px] shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action focus-visible:ring-offset-2 focus-visible:ring-offset-background-primary',
      (!busy || disabled) && 'disabled:cursor-default disabled:opacity-50',
      'data-[state=checked]:bg-action data-[state=unchecked]:bg-neutral-300 dark:data-[state=unchecked]:bg-neutral-500',
      className
    )}
    {...props}
    ref={ref}
  >
    <SwitchPrimitives.Thumb
      className={cn(
        'pointer-events-none block h-3 w-3 rounded-full shadow-lg ring-0 transition-transform',
        'bg-white data-[state=checked]:bg-on-action data-[state=checked]:translate-x-3 data-[state=unchecked]:translate-x-0'
      )}
    />
  </SwitchPrimitives.Root>
));
Switch.displayName = SwitchPrimitives.Root.displayName;
