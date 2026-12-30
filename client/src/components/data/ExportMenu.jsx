import { useState } from 'react';
import { Download, FileSpreadsheet, FileText, Printer, Table } from 'lucide-react';
import { Button, Menu } from '../ui';
import { useAuth } from '../../context/AuthContext';
import { exportTable } from '../../lib/export';
import { toastError } from '../../lib/api';

/** Excel / PDF / CSV / Print. `load()` returns { title, columns, rows, totals, … }; the module's export and print rights decide what is offered. */
export default function ExportMenu({ module, load, size = 'md' }) {
  const { can, company } = useAuth();
  const [busy, setBusy] = useState(false);
  const run = async (format) => {
    setBusy(true);
    try {
      await exportTable(format, { company: company?.name, ...(await load()) });
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };
  const items = [
    can(module, 'export') && { label: 'Excel (.xlsx)', icon: FileSpreadsheet, onClick: () => run('excel') },
    can(module, 'export') && { label: 'PDF', icon: FileText, onClick: () => run('pdf') },
    can(module, 'export') && { label: 'CSV', icon: Table, onClick: () => run('csv') },
    can(module, 'print') && { label: 'Print', icon: Printer, onClick: () => run('print') },
  ].filter(Boolean);
  if (!items.length) return null;
  return <Menu items={items} trigger={<Button variant="secondary" size={size} icon={Download} loading={busy}>Export</Button>} />;
}
