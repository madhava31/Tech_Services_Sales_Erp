import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, CompanySummary } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { canWriteCrm, isManagingRole } from '../../lib/roles';
import CompanyPicker from '../../components/CompanyPicker';
import { Badge, Button, Card, DESKTOP_ONLY, EmptyState, Notice, PHONE_ONLY, PageHeader, SearchBox, SkeletonRows, TextAreaField, rowStagger } from '../../components/ui';

// Companies shown on one page of the list.
const PAGE = 25;

export default function Companies() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<CompanySummary[] | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  // Which page of the list, from 0. A new search starts again at the first page.
  const [page, setPage] = useState(0);
  // One more than a page is asked for, to know whether there is a next page.
  const [hasNext, setHasNext] = useState(false);
  // The company being deleted from the list, and why. Bumping `reload` fetches the page again.
  const [deleting, setDeleting] = useState<CompanySummary | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [reload, setReload] = useState(0);
  const managing = isManagingRole(user?.role);
  // The same rule as the company page: a manager or admin deletes at once; whoever added a company
  // can ask for it to be deleted, and a manager decides.
  const canDelete = (c: CompanySummary) => canWriteCrm(user?.role) && !c.deletion_pending && (managing || c.created_by === user?.id);
  const startDelete = (c: CompanySummary) => {
    setDeleting(c);
    setReason('');
    setDone('');
    setError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  async function submitDelete(e: React.FormEvent) {
    e.preventDefault();
    if (!deleting) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.companies.requestDeletion(deleting.id, reason.trim());
      window.dispatchEvent(new Event('notifications-check'));
      setDone(res.archived ? `${deleting.name} was deleted.` : `Deleting ${deleting.name} was sent to a manager for approval.`);
      setDeleting(null);
      setReason('');
      setReload((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the company.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      api.companies
        .page(q.trim(), page * PAGE, PAGE + 1)
        .then((found) => {
          if (cancelled) return;
          setHasNext(found.length > PAGE);
          setRows(found.slice(0, PAGE));
          setError('');
        })
        .catch((err) => !cancelled && setError(err.message));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, page, reload]);

  const goTo = (p: number) => {
    setPage(p);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div>
      <PageHeader
        title="Companies"
        description="Shared by the whole team — search before adding a new one."
        actions={canWriteCrm(user?.role) && !adding && <Button onClick={() => setAdding(true)}>+ Add</Button>}
      />
      {error && <Notice tone="error">{error}</Notice>}
      {done && <Notice tone="success">{done}</Notice>}

      {adding ? (
        <Card className="p-4 sm:p-5">
          <CompanyPicker allowCreate onSelect={(c) => navigate(`/companies/${c.id}`)} />
          <Button variant="ghost" className="mt-3" onClick={() => setAdding(false)}>
            Cancel
          </Button>
        </Card>
      ) : (
        <section className="ts-card ts-white ts-tcard ts-tbl">
          <div className="ts-tbar">
            <SearchBox label="Search companies" placeholder="Name, city or phone" value={q} onChange={(e) => {
                setQ(e.target.value);
                setPage(0);
              }}
            />
            {rows && rows.length > 0 && (
              <span className="ts-showing ts-muted">
                Showing {page * PAGE + 1}–{page * PAGE + rows.length}
              </span>
            )}
          </div>
          {deleting && (
            <form onSubmit={submitDelete} className="ts-box flex flex-col gap-3 m-4">
              <p className="text-sm font-semibold text-fg">
                {managing ? 'Delete' : 'Ask to delete'} {deleting.name}
              </p>
              <TextAreaField
                label="Why should this company be deleted?"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={300}
                required
                autoFocus
                hint={
                  managing
                    ? 'It is hidden at once. Its open opportunities are closed as lost and its open follow-ups cancelled. The history is kept.'
                    : 'A manager or admin has to approve it. Nothing is deleted until they do.'
                }
              />
              <div className="flex gap-2">
                <Button type="submit" variant="danger" size="sm" disabled={busy || !reason.trim()}>
                  {busy ? 'Saving…' : managing ? 'Delete company' : 'Send for approval'}
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setDeleting(null)}>
                  Cancel
                </Button>
              </div>
            </form>
          )}
          {rows === null && !error && <SkeletonRows />}
          {rows?.length === 0 && <EmptyState>{q ? 'No matching companies.' : 'No companies yet.'}</EmptyState>}
          {rows && rows.length > 0 && (
            <>
              <div className={`ts-tblwrap ${DESKTOP_ONLY}`}>
                <table>
                  <thead>
                    <tr>
                      <th>Company</th>
                      <th>Branch of</th>
                      <th>City</th>
                      <th>Phone</th>
                      <th>Status</th>
                      <th className="ts-r">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c, i) => (
                      <tr key={c.id} style={rowStagger(i)}>
                        <td>
                          <Link to={`/companies/${c.id}`} className="ts-lnk font-medium">
                            {c.name}
                          </Link>
                        </td>
                        <td className="ts-muted">{c.parent_name || '—'}</td>
                        <td className="ts-muted">{c.city || '—'}</td>
                        <td className="ts-muted">{c.phone || '—'}</td>
                        <td>
                          {c.approval_status === 'pending' && <Badge tone="muted">Pending approval</Badge>}{' '}
                          {c.deletion_pending && <Badge tone="muted">Deletion asked</Badge>}
                        </td>
                        <td className="ts-r">
                          <div className="ts-racts">
                            <Link to={`/companies/${c.id}`} className="ts-btn ts-ghost ts-xs">
                              View
                            </Link>
                            {isManagingRole(user?.role) && (
                              <Link to={`/companies/${c.id}?edit=1`} className="ts-btn ts-ghost ts-xs">
                                Edit
                              </Link>
                            )}
                            {canDelete(c) && (
                              <button type="button" className="ts-btn ts-ghost ts-danger-t ts-xs" onClick={() => startDelete(c)}>
                                Delete
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className={`ts-list ${PHONE_ONLY}`}>
                {rows.map((c) => (
                  <div key={c.id} className="ts-li !grid-cols-[minmax(0,1fr)_auto] items-center">
                    <Link to={`/companies/${c.id}`} className="min-w-0">
                      <div className="ts-nm">{c.name}</div>
                      <div className="ts-sub truncate">{[c.parent_name && `Branch of ${c.parent_name}`, c.city, c.phone].filter(Boolean).join(' · ') || '—'}</div>
                      {(c.approval_status === 'pending' || c.deletion_pending) && (
                        <div className="mt-1 flex gap-1">
                          {c.approval_status === 'pending' && <Badge tone="muted">Pending approval</Badge>}
                          {c.deletion_pending && <Badge tone="muted">Deletion asked</Badge>}
                        </div>
                      )}
                    </Link>
                    {canDelete(c) && (
                      <button type="button" className="ts-btn ts-ghost ts-danger-t ts-xs" onClick={() => startDelete(c)} aria-label={`Delete ${c.name}`}>
                        Delete
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
          {rows && (page > 0 || hasNext) && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-line">
              <Button size="sm" variant="secondary" disabled={page === 0} onClick={() => goTo(page - 1)}>
                ← Previous
              </Button>
              <span className="text-sm text-ink-muted">Page {page + 1}</span>
              <Button size="sm" variant="secondary" disabled={!hasNext} onClick={() => goTo(page + 1)}>
                Next →
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
