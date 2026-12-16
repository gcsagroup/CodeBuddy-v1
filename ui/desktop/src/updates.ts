import distro from '../codebuddy.distro.json';

export const UPDATES_ENABLED = distro.updatesEnabled;
export const COST_TRACKING_ENABLED = true;
export const ANNOUNCEMENTS_ENABLED = false;
export const CONFIGURATION_ENABLED = true;
export const TELEMETRY_UI_ENABLED = distro.telemetryUiEnabled;
// Keep saved speech connections intact while voice input and playback are deferred.
export const SPEECH_ENABLED = false;
export const DICTATION_ALLOWED_PROVIDERS: string[] | null = null;
