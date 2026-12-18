import { defineMessages, type IntlShape } from 'react-intl';

// Examples describe intended use, not acceptance results for the current installation.
const examples: Record<string, { id: string; defaultMessage: string }> = defineMessages({
  "qwencomputer": { id: 'capabilityExample.qwencomputer', defaultMessage: 'Open an application, inspect its window, and operate a specified control.' },
  "computercontroller": { id: 'capabilityExample.computercontroller', defaultMessage: 'Extract PDF text and images or save web files; use Office document skills for Word, Excel, and PowerPoint.' },
  "developer": { id: 'capabilityExample.developer', defaultMessage: 'Read project files, edit code, and run tests.' },
  "git": { id: 'capabilityExample.git', defaultMessage: 'Inspect changes and history; preview and perform authorized version-control operations.' },
  "analyze": { id: 'capabilityExample.analyze', defaultMessage: 'Find functions and inspect source-code structure.' },
  "memory": { id: 'capabilityExample.memory', defaultMessage: 'Save or retrieve legacy global memories, stored separately from project memory.' },
  "projectmemory": { id: 'capabilityExample.projectmemory', defaultMessage: 'Remember project conventions and retrieve them in later tasks.' },
  "codepromemory": { id: 'capabilityExample.codepromemory', defaultMessage: 'Retrieve project activity records to provide context for later tasks.' },
  "skills": { id: 'capabilityExample.skills', defaultMessage: 'Discover and load skill instructions relevant to the task.' },
  "chatrecall": { id: 'capabilityExample.chatrecall', defaultMessage: 'Search previous conversations for earlier decisions.' },
  "extensionmanager": { id: 'capabilityExample.extensionmanager', defaultMessage: 'Discover extensions and enable or disable them for a task.' },
  "summon": { id: 'capabilityExample.summon', defaultMessage: 'Delegate independent subtasks and collect their results.' },
  "todo": { id: 'capabilityExample.todo', defaultMessage: 'Maintain a session checklist; a checked item is not proof of acceptance.' },
  "tom": { id: 'capabilityExample.tom', defaultMessage: 'Inject configured persistent context into model requests; this capability exposes no callable tools.' },
  "summarize": { id: 'capabilityExample.summarize', defaultMessage: 'Summarize selected files in relation to a question.' },
  "codeexecution": { id: 'capabilityExample.codeexecution', defaultMessage: 'Execute TypeScript and inspect its result and errors.' },
  "apps": { id: 'capabilityExample.apps', defaultMessage: 'Create and manage small applications in isolated windows.' },
  "autovisualiser": { id: 'capabilityExample.autovisualiser', defaultMessage: 'Visualize data and verify the chart type and values.' },
});

export function capabilityExample(key: string, intl: IntlShape): string | undefined {
  const id = key.toLowerCase().replace(/[ _-]/g, '');
  return Object.prototype.hasOwnProperty.call(examples, id) ? intl.formatMessage(examples[id]) : undefined;
}
