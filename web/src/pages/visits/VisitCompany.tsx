import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, CompanyDetail, CompanySummary } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { isManagingRole } from '../../lib/roles';
import CompanyPicker from '../../components/CompanyPicker';
import { Button, Card, CardHeader, Notice, PageHeader, PhoneField, SelectField, TextAreaField, TextField } from '../../components/ui';

const NOBODY = { name: '', designation: '', department: '', phone: '' };

// Pick the company (or add it), say who was met and what for, and save. One step: nothing to finish later.
export default function VisitCompany() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [company, setCompany] = useState<CompanyDetail | null>(null);
  const [contactChoice, setContactChoice] = useState('');
  const [newContact, setNewContact] = useState(NOBODY);
  const [notes, setNotes] = useState('');
  const [salespeople, setSalespeople] = useState<{ id: number; name: string }[]>([]);
  const [salespersonId, setSalespersonId] = useState<number | ''>(user?.salesperson_id ?? '');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // One id per visit: a double-tap or a retry after a timeout saves it once.
  const clientUuid = useMemo(() => crypto.randomUUID(), []);
  const managing = isManagingRole(user?.role);

  async function selectCompany(c: CompanySummary & { primary_contact_id?: number | null }) {
    setError('');
    try {
      const detail = await api.companies.get(c.id);
      setCompany(detail);
      const preset = c.primary_contact_id ?? (detail.contacts.length === 1 ? detail.contacts[0].id : null);
      setContactChoice(preset ? String(preset) : '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the company.');
    }
  }

  useEffect(() => {
    const preselected = Number(params.get('company'));
    if (preselected) selectCompany({ id: preselected, name: '', city: null, phone: null, approval_status: 'approved' });
    if (managing) api.directory.salespeople().then(setSalespeople).catch(() => undefined);
    // Runs once on open.
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!company) return;
    setBusy(true);
    setError('');
    try {
      await api.visits.create({
        company_id: company.id,
        client_uuid: clientUuid,
        done: true,
        notes: notes.trim() || undefined,
        salesperson_id: managing && salespersonId ? Number(salespersonId) : undefined,
        ...(contactChoice === 'new' ? { contact: newContact } : contactChoice ? { contact_id: Number(contactChoice) } : {}),
      });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the visit.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title="Visit a company" description="Choose the company, then save the visit." />
      {error && <div className="mb-4"><Notice tone="error">{error}</Notice></div>}

      {saved && company ? (
        <Card className="p-4 sm:p-5 flex flex-col gap-3">
          <Notice tone="success">Visit to {company.name} saved.</Notice>
          <p className="m-0 text-sm text-ink-muted">Is there a chance of a sale? Create an opportunity for it.</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => navigate(`/opportunities/new?company=${company.id}`)}>Create opportunity</Button>
            <Link to="/visits" className="ts-btn ts-ghost">
              Done
            </Link>
          </div>
        </Card>
      ) : !company ? (
        <Card className="p-4 sm:p-5">
          <CompanyPicker onSelect={selectCompany} allowCreate />
        </Card>
      ) : (
        <Card>
          <CardHeader
            title={company.name}
            description={[company.city, company.phone].filter(Boolean).join(' · ') || undefined}
            action={
              <Button size="sm" variant="ghost" onClick={() => setCompany(null)}>
                Change
              </Button>
            }
          />
          <form onSubmit={save} className="p-4 sm:p-5 flex flex-col gap-4">
            <SelectField label="Contact person" value={contactChoice} onChange={(e) => setContactChoice(e.target.value)}>
              <option value="">Not recorded</option>
              {company.contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.designation ? ` — ${c.designation}` : ''}
                </option>
              ))}
              <option value="new">+ Someone new</option>
            </SelectField>

            {contactChoice === 'new' && (
              <div className="ts-fgrid ts-g2 !mt-0">
                <TextField label="Name" value={newContact.name} onChange={(e) => setNewContact({ ...newContact, name: e.target.value })} required autoFocus />
                <PhoneField label="Phone" value={newContact.phone} onChange={(phone) => setNewContact({ ...newContact, phone })} />
                <TextField label="Designation" value={newContact.designation} onChange={(e) => setNewContact({ ...newContact, designation: e.target.value })} />
                <TextField label="Department" value={newContact.department} onChange={(e) => setNewContact({ ...newContact, department: e.target.value })} />
              </div>
            )}

            <TextAreaField label="Note" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What was the visit about?" />

            {managing && (
              <SelectField label="Salesperson" value={salespersonId} onChange={(e) => setSalespersonId(e.target.value ? Number(e.target.value) : '')} hint="Whose visit is this?" required>
                <option value="">Select…</option>
                {salespeople.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </SelectField>
            )}

            <Button type="submit" disabled={busy || (managing && !salespersonId) || (contactChoice === 'new' && !newContact.name.trim())} className="h-12">
              {busy ? 'Saving…' : 'Save visit'}
            </Button>
          </form>
        </Card>
      )}
    </div>
  );
}
