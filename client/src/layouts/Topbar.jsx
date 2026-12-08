import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Menu, PanelLeftClose, PanelLeftOpen, Bell, LogOut, ChevronDown } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { findItemByPath } from '../config/modules';
import { ROLES, ROLE_LABELS } from '../config/roles';
import { IconButton, Avatar, Badge } from '../ui-kit';
import './Topbar.css';

export default function Topbar({ onToggleSidebar, collapsed, mobile }) {
  const { user, role, logout } = useAuth();
  const { pathname } = useLocation();
  const current = findItemByPath(pathname);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const close = (e) => !menuRef.current?.contains(e.target) && setMenuOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuOpen]);

  const toggleIcon = mobile ? Menu : collapsed ? PanelLeftOpen : PanelLeftClose;

  return (
    <header className="topbar">
      <IconButton icon={toggleIcon} label={mobile ? 'Open menu' : 'Toggle sidebar'} onClick={onToggleSidebar} />
      <div className="topbar__title">
        {current && <span className="topbar__module">{current.module}</span>}
        <strong>{current?.label || 'Claritas'}</strong>
      </div>

      <div className="topbar__right">
        <Badge tone={role === ROLES.MD ? 'secondary' : 'primary'} className="topbar__role">
          {role === ROLES.MD ? 'MD · Review only' : 'Admin'}
        </Badge>
        <IconButton icon={Bell} label="Notifications (coming soon)" disabled />
        <div className="topbar__user" ref={menuRef}>
          <button type="button" className="topbar__user-btn" onClick={() => setMenuOpen((o) => !o)} aria-expanded={menuOpen} aria-haspopup="menu">
            <Avatar name={user?.name} size="sm" tone={role === ROLES.MD ? 'secondary' : 'primary'} />
            <span className="topbar__user-name">{user?.name}</span>
            <ChevronDown size={14} className="topbar__chevron" />
          </button>
          {menuOpen && (
            <div className="topbar__menu" role="menu">
              <div className="topbar__menu-head">
                <strong>{user?.name}</strong>
                <span>{user?.email}</span>
                <span>{ROLE_LABELS[role]}</span>
              </div>
              <button type="button" role="menuitem" className="topbar__menu-item" onClick={logout}>
                <LogOut size={16} /> Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
