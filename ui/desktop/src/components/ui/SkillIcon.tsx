import {
  BookOpen,
  Bug,
  FileCheck,
  FlaskConical,
  MessagesSquare,
  Network,
  Package,
  Palette,
  PawPrint,
  Users,
  PanelsTopLeft,
  FileText,
  Database,
  ChartColumn,
  ChartPie,
  PenLine,
  ScanEye,
  Blocks,
  Send,
  Type,
  BookMarked,
  BadgeCheck,
  Bot,
  CodeXml,
} from 'lucide-react';

const skillIcons = new Map([
  ['architecture-designer', Network],
  ['code-review-and-quality', FileCheck],
  ['diagnosing-bugs', Bug],
  ['frontend-design', Palette],
  ['grill-me', MessagesSquare],
  ['grilling', MessagesSquare],
  ['hatch-pet', PawPrint],
  ['jtbd-usability-testing', Users],
  ['source-driven-development', BookOpen],
  ['test-driven-development', FlaskConical],
  ['web-design-guidelines', PanelsTopLeft],
  ['codebuddy-debug', Bug],
  ['codebuddy-code-review', FileCheck],
  ['codebuddy-testing-strategy', FlaskConical],
  ['codebuddy-write-spec', FileText],
  ['codebuddy-explore-data', Database],
  ['codebuddy-validate-data', ChartColumn],
  ['codebuddy-content-creation', PenLine],
  ['codebuddy-frontend-design', Palette],
  ['codebuddy-design-critique', ScanEye],
  ['codebuddy-design-system', Blocks],
  ['codebuddy-design-handoff', Send],
  ['codebuddy-ux-copy', Type],
  ['codebuddy-synthesize-research', BookMarked],
  ['codebuddy-data-visualization', ChartPie],
  ['codebuddy-brand-review', BadgeCheck],
  ['agent-creator', Bot],
  ['code-navigation', CodeXml],
]);

export function SkillIcon({ name, small = false }: { name: string; small?: boolean }) {
  const Icon = skillIcons.get(name) ?? Package;
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center bg-[#edf6f2] text-[#428276] dark:bg-[#213b34] dark:text-[#95cabb] ${small ? 'size-7 rounded-lg' : 'size-9 rounded-[11px]'}`}
    >
      <Icon className="size-4" />
    </span>
  );
}
