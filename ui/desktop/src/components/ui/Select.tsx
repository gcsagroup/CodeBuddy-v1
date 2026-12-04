import React from 'react';
import ReactSelect from 'react-select';

export const Select = ({
  controlClassName,
  appearance = 'default',
  ...props
}: React.ComponentProps<typeof ReactSelect> & {
  controlClassName?: string;
  appearance?: 'default' | 'agent';
}) => {
  return (
    <ReactSelect
      {...props}
      unstyled
      isSearchable={props.isSearchable !== false}
      closeMenuOnSelect={props.closeMenuOnSelect !== false}
      blurInputOnSelect={props.blurInputOnSelect !== false}
      classNames={{
        container: () => 'w-full cursor-pointer relative',
        indicatorSeparator: () => 'h-0',
        control: ({ isFocused }) =>
          controlClassName ??
          (appearance === 'agent'
            ? `min-h-10 border border-border-primary rounded-lg w-full min-w-0 px-3 py-2 text-sm bg-background-primary text-text-primary ${isFocused ? 'ring-2 ring-inset ring-blue-500/30' : ''}`
            : `border ${isFocused ? 'border-border-primary' : 'border-border-primary'} focus:border-border-primary hover:border-border-primary rounded-md w-full px-4 py-2 text-sm text-text-secondary hover:cursor-pointer`),
        menu: () =>
          'mt-1 bg-background-primary border border-border-primary rounded-md text-text-secondary shadow-lg select__menu z-[9999] absolute',
        menuList: () => 'max-h-60 overflow-y-auto py-1',
        option: ({ isFocused, isSelected, isDisabled }) => {
          let classes = 'py-2 px-4 text-sm cursor-pointer';

          if (isDisabled) {
            classes += ' opacity-50 cursor-not-allowed pointer-events-none';
          } else if (isSelected) {
            classes +=
              appearance === 'agent'
                ? ' bg-blue-50 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200 pointer-events-auto'
                : ' bg-background-inverse text-text-inverse pointer-events-auto';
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
          pointerEvents: 'auto',
        }),
        option: (base) => ({
          ...base,
          pointerEvents: 'auto',
          cursor: 'pointer',
        }),
      }}
    />
  );
};
