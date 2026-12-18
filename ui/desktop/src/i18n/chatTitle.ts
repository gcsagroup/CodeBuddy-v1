import type { IntlShape } from 'react-intl';

export function isDefaultChatTitle(name: string) {
  return !name || name === '新对话' || name === 'New Session' || name === 'New Chat';
}

export function chatTitle(intl: IntlShape, name: string, userNamed?: boolean) {
  if (!userNamed && isDefaultChatTitle(name)) {
    return intl.formatMessage({ id: 'chatTitle.newChat', defaultMessage: 'New Chat' });
  }
  return name;
}
