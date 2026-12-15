import { defineMessages, useIntl } from '../../../i18n';
import { FileText } from 'lucide-react';
import { Check } from '../../icons';
import { Card, CardContent, CardDescription, CardHeader } from '../../ui/card';
import { Button } from '../../ui/button';
import { InstructionFileEditor } from '../instructions/InstructionFileEditor';

const i18n = defineMessages({
  title: {
    id: 'globalInstructions.title',
    defaultMessage: 'CodeBuddy rules',
  },
  description: {
    id: 'globalInstructions.description',
    defaultMessage:
      'Provide rules for every new conversation on this computer. Project rules override conflicting global rules.',
  },
  placeholder: {
    id: 'globalInstructions.placeholder',
    defaultMessage: 'Enter your global rules here...',
  },
  unavailable: {
    id: 'globalInstructions.unavailable',
    defaultMessage: 'The CodeBuddy home directory is unavailable.',
  },
  savedSuccessfully: {
    id: 'goosehintsModal.savedSuccessfully',
    defaultMessage: 'Saved successfully',
  },
  saving: {
    id: 'goosehintsModal.saving',
    defaultMessage: 'Saving...',
  },
  save: {
    id: 'globalInstructions.save',
    defaultMessage: 'Save rules',
  },
});

export const GlobalInstructionsSection = () => {
  const intl = useIntl();
  const homeDirectory = window.appConfig.get('CODEBUDDY_HOME');

  return (
    <Card className="border-border-primary shadow-none">
      <CardHeader className="border-b border-border-primary">
        <h3 className="flex items-center gap-3 text-sm font-medium text-text-primary">
          <FileText className="size-5 text-text-secondary" aria-hidden />
          {intl.formatMessage(i18n.title)}
        </h3>
        <CardDescription className="pl-8">{intl.formatMessage(i18n.description)}</CardDescription>
      </CardHeader>
      <CardContent>
        {typeof homeDirectory === 'string' && homeDirectory.trim() ? (
          <InstructionFileEditor
            allowRuleImport
            directory={homeDirectory}
            placeholder={intl.formatMessage(i18n.placeholder)}
            textareaClassName="h-36 min-h-24 max-h-[55vh] leading-relaxed"
            renderActions={({ isSaving, saveFile, saveSuccess, importAction }) => (
              <div className="mt-3 flex flex-wrap items-center justify-end gap-3">
                <div className="mr-auto flex flex-wrap items-center gap-2">{importAction}</div>
                {saveSuccess && (
                  <span
                    role="status"
                    className="flex items-center gap-1 text-sm text-green-700 dark:text-green-300"
                  >
                    <Check className="h-4 w-4" />
                    {intl.formatMessage(i18n.savedSuccessfully)}
                  </span>
                )}
                <Button onClick={() => void saveFile()} disabled={isSaving}>
                  {isSaving ? intl.formatMessage(i18n.saving) : intl.formatMessage(i18n.save)}
                </Button>
              </div>
            )}
          />
        ) : (
          <p
            role="alert"
            className="rounded-lg border border-border-primary bg-background-secondary p-3 text-sm text-red-700 dark:text-red-300"
          >
            {intl.formatMessage(i18n.unavailable)}
          </p>
        )}
      </CardContent>
    </Card>
  );
};
