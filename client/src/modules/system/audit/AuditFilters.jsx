import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Button, Input, SearchBar, Select } from '../../../ui-kit';
import { humanize } from '../../bale-payments/shared/format';
import './auditLogs.css';

export const EMPTY_FILTERS = { search: '', actor: '', actorType: '', module: '', action: '', entityId: '', from: '', to: '' };

/** Debounces a text value before it is applied as a filter (avoids one request per keystroke). */
function useDebouncedInput(value, onCommit, delay = 350) {
  const [text, setText] = useState(value);
  useEffect(() => { setText(value); }, [value]);
  useEffect(() => {
    if (text === value) return undefined;
    const t = setTimeout(() => onCommit(text.trim()), delay);
    return () => clearTimeout(t);
  }, [text]);
  return [text, setText];
}

/**
 * Filters bar for the audit log.
 * `options` comes from GET /audit-logs/filters: { actions, actors, actorTypes, modules }.
 */
export default function AuditFilters({ filters, options, onChange, onClear }) {
  const [search, setSearch] = useDebouncedInput(filters.search, (v) => onChange('search', v));
  const [entityId, setEntityId] = useDebouncedInput(filters.entityId, (v) => onChange('entityId', v));
  const actors = options?.actors || [];

  // Actor option value: "<TYPE>|<id or name>" so a user and an agent with the same id stay distinct
  const actorValue = filters.actor ? `${filters.actorType}|${filters.actor}` : '';
  const onActor = (value) => {
    if (!value) { onChange({ actor: '', actorType: '' }); return; }
    const [type, ...rest] = value.split('|');
    onChange({ actor: rest.join('|'), actorType: type });
  };

  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const dateError = filters.from && filters.to && filters.from > filters.to ? '“From” is after “To”' : undefined;
  const active = Object.entries(filters).some(([, v]) => v);

  return (
    <div className="al-toolbar">
      <SearchBar
        placeholder="Search action, record, user or value…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <Select
        label="User / actor"
        placeholder="All actors"
        value={actorValue}
        onChange={(e) => onActor(e.target.value)}
        options={actors.map((a) => ({
          value: `${a.actorType}|${a.actorId ?? a.name}`,
          label: `${a.name} (${humanize(a.actorType)})`,
        }))}
      />
      <Select
        label="Actor type"
        placeholder="All types"
        value={filters.actorType}
        onChange={(e) => onChange({ actorType: e.target.value, actor: '' })}
        options={(options?.actorTypes || ['USER', 'AGENT', 'SYSTEM']).map((t) => ({ value: t, label: humanize(t) }))}
      />
      <Select
        label="Module"
        placeholder="All modules"
        value={filters.module}
        onChange={(e) => onChange('module', e.target.value)}
        options={options?.modules || []}
      />
      <Select
        label="Action"
        placeholder="All actions"
        value={filters.action}
        onChange={(e) => onChange('action', e.target.value)}
        options={(options?.actions || []).map((a) => ({ value: a, label: humanize(a) }))}
      />
      <Input
        label="Record id"
        placeholder="e.g. 42 or PAY-000045"
        value={entityId}
        maxLength={40}
        onChange={(e) => setEntityId(e.target.value)}
      />
      <Input label="From" type="date" max={filters.to || today} value={filters.from} onChange={(e) => onChange('from', e.target.value)} error={dateError} />
      <Input label="To" type="date" min={filters.from || undefined} max={today} value={filters.to} onChange={(e) => onChange('to', e.target.value)} />
      <div className="al-toolbar__clear">
        <Button variant="ghost" icon={X} onClick={onClear} disabled={!active}>Clear filters</Button>
      </div>
    </div>
  );
}
