import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, CompanyDetail, CompanySummary } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { tenDigits } from '../../lib/india';
import CompanyPicker from '../../components/CompanyPicker';
import OwnerField, { useOwnerChoice } from '../../components/OwnerField';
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
  // A manager or MD says whose visit it is; an admin's belongs to the company; a salesperson's is their own.
  const owner = useOwnerChoice();
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // One id per visit: a double-tap or a retry after a timeout saves it once.
  const clientUuid = useMemo(() => crypto.randomUUID(), []);

  async function selectCompany(c: CompanySummary & { primary_contact_id?: number | null }) {
    setError('');
    try {
      const detail = await api.companies.get(c.id);
      setCompany(detail);
      const preset = c.primary_contact_id ?? (detail.contacts.length === 1 ? detail.contacts[0].id : null);
      setContactChoice(preset ? String(preset) : '');
      // No contact saved yet: start from what the company itself has (its contact person and phone), to confirm.
      if (!preset && detail.contacts.length === 0 && (detail.contact_person || detail.phone)) {
        setContactChoice('new');
        setNewContact({ ...NOBODY, name: detail.contact_person ?? '', phone: tenDigits(detail.phone ?? '') });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the company.');
    }
  }

  useEffect(() => {
    const preselected = Number(params.get('company'));
    if (preselected) selectCompany({ id: preselected, name: '', city: null, phone: null, approval_status: 'approved' });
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
        salesperson_id: owner.chooses && owner.ownerId !== '' ? owner.ownerId : undefined,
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
                  {c.phone ? ` · ${c.phone}` : ''}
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

            <TextAreaField
              label="Note"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Paste here what you sent on WhatsApp about this visit."
              hint="Needed. Whatever you shared on WhatsApp about this visit, paste it here so it is kept as the record."
              rows={6}
              maxLength={5000}
              required
            />

            {owner.chooses && <OwnerField value={owner.ownerId} onChange={owner.setOwnerId} hint="Whose visit this is." />}
            {user?.role === 'admin' && <p className="ts-box text-[13.5px] m-0">Recorded by an admin, so this visit belongs to <b>Technicon Services</b> (the company).</p>}

            <Button type="submit" disabled={busy || !owner.ready || !notes.trim() || (contactChoice === 'new' && !newContact.name.trim())} className="h-12">
              {busy ? 'Saving…' : 'Save visit'}
            </Button>
          </form>
        </Card>
      )}
    </div>
  );
}
