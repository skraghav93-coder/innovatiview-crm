/* =====================================================================
   [04] ROLES - the roles and what each may see and change on screen
   Roles. Each person has exactly one role (profiles.role in Supabase).
   The same rules are enforced in the database by Row Level Security
   (supabase/sql_001-010_base.sql (part 004)); this file only decides what to SHOW.

   Super Admin      Complete CRM
   Admin            MIS-team tasks: create / edit projects, upload Bio, Frisking and CSO center lists, master data
   Project Manager  Assigned projects only
   RM               Assigned projects and assigned centers only
   AM               AM / Sr AM: assigned projects and assigned centers only
   Vendor Manager   Vendor and manpower allocation
   Special          Special logins (Sr Project Manager, Vendor Team Head, Operation Manager, Process Excellence, SCM Team ...):
                    every project; the sheets and columns given to the login, view or edit (see col-view.js and special-logins.js)
   ===================================================================== */
const ROLES = ['Super Admin', 'Admin', 'Project Manager', 'RM', 'AM', 'Vendor Manager', 'Special'];
const ROLE_LABEL = { 'AM': 'AM / Sr AM', 'Vendor Manager': 'ZM / VM / VC' };   // ZM and VM are the same login; VC has the same rights, for its cities (032)
/* Employee roles as typed in the people lists: "Sr AM", "Sr. AM", "SR AM", "Senior Area Manager" all count as Sr AM.
   A Sr AM can be chosen both as RM and as AM of a center. */
const isSrAM = r => /^\s*(sr\.?|senior)\s*(am|area\s*manager)\s*$/i.test(String(r || ''));
const isRMRole = r => isSrAM(r) || /regional\s*manager|^\s*rm\s*$/i.test(String(r || ''));
const isAMRole = r => isSrAM(r) || /^\s*(area\s*manager|am)\s*$/i.test(String(r || ''));

const ALL_TABLES = ['projects', 'employees', 'vendors', 'project_vendors', 'vc_master', 'zm_state', 'vc_state', 'vc_coordinators', 'centers',
                    'center_assignments', 'calling_log', ...SHEET_T, 'app_blobs'];
const OPS_WRITE = ['center_assignments', 'calling_log', ...SHEET_OPS_T, 'app_blobs'];   // AM: view only on the vendor sheets (Guard List, OP List)
const OPS_VENDOR_WRITE = [...OPS_WRITE, ...SHEET_VENDOR_T];   // PM and RM also fill their columns of the Guard List / OP List (the database checks which columns)

const ROLE_DEFS = {
  'Super Admin': { views: ['dashboard', 'projects', 'project', 'employees', 'vendors', 'masters', 'vteam', 'glist', 'olist', 'ops', 'reports', 'special', 'trash', 'calling', 'settings'], w: ALL_TABLES },
  'Admin':       { views: ['dashboard', 'projects', 'project', 'employees', 'vendors', 'masters', 'vteam', 'glist', 'olist', 'ops', 'special'],
                   w: ['projects', 'employees', 'vendors', 'project_vendors', 'centers', 'vc_master', 'zm_state', 'vc_state', 'vc_coordinators', ...SHEET_T, 'app_blobs'] },
  /* Project Manager / RM / AM: full access to their Operations sheets. Center lists: view only. Guard List / OP List: PM and RM edit their columns (guard-op-list.js), AM views */
  'Project Manager': { views: ['dashboard', 'projects', 'project', 'employees', 'vendors', 'masters', 'vteam', 'glist', 'olist', 'reports', 'ops'], w: OPS_VENDOR_WRITE },
  'RM':          { views: ['dashboard', 'projects', 'project', 'employees', 'vendors', 'masters', 'vteam', 'glist', 'olist', 'reports', 'ops'], w: OPS_VENDOR_WRITE },   // City Head of his own centers goes through set_city_head (018)
  'AM':          { views: ['dashboard', 'projects', 'project', 'employees', 'vendors', 'masters', 'vteam', 'glist', 'olist', 'reports', 'ops'], w: OPS_WRITE },
  'Vendor Manager': { views: ['dashboard', 'projects', 'project', 'employees', 'vendors', 'masters', 'vteam', 'glist', 'olist'],
                      w: ['vendors', 'project_vendors', 'centers', ...SHEET_VENDOR_T, 'app_blobs'] }
};
/* [04.0a] Screens added in the December round: My day and Data health for everyone with projects, Backups and Login history for Super Admin */
/* My day: removed (not needed) */
['Super Admin', 'Admin', 'Project Manager', 'RM', 'AM', 'Vendor Manager'].forEach(r => ROLE_DEFS[r].views.push('health'));
/* Call log: every call with its project / sheet / center (the database shows each person only the calls they may see) */
['Super Admin', 'Admin'].forEach(r => ROLE_DEFS[r].views.push('calllog'));
/* Project Dashboard (Quick links): the shareable project reports */
['Super Admin', 'Admin', 'Project Manager', 'RM', 'AM'].forEach(r => ROLE_DEFS[r].views.push('pdash'));
/* PM / RM / AM see only their working screens: the Operations sheets, Project Dashboard, OP List, Guard List, Bio and Frisking Center Lists.
   Vendor DB, ZM / VC DB and PM / RM / AM DB (Master Data) are for Super Admin and Admin only. */
