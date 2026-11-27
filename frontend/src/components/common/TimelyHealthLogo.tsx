import React from 'react';

interface LogoProps {
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  className?: string;
}

export const TimelyHealthLogo: React.FC<LogoProps> = ({
  size = 'md',
  showTagline = true,
  className = '',
}) => {
  const heights = { sm: 32, md: 44, lg: 58 };
  const targetHeight = heights[size];
  const widthRatio = showTagline ? 300 / 80 : 280 / 80;
  const targetWidth = targetHeight * widthRatio;

  return (
    <div className={`timely-health-logo ${className}`} style={{ display: 'inline-flex', alignItems: 'center' }}>
      <svg
        width={targetWidth}
        height={targetHeight}
        viewBox="0 0 320 84"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        style={{ overflow: 'visible', maxWidth: '100%', height: 'auto' }}
      >
        <defs>
          <linearGradient id="dialGrad" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#00b4d8" />
            <stop offset="45%" stopColor="#0072ce" />
            <stop offset="100%" stopColor="#00a896" />
          </linearGradient>
          <linearGradient id="checkGrad" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#0072ce" />
            <stop offset="55%" stopColor="#0284c7" />
            <stop offset="100%" stopColor="#00a896" />
          </linearGradient>
          <filter id="glowEffect" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="0" stdDeviation="3" floodColor="#00a896" floodOpacity="0.35" />
          </filter>
        </defs>

        {/* Speedometer / Clock Dial Arc */}
        <g transform="translate(10, 2)">
          {/* Bottom left small dots */}
          <circle cx="28" cy="62" r="2.2" fill="#00b4d8" opacity="0.85" />
          <circle cx="21" cy="52" r="2.8" fill="#00b4d8" />
          <circle cx="18" cy="40" r="3.2" fill="#00a896" />
          <circle cx="20" cy="28" r="3.6" fill="#0072ce" />
          <circle cx="26" cy="18" r="4.0" fill="#0072ce" />

          {/* Upper dashes */}
          <rect x="36" y="8" width="8" height="5.5" rx="2.75" transform="rotate(-15 36 8)" fill="#0072ce" />
          <rect x="49" y="8" width="9" height="5.5" rx="2.75" transform="rotate(15 49 8)" fill="#0284c7" />
          <rect x="62" y="14" width="8.5" height="5.5" rx="2.75" transform="rotate(35 62 14)" fill="#00a896" />
          <rect x="71" y="24" width="7" height="5" rx="2.5" transform="rotate(55 71 24)" fill="#00a896" />

          {/* Center Checkmark */}
          <path
            d="M 33 44 L 46 58 L 68 28"
            fill="none"
            stroke="url(#checkGrad)"
            strokeWidth="5.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>

        {/* Brand Text */}
        <g transform="translate(100, 48)">
          <text
            x="0"
            y="0"
            fontFamily="'Plus Jakarta Sans', 'Inter', -apple-system, sans-serif"
            fontWeight="800"
            fontSize="30"
            letterSpacing="0.01em"
          >
            <tspan fill="#0072ce">TIMELY</tspan>
            <tspan fill="#00a896"> HEALTH</tspan>
          </text>

          {showTagline && (
            <text
              x="36"
              y="22"
              fontFamily="'Caveat', cursive, 'Brush Script MT', sans-serif"
              fontSize="20"
              fontWeight="600"
              fill="#94a3b8"
              fontStyle="italic"
              letterSpacing="0.02em"
            >
              Connecting Communities...
            </text>
          )}
        </g>
      </svg>
    </div>
  );
};

export const TimelyHealthIcon: React.FC<{ size?: number }> = ({ size = 32 }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 84 84"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ overflow: 'visible' }}
    >
      <defs>
        <linearGradient id="iconCheckGrad" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#0072ce" />
          <stop offset="60%" stopColor="#0284c7" />
          <stop offset="100%" stopColor="#00a896" />
        </linearGradient>
      </defs>
      {/* Dots and dashes */}
      <circle cx="28" cy="62" r="2.4" fill="#00b4d8" />
      <circle cx="20" cy="52" r="3.0" fill="#00b4d8" />
      <circle cx="17" cy="40" r="3.4" fill="#00a896" />
      <circle cx="19" cy="27" r="3.8" fill="#0072ce" />
      <circle cx="26" cy="16" r="4.2" fill="#0072ce" />

      <rect x="36" y="8" width="8.5" height="5.5" rx="2.75" transform="rotate(-15 36 8)" fill="#0072ce" />
      <rect x="50" y="8" width="9.5" height="5.5" rx="2.75" transform="rotate(15 50 8)" fill="#0284c7" />
      <rect x="63" y="14" width="8.5" height="5.5" rx="2.75" transform="rotate(35 63 14)" fill="#00a896" />
      <rect x="72" y="24" width="7" height="5" rx="2.5" transform="rotate(55 72 24)" fill="#00a896" />

      {/* Checkmark */}
      <path
        d="M 31 43 L 45 57 L 68 26"
        fill="none"
        stroke="url(#iconCheckGrad)"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
