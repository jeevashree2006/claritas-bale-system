import { NavLink, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { findItemByPath, sidebarForRole } from '../config/modules';
import { ROLE_LABELS } from '../config/roles';
import { IconButton } from '../ui-kit';
import BrandLogo from '../components/BrandLogo';
import './Sidebar.css';

/** Module-wise navigation, generated from config/modules.js and filtered by the user's role. */
export default function Sidebar({ collapsed, mobile, open, onClose }) {
  const { role } = useAuth();
  const sections = sidebarForRole(role);
  // Screens opened from the Settings hub keep the Settings link highlighted
  const inSettings = findItemByPath(useLocation().pathname)?.moduleKey === 'settings';

  const cls = ['sidebar', collapsed && 'sidebar--collapsed', mobile && 'sidebar--mobile', mobile && open && 'sidebar--open']
    .filter(Boolean).join(' ');

  return (
    <aside className={cls} aria-label="Main navigation">
      <div className="sidebar__brand">
        <BrandLogo variant={collapsed ? 'mark' : 'full'} />
        {mobile && <IconButton icon={X} label="Close menu" className="sidebar__close" onClick={onClose} />}
      </div>

      <nav className="sidebar__nav">
        {sections.map((section) => (
          <div key={section.key} className="sidebar__section">
            {collapsed || !section.label ? <div className="sidebar__divider" /> : <p className="sidebar__section-label">{section.label}</p>}
            {section.items.map((item) => (
              <NavLink
                key={item.key}
                to={item.path}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) => `sidebar__link ${isActive || (inSettings && item.key === 'settings-home') ? 'sidebar__link--active' : ''}`}
              >
                <item.icon size={18} className="sidebar__icon" />
                {!collapsed && <span>{item.label}</span>}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      {!collapsed && (
        <div className="sidebar__footer">
          <span className="sidebar__role-dot" />
          Signed in as {ROLE_LABELS[role] || role}
        </div>
      )}
    </aside>
  );
}
