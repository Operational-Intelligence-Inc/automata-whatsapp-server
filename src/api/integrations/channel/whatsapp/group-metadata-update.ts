import type { GroupMetadata } from 'baileys';

/**
 * The metadata a `groups.update` entry carries when it is complete, or undefined when it is a partial change.
 *
 * groupFetchAllParticipating (on connect, on a dirty groups notification and in fetchAllGroups) emits the full
 * metadata of every group as `groups.update`. Caching it as is saves fetching each group again, which hits
 * rate-overlimit on accounts with many groups (upstream #2797). A subject or settings change carries no participants.
 */
export function fullGroupMetadata(update: Partial<GroupMetadata>): GroupMetadata | undefined {
  return Array.isArray(update.participants) && update.subject !== undefined ? (update as GroupMetadata) : undefined;
}
