import { lazy } from 'react';
import {
  Activity, BarChart3, Bot, ChartPie, ClipboardCheck, FileText, FileUp, HandCoins, ListOrdered, MessageSquare, PackageCheck, ReceiptText, ScrollText, Settings2, SlidersHorizontal, Store, UserCog, Warehouse, Wrench,
} from 'lucide-react';
import { ROLES } from './roles';

const { ADMIN, MD } = ROLES;

/**
 * SINGLE SOURCE OF TRUTH for navigation + access.
 * Sidebar, routes, dashboard tiles and page titles are all generated from this list.
 *
 * To add a screen: create the page in src/modules/<module>/, then add one item here.
 * `roles` controls who sees the menu item AND who can open the route.
 * Keep it in sync with the authorize(...) roles on the matching server route.
 */
export const MODULES = [
  {
    key: 'home',
    label: '', // no heading – Dashboard sits on top
    items: [
      { key: 'dashboard', label: 'Dashboard', path: '/dashboard', icon: ChartPie, roles: [ADMIN, MD],
        description: 'Daily overview of purchases, baling, payments and agents',
        component: lazy(() => import('../modules/home/DashboardPage')) },
    ],
  },
  {
    key: 'daily',
    label: 'Operations',
    items: [
      { key: 'bills', label: 'Purchase Bills', path: '/purchases/bills', icon: ReceiptText, roles: [ADMIN],
        description: 'Material received, imported from Zoho Books',
        component: lazy(() => import('../modules/purchases/BillsPage')) },
      { key: 'assemblies', label: 'Assemblies', path: '/inventory/assemblies', icon: PackageCheck, roles: [ADMIN],
        description: 'Loose material converted to bales',
        component: lazy(() => import('../modules/inventory/AssembliesPage')) },
      { key: 'uploaded-reports', label: 'Document Upload', path: '/documents/uploaded-reports', icon: FileUp, roles: [ADMIN],
        description: 'Zoho purchase and conversion reports',
        component: lazy(() => import('../modules/documents/UploadedReportsPage')) },
    ],
  },
  {
    key: 'bale-payments',
    label: 'Bale Payments',
    items: [
      { key: 'fifo', label: 'FIFO Allocation', path: '/bale-payments/fifo', icon: ListOrdered, roles: [ADMIN],
        description: 'Baled quantity matched to oldest bills first',
        component: lazy(() => import('../modules/bale-payments/FifoAllocationPage')) },
      { key: 'approvals', label: 'Approvals', path: '/bale-payments/approvals', icon: ClipboardCheck, roles: [ADMIN],
        description: 'Exceptions waiting for a decision',
        component: lazy(() => import('../modules/bale-payments/ApprovalsPage')) },
      { key: 'payments', label: 'Payment List', path: '/bale-payments/payments', icon: HandCoins, roles: [ADMIN],
        description: 'Payments released for Finance',
        component: lazy(() => import('../modules/bale-payments/PaymentListPage')) },
    ],
  },
  {
    key: 'settings-hub',
    label: '',
    items: [
      { key: 'settings-home', label: 'Settings', path: '/settings', icon: Settings2, roles: [ADMIN, MD],
        description: 'Masters, monitoring, reports and administration',
        component: lazy(() => import('../modules/settings/SettingsPage')) },
    ],
  },
  {
    key: 'settings',
    label: 'Settings',
    inSidebar: false, // opened from the Settings hub (/settings), not listed in the sidebar
    // Everything outside the daily flow: masters, monitoring, reports and admin
    items: [
      { key: 'vendors', group: 'masters', label: 'Vendors', path: '/purchases/vendors', icon: Store, roles: [ADMIN],
        description: 'Suppliers of loose material',
        component: lazy(() => import('../modules/purchases/VendorsPage')) },
      { key: 'warehouses', group: 'masters', label: 'Warehouses', path: '/inventory/warehouses', icon: Warehouse, roles: [ADMIN],
        description: 'Yards, machines and stock by grade',
        component: lazy(() => import('../modules/inventory/WarehousesPage')) },
      { key: 'downtime', group: 'masters', label: 'Machine Downtime', path: '/inventory/downtime', icon: Wrench, roles: [ADMIN],
        description: 'Baler breakdowns that pause FIFO',
        component: lazy(() => import('../modules/inventory/DowntimePage')) },
      { key: 'conversion-monitor', group: 'monitoring', label: 'Conversion Monitor', path: '/inventory/conversion-monitor', icon: Activity, roles: [ADMIN, MD],
        description: 'Daily check that each warehouse posted its conversion',
        component: lazy(() => import('../modules/inventory/ConversionMonitorPage')) },
      { key: 'vendor-statement', group: 'reports', label: 'Vendor Statement', path: '/purchases/vendor-statement', icon: FileText, roles: [ADMIN, MD],
        description: 'Bought, baled, paid and pending – with the reason – per vendor',
        component: lazy(() => import('../modules/purchases/VendorStatementPage')) },
      { key: 'vendor-messages', group: 'reports', label: 'Vendor Messages', path: '/purchases/vendor-messages', icon: MessageSquare, roles: [ADMIN, MD],
        description: 'Drafted payment and status messages, approved before sending',
        component: lazy(() => import('../modules/purchases/VendorMessagesPage')) },
      { key: 'reports', group: 'reports', label: 'Reports', path: '/documents/reports', icon: BarChart3, roles: [ADMIN, MD],
        description: 'Pending bales, weekly summary and vendor yield',
        component: lazy(() => import('../modules/reports/ReportsPage')) },
      { key: 'users', group: 'admin', label: 'Users', path: '/settings/users', icon: UserCog, roles: [ADMIN],
        description: 'Admin and MD accounts',
        component: lazy(() => import('../modules/settings/UsersPage')) },
      { key: 'business-rules', group: 'admin', label: 'Business Rules', path: '/settings/business-rules', icon: SlidersHorizontal, roles: [ADMIN],
        description: 'Thresholds used by FIFO and exceptions',
        component: lazy(() => import('../modules/settings/BusinessRulesPage')) },
      { key: 'agents', group: 'monitoring', label: 'Agent Monitoring', path: '/system/agents', icon: Bot, roles: [ADMIN, MD],
        description: 'What each AI agent did and when',
        component: lazy(() => import('../modules/system/AgentMonitoringPage')) },
      { key: 'audit-logs', group: 'monitoring', label: 'Audit Logs', path: '/system/audit-logs', icon: ScrollText, roles: [ADMIN, MD],
        description: 'Every change, by user or agent',
        component: lazy(() => import('../modules/system/AuditLogsPage')) },
    ],
  },
];

export const ALL_ITEMS = MODULES.flatMap((m) => m.items.map((i) => ({ ...i, module: m.label, moduleKey: m.key })));

export const canAccess = (item, role) => item.roles.includes(role);

/** Groups shown on the Settings hub page. */
export const SETTINGS_GROUPS = [
  { key: 'masters', label: 'Masters & machines' },
  { key: 'reports', label: 'Vendors & reports' },
  { key: 'monitoring', label: 'Monitoring' },
  { key: 'admin', label: 'Administration' },
];

export const settingsItemsForRole = (role) => ALL_ITEMS.filter((i) => i.moduleKey === 'settings' && canAccess(i, role));

/** Sidebar sections visible to a role (empty sections removed). */
export const modulesForRole = (role) =>
  MODULES.map((m) => ({ ...m, items: m.items.filter((i) => canAccess(i, role)) })).filter((m) => m.items.length);

/** Sections listed in the sidebar (the Settings screens live behind the single Settings link). */
export const sidebarForRole = (role) => modulesForRole(role).filter((m) => m.inSidebar !== false);

export const findItemByPath = (pathname) => ALL_ITEMS.find((i) => pathname === i.path || pathname.startsWith(`${i.path}/`));

export const HOME_PATH = '/dashboard';
