import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, Contact, Visit } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatDateTime } from '../../lib/labels';
import { canWriteCrm } from '../../lib/roles';
import { askConfirm } from '../../lib/confirm';
import { Button, Card, CardHeader, DESKTOP_ONLY, EmptyState, Notice, PHONE_ONLY, PageHeader, SelectField, SkeletonRows, TextAreaField, TextField, rowStagger } from '../../components/ui';

// "2026-12-05T11:44" in this device's time, for a date-and-time box.
function toLocalInput(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// The admin's correction form for one visit: when, who was met, whose visit it is, and the note.
function VisitEditor({ visit, people, onSaved, onCancel }: { visit: Visit; people: { id: number; name: string }[]; onSaved: (v: Visit) => void; onCancel: () => void }) {
  const [when, setWhen] = useState(toLocalInput(visit.visited_at));
  const [contactId, setContactId] = useState<number | ''>(visit.contact_id ?? '');
  const [ownerId, setOwnerId] = useState(visit.salesperson_id);
  const [notes, setNotes] = useState(visit.notes ?? '');
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.companies
      .get(visit.company_id)
      .then((c) => setContacts(c.contacts))
      .catch(() => setContacts([]));
  }, [visit.company_id]);

  // A salesperson who has left still shows, so the visit keeps its owner unless changed.
  const owners = people.some((p) => p.id === visit.salesperson_id) ? people : [{ id: visit.salesperson_id, name: visit.salesperson_name }, ...people];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const saved = await api.visits.update(visit.id, {
        visited_at: new Date(when).toISOString(),
        contact_id: contactId === '' ? null : contactId,
        salesperson_id: ownerId,
        notes,
      });
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the visit.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mb-4">
      <CardHeader title={`Edit the visit to ${visit.company_name}`} />
      <form onSubmit={save} className="px-4 sm:px-5 pb-4 grid gap-3 sm:grid-cols-2">
        {error && (
          <div className="sm:col-span-2">
            <Notice tone="error">{error}</Notice>
          </div>
        )}
        <TextField label="Date and time" type="datetime-local" value={when} max={toLocalInput(new Date().toISOString())} onChange={(e) => setWhen(e.target.value)} required />
        <SelectField label="Met" value={contactId} onChange={(e) => setContactId(e.target.value ? Number(e.target.value) : '')} disabled={contacts === null}>
          <option value="">{contacts === null ? 'Loading…' : 'Nobody named'}</option>
          {contacts?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.designation ? ` (${c.designation})` : ''}
            </option>
          ))}
        </SelectField>
        <SelectField label="Salesperson" value={ownerId} onChange={(e) => setOwnerId(Number(e.target.value))}>
          {owners.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </SelectField>
        <div className="sm:col-span-2">
          <TextAreaField label="Note" value={notes} maxLength={5000} onChange={(e) => setNotes(e.target.value)} required />
        </div>
        <div className="sm:col-span-2 flex gap-2">
          <Button type="submit" disabled={busy || !when}>
            {busy ? 'Saving…' : 'Save changes'}
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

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

  const [editing, setEditing] = useState<Visit | null>(null);

  const deleteButton = (v: Visit) => (
    <span className="inline-flex gap-3">
      <button
        type="button"
        className="ts-lnk disabled:opacity-60"
        disabled={deleting !== null}
        onClick={() => {
          setNotice('');
          setEditing(v);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      >
        Edit
      </button>
      <button type="button" className="ts-lnk text-danger disabled:opacity-60" disabled={deleting !== null} onClick={() => void remove(v)}>
        {deleting === v.id ? 'Deleting…' : 'Delete'}
      </button>
    </span>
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
      {admin && editing && (
        <VisitEditor
          key={editing.id}
          visit={editing}
          people={people}
          onCancel={() => setEditing(null)}
          onSaved={(saved) => {
            setEditing(null);
            // It drops out of a one-person list when it moves to someone else.
            setVisits((current) =>
              (current ?? [])
                .map((r) => (r.id === saved.id ? saved : r))
                .filter((r) => ownerId === '' || r.salesperson_id === ownerId)
                .sort((a, b) => b.visited_at.localeCompare(a.visited_at) || b.id - a.id)
            );
            setNotice(`Saved the visit to ${saved.company_name}.`);
          }}
        />
      )}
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
