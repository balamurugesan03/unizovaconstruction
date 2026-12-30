import { StockTxn, Material, Reservation } from '../models/index.js';
import { ApiError, oid, round2 } from '../utils/helpers.js';

export const IN_TYPES = ['Receipt', 'Return', 'Transfer', 'Adjustment In'];
export const OUT_TYPES = ['Consumption', 'Wastage', 'Transfer', 'Damage', 'Purchase Return', 'Adjustment Out'];

/**
 * Current stock per material per location.
 * location key: project id string, or 'warehouse' for the central store.
 */
export async function stockLevels({ material, location } = {}) {
  const mMatch = material ? { material: oid(material) } : {};
  // One after the other: this also runs inside database transactions, which do not allow parallel queries
  const ins = await StockTxn.aggregate([
      { $match: { ...mMatch, type: { $in: IN_TYPES } } },
      { $group: { _id: { m: '$material', l: '$toProject' }, qty: { $sum: '$quantity' } } },
  ]);
  const outs = await StockTxn.aggregate([
      { $match: { ...mMatch, type: { $in: OUT_TYPES } } },
      { $group: { _id: { m: '$material', l: '$fromProject' }, qty: { $sum: '$quantity' } } },
  ]);
  const map = new Map();
  const key = (r) => `${r._id.m}|${r._id.l ? String(r._id.l) : 'warehouse'}`;
  for (const r of ins) map.set(key(r), (map.get(key(r)) || 0) + r.qty);
  for (const r of outs) map.set(key(r), (map.get(key(r)) || 0) - r.qty);

  const rows = [];
  for (const [k, qty] of map) {
    const [m, l] = k.split('|');
    if (location && location !== l) continue;
    rows.push({ material: m, location: l, quantity: round2(qty) });
  }
  return rows;
}

export async function availableAt(material, projectId) {
  const loc = projectId ? String(projectId) : 'warehouse';
  const rows = await stockLevels({ material, location: loc });
  return rows[0]?.quantity || 0;
}

/** Quantity at a location that is held for other projects. */
export async function reservedAt(material, location, exceptProject) {
  const rows = await Reservation.find({ material, location: location || null, status: 'Active' }).lean();
  return round2(rows.filter((r) => String(r.forProject) !== String(exceptProject || '')).reduce((s, r) => s + r.quantity - r.issued, 0));
}

/** Material sent to the project it was reserved for uses up the reservation, oldest first. */
async function useReservations(material, location, project, qty) {
  let left = qty;
  for (const r of await Reservation.find({ material, location: location || null, forProject: project, status: 'Active' }).sort('createdAt')) {
    if (left <= 0) break;
    const n = Math.min(left, r.quantity - r.issued);
    r.issued = round2(r.issued + n);
    if (r.issued >= r.quantity) r.status = 'Issued';
    await r.save();
    left -= n;
  }
}

const FIELDS = ['date', 'type', 'material', 'rate', 'remarks', 'batchNo', 'expiryDate'];

/** Validates and records a stock movement. `links` are set by the server (purchase order, daily report, …). */
export async function recordStock(body, user, links = {}) {
  const { type, material, quantity } = body;
  const qty = Number(quantity);
  if (!material || !(qty > 0)) throw new ApiError(400, 'Material and a positive quantity are required');
  const mat = await Material.findById(material);
  if (!mat) throw new ApiError(404, 'Material not found');

  const from = body.fromProject || null;
  const to = body.toProject || null;
  if (type === 'Transfer' && String(from) === String(to)) throw new ApiError(400, 'Source and destination must differ');

  if (OUT_TYPES.includes(type)) {
    const avail = await availableAt(material, from);
    if (qty > avail + 1e-6) {
      throw new ApiError(400, `Insufficient stock of ${mat.name}: available ${avail} ${mat.unit}`);
    }
    const held = await reservedAt(material, from, type === 'Transfer' ? to : from);
    // A stock correction or loss is a fact, so it is allowed to go below what is reserved
    if (['Consumption', 'Transfer'].includes(type) && qty > avail - held + 1e-6) {
      throw new ApiError(400, `${held} ${mat.unit} of ${mat.name} is reserved for other projects: only ${round2(avail - held)} ${mat.unit} free`);
    }
    if (type === 'Transfer' && to) await useReservations(material, from, to, qty);
  }

  return StockTxn.create({
    ...Object.fromEntries(FIELDS.filter((k) => body[k] !== undefined && body[k] !== '').map((k) => [k, body[k]])),
    ...links,
    quantity: qty,
    fromProject: OUT_TYPES.includes(type) ? from : null,
    toProject: IN_TYPES.includes(type) ? to : null,
    rate: body.rate || mat.rate,
    createdBy: user?._id,
  });
}
