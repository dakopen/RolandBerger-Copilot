import type { RunnableConfig } from "@langchain/core/runnables";
import {
  BaseCheckpointSaver,
  WRITES_IDX_MAP,
  compareWritesSortKeys,
  copyCheckpoint,
  getCheckpointId,
  writesSortKey,
  type Checkpoint,
  type CheckpointListOptions,
  type CheckpointMetadata,
  type CheckpointTuple,
  type PendingWrite,
} from "@langchain/langgraph-checkpoint";

type CheckpointRow = {
  thread_id: string;
  checkpoint_ns: string;
  checkpoint_id: string;
  parent_checkpoint_id: string | null;
  checkpoint_type: string;
  checkpoint: number[] | ArrayBuffer;
  metadata_type: string;
  metadata: number[] | ArrayBuffer;
};

type WriteRow = {
  task_id: string;
  idx: number;
  channel: string;
  value_type: string;
  value: number[] | ArrayBuffer;
  task_path: string;
};

const toBlob = (bytes: Uint8Array): ArrayBuffer =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

const fromBlob = (blob: number[] | ArrayBuffer): Uint8Array =>
  blob instanceof ArrayBuffer ? new Uint8Array(blob) : Uint8Array.from(blob);

/**
 * LangGraph checkpointer backed by D1.
 *
 * Workers are stateless between requests, so a workflow paused at the human
 * approval step must survive in durable storage until someone approves it.
 * LangGraph ships no D1 saver, so this implements its documented saver contract.
 */
export class D1Saver extends BaseCheckpointSaver {
  constructor(private readonly db: D1Database) {
    super();
  }

  private async toTuple(row: CheckpointRow): Promise<CheckpointTuple> {
    const { results } = await this.db
      .prepare(
        `SELECT task_id, idx, channel, value_type, value, task_path FROM lg_writes
         WHERE thread_id = ? AND checkpoint_ns = ? AND checkpoint_id = ?`,
      )
      .bind(row.thread_id, row.checkpoint_ns, row.checkpoint_id)
      .all<WriteRow>();

    const ordered = [...results].sort((a, b) =>
      compareWritesSortKeys(
        writesSortKey(a.task_path, a.task_id, a.idx),
        writesSortKey(b.task_path, b.task_id, b.idx),
      ),
    );

    const pendingWrites = await Promise.all(
      ordered.map(
        async (w) =>
          [w.task_id, w.channel, await this.serde.loadsTyped(w.value_type, fromBlob(w.value))] as [
            string,
            string,
            unknown,
          ],
      ),
    );

    const tuple: CheckpointTuple = {
      config: {
        configurable: {
          thread_id: row.thread_id,
          checkpoint_ns: row.checkpoint_ns,
          checkpoint_id: row.checkpoint_id,
        },
      },
      checkpoint: (await this.serde.loadsTyped(row.checkpoint_type, fromBlob(row.checkpoint))) as Checkpoint,
      metadata: (await this.serde.loadsTyped(row.metadata_type, fromBlob(row.metadata))) as CheckpointMetadata,
      pendingWrites,
    };
    if (row.parent_checkpoint_id) {
      tuple.parentConfig = {
        configurable: {
          thread_id: row.thread_id,
          checkpoint_ns: row.checkpoint_ns,
          checkpoint_id: row.parent_checkpoint_id,
        },
      };
    }
    return tuple;
  }

  async getTuple(config: RunnableConfig): Promise<CheckpointTuple | undefined> {
    const threadId = config.configurable?.thread_id as string | undefined;
    if (!threadId) return undefined;
    const ns = (config.configurable?.checkpoint_ns as string | undefined) ?? "";
    const checkpointId = getCheckpointId(config);

    const stmt = checkpointId
      ? this.db
          .prepare(`SELECT * FROM lg_checkpoints WHERE thread_id = ? AND checkpoint_ns = ? AND checkpoint_id = ?`)
          .bind(threadId, ns, checkpointId)
      : this.db
          .prepare(
            `SELECT * FROM lg_checkpoints WHERE thread_id = ? AND checkpoint_ns = ?
             ORDER BY checkpoint_id DESC LIMIT 1`,
          )
          .bind(threadId, ns);

    const row = await stmt.first<CheckpointRow>();
    return row ? this.toTuple(row) : undefined;
  }

