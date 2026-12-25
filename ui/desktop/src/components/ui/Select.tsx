import React from 'react';
import ReactSelect, {
  components,
  type ContainerProps,
  type DropdownIndicatorProps,
  type MenuProps,
  type SelectInstance,
} from 'react-select';
import { ChevronRight } from 'lucide-react';
import { cn } from '../../utils';
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'framer-motion';

function SettingsMenu(props: MenuProps) {
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const closed = { opacity: 0, scaleY: 0.96 };
  return (
    <motion.div
      data-select-side={present ? props.placement : undefined}
      className={cn(
        'absolute inset-x-0 z-[9999]',
        props.placement === 'top' ? 'bottom-full origin-bottom' : 'top-full origin-top'
      )}
      inert={!present}
      aria-hidden={!present}
      initial={reduced ? false : closed}
      animate={{ opacity: 1, scaleY: 1 }}
      exit={closed}
      transition={{ duration: reduced ? 0 : present ? 0.17 : 0.115, ease: 'easeOut' }}
    >
      <components.Menu {...props} />
    </motion.div>
  );
}

export const settingsSelectComponents = {
  SelectContainer: (props: ContainerProps) => (
    <components.SelectContainer {...props}>
      <AnimatePresence initial={false}>{React.Children.toArray(props.children)}</AnimatePresence>
    </components.SelectContainer>
  ),
  Menu: SettingsMenu,
  DropdownIndicator: (props: DropdownIndicatorProps) => (
    <components.DropdownIndicator {...props}>
      <ChevronRight
        aria-hidden
        className={cn(
          'settings-select-chevron size-4 text-control-muted transition-transform duration-200 motion-reduce:transition-none',
          props.selectProps.menuIsOpen && 'text-choice-text',
          props.selectProps.menuIsOpen && (props.selectProps.menuPlacement === 'top' ? '-rotate-90' : 'rotate-90')
        )}
      />
    </components.DropdownIndicator>
  ),
};

export const Select = ({
  controlClassName,
  appearance = 'default',
  pinnedOption,
  ...props
}: React.ComponentProps<typeof ReactSelect> & {
  controlClassName?: string;
  appearance?: 'default' | 'agent';
  pinnedOption?: unknown;
}) => {
  const select = React.useRef<SelectInstance<unknown, boolean>>(null);
  const [preferTop, setPreferTop] = React.useState(false);
  return (
    <ReactSelect
      ref={select}
      {...props}
      onMenuOpen={() => {
        // A fixed portal measures the viewport, which can extend beyond a dialog.
        const control = select.current?.controlRef;
        if (appearance === 'agent' && control && props.menuPortalTarget) {
          const rect = control.getBoundingClientRect();
          const dialog = control.closest('[role="dialog"]')?.getBoundingClientRect();
          const below = (dialog?.bottom ?? window.innerHeight) - rect.bottom;
          const above = rect.top - (dialog?.top ?? 0);
          setPreferTop(below < (props.maxMenuHeight ?? 240) + 12 && above > below);
        }
        props.onMenuOpen?.();
      }}
      menuPlacement={preferTop ? 'top' : props.menuPlacement}
      unstyled
      isSearchable={props.isSearchable !== false}
      closeMenuOnSelect={props.closeMenuOnSelect !== false}
      blurInputOnSelect={props.blurInputOnSelect !== false}
      classNames={{
        container: () =>
          cn(
            'w-full cursor-pointer relative',
            props.components === settingsSelectComponents && 'settings-select-root'
          ),
        indicatorSeparator: () => 'h-0',
        placeholder: () => 'text-control-muted',
        control: ({ isFocused, isDisabled, menuIsOpen, selectProps }) => cn(
          'cbd-select-control',
          isDisabled && 'cbd-select-disabled',
          menuIsOpen && selectProps.isSearchable && 'cbd-select-editing',
          controlClassName ??
          `w-full min-w-0 rounded-lg border bg-background-primary px-3 py-1 text-sm text-text-primary ${
            isFocused
              ? 'border-action ring-2 ring-action/20'
              : 'border-control-border hover:border-control-muted'
          } ${isDisabled ? 'opacity-50' : 'cursor-pointer'}`
        ),
        menu: () =>
          'my-1 bg-background-primary border border-border-primary rounded-xl text-text-primary shadow-default select__menu z-[9999] absolute',
        menuList: () => 'max-h-60 overflow-y-auto p-1',
        option: ({ isFocused, isSelected, isDisabled }) => {
          let classes = 'rounded-lg py-2 px-3 text-sm cursor-pointer';

          if (isDisabled) {
            classes += ' opacity-50 cursor-not-allowed pointer-events-none';
          } else if (isSelected) {
            classes += ' bg-choice text-choice-text font-medium pointer-events-auto';
          } else if (isFocused) {
            classes += ' bg-background-secondary text-text-primary pointer-events-auto';
          } else {
            classes += ' text-text-primary hover:bg-background-secondary pointer-events-auto';
          }

          return classes;
        },
      }}
      menuShouldBlockScroll={false}
      menuShouldScrollIntoView={props.menuShouldScrollIntoView ?? false}
      tabSelectsValue={props.tabSelectsValue ?? true}
      openMenuOnFocus={false}
      styles={{
        control: (base) =>
          controlClassName
            ? controlClassName.split(/\s+/).includes('cbd-field')
              ? { ...base, minHeight: undefined }
              : base
            : { ...base, minHeight: appearance === 'agent' ? '2.5rem' : '2.25rem' },
        menuPortal: (base) => ({
          ...base,
          ...(appearance === 'agent' ? { zIndex: 9999, pointerEvents: 'auto' } : {}),
        }),
        menu: (base) => ({
          ...base,
          pointerEvents: 'auto',
          zIndex: 9999,
        }),
        menuList: (base) => ({
          ...base,
          maxHeight: props.maxMenuHeight ? base.maxHeight : '240px',
          overflowY: 'auto',
          ...(pinnedOption ? {
            display: 'flex', flexDirection: 'column' as const,
            '& > *': { flexShrink: 0 },
          } : {}),
          pointerEvents: 'auto',
        }),
        option: (base, state) => ({
          ...base,
          ...(pinnedOption && state.data === pinnedOption ? {
            position: 'sticky' as const, top: '-0.25rem', zIndex: 1, order: -1,
            ...(!state.isSelected && !state.isFocused ? { backgroundColor: 'var(--color-background-primary)' } : {}),
          } : {}),
          pointerEvents: 'auto',
          cursor: 'pointer',
        }),
      }}
    />
  );
};
