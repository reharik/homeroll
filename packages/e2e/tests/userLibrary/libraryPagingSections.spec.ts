import { createAlbumWithItems } from '../../fixtures/albumSetup';
import { getDb } from '../../fixtures/db';
import {
  collectionInfoOf,
  expectRequestsSince,
  trackOperation,
} from '../../fixtures/graphqlRequests';
import { dragScrollbarToBottom, tileCount } from '../../fixtures/gridPaging';
import { expect, test } from '../../fixtures/test';

/**
 * Recent groups its tiles under date headers (one per year for older items). Paging must keep
 * working with headers in the grid: the end-of-list marker sits after the last section, each
 * page is asked for once, and items from later pages join the right section instead of
 * starting a duplicate header.
 */

const OPERATION = 'ViewerLibrary';
const TOTAL = 60;
const YEARS = [2001, 2002, 2003, 2004, 2005, 2006];

type RenderedSection = { label: string; tileIds: string[] };

test.describe('Recent paging with date headers', () => {
  test('pages to the end; every item sits under its own year, each header once', async ({
    userA,
    grabTestImages,
    uniqueSuffix,
  }) => {
    const { page } = userA;
    await createAlbumWithItems({
      user: userA,
      grabTestImages,
      title: `e2e-recent-sections-${uniqueSuffix}`,
      seeded: TOTAL - 1,
      suffix: uniqueSuffix,
    });

    // Spread the seeded items over several years, interleaved, so page boundaries (20, 40)
    // fall inside sections rather than between them.
    const seeded: { id: string }[] = await getDb()('media_item')
      .where('owner_id', userA.userId)
      .andWhere('original_file_name', 'like', `zz-seed-%-${uniqueSuffix}.jpg`)
      .orderBy('original_file_name')
      .select('id');
    expect(seeded).toHaveLength(TOTAL - 1);
    const yearById = new Map<string, number>();
    for (const [index, { id }] of seeded.entries()) {
      const year = YEARS[index % YEARS.length];
      yearById.set(id, year);
      await getDb()('media_item')
        .where({ id })
        .update({ taken_at: new Date(Date.UTC(year, 5, 1 + (index % 28))) });
    }

    const requests = trackOperation(page, OPERATION);
    await page.goto('/media');
    await expect.poll(() => tileCount(page)).toBe(20);

    await expect
      .poll(
        async () => {
          await dragScrollbarToBottom(page);
          return tileCount(page);
        },
        { message: 'Recent loads every page', timeout: 30_000 },
      )
      .toBe(TOTAL);

    const pagingOffsets = requests
      .all()
      .map((variables) => collectionInfoOf(variables).pageInfo?.offset ?? 0)
      .filter((offset) => offset > 0);
    expect(pagingOffsets, 'each page asked for once').toEqual([20, 40]);

    const sections: RenderedSection[] = await page.evaluate(() =>
      Array.from(document.querySelectorAll('section'))
        .map((section) => ({
          label: section.querySelector('h2')?.textContent?.trim() ?? '',
          tileIds: Array.from(section.querySelectorAll('[data-testid^="media-tile-"]')).map(
            (tile) => (tile.getAttribute('data-testid') ?? '').replace('media-tile-', ''),
          ),
        }))
        .filter((section) => section.tileIds.length > 0),
    );
    const labels = sections.map((section) => section.label);
    expect(new Set(labels).size, `each header once: ${labels.join(', ')}`).toBe(labels.length);
    for (const year of YEARS) {
      expect(labels).toContain(String(year));
    }
    // Newest year first, as the sort is taken-at descending.
    const yearLabels = labels.filter((label) => YEARS.map(String).includes(label));
    expect(yearLabels).toEqual([...YEARS].reverse().map(String));
    for (const section of sections) {
      for (const id of section.tileIds) {
        const year = yearById.get(id);
        if (year != null) {
          expect(section.label, `tile ${id} (taken ${year})`).toBe(String(year));
        }
      }
    }

    // Fully loaded: the bottom asks for nothing more.
    const mark = requests.mark();
    await dragScrollbarToBottom(page);
    await expectRequestsSince(requests, mark, 0, 'bottom of a fully loaded Recent');
    requests.stop();
  });
});
