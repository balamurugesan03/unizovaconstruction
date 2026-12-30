/* Database transactions for money & stock. MongoDB supports them on a replica set / Atlas; on a
   standalone server the work runs without one (same behaviour as before). */
import { AsyncLocalStorage } from 'node:async_hooks';
import mongoose from 'mongoose';

mongoose.set('transactionAsyncLocalStorage', true); // every query inside joins the transaction
const active = new AsyncLocalStorage();
let supported;

async function supportsTxn() {
  if (supported === undefined) {
    const h = await mongoose.connection.db.admin().command({ hello: 1 });
    supported = !!h.setName || h.msg === 'isdbgrid';
  }
  return supported;
}

/** All-or-nothing: if `fn` throws nothing is saved. May run `fn` again on a write conflict, so load documents inside it. */
export async function atomic(fn) {
  if (active.getStore() || !(await supportsTxn())) return fn();
  let out;
  await active.run(true, () => mongoose.connection.transaction(async () => { out = await fn(); }));
  return out;
}

/** Route handler that runs in a transaction. It returns the response body (or a function run after commit). */
export const atomicRoute = (handler, status = 200) => async (req, res) => {
  let out = await atomic(() => handler(req));
  if (typeof out === 'function') out = await out();
  res.status(status).json(out);
};
