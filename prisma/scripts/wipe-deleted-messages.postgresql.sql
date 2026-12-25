-- Wipe the content of messages deleted for everyone before #151 shipped. PostgreSQL 11 or later.
--
-- Since #151, a message deleted for everyone (a REVOKE) is kept as a tombstone: its row stays, marked DELETED, but its
-- text, caption, media keys, quoted message and stored media are removed. Rows stored before that kept their content.
-- This script applies the same wipe to them:
--
--   1. Marks DELETED the messages that a stored REVOKE (from history sync) deletes, when the revoke comes from us, from
--      the other party of a 1:1 chat, or from the message's author in a group. Admin deletions in groups can't be
--      checked here and are left alone.
--   2. Turns every DELETED row into a tombstone: "message" becomes {"deleted": true}, "contextInfo" NULL, and the key
--      gets "deleted": true. Their HD dual-upload copies get the same treatment, and stored edits of them lose the new
--      text they carried.
--   3. Writes the S3 object names of their media to deleted-media-objects.txt, then deletes their "Media" rows. Remove
--      those objects from the bucket yourself, for example:
--        xargs -a deleted-media-objects.txt -I{} aws s3 rm "s3://<bucket>/{}"     (or: mc rm <alias>/<bucket>/{})
--
-- IT CANNOT BE UNDONE. Take a backup of the database first.
--
-- Run it after deploying the release with #151, with the server running, from psql in its default autocommit mode (not with -1 or
-- --single-transaction: each batch commits on its own):
--
--   psql "$DATABASE_CONNECTION_URI" -v ON_ERROR_STOP=1 -f prisma/scripts/wipe-deleted-messages.postgresql.sql
--
-- It walks "Message" by primary key in batches of 20 000 rows, each committed on its own, so it holds no long lock and
-- the server keeps serving. On a large table each of the two walks takes a while (roughly an hour on 35M rows);
-- progress is reported every 100 batches. It can be stopped and run again: rows already handled are skipped.

\echo 'Step 1/3: marking the messages stored revokes delete'

DO $$
DECLARE
  batch_size constant int := 20000;
  last_id text := '';
  batch_end text;
  batches bigint := 0;
  marked bigint := 0;
  n bigint;
BEGIN
  LOOP
    SELECT max(id) INTO batch_end FROM (SELECT id FROM "Message" WHERE id > last_id ORDER BY id LIMIT batch_size) b;
    EXIT WHEN batch_end IS NULL;

    -- The target is the inner key's id in the chat and direction of the revoke's own key, as the server resolves it.
    -- The join repeats the expressions of "Message_instanceId_key_unique", so each lookup is an index lookup.
    UPDATE "Message" t
    SET "key" = t."key" || '{"deleted": true}'::jsonb, "status" = 'DELETED'
    FROM "Message" r
    WHERE r.id > last_id AND r.id <= batch_end
      AND r."messageType" = 'protocolMessage'
      AND COALESCE(r."message"->'protocolMessage'->>'type', '0') IN ('0', 'REVOKE')
      AND t."instanceId" = r."instanceId"
      AND t."key"->>'remoteJid' = r."key"->>'remoteJid'
      AND t."key"->>'id' = r."message"->'protocolMessage'->'key'->>'id'
      AND (t."key"->>'fromMe')::boolean = (r."key"->>'fromMe')::boolean
      AND t.id <> r.id
      AND t."messageType" <> 'protocolMessage'
      AND t."status" IS DISTINCT FROM 'DELETED'
      AND (
        (r."key"->>'fromMe')::boolean
        OR r."key"->>'remoteJid' NOT LIKE '%@g.us'
        -- In a group, the sender (without device suffix) must be the author, in LID or phone-number form.
        OR regexp_replace(COALESCE(r."key"->>'participant', r."participant", ''), ':[0-9]+@', '@')
          IN (
            regexp_replace(COALESCE(t."key"->>'participant', ''), ':[0-9]+@', '@'),
            regexp_replace(COALESCE(t."key"->>'participantAlt', ''), ':[0-9]+@', '@')
          )
          AND COALESCE(r."key"->>'participant', r."participant", '') <> ''
      );
    GET DIAGNOSTICS n = ROW_COUNT;
    marked := marked + n;

    COMMIT;
    last_id := batch_end;
    batches := batches + 1;
    IF batches % 100 = 0 THEN
      RAISE NOTICE 'step 1: % batches, % messages marked deleted so far', batches, marked;
    END IF;
  END LOOP;
  RAISE NOTICE 'step 1 done: % messages marked deleted', marked;
END $$;

\echo 'Step 2/3: wiping deleted messages, their HD copies and their stored edits'

DO $$
DECLARE
  batch_size constant int := 20000;
  last_id text := '';
  batch_end text;
  batches bigint := 0;
  copies bigint := 0;
  edits bigint := 0;
  wiped bigint := 0;
  n bigint;
