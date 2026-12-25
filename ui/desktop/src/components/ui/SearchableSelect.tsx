import { Children, isValidElement, useState, type ReactNode } from 'react';
import { createFilter } from 'react-select';
import { ModelName } from './ModelName';
import { currentLocale } from '../../i18n';
import { selectNativeText } from '../../utils/nativeLocalization';
import { Select, settingsSelectComponents } from './Select';

const filterChoice = createFilter();

export const SHORT_LIST_LIMIT = 6;

interface Props {
  children: ReactNode;
  id?: string;
  'aria-label'?: string;
  value: string | number;
  disabled?: boolean;
  settingsMenu?: boolean;
  modelGroups?: boolean;
  pinDefault?: boolean;
  triggerLabel?: string;
  menuPortalTarget?: HTMLElement;
  menuHeight?: number;
  menuPlacement?: 'auto' | 'top' | 'bottom';
  className?: string;
  onValueChange: (value: string) => void;
  onMenuOpenChange?: (open: boolean) => void;
}

interface Choice {
  label: string;
  value: string;
  isDisabled: boolean;
  group: string;
}

// Accept the same option and optgroup markup for both the short and searchable views.
function collectOptions(children: ReactNode, group = '', disabled = false): Choice[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement<React.OptionHTMLAttributes<globalThis.HTMLOptionElement>>(child)) return [];
    const props = child.props;
    if (child.type === 'optgroup') {
      return collectOptions(props.children, props.label, disabled || props.disabled);
    }
    const text = props.label ?? Children.toArray(props.children).join('').trim();
    return [
      {
        group,
        value: String(props.value ?? text),
        label: text,
        isDisabled: Boolean(disabled || props.disabled),
      },
    ];
  });
}

export function SearchableSelect({
  children,
  value,
  onValueChange,
  onMenuOpenChange,
  settingsMenu,
  modelGroups,
  pinDefault,
  triggerLabel,
  menuPortalTarget,
  menuHeight = 196,
  menuPlacement,
  ...props
}: Props) {
  const portaledSettings = Boolean(settingsMenu && menuPortalTarget);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searching = Boolean(query);
  const options = collectOptions(children);
  // Rank exact model names before variants, without merging provider identities.
  if (pinDefault && searching) {
    const exact = (option: Choice) => Number(option.label.toLowerCase() === query);
    options.sort((a, b) => exact(b) - exact(a));
  }
  const groups = new Map<string, Choice[]>();
  for (const option of options) {
    if (!option.group) continue;
    if (!modelGroups) {
      if (!option.label.includes(option.group)) option.label += ' · ' + option.group;
      continue;
    }
    if (!groups.has(option.group)) groups.set(option.group, []);
    groups.get(option.group)?.push(option);
  }
  const searchable = Boolean(pinDefault) || groups.size > 1 || options.length > SHORT_LIST_LIMIT;
  if (!settingsMenu && !searchable && !modelGroups) {
    return (
      <select {...props} value={value} onChange={(e) => onValueChange(e.target.value)}>
        {children}
      </select>
    );
  }
  // Keep the reset action visible, but make Enter choose the first search result.
  const pinned = pinDefault ? options.find(o => o.value === '') : undefined;
  const selected = options.find((option) => option.value === String(value));
  const search = selectNativeText(
    currentLocale,
    modelGroups ? 'Search models or connections' : 'Type to search…',
    modelGroups ? '搜索模型或连接' : '输入关键词搜索…',
    modelGroups ? '搜尋模型或連線' : '輸入關鍵字搜尋…'
  );
  const items = groups.size > 1
    ? [
        ...options.filter(o => !o.group),
        ...Array.from(groups, ([label, options]) => ({ label, options })),
      ]
    : selected?.value && !searching
      ? [selected, ...options.filter(o => o !== selected)]
      : options;
  const rest = pinned ? items.filter(item => item !== pinned) : items;
  const noModelMatch = pinned && searching && !options.some(option =>
    option !== pinned && !option.isDisabled && filterChoice({
      label: option.group ? option.label + ' · ' + option.group : option.label,
      value: option.value,
      data: option,
    }, query)
  );
  return (
    <Select
      classNamePrefix={settingsMenu ? 'settings-select' : undefined}
      components={settingsMenu ? settingsSelectComponents : undefined}
      menuPortalTarget={menuPortalTarget}
      menuPosition={menuPortalTarget ? 'fixed' : 'absolute'}
      formatGroupLabel={
        modelGroups
          ? ({ label }) => (
              <div
                className="mx-3 mt-2 mb-1 truncate text-xs font-medium text-control-muted"
                title={label}
              >
                {label}
              </div>
            )
          : undefined
      }
      getOptionLabel={
        modelGroups
          ? (item) => {
              const { label, group } = item as Choice;
              return group ? label + ' · ' + group : label;
            }
          : undefined
      }
      formatOptionLabel={
        modelGroups
          ? (item, { context }) => {
              const { label, group } = item as Choice;
              if (!group) return label;
              return (
                <>
                  <ModelName
                    name={label}
                    source={group}
                    showSource={context === 'value' && groups.size > 1}
                  />
                  {context === 'menu' && groups.size > 1 && (
                    <span className="sr-only">{group}</span>
                  )}
                </>
              );
            }
          : triggerLabel
            ? (item, { context }) => context === 'value' ? triggerLabel : (item as Choice).label
            : undefined
      }
      isSearchable={searchable}
      inputId={props.id}
      aria-label={props['aria-label']}
      isDisabled={props.disabled}
      controlClassName={props.className}
      value={selected ?? null}
      options={pinned ? (searching ? [...rest, pinned] : [pinned, ...rest]) : items}
      pinnedOption={pinned}
      onInputChange={pinDefault ? text => setQuery(text.trim().toLowerCase()) : undefined}
      onKeyDown={noModelMatch ? event => {
        if (event.key === 'Enter') event.preventDefault();
      } : undefined}
      filterOption={pinned ? (candidate, input) =>
        candidate.data === pinned || filterChoice(candidate, input) : undefined}
      controlShouldRenderValue={!open || !searchable}
      placeholder={search}
      noOptionsMessage={() =>
        selectNativeText(currentLocale, 'No matches', '没有匹配项', '沒有符合項目')
      }
      appearance={portaledSettings ? 'agent' : 'default'}
      maxMenuHeight={menuHeight}
      minMenuHeight={portaledSettings ? menuHeight : 80}
      menuPlacement={menuPlacement ?? (settingsMenu && !menuPortalTarget ? 'bottom' : 'auto')}
      menuShouldScrollIntoView
      tabSelectsValue={false}
      onMenuOpen={() => { setOpen(true); onMenuOpenChange?.(true); }}
      onMenuClose={() => { setOpen(false); onMenuOpenChange?.(false); }}
      onChange={(option) => {
        if (option) onValueChange((option as Choice).value);
      }}
    />
  );
}
