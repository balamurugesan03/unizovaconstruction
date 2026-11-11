import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { Building2, CreditCard, LayoutDashboard, LogOut, Menu, Package, UserCog, X } from 'lucide-react';
import { useAuth } from './auth';
import { cn } from './lib';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/companies', label: 'Companies', icon: Building2 },
  { to: '/plans', label: 'Plans', icon: Package },
  { to: '/payments', label: 'Payments', icon: CreditCard },
  { to: '/account', label: 'My account', icon: UserCog },
];

function Sidebar({ onNavigate }) {
  const { admin, logout } = useAuth();
  return (
    <div className="flex h-full flex-col bg-gradient-to-b from-brand-800 via-brand-900 to-brand-950">
      <div className="border-b border-white/10 px-4 py-4">
        <div className="flex items-center justify-center rounded-xl bg-white px-3 py-2.5 shadow-lg shadow-black/20">
          <img src={`${import.meta.env.BASE_URL}unizova-logo.png`} alt="Unizova Technologies" className="h-9 w-auto object-contain" />
        </div>
        <p className="mt-2 text-center text-[10px] font-semibold tracking-[0.2em] text-brand-200/80 uppercase">Super Admin</p>
      </div>
      <nav className="flex-1 space-y-0.5 px-3 pt-4">
        {NAV.map((i) => (
          <NavLink
            key={i.to}
            to={i.to}
            end={i.end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition',
                isActive ? 'bg-white font-semibold text-brand-800 shadow-md shadow-black/20' : 'text-brand-50/80 hover:bg-white/10 hover:text-white',
              )
            }>
            <i.icon className="size-4" />
            {i.label}
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-white/10 p-3">
        <div className="flex items-center gap-3 rounded-lg bg-white/10 px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-white">{admin?.name}</p>
            <p className="truncate text-xs text-brand-200/80">{admin?.email}</p>
          </div>
          <button type="button" onClick={logout} title="Sign out" className="rounded-md p-1.5 text-brand-100 hover:bg-white/10">
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Layout() {
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-screen lg:pl-60">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 lg:block">
        <Sidebar />
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setOpen(false)} />
          <aside className="relative h-full w-64">
            <Sidebar onNavigate={() => setOpen(false)} />
          </aside>
          <button type="button" className="absolute top-4 right-4 rounded-md bg-white p-1.5" onClick={() => setOpen(false)}>
            <X className="size-4" />
          </button>
        </div>
      )}
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/80 px-4 backdrop-blur lg:hidden">
        <button type="button" onClick={() => setOpen(true)} className="rounded-md p-1.5 hover:bg-slate-100">
          <Menu className="size-5" />
        </button>
        <span className="font-bold text-brand-800">Unizova Super Admin</span>
      </header>
      <main className="mx-auto max-w-7xl p-4 sm:p-6 lg:p-8">
        <Outlet />
      </main>
    </div>
  );
}