  async *list(config: RunnableConfig, options?: CheckpointListOptions): AsyncGenerator<CheckpointTuple> {
    const threadId = config.configurable?.thread_id as string | undefined;
    if (!threadId) return;
    const ns = config.configurable?.checkpoint_ns as string | undefined;
    const before = options?.before?.configurable?.checkpoint_id as string | undefined;

    const where = ["thread_id = ?"];
    const binds: unknown[] = [threadId];
    if (ns !== undefined) {
      where.push("checkpoint_ns = ?");
      binds.push(ns);
    }
    if (before) {
      where.push("checkpoint_id < ?");
      binds.push(before);
    }
    const limit = options?.limit ? ` LIMIT ${Math.trunc(options.limit)}` : "";
    const { results } = await this.db
      .prepare(`SELECT * FROM lg_checkpoints WHERE ${where.join(" AND ")} ORDER BY checkpoint_id DESC${limit}`)
      .bind(...binds)
      .all<CheckpointRow>();

    for (const row of results) {
      const tuple = await this.toTuple(row);
      const filter = options?.filter;
      const matches =
        !filter ||
        Object.entries(filter).every(
          ([key, value]) => (tuple.metadata as Record<string, unknown> | undefined)?.[key] === value,
        );
      if (matches) yield tuple;
    }
  }

  async put(config: RunnableConfig, checkpoint: Checkpoint, metadata: CheckpointMetadata): Promise<RunnableConfig> {
    const threadId = config.configurable?.thread_id as string | undefined;
    if (!threadId) throw new Error('D1Saver.put requires "thread_id" in config.configurable');
    const ns = (config.configurable?.checkpoint_ns as string | undefined) ?? "";

    const [[checkpointType, checkpointBytes], [metadataType, metadataBytes]] = await Promise.all([
      this.serde.dumpsTyped(copyCheckpoint(checkpoint)),
      this.serde.dumpsTyped(metadata),
    ]);

    await this.db
      .prepare(
        `INSERT OR REPLACE INTO lg_checkpoints
         (thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, checkpoint_type, checkpoint, metadata_type, metadata)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        threadId,
        ns,
        checkpoint.id,
        (config.configurable?.checkpoint_id as string | undefined) ?? null,
        checkpointType,
        toBlob(checkpointBytes),
        metadataType,
        toBlob(metadataBytes),
      )
      .run();

    return { configurable: { thread_id: threadId, checkpoint_ns: ns, checkpoint_id: checkpoint.id } };
  }

  async putWrites(config: RunnableConfig, writes: PendingWrite[], taskId: string, taskPath = ""): Promise<void> {
    const threadId = config.configurable?.thread_id as string | undefined;
    const checkpointId = config.configurable?.checkpoint_id as string | undefined;
    if (!threadId || !checkpointId) {
      throw new Error('D1Saver.putWrites requires "thread_id" and "checkpoint_id" in config.configurable');
    }
    const ns = (config.configurable?.checkpoint_ns as string | undefined) ?? "";

    const statements = await Promise.all(
      writes.map(async ([channel, value], i) => {
        const specialIdx = WRITES_IDX_MAP[channel];
        const idx = specialIdx ?? i;
        const [valueType, valueBytes] = await this.serde.dumpsTyped(value);
        // Regular writes keep the first value on retry; special channels (errors, interrupts) overwrite.
        const verb = specialIdx !== undefined ? "INSERT OR REPLACE" : "INSERT OR IGNORE";
        return this.db
          .prepare(
            `${verb} INTO lg_writes
             (thread_id, checkpoint_ns, checkpoint_id, task_id, idx, channel, value_type, value, task_path)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(threadId, ns, checkpointId, taskId, idx, channel, valueType, toBlob(valueBytes), taskPath);
      }),
    );
    if (statements.length > 0) await this.db.batch(statements);
  }

  async deleteThread(threadId: string): Promise<void> {
    await this.db.batch([
      this.db.prepare(`DELETE FROM lg_checkpoints WHERE thread_id = ?`).bind(threadId),
      this.db.prepare(`DELETE FROM lg_writes WHERE thread_id = ?`).bind(threadId),
    ]);
  }
}
