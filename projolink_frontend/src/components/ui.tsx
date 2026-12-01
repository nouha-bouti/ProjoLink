import React from 'react';

interface PageHeaderProps {
  title: React.ReactNode;
  description?: string;
  actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  description,
  actions,
}) => {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-2xl sm:text-[34px] font-semibold tracking-tight text-[#0b0b0c] dark:text-white leading-tight [text-wrap:balance]">
          {title}
        </h1>
        {description && (
          <p className="mt-1 text-sm text-[#8a8d93]">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
};

interface SurfaceCardProps {
  children: React.ReactNode;
  className?: string;
  padded?: 'none' | 'sm' | 'md' | 'lg';
}

export const SurfaceCard: React.FC<SurfaceCardProps> = ({
  children,
  className = '',
  padded = 'md',
}) => {
  const padClass = {
    none: '',
    sm: 'p-4 sm:p-5',
    md: 'p-5 sm:p-6',
    lg: 'p-6 sm:p-7',
  }[padded];

  return (
    <div
      className={`rounded-[24px] bg-white dark:bg-[#151517] border border-[#0b0b0c]/6 dark:border-[#232326] shadow-[0_1px_3px_rgba(11,11,12,0.03)] ${padClass} ${className}`}
    >
      {children}
    </div>
  );
};

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}

export const SectionHeader: React.FC<SectionHeaderProps> = ({
  title,
  subtitle,
  right,
}) => {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#0b0b0c]/6 dark:border-[#232326]">
      <div>
        <h2 className="font-display text-lg font-semibold text-[#0b0b0c] dark:text-white">
          {title}
        </h2>
        {subtitle && (
          <p className="text-xs text-[#8a8d93] mt-0.5">{subtitle}</p>
        )}
      </div>
      {right && <div className="shrink-0">{right}</div>}
    </div>
  );
};

interface KpiCardProps {
  label: string;
  value: React.ReactNode;
  chip?: string;
  chipTone?: 'neutral' | 'fault' | 'ink';
  hint?: string;
  minHeight?: string;
}

export const KpiCard: React.FC<KpiCardProps> = ({
  label,
  value,
  chip,
  chipTone = 'neutral',
  hint,
  minHeight = 'min-h-[164px]',
}) => {
  const chipClasses = {
    neutral: 'bg-[#EFEFF0] dark:bg-[#232326] text-[#0b0b0c] dark:text-white',
    fault: 'bg-[#C8102E]/10 text-[#C8102E]',
    ink: 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]',
  }[chipTone];

  return (
    <SurfaceCard
      padded="md"
      className={`flex flex-col justify-between ${minHeight}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#8a8d93]">{label}</span>
        {chip && (
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums whitespace-nowrap ${chipClasses}`}
          >
            {chip}
          </span>
        )}
      </div>
      <div className="mt-4">
        <div className="font-display text-3xl sm:text-[40px] font-semibold tracking-tight text-[#0b0b0c] dark:text-white tabular-nums leading-none">
          {value}
        </div>
        {hint && <p className="mt-2.5 text-xs text-[#8a8d93]">{hint}</p>}
      </div>
    </SurfaceCard>
  );
};

interface SegmentedOption<T extends string> {
  id: T;
  label: string;
  tone?: 'default' | 'fault';
}

interface SegmentedPillsProps<T extends string> {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  variant?: 'canvas' | 'surface';
}

export function SegmentedPills<T extends string>({
  options,
  value,
  onChange,
  variant = 'canvas',
}: SegmentedPillsProps<T>) {
  const wrapperClass =
    variant === 'surface'
      ? 'bg-white dark:bg-[#151517] border border-[#0b0b0c]/8 dark:border-[#232326] shadow-[0_1px_2px_rgba(11,11,12,0.03)]'
      : 'bg-[#EFEFF0] dark:bg-[#0b0b0c]';

  return (
    <div className={`inline-flex flex-wrap items-center gap-0.5 p-1 rounded-full ${wrapperClass}`}>
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              active
                ? opt.tone === 'fault'
                  ? 'bg-[#C8102E] text-white'
                  : 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]'
                : 'text-[#8a8d93] hover:text-[#0b0b0c] dark:hover:text-white'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

interface StatusBadgeProps {
  children: React.ReactNode;
  tone?: 'quiet' | 'fault' | 'ink';
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  children,
  tone = 'quiet',
}) => {
  const classes = {
    quiet: 'bg-[#EFEFF0] dark:bg-[#232326] text-[#8a8d93]',
    fault: 'bg-[#C8102E]/10 text-[#C8102E]',
    ink: 'bg-[#0b0b0c] dark:bg-white text-white dark:text-[#0b0b0c]',
  }[tone];

  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${classes}`}
    >
      {children}
    </span>
  );
};
