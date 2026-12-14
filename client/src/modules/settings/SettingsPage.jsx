import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { PageHeader } from '../../ui-kit';
import { useAuth } from '../../context/AuthContext';
import { SETTINGS_GROUPS, settingsItemsForRole } from '../../config/modules';
import '../home/Dashboard.css';

/** Settings hub: every screen outside the daily flow, opened from the single "Settings" link in the sidebar. */
export default function SettingsPage() {
  const { role } = useAuth();
  const items = settingsItemsForRole(role);
  const groups = SETTINGS_GROUPS.map((g) => ({ ...g, items: items.filter((i) => i.group === g.key) })).filter((g) => g.items.length);

  return (
    <>
      <PageHeader module="Settings" title="Settings" description="Masters, monitoring, reports and administration – everything outside the daily bale-payment flow." />
      <div className="grid grid--cards">
        {groups.map((group) => (
          <div key={group.key} className="module-tile">
            <p className="module-tile__label">{group.label}</p>
            <ul className="module-tile__list">
              {group.items.map((item) => (
                <li key={item.key}>
                  <Link to={item.path} className="module-tile__link">
                    <span className="module-tile__icon"><item.icon size={16} /></span>
                    <span className="module-tile__text">
                      <strong>{item.label}</strong>
                      <span>{item.description}</span>
                    </span>
                    <ArrowRight size={16} className="module-tile__arrow" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </>
  );
}
