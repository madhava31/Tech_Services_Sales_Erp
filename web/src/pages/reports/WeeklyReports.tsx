import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ReportRecipient, ReportWeek, WeeklyReport, api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatDate, formatDateTime, formatMoney } from '../../lib/labels';
import { isAdminRole } from '../../lib/roles';
import { Badge, Button, Card, CardHeader, LoadingCard, Notice, PageHeader, TextField, Tile as BaseTile } from '../../components/ui';

function change(now: number, before: number, format: (n: number) => string) {
  if (now === before) return 'Same as the week before';
  return `${now > before ? 'Up' : 'Down'} from ${format(before)} the week before`;
}

// Figures here stay still: it's a record, and it gets printed.
function Tile(props: Omit<React.ComponentProps<typeof BaseTile>, 'still' | 'className'>) {
  return <BaseTile {...props} still className="break-inside-avoid" />;
}

function DealList({ title, rows, line }: { title: string; rows: { id: number; title: string; company_name: string; owner_name: string }[]; line: (index: number) => string }) {
  if (rows.length === 0) return null;
  return (
    <Card className="break-inside-avoid">
      <CardHeader title={title} />
      <ul className="divide-y divide-dashed divide-line overflow-hidden rounded-b-card">
        {rows.map((r, i) => (
          <li key={r.id}>
            <Link to={`/pipeline/${r.id}`} className="flex items-center justify-between gap-3 px-4 sm:px-5 py-2.5 hover:bg-surface transition-colors">
              <span className="min-w-0">
                <span className="block text-sm font-medium truncate">{r.title}</span>
                <span className="block text-xs text-ink-muted truncate">
                  {r.company_name} · {r.owner_name}
                </span>
              </span>
              <span className="text-sm font-medium tabular-nums shrink-0">{line(i)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function EmailList() {
  const [rows, setRows] = useState<ReportRecipient[]>([]);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const load = () => api.reports.recipients().then(setRows).catch((err) => setError(err.message));
  useEffect(() => {
    load();
  }, []);
  return (
    <Card className="print:hidden">
      <CardHeader title="Who gets it by email" description="MD and admin can change this list." />
      {error && (
        <div className="px-4 sm:px-5 pt-3">
          <Notice tone="error" onDismiss={() => setError('')}>{error}</Notice>
        </div>
      )}
      <ul className="divide-y divide-dashed divide-line overflow-hidden rounded-b-card">
        {rows.map((r) => (
          <li key={r.id} className="px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3 text-sm">
            <span className={`min-w-0 break-all ${r.is_active ? '' : 'text-subtle line-through'}`}>{r.email}</span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                api.reports
                  .updateRecipient(r.id, !r.is_active)
                  .then(load)
                  .catch((err) => setError(err.message))
              }
            >
              {r.is_active ? 'Remove' : 'Add back'}
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="px-4 sm:px-5 py-3 border-t border-dashed border-line flex items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setError('');
          try {
            await api.reports.addRecipient(email);
            setEmail('');
            await load();
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not add that address.');
          }
        }}
      >
        <div className="flex-1 min-w-0">
          <TextField label="Add an email address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <Button type="submit" variant="secondary" disabled={!email.trim()}>
          Add
        </Button>
      </form>
    </Card>
  );
}

const fyLabel = (fy: number) => `FY ${fy}–${String(fy + 1).slice(2)}`;
const monthOf = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

// Weeks grouped under the month their Monday falls in, newest month first.
function byMonth(weeks: ReportWeek[]) {
  const groups: { month: string; weeks: ReportWeek[] }[] = [];
  for (const w of weeks) {
    const month = monthOf(w.week_start);
    if (groups[groups.length - 1]?.month !== month) groups.push({ month, weeks: [] });
    groups[groups.length - 1].weeks.push(w);
  }
  return groups;
}

// Any week of the financial year: the report made that Monday when there is one, otherwise worked out now.
export default function WeeklyReports() {
  const { user } = useAuth();
  const [fy, setFy] = useState<number | undefined>(undefined);
  const [fys, setFys] = useState<number[]>([]);
  const [weeks, setWeeks] = useState<ReportWeek[] | null>(null);
  const [emailConfigured, setEmailConfigured] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [report, setReport] = useState<WeeklyReport | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.reports
      .list()
      .then((r) => setEmailConfigured(r.email_configured))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    api.reports
      .weeks(fy)
      .then((r) => {
        setFys(r.fys);
        setWeeks(r.weeks);
        // The last finished week, or the week running now when the year has only that.
        setSelected((r.weeks.find((w) => !w.in_progress) ?? r.weeks[0])?.week_start ?? null);
      })
      .catch((err) => setError(err.message));
  }, [fy]);

  async function loadReport(start: string) {
    setReport(null);
    setReport(await api.reports.week(start));
  }

  useEffect(() => {
    if (!selected) return;
    loadReport(selected).catch((err) => setError(err.message));
  }, [selected]);

  async function sendEmail() {
    if (!report?.id || !selected) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api.reports.email(report.id);
      setNotice(`Sent to ${result.sent} address${result.sent === 1 ? '' : 'es'}.`);
      await loadReport(selected);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the email.');
    } finally {
      setBusy(false);
    }
  }

  const d = report?.data;
  const t = d?.totals;
  const p = d?.previous;
  const week = weeks?.find((w) => w.week_start === selected);

  return (
    <div className="flex flex-col gap-5 max-w-4xl">
      <PageHeader title="Weekly report" description="Every week of the financial year. A report is saved each Monday morning for the week before, with the figures as they stood that day." />
      {error && <Notice tone="error" onDismiss={() => setError('')}>{error}</Notice>}
      {notice && <Notice tone="success" onDismiss={() => setNotice('')}>{notice}</Notice>}

      {weeks && (
        <div className="ts-toolbar !mb-0 print:!hidden">
          {fys.length > 1 && (
            <select aria-label="Financial year" className="ts-fi ts-sel max-[860px]:!h-11" value={fy ?? fys[0]} onChange={(e) => setFy(Number(e.target.value))}>
              {fys.map((y) => (
                <option key={y} value={y}>
                  {fyLabel(y)}
                </option>
              ))}
            </select>
          )}
          <select aria-label="Week" className="ts-fi ts-sel max-[860px]:!h-11" value={selected ?? ''} onChange={(e) => setSelected(e.target.value)}>
            {byMonth(weeks).map((g) => (
              <optgroup key={g.month} label={g.month}>
                {g.weeks.map((w) => (
                  <option key={w.week_start} value={w.week_start}>
                    {formatDate(w.week_start)} to {formatDate(w.week_end)}
                    {w.in_progress ? ' (this week, so far)' : ''}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <Button variant="secondary" onClick={() => window.print()}>
            Print or save as PDF
          </Button>
          {isAdminRole(user?.role) && emailConfigured && report?.id && (
            <Button variant="secondary" disabled={busy} onClick={sendEmail}>
              Email it now
            </Button>
          )}
        </div>
      )}
      {fys.length === 1 && <p className="text-xs text-subtle -mt-3 print:hidden">{fyLabel(fys[0])}, 1 April to 31 March</p>}

      {report?.live && (
        <p className="text-[13.5px] text-ink-muted -mt-2">
          {week?.in_progress ? 'This week isn’t over yet, so these are the figures so far.' : 'No report was saved for this week, so these figures are worked out now.'} The
          week’s results are exact; “where things stand” shows today.
        </p>
      )}
      {report?.email_error && <Notice tone="error">The email didn’t send: {report.email_error}</Notice>}
      {report?.emailed_at && <p className="text-xs text-subtle -mt-2 print:hidden">Emailed {formatDateTime(report.emailed_at)}</p>}
      {selected && !report && !error && <LoadingCard />}

      {report && d && t && p && (
        <>
          <h2 className="hidden print:block text-lg font-medium">
            Technicon weekly sales report: {formatDate(report.week_start)} to {formatDate(report.week_end)}
          </h2>
          <section>
            <h2 className="ts-lbl">{week?.in_progress ? 'This week so far' : 'That week'}</h2>
            <div className="ts-grid ts-kpis print:!grid-cols-4">
              <Tile label="Orders won" value={formatMoney(t.won_value, { compact: true })} hint={`${t.deals_won} opportunities. ${change(t.won_value, p.won_value, (n) => formatMoney(n, { compact: true }))}`} tone="ok" />
              <Tile label="Visits" value={t.visits} hint={change(t.visits, p.visits, String)} />
              <Tile label="New opportunities" value={t.deals_opened} hint={change(t.deals_opened, p.deals_opened, String)} />
              <Tile label="Lost" value={t.deals_lost} hint={change(t.deals_lost, p.deals_lost, String)} />
            </div>
          </section>
          <section>
            <h2 className="ts-lbl">{report.live ? 'Where things stand today' : 'Where things stood that Monday morning'}</h2>
            <div className="ts-grid ts-kpis print:!grid-cols-4">
              <Tile label="Open pipeline" value={formatMoney(t.pipeline_value, { compact: true })} hint={`${t.open_deals} opportunities, weighted ${formatMoney(t.weighted_pipeline, { compact: true })}`} />
              <Tile label="Expected this month" value={formatMoney(d.forecast_this_month.commit, { compact: true })} hint={`Commit. Best case ${formatMoney(d.forecast_this_month.best_case, { compact: true })}`} />
              <Tile label="Past closing date" value={t.overdue_deals} tone={t.overdue_deals ? 'danger' : undefined} />
              <Tile label="Stuck opportunities" value={t.stuck_deals} tone={t.stuck_deals ? 'warn' : undefined} />
              <Tile label="Overdue follow-ups" value={t.overdue_follow_ups} tone={t.overdue_follow_ups ? 'danger' : undefined} />
              <Tile label="Renewals in 30 days" value={d.renewals_30_days} />
              <Tile label="EMD to recover" value={formatMoney(d.emd_to_recover, { compact: true })} />
              <Tile label="Companies to approve" value={d.companies_pending} />
            </div>
          </section>

          <Card className="break-inside-avoid">
            <CardHeader title="By salesperson" />
            <ul className="divide-y divide-dashed divide-line overflow-hidden rounded-b-card">
              {d.salespeople.map((s) => (
                <li key={s.id} className="px-4 sm:px-5 py-3">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-medium truncate">{s.name}</span>
                    <span className="tabular-nums shrink-0">
                      <b className="text-ok">{formatMoney(s.won_value, { compact: true })}</b>
                      <span className="text-ink-muted"> won ({s.deals_won})</span>
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-ink-muted">
                    <span>{s.visits} {s.visits === 1 ? 'visit' : 'visits'}</span>
                    <span>{formatMoney(s.pipeline_value, { compact: true })} open ({s.open_deals})</span>
                    <span className={s.overdue_deals ? 'text-danger font-medium' : ''}>{s.overdue_deals} overdue</span>
                    <span className={s.stuck_deals ? 'text-warn font-medium' : ''}>{s.stuck_deals} stuck</span>
                    <span className={s.overdue_follow_ups ? 'text-danger font-medium' : ''}>{s.overdue_follow_ups} late follow-ups</span>
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          <DealList title="Biggest wins" rows={d.wins} line={(i) => formatMoney(d.wins[i].value, { compact: true })} />
          <DealList title="Closing this week" rows={d.closing} line={(i) => `${formatMoney(d.closing[i].value, { compact: true })} · ${d.closing[i].probability}%`} />
          <DealList title="Biggest opportunities needing attention" rows={d.at_risk} line={(i) => formatMoney(d.at_risk[i].value, { compact: true })} />
          {d.tenders.length > 0 && (
            <Card className="break-inside-avoid">
              <CardHeader title="Tenders due this week" />
              <ul className="divide-y divide-dashed divide-line overflow-hidden rounded-b-card">
                {d.tenders.map((r) => (
                  <li key={r.id}>
                    <Link to={`/pipeline/${r.id}`} className="flex items-center justify-between gap-3 px-4 sm:px-5 py-2.5 hover:bg-surface transition-colors">
                      <span className="min-w-0">
                        <span className="block text-sm font-medium truncate">{r.tender_number}</span>
                        <span className="block text-xs text-ink-muted truncate">
                          {r.company_name} · {r.owner_name}
                        </span>
                      </span>
                      <Badge>{formatDate(r.date)}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}

      {isAdminRole(user?.role) && (
        <>
          <EmailList />
          {!emailConfigured && <p className="text-xs text-subtle print:hidden">Email isn’t set up on the server yet, so reports stay in the app until it is.</p>}
        </>
      )}
    </div>
  );
}
