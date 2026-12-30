import { currentPerms } from '../tenancy.js';

export const ROLES = [
  'Super Admin',
  'Admin',
  'Project Manager',
  'Site Engineer',
  'Site Supervisor',
  'Estimator',
  'Purchase Manager',
  'Accountant',
  'Designer',
  'Store Manager',
  'HR Manager',
  'Contractor',
  'Worker',
  'Client',
];

export const EXTERNAL_ROLES = ['Client', 'Contractor', 'Worker'];

const PM = 'Project Manager';
const SE = 'Site Engineer';
const SS = 'Site Supervisor';
const EST = 'Estimator';
const PUR = 'Purchase Manager';
const ACC = 'Accountant';
const DES = 'Designer';
const STO = 'Store Manager';
const HR = 'HR Manager';
const CON = 'Contractor';
const WRK = 'Worker';
const CLI = 'Client';
const STAFF = [PM, SE, SS, EST, PUR, ACC, DES, STO, HR];

// API data access per module. Super Admin has full access; Admin has everything except Users & Roles.
// Which modules appear in each role's sidebar is decided separately by ROLE_MENU below.
export const PERMISSIONS = {
  dashboard: { view: [...STAFF, CON, WRK, CLI], edit: [] },
  pipeline: { view: [PM, EST, ACC, DES], edit: [] },
  users: { view: [], edit: [] },
  leads: { view: [PM, EST, DES], edit: [PM, EST] },
  activities: { view: [PM, EST, DES, ACC], edit: [PM, EST, DES] },
  clients: { view: [PM, EST, ACC, DES, SE], edit: [PM, EST, ACC] },
  siteVisits: { view: [PM, EST, SE, DES], edit: [PM, EST, SE, DES] },
  boq: { view: [PM, EST, ACC], edit: [PM, EST] },
  quotations: { view: [PM, EST, ACC, CLI], edit: [PM, EST] },
  projects: { view: [...STAFF, CON, CLI], edit: [PM] },
  tasks: { view: [PM, SE, SS, DES, CON, WRK], edit: [PM, SE, SS] },
  dailyReports: { view: [PM, SE, SS, ACC, CLI], edit: [PM, SE, SS] },
  tickets: { view: [PM, SE, SS, DES, CLI], edit: [PM, SE, SS, CLI] },
  rooms: { view: [PM, DES, SE, EST, CLI], edit: [PM, DES] },
  documents: { view: [...STAFF, CLI, CON], edit: [...STAFF] },
  materials: { view: [PM, SE, SS, EST, PUR, STO, ACC], edit: [PUR, STO] },
  materialRequests: { view: [PM, SE, SS, PUR, STO], edit: [PM, SE, SS, PUR, STO] },
  stock: { view: [PM, SE, SS, PUR, STO, ACC], edit: [SE, SS, PUR, STO] },
  vendors: { view: [PUR, ACC, PM, STO], edit: [PUR] },
  rfqs: { view: [PUR, PM, ACC], edit: [PUR] },
  purchaseOrders: { view: [PUR, ACC, PM, STO, SE], edit: [PUR, STO] },
  workers: { view: [PM, SE, SS, ACC], edit: [PM, SE, SS] },
  attendance: { view: [PM, SE, SS, ACC], edit: [PM, SE, SS] },
  subcontractors: { view: [PM, SE, ACC, PUR], edit: [PM] },
  workOrders: { view: [PM, SE, ACC, CON], edit: [PM] },
  measurements: { view: [PM, SE, EST, ACC, CON, CLI], edit: [PM, SE] },
  bills: { view: [ACC, PM, PUR, CLI, CON], edit: [ACC] },
  payments: { view: [ACC, PM], edit: [ACC] },
  expenses: { view: [ACC, PM, SE], edit: [ACC, PM, SE] },
  reports: { view: [PM, ACC, PUR, STO, EST], edit: [] },
  employees: { view: [HR, ACC], edit: [HR] },
  staffAttendance: { view: [HR, ACC], edit: [HR] },
  // Every staff member applies for their own leave; the route scope limits what each one sees.
  leaves: { view: [...STAFF], edit: [...STAFF] },
  payroll: { view: [HR, ACC], edit: [HR, ACC] },
  advances: { view: [HR, ACC], edit: [HR, ACC] },
  sites: { view: [PM, SE, SS, ACC, STO], edit: [PM, SE] },
  siteRecords: { view: [PM, SE, SS], edit: [PM, SE, SS] },
  milestones: { view: [PM, SE, SS, ACC, CLI], edit: [PM] },
  equipment: { view: [PM, SE, SS, PUR, STO, ACC], edit: [PM, PUR, STO] },
  equipmentLogs: { view: [PM, SE, SS, PUR, STO, ACC], edit: [PM, SE, SS, STO] },
  quality: { view: [PM, SE, SS], edit: [PM, SE, SS] },
  safety: { view: [PM, SE, SS, HR], edit: [PM, SE, SS, HR] },
  notes: { view: [ACC, PUR, PM], edit: [ACC, PUR] },
  accounts: { view: [ACC], edit: [ACC] },
  approvals: { view: [PM, ACC, PUR, HR], edit: [PM, ACC, PUR, HR] },
  chat: { view: [...STAFF, CON, CLI], edit: [...STAFF, CON, CLI] },
  meetings: { view: [...STAFF], edit: [...STAFF] },
  notices: { view: [...STAFF, CON, WRK, CLI], edit: [PM, HR] },
  company: { view: [...STAFF], edit: [] },
  audit: { view: [], edit: [] },
  dataTools: { view: [], edit: [] },
};