BEGIN
  LOOP
    SELECT max(id) INTO batch_end FROM (SELECT id FROM "Message" WHERE id > last_id ORDER BY id LIMIT batch_size) b;
    EXIT WHEN batch_end IS NULL;

    -- HD dual-upload copies (association types 5, 10, 19, 21-25) of a deleted original. A revoke names only the
    -- original.
    UPDATE "Message" c
    SET "key" = c."key" || '{"deleted": true}'::jsonb, "status" = 'DELETED',
        "message" = '{"deleted": true}'::jsonb, "contextInfo" = NULL
    FROM "Message" p
    WHERE c.id > last_id AND c.id <= batch_end
      AND c."message"->'messageContextInfo'->'messageAssociation'->>'associationType'
        IN ('5', '10', '19', '21', '22', '23', '24', '25', 'HD_VIDEO_DUAL_UPLOAD', 'HD_IMAGE_DUAL_UPLOAD',
            'HEVC_VIDEO_DUAL_UPLOAD', 'AV1_VIDEO_DUAL_UPLOAD', 'STREAMED_HD_VIDEO_DUAL_UPLOAD',
            'ORIGINAL_VIDEO_DUAL_UPLOAD', 'ORIGINAL_IMAGE_DUAL_UPLOAD', 'STREAMED_HEVC_VIDEO_DUAL_UPLOAD')
      AND p."instanceId" = c."instanceId"
      AND p."key"->>'remoteJid' = c."key"->>'remoteJid'
      AND p."key"->>'id' = c."message"->'messageContextInfo'->'messageAssociation'->'parentMessageKey'->>'id'
      AND p."status" = 'DELETED'
      AND c."message" IS DISTINCT FROM '{"deleted": true}'::jsonb;
    GET DIAGNOSTICS n = ROW_COUNT;
    copies := copies + n;

    -- Stored edits (protocol type 14, at the top or wrapped) of a deleted message keep their key and type, not the
    -- new content.
    UPDATE "Message" e
    SET "message" = e."message"
          #- '{protocolMessage,editedMessage}'
          #- '{editedMessage,message,protocolMessage,editedMessage}'
          #- '{associatedChildMessage,message,protocolMessage,editedMessage}',
        "contextInfo" = NULL
    FROM "Message" t
    WHERE e.id > last_id AND e.id <= batch_end
      AND COALESCE(
            e."message"->'protocolMessage'->>'type',
            e."message"->'editedMessage'->'message'->'protocolMessage'->>'type',
            e."message"->'associatedChildMessage'->'message'->'protocolMessage'->>'type'
          ) IN ('14', 'MESSAGE_EDIT')
      AND (
        e."message"->'protocolMessage' ? 'editedMessage'
        OR e."message"->'editedMessage'->'message'->'protocolMessage' ? 'editedMessage'
        OR e."message"->'associatedChildMessage'->'message'->'protocolMessage' ? 'editedMessage'
      )
      AND t."instanceId" = e."instanceId"
      AND t."key"->>'remoteJid' = e."key"->>'remoteJid'
      AND t."key"->>'id' = COALESCE(
            e."message"->'protocolMessage'->'key'->>'id',
            e."message"->'editedMessage'->'message'->'protocolMessage'->'key'->>'id',
            e."message"->'associatedChildMessage'->'message'->'protocolMessage'->'key'->>'id'
          )
      AND t."status" = 'DELETED';
    GET DIAGNOSTICS n = ROW_COUNT;
    edits := edits + n;

    -- Every deleted message becomes a tombstone.
    UPDATE "Message"
    SET "key" = "key" || '{"deleted": true}'::jsonb, "status" = 'DELETED',
        "message" = '{"deleted": true}'::jsonb, "contextInfo" = NULL
    WHERE id > last_id AND id <= batch_end
      AND ("status" = 'DELETED' OR "key"->>'deleted' = 'true')
      AND "messageType" <> 'protocolMessage'
      AND (
        "message" IS DISTINCT FROM '{"deleted": true}'::jsonb
        OR "contextInfo" IS NOT NULL
        OR "status" IS DISTINCT FROM 'DELETED'
        OR "key"->>'deleted' IS DISTINCT FROM 'true'
      );
    GET DIAGNOSTICS n = ROW_COUNT;
    wiped := wiped + n;

    COMMIT;
    last_id := batch_end;
    batches := batches + 1;
    IF batches % 100 = 0 THEN
      RAISE NOTICE 'step 2: % batches, % messages wiped, % HD copies, % edits so far', batches, wiped, copies, edits;
    END IF;
  END LOOP;
  RAISE NOTICE 'step 2 done: % messages wiped, % HD copies, % edits', wiped, copies, edits;
END $$;

\echo 'Step 3/3: listing media objects to remove in deleted-media-objects.txt, then deleting their Media rows'

\copy (SELECT 'evolution-api/' || m."fileName" FROM "Media" m JOIN "Message" g ON g.id = m."messageId" WHERE g."status" = 'DELETED' ORDER BY m.id) TO 'deleted-media-objects.txt'

DELETE FROM "Media" m USING "Message" g WHERE g.id = m."messageId" AND g."status" = 'DELETED';
