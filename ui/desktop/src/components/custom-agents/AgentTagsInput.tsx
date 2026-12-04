import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import CreatableSelect from 'react-select/creatable';
import { components } from 'react-select';
import { useAgentText } from './agentMessages';

const defaultTagKeys = [
  'tagCoding',
  'tagReview',
  'tagTesting',
  'tagResearch',
  'tagData',
  'tagDesign',
  'tagWriting',
  'tagPlanning',
] as const;

export function AgentTagsInput({
  value,
  suggestions,
  disabled = false,
  onChange,
}: {
  value: string[];
  suggestions: string[];
  disabled?: boolean;
  onChange: (tags: string[]) => void;
}) {
  const t = useAgentText();
  const inputId = useId();
  const container = useRef<HTMLDivElement>(null);
  const [menuPortalTarget, setMenuPortalTarget] = useState<HTMLElement>();
  useEffect(() => {
    // Match model selectors: escape disclosure clipping while staying in the dialog's focus scope.
    setMenuPortalTarget(
      container.current?.closest<HTMLElement>('[role="dialog"]') ?? document.body
    );
  }, []);
  const [pending, setPending] = useState('');
  const full = value.length >= 16;
  const options = [
    ...new Set([...defaultTagKeys.map((key) => t(key)), ...suggestions, ...value]),
  ].map((tag) => ({ value: tag, label: tag }));
  const add = (text: string) => {
    if (disabled) return;
    const tag = text.trim();
    if (tag && !full && !value.includes(tag)) onChange([...value, tag]);
    setPending('');
  };
  return (
    <div
      ref={container}
      className="space-y-2 text-sm"
      onKeyDown={(event) => {
        if (disabled) return;
        if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return;
        // Let Select handle selection first. An unmatched or already selected
        // tag must not submit the surrounding agent form or prefix the next tag.
        event.preventDefault();
        if (value.includes(pending.trim())) setPending('');
      }}
    >
      <label htmlFor={inputId}>{t('tagsLabel')}</label>
      <CreatableSelect<{ value: string; label: string }, true>
        inputId={inputId}
        isMulti
        isDisabled={disabled}
        unstyled
        isClearable={false}
        closeMenuOnSelect={false}
        blurInputOnSelect={false}
        tabSelectsValue={false}
        maxMenuHeight={192}
        menuPortalTarget={menuPortalTarget}
        menuPosition={menuPortalTarget ? 'fixed' : 'absolute'}
        menuPlacement="auto"
        menuShouldScrollIntoView={false}
        value={value.map((tag) => ({ value: tag, label: tag }))}
        options={options}
        inputValue={pending}
        placeholder={t(full ? 'tagLimit' : 'tagPlaceholder', { count: 16 })}
        formatCreateLabel={(tag) => t('createTag', { tag: tag.trim() })}
        noOptionsMessage={() => t(full ? 'tagLimit' : 'emptySearch', { count: 16 })}
        isValidNewOption={(text) =>
          Boolean(text.trim()) &&
          text.trim().length <= 200 &&
          !full &&
          !options.some((option) => option.value === text.trim())
        }
        isOptionDisabled={(option) => full && !value.includes(option.value)}
        onInputChange={(text, action) => {
          if (disabled) return;
          if (action.action === 'input-change') setPending(text.slice(0, 200));
          if (action.action === 'set-value') setPending('');
        }}
        onChange={(selected) => {
          if (!disabled) onChange(selected.map((option) => option.value));
        }}
        onCreateOption={add}
        onBlur={() => add(pending)}
        ariaLiveMessages={{
          guidance: () => '',
          onChange: ({ labels }) => (labels ?? []).join(' · '),
          onFocus: ({ label }) => label,
          onFilter: ({ resultsMessage }) => resultsMessage,
        }}
        screenReaderStatus={({ count }) => t('tagResults', { count })}
        components={{
          IndicatorSeparator: null,
          DropdownIndicator: (props) => (
            <components.DropdownIndicator {...props}>
              <ChevronDown
                className={`size-4 text-text-secondary transition-transform duration-150 motion-reduce:transition-none ${props.selectProps.menuIsOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </components.DropdownIndicator>
          ),
          MultiValueRemove: (props) => (
            <components.MultiValueRemove
              {...props}
              innerProps={{
                ...props.innerProps,
                'aria-label': t('removeTag', { tag: props.data.value }),
              }}
            >
              <X className="size-3.5" aria-hidden="true" />
            </components.MultiValueRemove>
          ),
        }}
        styles={{ menuPortal: (base) => ({ ...base, zIndex: 9999, pointerEvents: 'auto' }) }}
        classNames={{
          control: ({ isFocused }) =>
            `min-h-11 rounded-lg border border-border-primary bg-background-primary px-2 py-1 ${isFocused ? 'ring-2 ring-blue-500/25' : ''}`,
          valueContainer: () => 'flex flex-wrap gap-1.5',
          multiValue: () =>
            'max-w-full items-center rounded-md bg-blue-50 text-blue-800 dark:bg-blue-500/15 dark:text-blue-200',
          multiValueLabel: () => 'min-w-0 truncate py-1 pl-2 text-sm',
          multiValueRemove: () =>
            'ml-1 rounded-r-md p-1.5 hover:bg-blue-100 dark:hover:bg-blue-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30',
          input: () => 'my-1 min-w-16 text-sm text-text-primary',
          placeholder: () => 'text-sm text-text-secondary',
          menu: () =>
            'z-50 mt-1 overflow-hidden rounded-lg border border-border-primary bg-background-primary shadow-lg',
          menuList: () => 'py-1',
          option: ({ isFocused, isDisabled }) =>
            `cursor-pointer px-3 py-2 text-sm ${isDisabled ? 'text-text-secondary opacity-40' : isFocused ? 'bg-blue-50 text-blue-800 dark:bg-blue-500/15 dark:text-blue-200' : 'text-text-primary'}`,
          noOptionsMessage: () => 'px-3 py-2 text-sm text-text-secondary',
        }}
      />
    </div>
  );
}
