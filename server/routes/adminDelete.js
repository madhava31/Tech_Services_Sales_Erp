import { Router } from 'express';
import db from '../db/index.js';
import { recordAudit } from '../audit/log.js';
import { HttpError, sendError } from '../crm/access.js';

// Permanent deletes that only an admin may make, mounted at /api/admin-delete behind sign-in. Each removes one
// record in one transaction and keeps a copy of it in the audit log. Users, salespeople and the audit log are
// not here on purpose: their names are tied to history, and the log is the record of these deletes.
const router = Router();

const count = async (sql, id) => Number((await db.prepare(sql).get(id)).n);

// A catalogue entry that is in use stays: deleting it would take it off records that already name it.
async function refuseIfUsed(id, checks) {
  for (const [sql, what] of checks) {
    const n = await count(sql, id);
    if (n > 0) throw new HttpError(409, `It is used on ${n} ${what}, so it can’t be deleted. Deactivate it instead.`);
  }
}

// kind → the table, what to call it, and what to do before the row goes.
const KINDS = {
  contacts: {
    table: 'company_contact',
    noun: 'contact',
    label: (r) => r.name,
    before: async (id) => {
      for (const table of ['visit', 'opportunity', 'installed_instrument', 'reorder_plan', 'service_report']) {
        await db.prepare(`UPDATE ${table} SET contact_id = NULL WHERE contact_id = ?`).run(id);
      }
    },
  },
  tasks: {
    table: 'task',
    noun: 'follow-up',
    label: (r) => r.title,
    before: async (id) => {
      // The automatic follow-up's mark stays (without the task), so the morning job does not make it again.
      await db.prepare(`UPDATE auto_followup SET task_id = NULL WHERE task_id = ?`).run(id);
      await db.prepare(`UPDATE contact_log SET task_id = NULL WHERE task_id = ?`).run(id);
    },
  },
  requirements: { table: 'requirement', noun: 'requirement', label: (r) => r.description },
  'service-reports': {
    table: 'service_report',
    noun: 'service report',
    label: (r) => r.code,
    // Parts go with the report. The signature drawings are not copied into the log, only that there were any.
    snapshot: (r) => ({ ...r, engineer_signature: Boolean(r.engineer_signature), customer_signature: Boolean(r.customer_signature) }),
  },
  products: {
    // The sales manager keeps the product list too, so they may delete one that is not in use.
    roles: ['admin', 'sales_manager'],
    table: 'product',
    noun: 'product',
    label: (r) => `${r.name} (${r.part_number})`,
    before: (id) =>
      refuseIfUsed(id, [
        [`SELECT COUNT(*) AS n FROM opportunity_product WHERE product_id = ?`, 'opportunities'],
        [`SELECT COUNT(*) AS n FROM installed_instrument WHERE product_id = ?`, 'installed instruments'],
        [`SELECT COUNT(*) AS n FROM reorder_plan WHERE product_id = ?`, 'reorder plans'],
        [`SELECT COUNT(*) AS n FROM service_report_part WHERE product_id = ?`, 'service report parts'],
      ]),
  },
  oems: {
    table: 'oem',
    noun: 'OEM',
    label: (r) => r.name,
    before: async (id, row) => {
      if (row.name.toLowerCase() === 'other') throw new HttpError(409, '“Other” is built into the opportunity form and can’t be deleted.');
      await refuseIfUsed(id, [
        [`SELECT COUNT(*) AS n FROM product WHERE oem_id = ?`, 'products'],
        [`SELECT COUNT(*) AS n FROM opportunity_oem WHERE oem_id = ?`, 'opportunities'],
        [`SELECT COUNT(*) AS n FROM opportunity_custom_product WHERE oem_id = ?`, 'typed-in products'],
      ]);
    },
  },
  'market-segments': {
    table: 'market_segment',
    noun: 'market segment',
    label: (r) => r.name,
    before: async (id, row) => {
      await refuseIfUsed(id, [[`SELECT COUNT(*) AS n FROM opportunity_segment WHERE segment_id = ?`, 'opportunities']]);
      await refuseIfUsed(row.name, [[`SELECT COUNT(*) AS n FROM company WHERE lower(category) = lower(?)`, 'companies as their category']]);
    },
  },
};

router.delete('/:kind/:id', async (req, res) => {
  try {
    const kind = Object.hasOwn(KINDS, req.params.kind) ? KINDS[req.params.kind] : null;
    if (!kind) throw new HttpError(404, 'Not found');
    if (!(kind.roles ?? ['admin']).includes(req.user.role)) {
      throw new HttpError(403, kind.roles ? 'Only an admin or sales manager can delete this.' : 'Only an admin can delete this.');
    }
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Invalid id');

    await db.transaction(async () => {
      const row = await db.prepare(`SELECT * FROM ${kind.table} WHERE id = ?`).get(id);
      if (!row) throw new HttpError(404, `That ${kind.noun} was not found.`);
      await kind.before?.(id, row);
      await db.prepare(`DELETE FROM ${kind.table} WHERE id = ?`).run(id);
      await recordAudit({
        actorUserId: req.user.id,
        action: `${kind.table}.deleted`,
        entityType: kind.table,
        entityId: id,
        summary: `Deleted the ${kind.noun} “${kind.label(row)}”`,
        before: kind.snapshot ? kind.snapshot(row) : row,
        after: null,
      });
    });
    res.json({ deleted: true });
  } catch (err) {
    sendError(res, err);
  }
});

export default router;
