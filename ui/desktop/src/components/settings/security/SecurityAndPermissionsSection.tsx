import { SecurityToggle } from './SecurityToggle';
import { Card, CardContent, CardDescription, CardHeader } from '../../ui/card';
import { defineMessages, useIntl } from '../../../i18n';

const i18n = defineMessages({
  title: {
    id: 'securitySettings.title',
    defaultMessage: 'Security and permissions',
  },
  description: {
    id: 'securitySettings.description',
    defaultMessage:
      'Control prompt-injection detection. Tool permissions remain enforced at action time.',
  },
});

export default function SecurityAndPermissionsSection() {
  const intl = useIntl();

  return (
    <section aria-label={intl.formatMessage(i18n.title)}>
      <Card className="@container gap-0 border-border-primary py-0 shadow-none">
        <CardHeader>
          <CardDescription>{intl.formatMessage(i18n.description)}</CardDescription>
        </CardHeader>
        <CardContent className="px-4 @sm:px-5">
          <SecurityToggle />
        </CardContent>
      </Card>
    </section>
  );
}
