import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Pencil } from 'lucide-react';
import { toast } from 'react-toastify';
import { errorMessage } from '../../utils/conversionUtils';
import { defineMessages, useIntl } from '../../i18n';

const i18n = defineMessages({
  enterText: {
    id: 'inlineEditText.enterText',
    defaultMessage: 'Enter text',
  },
  failedToSave: {
    id: 'inlineEditText.failedToSave',
    defaultMessage: 'Failed to save',
  },
  clickToEdit: {
    id: 'inlineEditText.clickToEdit',
    defaultMessage: 'Click to edit',
  },
  doubleClickToEdit: {
    id: 'inlineEditText.doubleClickToEdit',
    defaultMessage: 'Double-click to edit',
  },
});

interface InlineEditTextProps {
  value: string;
  onSave: (newValue: string) => Promise<void> | void;
  initiallyEditing?: boolean;
  maxLength?: number;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  editClassName?: string;
  onEditStart?: () => void;
  onEditEnd?: () => void;
  allowEmpty?: boolean;
  singleClickEdit?: boolean;
  editButtonLabel?: string;
  editButtonClassName?: string;
}

export const InlineEditText: React.FC<InlineEditTextProps> = ({
  value,
  onSave,
  initiallyEditing = false,
  maxLength = 200,
  placeholder,
  disabled = false,
  className = '',
  editClassName = '',
  onEditStart,
  onEditEnd,
  allowEmpty = false,
  singleClickEdit = true,
  editButtonLabel,
  editButtonClassName = 'opacity-60',
}) => {
  const intl = useIntl();
  const resolvedPlaceholder = placeholder ?? intl.formatMessage(i18n.enterText);
  const [isEditing, setIsEditing] = useState(initiallyEditing);
  const [editValue, setEditValue] = useState(value);
  const [isSaving, setIsSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const originalValue = useRef(value);

  useEffect(() => {
    if (!isEditing) {
      setEditValue(value);
      originalValue.current = value;
    }
  }, [value, isEditing]);

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  const handleStartEdit = useCallback(() => {
    if (disabled || isSaving) return;
    setIsEditing(true);
    setEditValue(value);
    onEditStart?.();
  }, [disabled, isSaving, value, onEditStart]);

  const handleCancel = useCallback(() => {
    setIsEditing(false);
    setEditValue(originalValue.current);
    onEditEnd?.();
  }, [onEditEnd]);

  const handleSave = useCallback(async () => {
    if (isSaving) return;

    const trimmedValue = editValue.trim();

    // Check if value unchanged
    if (trimmedValue === originalValue.current) {
      handleCancel();
      return;
    }

    // Check if empty when not allowed
    if (!allowEmpty && !trimmedValue) {
      handleCancel();
      return;
    }

    setIsSaving(true);
    try {
      await onSave(trimmedValue);
      originalValue.current = trimmedValue;
      setIsEditing(false);
      onEditEnd?.();
    } catch (error) {
      const errMsg = errorMessage(error, intl.formatMessage(i18n.failedToSave));
      console.error('InlineEditText save error:', errMsg);
      toast.error(errMsg);
      setEditValue(originalValue.current);
      handleCancel();
    } finally {
      setIsSaving(false);
    }
  }, [editValue, isSaving, allowEmpty, onSave, handleCancel, onEditEnd, intl]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
      if (e.key === 'Enter' && !isSaving) {
        e.preventDefault();
        handleSave();
      } else if (e.key === 'Escape' && !isSaving) {
        e.preventDefault();
        handleCancel();
      }
    },
    [handleSave, handleCancel, isSaving]
  );

  const handleBlur = useCallback(() => {
    if (!isSaving) {
      handleSave();
    }
  }, [handleSave, isSaving]);

  const handleChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setEditValue(e.target.value);
  }, []);

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      if (singleClickEdit) {
        e.stopPropagation();
        handleStartEdit();
      }
    },
    [singleClickEdit, handleStartEdit]
  );

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      if (!singleClickEdit) {
        e.stopPropagation();
        handleStartEdit();
      }
    },
    [singleClickEdit, handleStartEdit]
  );

  if (isEditing) {
    return (
      <input
        ref={inputRef}
        type="text"
        aria-label={editButtonLabel}
        value={editValue}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        maxLength={maxLength}
        placeholder={resolvedPlaceholder}
        disabled={isSaving}
        className={`
          h-7 w-full min-w-0 rounded-md border border-border-active px-2 text-sm
          bg-background-primary text-text-primary focus:outline-none
          disabled:opacity-50 disabled:cursor-not-allowed
          ${editClassName}
        `}
        onClick={(e) => e.stopPropagation()}
      />
    );
  }

  return (
    <div
      className={`
        cursor-pointer px-2 py-1 rounded
        hover:bg-background-hover
        transition-colors
        ${editButtonLabel ? 'flex items-center gap-1.5' : ''}
        ${disabled ? 'opacity-50 cursor-not-allowed' : ''}
        ${className}
      `}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      title={
        disabled
          ? ''
          : singleClickEdit
            ? intl.formatMessage(i18n.clickToEdit)
            : intl.formatMessage(i18n.doubleClickToEdit)
      }
    >
      {editButtonLabel ? (
        <>
          <span className="min-w-0 flex-1 truncate">
            {value || <span className="text-text-subtle italic">{resolvedPlaceholder}</span>}
          </span>
          <button
            type="button"
            aria-label={editButtonLabel}
            title={editButtonLabel}
            disabled={disabled}
            className={`flex size-5 shrink-0 items-center justify-center rounded text-text-secondary transition-[color,opacity] hover:text-text-primary hover:!opacity-100 focus-visible:text-text-primary focus-visible:!opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-border-primary disabled:pointer-events-none ${editButtonClassName}`}
            onClick={(event) => {
              event.stopPropagation();
              handleStartEdit();
            }}
          >
            <Pencil className="size-3" aria-hidden="true" />
          </button>
        </>
      ) : (
        value || <span className="text-text-subtle italic">{resolvedPlaceholder}</span>
      )}
    </div>
  );
};
