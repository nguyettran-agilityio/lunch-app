// The one lock of every write that adds, merges or picks a building (CN-84, B76): the shop's
// "Add building", "Approve" and time changes, the customer's "Propose this building" and the
// profile's Save. Two of them at once run one after the other, so the same name cannot be added
// twice and a profile cannot pick a building while it is being merged. Taken first in the
// transaction, before any row lock, so two writes never wait on each other the other way round.
import 'server-only'
import { sql } from 'drizzle-orm'
import type { AnyDb } from '@/server/db/client'

export async function lockBuildings(tx: AnyDb): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('buildings'))`)
}
