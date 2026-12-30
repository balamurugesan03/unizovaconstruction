import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { EmptyState, PageHeader, Tabs } from '../ui';
import ResourcePage from './ResourcePage';

/** One menu entry with several related lists. Every tab has its own address; `tabs`: [{ to, label, icon, config | element }] */
export default function ModuleTabs({ title, description, tabs }) {
  const { pathname } = useLocation();
  const nav = useNavigate();
  const { can } = useAuth();
  const shown = tabs.filter((t) => can(t.module || t.config?.module));
  const tab = shown.find((t) => t.to === pathname);
  return (
    <div>
      <PageHeader title={title} description={description} />
      <Tabs className="mb-6" value={pathname} onChange={nav} tabs={shown.map((t) => ({ value: t.to, label: t.label, icon: t.icon || t.config?.icon }))} />
      {!tab ? <EmptyState title="No access" description="Your role does not have permission to view this." />
        : tab.element || <ResourcePage key={tab.to} tabbed config={tab.config} />}
    </div>
  );
}
