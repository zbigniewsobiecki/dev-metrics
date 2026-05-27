import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ghReviewComments } from '../../src/db/schema.js';
import { ingestReviewComments } from '../../src/github/ingest/reviews.js';
import { type SeedDb, seedDb } from './helpers/seed.js';

let db: SeedDb;

beforeEach(async () => {
  db = await seedDb();
  await db.seedRepo({ id: 1, fullName: 'a/b' });
  await db.seedPr({ id: 100, repoId: 1, number: 1, updatedAt: '2026-04-15T00:00:00.000Z' });
  await db.seedReview({ id: 555, prId: 100, state: 'APPROVED' });
  // Pre-seed a review comment with NULL review_id (the broken state).
  await db.seedReviewComment({ id: 999, prId: 100, reviewId: null });
});
afterEach(() => db.close());

/**
 * Regression test for the "review_id stuck at NULL after parent review lands" bug.
 * The fix added `reviewId` to the onConflictDoUpdate SET clause; without it,
 * comments seeded with NULL review_id never heal.
 */
describe('ingestReviewComments review_id heal', () => {
  it('updates review_id on conflict when parent review now exists', async () => {
    // Build a fake octokit with a single page of one comment that references review 555.
    const fakeClient = {
      paginate: {
        iterator: () =>
          (async function* () {
            yield {
              data: [
                {
                  id: 999,
                  pull_request_url: 'https://api.github.com/repos/a/b/pulls/1',
                  pull_request_review_id: 555,
                  in_reply_to_id: null,
                  user: { id: 1, login: 'alice', type: 'User' },
                  path: 'a.ts',
                  position: 1,
                  original_position: 1,
                  line: null,
                  original_line: null,
                  start_line: null,
                  side: 'RIGHT',
                  commit_id: 'sha1',
                  original_commit_id: 'sha1',
                  body: 'updated body',
                  created_at: '2026-04-15T11:00:00.000Z',
                  updated_at: '2026-04-15T12:00:00.000Z',
                  author_association: 'MEMBER',
                },
              ],
            };
          })(),
      },
      rest: {
        pulls: {
          listReviewCommentsForRepo: () => Promise.resolve({ data: [] }),
        },
      },
      // biome-ignore lint/suspicious/noExplicitAny: minimal fake satisfying the types we use
    } as any;

    await ingestReviewComments(fakeClient, db.db, {
      owner: 'a',
      repo: 'b',
      repoId: 1,
      window: { from: '2026-04-10T00:00:00.000Z', to: null, fullResync: false },
    });

    const [row] = await db.db.select().from(ghReviewComments).where(eq(ghReviewComments.id, 999));
    expect(row?.reviewId).toBe(555); // healed!
    expect(row?.body).toBe('updated body'); // also updated
  });
});
