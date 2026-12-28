import { TimelineProjection, type ProjectedTimelineRow } from "../../timeline-projection.js";
import type { TimelineEntry, TimelinePrompt } from "./backend.js";

export type ProviderHistoryPlan =
  | { kind: "unchanged" }
  | { kind: "append"; entries: TimelineEntry[] }
  | { kind: "diverged"; reason: string };

interface Prompt {
  id: string | undefined;
  text: string;
}

interface ProviderPrompt extends Prompt {
  start: number;
  clientMessageId?: string;
}

/**
 * Sync only whole new turns. The provider's prompts must start with Paseo's acknowledged prompts
 * in order, with matching IDs and text. Live output and replay may represent the same turn
 * differently, so neither decides whether an existing turn matches.
 *
 * `openTurn` also continues the last owned turn, for a session another program is still writing.
 * It does so only when every row Paseo shows of that turn is what replay produced earlier.
 */
export function planProviderHistory(input: {
  rows: readonly ProjectedTimelineRow[];
  prompts: readonly TimelinePrompt[];
  provider: readonly TimelineEntry[];
  activeSegmentStartSeq?: number;
  openTurn?: boolean;
}): ProviderHistoryPlan {
  const segmentStart = input.activeSegmentStartSeq ?? 0;
  const segmentRows =
    segmentStart > 0 ? input.rows.filter((row) => row.seqStart > segmentStart) : input.rows;
  const segmentPrompts =
    segmentStart > 0
      ? input.prompts.filter((prompt) => prompt.seqStart > segmentStart)
      : input.prompts;
  const owned = ownedPrompts(segmentRows, segmentPrompts);
  const provider = providerPrompts(input.provider);
  if ([...owned.prompts, ...provider].some((prompt) => prompt.id === undefined)) {
    return { kind: "diverged", reason: "A prompt has no provider id" };
  }
  if (owned.prompts.length > provider.length) {
    return { kind: "diverged", reason: "The provider history is missing turns Paseo shows" };
  }
  // Adjacent prompts from one bundled batch share a provider ID across distinct `clientMessageId`s.
  if (
    provider.some(
      (prompt, index) =>
        index > 0 &&
        prompt.id === provider[index - 1].id &&
        prompt.clientMessageId === provider[index - 1].clientMessageId,
    )
  ) {
    return { kind: "diverged", reason: "The provider history has two prompts with one id" };
  }
  if (owned.prompts.some((prompt, index) => !samePrompt(prompt, provider[index]))) {
    return { kind: "diverged", reason: "The provider history has different prompts" };
  }

  const next = provider[owned.prompts.length];
  const rest =
    input.openTurn && !owned.trailingUndeliveredPrompt
      ? openTurnRest({
          rows: segmentRows,
          lastPromptSeq: owned.lastPromptSeq,
          turn: input.provider.slice(
            provider[owned.prompts.length - 1]?.start ?? 0,
            next?.start ?? input.provider.length,
          ),
        })
      : [];
  if (!next) return rest.length > 0 ? { kind: "append", entries: rest } : { kind: "unchanged" };
  if (owned.trailingUndeliveredPrompt) {
    return { kind: "diverged", reason: "A prompt the provider did not receive is last" };
  }
  return { kind: "append", entries: [...rest, ...input.provider.slice(next.start)] };
}

/** What `turn` has after the part of it Paseo shows; empty when that part looks different. */
function openTurnRest(input: {
  rows: readonly ProjectedTimelineRow[];
  lastPromptSeq: number | undefined;
  turn: readonly TimelineEntry[];
}): TimelineEntry[] {
  const { lastPromptSeq = 0, turn } = input;
  const shown = input.rows.filter((row) => row.seqStart >= lastPromptSeq);
  if (shown.length === 0) return [];
  const firstSeq = Math.min(...shown.map((row) => row.seqStart));
  const lastSeq = Math.max(...shown.map((row) => row.seqEnd));
  // Each entry took one seq, so the seqs Paseo used say how much of the turn it has read.
  const read = lastSeq - firstSeq + 1;
  if (read >= turn.length) return [];
  const replayed = new TimelineProjection(
    turn.slice(0, read).map((entry, index) => ({
      seq: index + 1,
      timestamp: entry.timestamp ?? "",
      item: entry.item,
    })),
  ).getRows();
  const same =
    replayed.length === shown.length &&
    replayed.every((row, index) => rowSignature(row) === rowSignature(shown[index]));
  return same ? turn.slice(read) : [];
}

function rowSignature({ item }: ProjectedTimelineRow): string {
  if (item.type === "tool_call") return `tool_call:${item.callId}`;
  return `${item.type}:${"text" in item ? item.text : ""}`;
}

function ownedPrompts(
  rows: readonly ProjectedTimelineRow[],
  prompts: readonly TimelinePrompt[],
): { prompts: Prompt[]; trailingUndeliveredPrompt: boolean; lastPromptSeq: number | undefined } {
  const promptsBySeq = new Map(prompts.map((prompt) => [prompt.seqStart, prompt]));
  const acknowledged: Prompt[] = [];
  let trailingUndeliveredPrompt = false;
  let lastPromptSeq: number | undefined;
  for (const row of rows) {
    if (row.item.type !== "user_message") continue;
    const prompt = promptsBySeq.get(row.seqStart);
    if (!prompt) continue;
    trailingUndeliveredPrompt = prompt.submitted && !prompt.providerMessageId;
    if (!trailingUndeliveredPrompt) {
      lastPromptSeq = row.seqStart;
      acknowledged.push({
        id: prompt.providerMessageId ?? prompt.messageId,
        text: row.providerPromptText ?? row.item.text,
      });
    }
  }
  return { prompts: acknowledged, trailingUndeliveredPrompt, lastPromptSeq };
}

function providerPrompts(entries: readonly TimelineEntry[]): ProviderPrompt[] {
  const prompts: ProviderPrompt[] = [];
  entries.forEach((entry, start) => {
    const { item } = entry;
    if (item.type !== "user_message") return;
    const prompt: ProviderPrompt = {
      id: entry.providerMessageId ?? item.messageId,
      text: item.text,
      start,
      clientMessageId: item.clientMessageId,
    };
    const previous = prompts.at(-1);
    // Some providers replay a prompt twice. Reusing an ID for different text (or a second
    // bundled row with its own clientMessageId) is kept distinct so validation can judge it.
    if (
      previous &&
      prompt.id !== undefined &&
      prompt.clientMessageId === previous.clientMessageId &&
      samePrompt(prompt, previous)
    ) {
      return;
    }
    prompts.push(prompt);
  });
  return prompts;
}

function samePrompt(a: Prompt, b: Prompt): boolean {
  return a.id === b.id && a.text === b.text;
}
