import { ErrorIcon, RefreshIcon } from './icons';

interface Props {
  message: string;
  title?: string;
  onRetry?: () => void;
}

/*
 * On-brand error surface. Icon + title + message + optional retry button.
 * Tokens drive colour — uses --color-bad and --color-bad-surface so errors
 * read consistently across the app (and with the light/dark theme flip).
 */
export default function ErrorCard({ message, title = 'Something went wrong', onRetry }: Props) {
  return (
    <div className="error-card" role="alert">
      <div className="error-card__icon" aria-hidden>
        <ErrorIcon size={20} />
      </div>
      <div className="error-card__body">
        <h4 className="error-card__title">{title}</h4>
        <p className="error-card__message">{message}</p>
        {onRetry && (
          <button type="button" className="error-card__retry" onClick={onRetry}>
            <RefreshIcon size={14} />
            <span>Retry</span>
          </button>
        )}
      </div>
    </div>
  );
}