['Project Manager', 'RM', 'AM'].forEach(r => { ROLE_DEFS[r].views = ['ops', 'pdash', 'olist', 'glist', 'clist', 'vteam']; });
/* CSO List next to OP List / Guard List for everyone who has the OP List */
Object.values(ROLE_DEFS).forEach(d => { if (d.views.includes('olist') && !d.views.includes('clist')) d.views.push('clist'); });
ROLE_DEFS['Vendor Manager'].views = ROLE_DEFS['Vendor Manager'].views.filter(v => v !== 'masters');
['Super Admin', 'Admin', 'Project Manager', 'RM', 'AM'].forEach(r => ROLE_DEFS[r].views.push('pe'));   // [26.12] Process Excellence (RM / AM: their own rows)
/* the first screen after sign-in: the first one of these the role has */
const homeView = role => ['dashboard', 'ops', 'olist', 'vteam'].find(v => rolePerm(role).views.includes(v)) || rolePerm(role).views[0];
ROLE_DEFS['Super Admin'].views.push('backups', 'logins');
['Super Admin', 'Admin'].forEach(r => ROLE_DEFS[r].views.push('access', 'attendance'));
['Super Admin', 'Admin', 'Project Manager'].forEach(r => ROLE_DEFS[r].views.push('aicall'));   // [37] AI Calling module   // [36] password logins, office rule, auto sign-out, attendance
ROLE_DEFS['Super Admin'].w.push('user_prefs'); ['Admin', 'Project Manager', 'RM', 'AM', 'Vendor Manager'].forEach(r => ROLE_DEFS[r].w.push('user_prefs'));
const NO_ROLE = { views: ['dashboard'], w: [] };
const rolePerm = r => ROLE_DEFS[r] || NO_ROLE;

/* [04.1] What the signed-in role may do on screen */
const canWriteT        = t => rolePerm(ROLE).w.includes(t);
const canCreateProjects = () => canWriteT('projects');                    // Super Admin, Admin
const canMaster        = () => ['Super Admin', 'Admin'].includes(ROLE) && canWriteT('vc_master');   // Vendor DB, ZM/VC DB, PM/RM/AM DB (everyone else: look and search)
const canUploadLists   = () => ROLE === 'Super Admin' || ROLE === 'Admin'; // Bio / Frisking / CSO center lists
const canAllocate      = () => canWriteT('centers');                      // vendor, ZM, ACH, stamp, stand ... columns
const canPeopleEdit    = () => ['Super Admin', 'Admin'].includes(ROLE);   // Employees, Vendors, Vendor DB, ZM/VC DB, PM/RM/AM DB: everyone can look and search, these two edit
/* City Head (name - mobile) of a center: Super Admin, Admin, Vendor Manager, and the center's own RM */
const canCityHead      = (p, c) => canAllocate() || (ROLE === 'RM' && !!MY_ID && (p.services || []).some(sv => ((asgMap(p, sv)[c.code]) || {}).rm === MY_ID));   // RM of the center in any of its services
const canOpsEdit       = () => ROLE !== 'Vendor Manager';                 // Operations sheets (a special login: only its edit columns)
const canSpecialAdmin  = () => ['Super Admin', 'Admin'].includes(ROLE);   // create / change special logins
const canTrash         = () => ROLE === 'Super Admin';                    // recycle bin: see and restore deleted data
const isScoped         = () => ['Project Manager', 'RM', 'AM'].includes(ROLE);

/* Who the signed-in person is in the employees table (set at sign-in) */
let MY_ID = '';
/* Who may change a center's RM / AM (in Operator Calling only): Super Admin, Admin and the PM set both; an RM sets the AM of his own centers */
const canAssign = (f, a) => ['Super Admin', 'Admin', 'Project Manager'].includes(ROLE) || (f === 'am' && ROLE === 'RM' && !!a && !!MY_ID && a.rm === MY_ID);
/* A Project Manager works only on the services they are PM for; everyone else follows the database scope */
const svcAllowed = (p, sv) => ROLE !== 'Project Manager' || !p || !p.pmBy || !Object.values(p.pmBy).some(a => (a || []).length) || ((p.pmBy || {})[sv] || []).includes(MY_ID);
const canCsup = () => ['Super Admin', 'Admin'].includes(ROLE);                  // CSUP number: Admin only
const canBulkData = () => ['Super Admin', 'Admin'].includes(ROLE);              // Opsview / AI / Training video data: bulk upload by Admin only
