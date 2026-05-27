export type SpaceDimension = 'S' | 'P' | 'A' | 'C' | 'E';

interface Props {
  dimensions: SpaceDimension[];
}

const DIMENSION_INFO: Record<SpaceDimension, { name: string; definition: string }> = {
  S: { name: 'Satisfaction', definition: 'Developer well-being and engagement.' },
  P: { name: 'Performance', definition: 'Outcomes the team delivers (quality, value, predictability).' },
  A: { name: 'Activity', definition: 'Counts of actions — useful but easily mis-read in isolation.' },
  C: { name: 'Communication', definition: 'How information flows between collaborators.' },
  E: { name: 'Efficiency', definition: 'Flow time and minimal interruptions across the value stream.' },
};

/**
 * SPACE-dimension letter badges (Forsgren et al., ACM Queue 2021). Reinforces
 * the multidimensional stance the platform inherits from the SPACE framework.
 *
 * Renders nothing when dimensions array is empty or contains only invalid letters.
 */
export default function SpaceBadge({ dimensions }: Props) {
  const valid = dimensions.filter((d): d is SpaceDimension => d in DIMENSION_INFO);
  if (valid.length === 0) return null;
  return (
    <span className="space-badges" data-testid="space-badges">
      {valid.map((d) => {
        const info = DIMENSION_INFO[d];
        return (
          <abbr
            key={d}
            className="space-badge"
            data-dimension={d}
            title={`${info.name} — ${info.definition}`}
          >
            {d}
          </abbr>
        );
      })}
    </span>
  );
}
