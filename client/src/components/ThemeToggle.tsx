import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme, type ThemePreference } from '../theme.js';

export function ThemeToggle() {
  const { preference, systemTheme, setPreference } = useTheme();

  const options: Array<{
    value: ThemePreference;
    label: string;
    title: string;
    Icon: typeof Sun;
  }> = [
    {
      value: 'system',
      label: 'Auto',
      title: `Match system theme (currently ${systemTheme})`,
      Icon: Monitor,
    },
    {
      value: 'light',
      label: 'Light',
      title: 'Switch to light theme',
      Icon: Sun,
    },
    {
      value: 'dark',
      label: 'Dark',
      title: 'Switch to dark theme',
      Icon: Moon,
    },
  ];

  return (
    <div
      role="group"
      aria-label="Color theme"
      className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-700 dark:bg-slate-800/80"
    >
      {options.map(({ value, label, title, Icon }) => {
        const active = preference === value;
        return (
          <button
            key={value}
            type="button"
            title={title}
            aria-label={title}
            aria-pressed={active}
            onClick={() => setPreference(value)}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
              active
                ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-slate-50'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
