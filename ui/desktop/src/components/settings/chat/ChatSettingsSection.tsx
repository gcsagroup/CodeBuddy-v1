import { ResponseStylesSection } from '../response_styles/ResponseStylesSection';
import { GlobalInstructionsSection } from './GlobalInstructionsSection';
import { FollowUpSettings } from './FollowUpSettings';

export default function ChatSettingsSection() {
  return (
    <div className="divide-y divide-border-primary">
      <div className="pb-4">
        <FollowUpSettings />
      </div>
      <div className="py-4">
        <ResponseStylesSection />
      </div>
      <div className="pt-5">
        <GlobalInstructionsSection />
      </div>
    </div>
  );
}