/** Who can approve, where it differs from who can edit. */
const APPROVERS = {
  expenses: [PM, ACC], boq: [PM], documents: [PM], dailyReports: [PM, SE], quality: [PM], siteRecords: [PM], bills: [ACC], stock: [PUR, STO],
};
export const ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'export', 'print'];

/**
 * Sidebar menu per role: the modules each role works with day to day.
 * PERMISSIONS above still decides which data a role can read/write through the API
 * (e.g. an Accountant must look up employees while running payroll), but a module only
 * appears in the sidebar, the search palette and as a page when it is listed here too.
 * Only the Super Admin sees every module.
 */
export const ROLE_MENU = {
  Admin: Object.keys(PERMISSIONS).filter((m) => m !== 'users'),
  [PM]: [
    'dashboard', 'pipeline', 'leads', 'activities', 'clients', 'siteVisits', 'boq', 'quotations',
    'projects', 'tasks', 'dailyReports', 'rooms', 'documents', 'tickets',
    'materialRequests', 'stock', 'purchaseOrders',
    'workers', 'attendance', 'subcontractors', 'workOrders', 'measurements',
    'bills', 'payments', 'expenses', 'reports', 'leaves',
  ],
  [SE]: [
    'dashboard', 'projects', 'tasks', 'dailyReports', 'siteVisits', 'documents', 'tickets',
    'materialRequests', 'stock', 'workers', 'attendance', 'measurements', 'expenses', 'leaves',
  ],
  [SS]: [
    'dashboard', 'projects', 'tasks', 'dailyReports', 'documents', 'tickets',
    'materialRequests', 'stock', 'workers', 'attendance', 'leaves',
  ],
  [EST]: [
    'dashboard', 'pipeline', 'leads', 'activities', 'clients', 'siteVisits', 'boq', 'quotations',
    'projects', 'materials', 'measurements', 'reports', 'leaves',
  ],
  [PUR]: [
    'dashboard', 'projects', 'materialRequests', 'stock', 'purchaseOrders', 'rfqs', 'vendors', 'materials',
    'bills', 'reports', 'leaves',
  ],
  [ACC]: [
    'dashboard', 'clients', 'quotations', 'projects', 'purchaseOrders', 'vendors',
    'bills', 'payments', 'expenses', 'payroll', 'advances', 'reports', 'leaves',
  ],
  [DES]: ['dashboard', 'leads', 'activities', 'clients', 'siteVisits', 'projects', 'tasks', 'rooms', 'documents', 'tickets', 'leaves'],
  [STO]: ['dashboard', 'projects', 'stock', 'materialRequests', 'purchaseOrders', 'vendors', 'materials', 'reports', 'leaves'],
  [HR]: ['dashboard', 'employees', 'staffAttendance', 'leaves', 'payroll', 'advances'],
  [CON]: ['dashboard', 'projects', 'tasks', 'workOrders', 'measurements', 'bills', 'documents'],
  [WRK]: ['dashboard', 'tasks'],
  [CLI]: ['dashboard', 'projects', 'quotations', 'dailyReports', 'rooms', 'documents', 'measurements', 'bills', 'tickets'],
};

export const isSuperAdmin = (role) => role === 'Super Admin';

/** Admin-level data scope (sees every project, every employee's records). */
export const isAdmin = (role) => role === 'Super Admin' || role === 'Admin';

/** HR managers (and admins) see every employee's leave and payroll records. */
export const isHR = (role) => isAdmin(role) || role === HR;

/** Built-in default. Super Admin: everything. Admin: everything except user & role management. */
export const defaultPermission = (role, module, action = 'view') => {
  if (isSuperAdmin(role)) return true;
  if (role === 'Admin') return module !== 'users';
  const p = PERMISSIONS[module];
  if (!p) return false;
  if (action === 'approve') return (APPROVERS[module] || p.edit).includes(role);
  return p[['view', 'export', 'print'].includes(action) ? 'view' : 'edit'].includes(role);
};

/** Saved in Roles & Permissions for the logged-in user's role (undefined = use the default). */
const override = (role, module, action) => {
  const p = currentPerms();
  const v = p?.role === role ? p.modules?.[module]?.[action] : undefined;
  // Portal roles are only data-scoped in the modules they have by default: an override can restrict, never widen
  return v && EXTERNAL_ROLES.includes(role) ? defaultPermission(role, module, action) : v;
};

/** API access: the company's own role settings first, then the built-in defaults. */
export const hasPermission = (role, module, action = 'view') =>
  isSuperAdmin(role) || (override(role, module, action) ?? defaultPermission(role, module, action));

// Shown in the sidebar for everyone who can view them (not listed per role above)
const AUTO_MENU = new Set([
  'sites', 'siteRecords', 'milestones', 'equipment', 'equipmentLogs', 'quality', 'safety', 'notes', 'accounts', 'approvals',
  'chat', 'meetings', 'notices',
]);

/** Whether the module appears in the role's sidebar / search / page routes. */
export const inMenu = (role, module) => {
  if (isSuperAdmin(role)) return true;
  if (!hasPermission(role, module, 'view')) return false;
  return override(role, module, 'view') === true || AUTO_MENU.has(module) || (ROLE_MENU[role] || []).includes(module);
};

/** Resolved access map for one role, sent to the browser by /auth/me. */
export const accessFor = (role) =>
  Object.fromEntries(
    Object.keys(PERMISSIONS).map((m) => [m, { ...Object.fromEntries(ACTIONS.map((a) => [a, hasPermission(role, m, a)])), menu: inMenu(role, m) }]),
  );
