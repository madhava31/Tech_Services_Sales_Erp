import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, CompanySummary } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { canWriteCrm, isManagingRole } from '../../lib/roles';
import CompanyPicker from '../../components/CompanyPicker';
import { Badge, Button, Card, DESKTOP_ONLY, EmptyState, Notice, PHONE_ONLY, PageHeader, SearchBox, SkeletonRows, rowStagger } from '../../components/ui';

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
  }, [q, page]);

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
                        <td>{c.approval_status === 'pending' && <Badge tone="muted">Pending approval</Badge>}</td>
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
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className={`ts-list ${PHONE_ONLY}`}>
                {rows.map((c) => (
                  <Link key={c.id} to={`/companies/${c.id}`} className="ts-li !grid-cols-[minmax(0,1fr)_auto]">
                    <div className="min-w-0">
                      <div className="ts-nm">{c.name}</div>
                      <div className="ts-sub truncate">{[c.parent_name && `Branch of ${c.parent_name}`, c.city, c.phone].filter(Boolean).join(' · ') || '—'}</div>
                    </div>
                    {c.approval_status === 'pending' && <Badge tone="muted">Pending approval</Badge>}
                  </Link>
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
