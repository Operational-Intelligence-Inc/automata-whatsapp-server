import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { fullGroupMetadata } from '../src/api/integrations/channel/whatsapp/group-metadata-update';

describe('fullGroupMetadata (#2797)', () => {
  it('returns the metadata groupFetchAllParticipating emits, so it is cached without a refetch', () => {
    const update = { id: '1@g.us', subject: 'Team', participants: [{ id: 'a@lid' }] } as any;

    assert.equal(fullGroupMetadata(update), update);
  });

  it('returns nothing for a partial change, which still refetches the group', () => {
    assert.equal(fullGroupMetadata({ id: '1@g.us', subject: 'Renamed' }), undefined);
    assert.equal(fullGroupMetadata({ id: '1@g.us', announce: true }), undefined);
    assert.equal(fullGroupMetadata({ id: '1@g.us', participants: [] } as any), undefined);
  });
});
