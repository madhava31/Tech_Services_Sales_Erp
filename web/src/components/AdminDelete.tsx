import { useState } from 'react';
import { AdminDeleteKind, api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { askConfirm } from '../lib/confirm';

// A "Delete" link only an admin sees. It asks first, and says what went wrong where it was pressed.
export default function AdminDelete({ kind, id, what, onDeleted }: { kind: AdminDeleteKind; id: number; what: string; onDeleted: () => void }) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Products are also the sales manager's to delete; everything else is the admin's.
  const allowed = kind === 'products' ? user?.role === 'admin' || user?.role === 'sales_manager' : user?.role === 'admin';
  if (!allowed || id <= 0) return null;

  async function remove() {
    if (!(await askConfirm(`Delete ${what}? This can’t be undone.`, 'Delete'))) return;
    setBusy(true);
    setError('');
    try {
      await api.adminDelete(kind, id);
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete it.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col items-end gap-0.5 shrink-0">
      <button type="button" className="ts-lnk text-danger text-xs disabled:opacity-60 max-[860px]:min-h-11" disabled={busy} onClick={() => void remove()}>
        {busy ? 'Deleting…' : 'Delete'}
      </button>
      {error && (
        <span role="alert" className="text-xs text-danger text-right max-w-[16rem]">
          {error}
        </span>
      )}
    </span>
  );
}
