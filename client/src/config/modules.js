import { lazy } from 'react';
import {
  LayoutDashboard, Users, Receipt, Boxes, Warehouse, Wrench, GitMerge, ShieldCheck, Wallet,
  FolderOpen, UserCog, SlidersHorizontal, Bot, ScrollText, FileText, MessageSquare, Activity, BarChart3,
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
    label: 'Home',
    items: [
      { key: 'dashboard', label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard, roles: [ADMIN, MD],
        description: 'Daily overview of purchases, baling, payments and agents',
        component: lazy(() => import('../modules/home/DashboardPage')) },
    ],
  },
  {
    key: 'purchases',
    label: 'Purchases',
    items: [
      { key: 'vendors', label: 'Vendors', path: '/purchases/vendors', icon: Users, roles: [ADMIN],
        description: 'Suppliers of loose material',
        component: lazy(() => import('../modules/purchases/VendorsPage')) },
      { key: 'bills', label: 'Purchase Bills', path: '/purchases/bills', icon: Receipt, roles: [ADMIN],
        description: 'Material received, imported from Zoho Books',
        component: lazy(() => import('../modules/purchases/BillsPage')) },
      { key: 'vendor-statement', label: 'Vendor Statement', path: '/purchases/vendor-statement', icon: FileText, roles: [ADMIN, MD],
        description: 'Bought, baled, paid and pending – with the reason – per vendor',
        component: lazy(() => import('../modules/purchases/VendorStatementPage')) },
      { key: 'vendor-messages', label: 'Vendor Messages', path: '/purchases/vendor-messages', icon: MessageSquare, roles: [ADMIN, MD],
        description: 'Drafted payment and status messages, approved before sending',
        component: lazy(() => import('../modules/purchases/VendorMessagesPage')) },
    ],
  },
  {
    key: 'inventory',
    label: 'Inventory',
    items: [
      { key: 'assemblies', label: 'Assemblies', path: '/inventory/assemblies', icon: Boxes, roles: [ADMIN],
        description: 'Loose material converted to bales',
        component: lazy(() => import('../modules/inventory/AssembliesPage')) },
      { key: 'warehouses', label: 'Warehouses', path: '/inventory/warehouses', icon: Warehouse, roles: [ADMIN],
        description: 'Yards, machines and stock by grade',
        component: lazy(() => import('../modules/inventory/WarehousesPage')) },
      { key: 'downtime', label: 'Machine Downtime', path: '/inventory/downtime', icon: Wrench, roles: [ADMIN],
        description: 'Baler breakdowns that pause FIFO',
        component: lazy(() => import('../modules/inventory/DowntimePage')) },
      { key: 'conversion-monitor', label: 'Conversion Monitor', path: '/inventory/conversion-monitor', icon: Activity, roles: [ADMIN, MD],
        description: 'Daily check that each warehouse posted its conversion',
        component: lazy(() => import('../modules/inventory/ConversionMonitorPage')) },
    ],
  },
  {
    key: 'bale-payments',
    label: 'Bale Payments',
    items: [
      { key: 'fifo', label: 'FIFO Allocation', path: '/bale-payments/fifo', icon: GitMerge, roles: [ADMIN],
        description: 'Baled quantity matched to oldest bills first',
        component: lazy(() => import('../modules/bale-payments/FifoAllocationPage')) },
      { key: 'approvals', label: 'Approvals', path: '/bale-payments/approvals', icon: ShieldCheck, roles: [ADMIN],
        description: 'Exceptions waiting for a decision',
        component: lazy(() => import('../modules/bale-payments/ApprovalsPage')) },
      { key: 'payments', label: 'Payment List', path: '/bale-payments/payments', icon: Wallet, roles: [ADMIN],
        description: 'Payments released for Finance',
        component: lazy(() => import('../modules/bale-payments/PaymentListPage')) },
    ],
  },
  {
    key: 'documents',
    label: 'Documents',
    items: [
      { key: 'uploaded-reports', label: 'Uploaded Reports', path: '/documents/uploaded-reports', icon: FolderOpen, roles: [ADMIN],
        description: 'Zoho purchase and conversion reports',
        component: lazy(() => import('../modules/documents/UploadedReportsPage')) },
      { key: 'reports', label: 'Reports', path: '/documents/reports', icon: BarChart3, roles: [ADMIN, MD],
        description: 'Pending bales, weekly summary and vendor yield',
        component: lazy(() => import('../modules/reports/ReportsPage')) },
    ],
  },
  {
    key: 'settings',
    label: 'Settings',
    items: [
      { key: 'users', label: 'Users', path: '/settings/users', icon: UserCog, roles: [ADMIN],
        description: 'Admin and MD accounts',
        component: lazy(() => import('../modules/settings/UsersPage')) },
      { key: 'business-rules', label: 'Business Rules', path: '/settings/business-rules', icon: SlidersHorizontal, roles: [ADMIN],
        description: 'Thresholds used by FIFO and exceptions',
        component: lazy(() => import('../modules/settings/BusinessRulesPage')) },
    ],
  },
  {
    key: 'system',
    label: 'System',
    items: [
      { key: 'agents', label: 'Agent Monitoring', path: '/system/agents', icon: Bot, roles: [ADMIN, MD],
        description: 'What each AI agent did and when',
        component: lazy(() => import('../modules/system/AgentMonitoringPage')) },
      { key: 'audit-logs', label: 'Audit Logs', path: '/system/audit-logs', icon: ScrollText, roles: [ADMIN, MD],
        description: 'Every change, by user or agent',
        component: lazy(() => import('../modules/system/AuditLogsPage')) },
    ],
  },
];

export const ALL_ITEMS = MODULES.flatMap((m) => m.items.map((i) => ({ ...i, module: m.label, moduleKey: m.key })));

export const canAccess = (item, role) => item.roles.includes(role);

/** Sidebar sections visible to a role (empty sections removed). */
export const modulesForRole = (role) =>
  MODULES.map((m) => ({ ...m, items: m.items.filter((i) => canAccess(i, role)) })).filter((m) => m.items.length);

export const findItemByPath = (pathname) => ALL_ITEMS.find((i) => pathname === i.path || pathname.startsWith(`${i.path}/`));

export const HOME_PATH = '/dashboard';
