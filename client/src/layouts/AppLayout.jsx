import { Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import { PageLoader } from '../ui-kit';
import useMediaQuery, { BREAKPOINTS } from '../hooks/useMediaQuery';
import './AppLayout.css';

const COLLAPSE_KEY = 'claritas.sidebarCollapsed';

/**
 * Responsive shell:
 *  - desktop (>=1024): fixed sidebar, user can collapse to an icon rail (remembered)
 *  - tablet (768–1023): icon rail by default, expandable
 *  - mobile (<768): sidebar hidden, opens as a drawer from the hamburger
 */
export default function AppLayout() {
  const isMobile = useMediaQuery(BREAKPOINTS.mobile);
  const isTablet = useMediaQuery(BREAKPOINTS.tablet);
  const [desktopCollapsed, setDesktopCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1');
  const [tabletExpanded, setTabletExpanded] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();

  const collapsed = isMobile ? false : isTablet ? !tabletExpanded : desktopCollapsed;

  // Close the drawer / tablet overlay after navigating
  useEffect(() => {
    setDrawerOpen(false);
    setTabletExpanded(false);
  }, [location.pathname]);

  const toggleSidebar = () => {
    if (isMobile) setDrawerOpen((o) => !o);
    else if (isTablet) setTabletExpanded((o) => !o);
    else {
      setDesktopCollapsed((c) => {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
        return !c;
      });
    }
  };

  const showOverlay = (isMobile && drawerOpen) || (isTablet && tabletExpanded);
  const shellClass = [
    'shell',
    collapsed && 'shell--collapsed',
    isMobile && 'shell--mobile',
    isTablet && tabletExpanded && 'shell--tablet-expanded',
  ].filter(Boolean).join(' ');

  return (
    <div className={shellClass}>
      <Sidebar collapsed={collapsed} mobile={isMobile} open={drawerOpen} onClose={() => setDrawerOpen(false)} />
      {showOverlay && (
        <div className="shell__overlay" onClick={() => { setDrawerOpen(false); setTabletExpanded(false); }} aria-hidden="true" />
      )}
      <div className="shell__main">
        <Topbar onToggleSidebar={toggleSidebar} collapsed={collapsed} mobile={isMobile} />
        <main className="shell__content">
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
