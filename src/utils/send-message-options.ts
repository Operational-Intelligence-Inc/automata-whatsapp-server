type MentionFlags = { mentionsEveryOne?: unknown; everyOne?: unknown };

/**
 * Whether a send asks to mention every member of the group.
 *
 * Only `true` counts, or the string "true" that some clients (n8n) send for a boolean. Any truthy value used to count,
 * so `"false"` mentioned the whole group (upstream #2470). `everyOne`, the name the request schema declares, is read
 * too (upstream #2471): it was validated but ignored. `mentionsEveryOne` wins when both are given.
 */
export function mentionsEveryone(data: MentionFlags | undefined): boolean {
  const flag = data?.mentionsEveryOne ?? data?.everyOne;
  return flag === true || flag === 'true';
}

/** The media file name, also accepted as `filename` (upstream #2471). `fileName` wins when both are given. */
export function mediaFileName(data: { fileName?: string; filename?: unknown } | undefined): string | undefined {
  if (data?.fileName !== undefined) return data.fileName;
  return typeof data?.filename === 'string' ? data.filename : undefined;
}
