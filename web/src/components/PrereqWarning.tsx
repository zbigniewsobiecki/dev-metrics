import { DocsIcon, WarningIcon } from './icons';

interface Props {
  reason: string;
  source?: string;
  docsHref?: string;
}

/*
 * Prerequisite-warning card. Replaces the former inline yellow div with a
 * visually stronger treatment: a warning icon, a strong "Not computable"
 * headline, the reason, an optional source chip, and an optional docs link.
 *
 * The anti-pattern stance treats prereq warnings as first-class chrome,
 * not a gentle advisory. Honesty is load-bearing.
 */
export default function PrereqWarning({ reason, source, docsHref }: Props) {
  return (
    <div className="prereq-warning prereq-warning--strong" role="status">
      <div className="prereq-warning__icon" aria-hidden>
        <WarningIcon size={18} />
      </div>
      <div className="prereq-warning__body">
        <div className="prereq-warning__headline">
          <strong>Not computable</strong>
          {source && <span className="prereq-warning__source">{source}</span>}
        </div>
        <p className="prereq-warning__reason">{reason}</p>
        {docsHref && (
          <a className="prereq-warning__docs" href={docsHref} rel="noreferrer noopener">
            <DocsIcon size={14} />
            <span>docs</span>
          </a>
        )}
      </div>
    </div>
  );
}
