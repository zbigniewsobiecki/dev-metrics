import { useScopeOptions } from '../api/scopeOptions';
import { useFilters } from '../state/filters';
import DateRangePicker from './DateRangePicker';
import MultiSelectPopover from './MultiSelectPopover';
import SegmentedControl from './SegmentedControl';

/*
 * FilterBar — composes the new controls:
 *   - DateRangePicker with 7/30/90/custom presets
 *   - Repo multi-select popover (searchable; options from /api/scope/options)
 *   - Jira project multi-select popover (same)
 *   - Bots segmented toggle (include/exclude)
 *   - Business-hours segmented toggle (on/off)
 *
 * Filter state is URL-durable (state/filters.ts → useSearchParams). Every
 * change writes the URL; reload reconstructs scope; the URL is shareable.
 */
export default function FilterBar() {
  const [filters, update] = useFilters();
  const scope = useScopeOptions();

  return (
    <div className="filter-bar">
      <DateRangePicker
        from={filters.from}
        to={filters.to}
        onChange={({ from, to }) => update({ from, to })}
      />
      <MultiSelectPopover
        label="Repos"
        options={scope.repos}
        value={filters.repos ?? []}
        onChange={(repos) => update({ repos: repos.length === 0 ? undefined : repos })}
        isLoading={scope.isLoading}
      />
      <MultiSelectPopover
        label="Projects"
        options={scope.jiraProjects}
        value={filters.jiraProjects ?? []}
        onChange={(jiraProjects) =>
          update({ jiraProjects: jiraProjects.length === 0 ? undefined : jiraProjects })
        }
        isLoading={scope.isLoading}
      />
      <div className="filter-bar__group">
        <span className="filter-bar__group-label">Bots</span>
        <SegmentedControl
          ariaLabel="bots"
          value={filters.includeBots ? 'include' : 'exclude'}
          options={[
            { value: 'exclude', label: 'Exclude' },
            { value: 'include', label: 'Include' },
          ]}
          onChange={(v) => update({ includeBots: v === 'include' })}
        />
      </div>
      <div className="filter-bar__group">
        <span className="filter-bar__group-label">Business hours</span>
        <SegmentedControl
          ariaLabel="business hours"
          value={filters.businessHours ? 'on' : 'off'}
          options={[
            { value: 'on', label: 'On' },
            { value: 'off', label: 'Off' },
          ]}
          onChange={(v) => update({ businessHours: v === 'on' })}
        />
      </div>
    </div>
  );
}
