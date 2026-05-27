import { DocsIcon, InfoIcon } from './icons';

interface Props {
  headline: string;
  reason: string;
  docsHref?: string;
  cta?: { label: string; onClick(): void };
}

/*
 * Actionable empty-state. Icon + headline + reason + optional docs link +
 * optional CTA. Shares chrome tokens with MetricCard so empty states feel
 * like part of the card grid, not like a separate error surface.
 */
export default function EmptyState({ headline, reason, docsHref, cta }: Props) {
  return (
    <div className="empty-state empty-state--card" role="status">
      <div
        className="empty-state-icon"
        data-testid="empty-state-icon"
        aria-hidden
      >
        <InfoIcon size={24} />
      </div>
      <div className="empty-state-body">
        <h4 className="empty-state-headline">{headline}</h4>
        <p className="empty-state-reason">{reason}</p>
        {docsHref && (
          <a
            className="empty-state-docs"
            href={docsHref}
            rel="noreferrer noopener"
          >
            <DocsIcon size={14} />
            <span>See docs</span>
          </a>
        )}
        {cta && (
          <button type="button" className="empty-state-cta" onClick={cta.onClick}>
            {cta.label}
          </button>
        )}
      </div>
    </div>
  );
}
