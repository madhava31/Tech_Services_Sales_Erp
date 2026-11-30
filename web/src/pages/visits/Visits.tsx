import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, Visit } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatDateTime } from '../../lib/labels';
import { canWriteCrm } from '../../lib/roles';
import { askConfirm } from '../../lib/confirm';
import { DESKTOP_ONLY, EmptyState, Notice, PHONE_ONLY, PageHeader, SkeletonRows, rowStagger } from '../../components/ui';

// Companies visited, newest first. A salesperson sees their own; everyone else sees the team's.
export default function Visits() {
  const { user } = useAuth();
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [error, setError] = useState('');
  const teamView = user?.role !== 'salesperson';
  const admin = user?.role === 'admin';
  const [notice, setNotice] = useState('');
  const [deleting, setDeleting] = useState<number | null>(null);

  async function remove(v: Visit) {
    if (!(await askConfirm(`Delete the visit to ${v.company_name} by ${v.salesperson_name}? This can’t be undone.`, 'Delete visit'))) return;
    setError('');
    setNotice('');
    setDeleting(v.id);
    try {
      await api.visits.remove(v.id);
      setVisits((current) => current?.filter((r) => r.id !== v.id) ?? null);
      setNotice(`Deleted the visit to ${v.company_name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the visit.');
    } finally {
      setDeleting(null);
    }
  }

  const deleteButton = (v: Visit) => (
    <button type="button" className="ts-lnk text-danger disabled:opacity-60" disabled={deleting !== null} onClick={() => void remove(v)}>
      {deleting === v.id ? 'Deleting…' : 'Delete'}
    </button>
  );

  // Everyone but a salesperson can pick one person's visits.
  const [people, setPeople] = useState<{ id: number; name: string }[]>([]);
  const [ownerId, setOwnerId] = useState<number | ''>('');
  useEffect(() => {
    if (teamView) api.directory.salespeople(true).then(setPeople).catch(() => undefined);
  }, [teamView]);

  useEffect(() => {
    let cancelled = false;
    setVisits(null);
    setError('');
    api.visits
      .list({ salesperson_id: ownerId === '' ? undefined : ownerId, limit: 100 })
      .then((rows) => !cancelled && setVisits(rows))
      .catch((err) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [ownerId]);

  return (
    <div>
      <PageHeader
        title="Visits"
        description={teamView ? 'Every salesperson’s visits, newest first.' : 'Your visits, newest first.'}
        actions={
          canWriteCrm(user?.role) && (
            <Link to="/visits/new" className="ts-btn ts-dark justify-center max-[860px]:min-h-11">
              Visit a company
            </Link>
          )
        }
      />
      {error && <Notice tone="error">{error}</Notice>}
      {notice && <Notice tone="success" onDismiss={() => setNotice('')}>{notice}</Notice>}
      <section className="ts-card ts-white ts-tcard ts-tbl !mt-0">
        {teamView && (
          <div className="ts-tbar">
            <select aria-label="Salesperson" className="ts-fi ts-sel max-[860px]:!h-11" value={ownerId} onChange={(e) => setOwnerId(e.target.value ? Number(e.target.value) : '')}>
              <option value="">All salespeople</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {visits && <span className="ts-showing ts-muted">Showing {visits.length}</span>}
          </div>
        )}
        {visits === null && !error && <SkeletonRows />}
        {visits?.length === 0 && <EmptyState>No visits yet.</EmptyState>}
        {visits && visits.length > 0 && (
          <>
            <div className={`ts-tblwrap ${DESKTOP_ONLY}`}>
              <table>
                <thead>
                  <tr>
                    <th>Company</th>
                    <th>Date</th>
                    <th>Met</th>
                    {teamView && <th>Salesperson</th>}
                    <th>Note</th>
                    {admin && <th className="ts-r"></th>}
                  </tr>
                </thead>
                <tbody>
                  {visits.map((v, i) => (
                    <tr key={v.id} style={rowStagger(i)}>
                      <td className="ts-wrap">
                        <Link to={`/companies/${v.company_id}`} className="ts-lnk font-medium">
                          {v.company_name}
                        </Link>
                      </td>
                      <td className="ts-muted whitespace-nowrap">{formatDateTime(v.visited_at)}</td>
                      <td>{v.contact_name || <span className="ts-muted">—</span>}</td>
                      {teamView && <td className="ts-muted">{v.salesperson_name}</td>}
                      <td className="ts-wrap ts-muted">{v.notes || '—'}</td>
                      {admin && <td className="ts-r">{deleteButton(v)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className={`ts-list ${PHONE_ONLY}`}>
              {visits.map((v) => (
                <div key={v.id} className="ts-li !grid-cols-[minmax(0,1fr)_auto]">
                  <Link to={`/companies/${v.company_id}`} className="min-w-0">
                    <div className="ts-nm">{v.company_name}</div>
                    <div className="ts-sub truncate">
                      {formatDateTime(v.visited_at)}
                      {v.contact_name && ` · ${v.contact_name}`}
                      {teamView && ` · ${v.salesperson_name}`}
                    </div>
                    {v.notes && <div className="ts-sub truncate">{v.notes}</div>}
                  </Link>
                  {admin && deleteButton(v)}
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
