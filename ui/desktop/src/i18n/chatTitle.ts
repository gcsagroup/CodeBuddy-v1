import type { IntlShape } from 'react-intl';

export function chatTitle(intl: IntlShape, name: string, userNamed?: boolean) {
  if (!userNamed && (name === '新对话' || name === 'New Session')) {
    return intl.formatMessage({ id: 'chatTitle.newChat', defaultMessage: 'New Chat' });
  }
  return name;
}
