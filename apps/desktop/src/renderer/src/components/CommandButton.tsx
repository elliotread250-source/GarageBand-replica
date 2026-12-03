import { Icon, type IconName } from '@gbr/ui-kit';
import type { CSSProperties, ReactNode } from 'react';
import { isChecked, isEnabled, isImplemented, runCommand } from '../commands/registry';
import { primaryShortcut } from '../commands/shortcuts';
import { t } from '../i18n';
import { useUi } from '../state/ui';
import styles from './Shell.module.css';

interface CommandButtonProps {
  command: string;
  /** Quick Help topic id (en.json "qh.<id>"). */
  qh: string;
  icon?: IconName;
  children?: ReactNode;
  /** Overrides the registry's checked state (for buttons whose lit state has extra meaning). */
  pressed?: boolean;
  /** CSS colour used when lit, e.g. "var(--play)". Defaults to the accent. */
  lit?: string;
  litFg?: string;
  className?: string;
}

/** A control-bar style button bound to a command. Unimplemented commands render disabled with "Not available yet". */
export function CommandButton({ command, qh, icon, children, pressed, lit, litFg, className }: CommandButtonProps) {
  const overrides = useUi((s) => s.settings?.shortcuts) ?? {};
  const implemented = isImplemented(command);
  const enabled = implemented && isEnabled(command);
  const shortcut = primaryShortcut(command, overrides);
  const name = t(`qh.${qh}.title`);
  const tip = implemented ? (shortcut ? `${name} (${shortcut})` : name) : `${name}: ${t('common.notAvailable')}`;
  const isPressed = pressed ?? isChecked(command);
  return (
    <button
      type="button"
      className={`${styles.cbButton} ${className ?? ''}`}
      data-qh={qh}
      data-command={command}
      aria-label={name}
      aria-pressed={isPressed}
      title={tip}
      disabled={!enabled}
      style={{ '--lit': lit, '--lit-fg': litFg } as CSSProperties}
      onClick={() => runCommand(command)}
    >
      {icon ? <Icon name={icon} /> : children}
    </button>
  );
}
