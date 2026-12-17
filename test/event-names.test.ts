import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { EventController } from '../src/api/integrations/event/event.controller';
import { Events } from '../src/api/types/wa.types';

/** A controller over one stored row, as every transport (webhook, RabbitMQ, SQS, ...) reads and writes it. */
function controller(stored?: { enabled: boolean; events: unknown }) {
  const saved: any[] = [];
  const prisma: any = {
    webhook: {
      findUnique: async () => stored ?? null,
      upsert: async (args: any) => {
        saved.push(args);
        return args.update;
      },
    },
  };
  const monitor: any = { waInstances: { acme: { instanceId: 'id' } } };
  return { events: new EventController(prisma, monitor, true, 'webhook'), saved };
}

describe('event names (#133)', () => {
  it('lists groups.update under the name it is emitted with', () => {
    const emitted = Events.GROUPS_UPDATE.replace(/[.-]/gm, '_').toUpperCase();
    assert.ok(EventController.events.includes(emitted));
    assert.ok(!EventController.events.includes('GROUP_UPDATE'));
  });

  it('accepts the old name as input and saves the current one, once', async () => {
    assert.ok(EventController.acceptedEvents.includes('GROUP_UPDATE'));

    const { events, saved } = controller();
    const data: any = { webhook: { enabled: true, events: ['GROUP_UPDATE', 'CALL', 'GROUPS_UPDATE'] } };
    await events.set('acme', data);

    assert.deepEqual(saved[0].update.events, ['GROUPS_UPDATE', 'CALL']);
    assert.deepEqual(saved[0].create.events, ['GROUPS_UPDATE', 'CALL']);
  });

  it('reads a list saved with the old name as the current one', async () => {
    const { events } = controller({ enabled: true, events: ['GROUPS_UPSERT', 'GROUP_UPDATE'] });
    assert.deepEqual(await events.get('acme'), { enabled: true, events: ['GROUPS_UPSERT', 'GROUPS_UPDATE'] });
  });

  it('returns a row without a list as it is', async () => {
    const { events } = controller({ enabled: false, events: null });
    assert.deepEqual(await events.get('acme'), { enabled: false, events: null });
  });
});
