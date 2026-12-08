import { SearchBar, Select } from '../ui-kit';
import './ListToolbar.css';

/**
 * Search + filter row for list screens, wired to usePagedList.
 *   <ListToolbar list={list} searchPlaceholder="Search vendors…"
 *     filters={[{ key: 'status', placeholder: 'Any status', options: [...] }]} />
 * Date filters: { key: 'date_from', type: 'date', label: 'From' }
 */
export default function ListToolbar({ list, searchPlaceholder, filters = [], children }) {
  return (
    <div className="list-toolbar">
      <SearchBar placeholder={searchPlaceholder} value={list.filters.search} onChange={(e) => list.setFilter('search', e.target.value)} />
      {filters.map((f) => (f.type === 'date' ? (
        <label key={f.key} className="list-toolbar__date">
          <span>{f.label}</span>
          <input type="date" className="field__input" value={list.filters[f.key] || ''} onChange={(e) => list.setFilter(f.key, e.target.value)} />
        </label>
      ) : (
        <Select
          key={f.key}
          className="list-toolbar__filter"
          aria-label={f.placeholder}
          placeholder={f.placeholder}
          options={f.options}
          value={list.filters[f.key] || ''}
          onChange={(e) => list.setFilter(f.key, e.target.value)}
        />
      )))}
      {children}
    </div>
  );
}
