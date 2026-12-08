import { useState } from 'react';
import { Badge, Button, Card, EmptyState, PageHeader, SearchBar, Select, Table, Tabs } from '../ui-kit';
import { ALL_ITEMS } from '../config/modules';
import { useAuth } from '../context/AuthContext';
import './ModuleScreen.css';

/**
 * Placeholder scaffold shared by every module screen during the foundation phase.
 * Shows the final layout (header, actions, filters, tabs, table columns, empty state)
 * with NO functionality. When a developer picks up a module, they replace this
 * with real data fetching inside src/modules/<module>/.
 *
 * Props:
 *  itemKey   – key from config/modules.js (gives title, module, description, icon)
 *  actions   – [{ label, icon, variant }]  (hidden for read-only roles unless readOnlySafe)
 *  filters   – [{ placeholder, options }]
 *  tabs      – [{ value, label }]
 *  columns   – table columns (see ui-kit Table)
 *  empty     – { title, description }
 *  children  – extra content rendered above the table (e.g. summary KPIs)
 */
export default function ModuleScreen({ itemKey, actions = [], filters = [], tabs, columns = [], empty = {}, searchPlaceholder, children }) {
  const item = ALL_ITEMS.find((i) => i.key === itemKey);
  const { readOnly } = useAuth();
  const [tab, setTab] = useState(tabs?.[0]?.value);
  const visibleActions = actions.filter((a) => !readOnly || a.readOnlySafe);

  return (
    <div className="page">
      <PageHeader
        module={item?.module}
        title={item?.label}
        description={item?.description}
        badge={<Badge tone="warning" dot>Foundation · not wired yet</Badge>}
        actions={visibleActions.map((a, i) => (
          <Button
            key={a.label}
            icon={a.icon}
            variant={a.variant || (i === visibleActions.length - 1 ? 'primary' : 'outline')}
            disabled
            title="Available when this module is developed"
          >
            {a.label}
          </Button>
        ))}
      />

      {children}

      <Card flush>
        {tabs && (
          <div className="module-screen__tabs">
            <Tabs tabs={tabs} value={tab} onChange={setTab} />
          </div>
        )}
        <div className="module-screen__toolbar">
          <SearchBar placeholder={searchPlaceholder || `Search ${item?.label?.toLowerCase() || ''}…`} disabled />
          {filters.map((f) => (
            <Select key={f.placeholder} placeholder={f.placeholder} options={f.options || []} disabled className="module-screen__filter" />
          ))}
        </div>
        <Table
          columns={columns}
          rows={[]}
          empty={
            <EmptyState
              icon={item?.icon}
              title={empty.title || `No ${item?.label?.toLowerCase()} yet`}
              description={empty.description || 'This screen is a placeholder. Data appears here once the module is developed.'}
            />
          }
        />
      </Card>
    </div>
  );
}
