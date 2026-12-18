import type { ReactNode } from 'react';
import { CodeBuddyMark } from '../CodeBuddyMark';
import './welcome-orbit.css';

export function WelcomeOrbit({ children }: { children?: ReactNode }) {
  return (
    <span className="welcome-orbit" aria-hidden="true">
      <span className="welcome-orbit-glow" />
      <svg className="welcome-orbit-rings welcome-orbit-track" viewBox="0 0 80 80" fill="none">
        <ellipse
          cx="40"
          cy="40"
          rx="34"
          ry="22"
          stroke="#8cb4ff"
          strokeOpacity=".6"
          strokeWidth=".7"
        />
        <circle cx="74" cy="40" r="2.6" fill="#9ccaff" />
      </svg>
      <svg
        className="welcome-orbit-rings welcome-orbit-track welcome-orbit-track-secondary"
        viewBox="0 0 80 80"
        fill="none"
      >
        <ellipse
          cx="40"
          cy="40"
          rx="23"
          ry="35"
          stroke="#bea2ff"
          strokeOpacity=".5"
          strokeWidth=".7"
        />
        <circle cx="40" cy="5" r="2" fill="#b9a0ff" />
      </svg>
      {children ?? <CodeBuddyMark className="welcome-orbit-mark" />}
    </span>
  );
}
