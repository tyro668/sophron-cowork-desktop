/** Atomic replacement of one table or the local inputs of one workflow. */
import { v4 as uuidv4 } from 'uuid';
import { dataOperationMessage } from '../../../utils/harness-messages';
import { quoteIdentifier, toNumber } from '../../operators';
import type { DataStoreContext, MetadataWrite } from '../data-store-context';
import { tableNameFromId } from '../data-store-records';
import type { TableCommitJournal } from '../repositories/table-commit-journal';

export interface TableReplacement {
  rawTableId: string;
  operation: 'reimport' | 'rebind_output';
  targetTable: string;
  stage: (stagingTable: string) => Promise<MetadataWrite[]>;
}

interface Swap {
  id: string;
  stagingTable: string;
  targetTable: string;
  targetExisted: boolean;
  backupTable: string | null;
}

export class TableReplacementCoordinator {
  constructor(
    private readonly ctx: DataStoreContext,
    private readonly journal: TableCommitJournal,
    private readonly notify: (id: string, operation: TableReplacement['operation']) => void
  ) {}

  /** Caller holds runExclusive. Staging may parse files or run a normalizer,
   * so keep it outside both database transactions, but inside the journal. */
  async replace(plans: TableReplacement[]): Promise<void> {
    if (!plans.length) return;
    await this.ctx.ensureReady();
    const batch: Array<Swap & TableReplacement> = [];
    for (const plan of plans) {
      const id = uuidv4();
      const targetExisted = await this.ctx.physicalTableExists(plan.targetTable);
      batch.push({
        ...plan,
        id,
        targetExisted,
        backupTable: targetExisted ? tableNameFromId('table_backup', id) : null,
        stagingTable: tableNameFromId(
          plan.operation === 'reimport' ? 'rawTable_update' : 'output_rebind',
          id
        ),
      });
    }
    const at = this.ctx.now();
    await this.ctx.commitMetadataWrites(
      batch.map((item) => this.journal.buildPreparedCommit({ ...item, at }))
    );

    let swapped = false;
    try {
      const writes: MetadataWrite[] = [];
      for (const item of batch) {
        writes.push(...(await item.stage(item.stagingTable)));
        writes.push(this.journal.buildStateUpdate(item.id, 'metadata_committed'));
      }
      await this.transaction(async () => {
        for (const item of batch) {
          if (item.backupTable) await this.rename(item.targetTable, item.backupTable);
          await this.rename(item.stagingTable, item.targetTable);
        }
        // In a DuckDB-only workspace the data and metadata share one commit.
        if (!this.ctx.metadataDb) {
          for (const write of writes) await this.ctx.metaRunSql(...write);
        }
      });
      swapped = true;
      // For SQLite, prepared rows and backups are the undo log until the
      // single synchronous metadata transaction commits ALL state markers.
      if (this.ctx.metadataDb) await this.ctx.commitMetadataWrites(writes);
    } catch (error) {
      try {
        if (swapped) await this.restore(batch);
        await this.finish(batch, 'failed', error instanceof Error ? error.message : String(error));
      } catch (restoreError) {
        // Do not allow another import to reuse a target pending recovery.
        this.requireRecovery(restoreError);
      }
      throw error;
    }
    // After the commit point only disposable names remain. Interrupted
    // cleanup is idempotent; it cannot turn success into a failed refresh.
    await this.finish(batch, 'completed').catch(() => undefined);
    for (const item of batch) {
      this.ctx.notifyAfterExclusive(() => this.notify(item.rawTableId, item.operation));
    }
  }

  /** Startup barrier. Pending swaps are exclusively owned, and every batch's
   * journal markers change together. Never restore one input at a time. */
  async recover(): Promise<void> {
    const rollback: Swap[] = [];
    const cleanup: Swap[] = [];
    for (const row of await this.journal.listPendingCommits()) {
      const group = row.state === 'metadata_committed' ? cleanup : rollback;
      group.push({
        id: row.id,
        stagingTable: row.staging_table,
        targetTable: row.target_table,
        targetExisted: toNumber(row.target_existed) === 1,
        backupTable: row.backup_table,
      });
    }
    if (rollback.length) {
      await this.restore(rollback);
      await this.finish(
        rollback,
        'failed',
        'Recovered an interrupted table commit by restoring the previous table'
      );
    }
    if (cleanup.length) await this.finish(cleanup, 'completed');
  }

  private async restore(batch: Swap[]): Promise<void> {
    await this.transaction(async () => {
      for (const item of batch) {
        if (!item.targetExisted) {
          await this.ctx.dropTableIfExists(item.targetTable);
        } else if (item.backupTable && (await this.ctx.physicalTableExists(item.backupTable))) {
          await this.ctx.dropTableIfExists(item.targetTable);
          await this.rename(item.backupTable, item.targetTable);
        }
      }
    });
  }

  private async finish(
    batch: Swap[],
    state: 'completed' | 'failed',
    error: string | null = null
  ): Promise<void> {
    for (const item of batch) {
      if (state === 'completed' && item.backupTable)
        await this.ctx.dropTableIfExists(item.backupTable);
      await this.ctx.dropTableIfExists(item.stagingTable);
    }
    await this.ctx.commitMetadataWrites(
      batch.map((item) => this.journal.buildStateUpdate(item.id, state, error))
    );
  }

  private rename(from: string, to: string): Promise<void> {
    return this.ctx.runSql(`ALTER TABLE ${quoteIdentifier(from)} RENAME TO ${quoteIdentifier(to)}`);
  }

  private async transaction(work: () => Promise<void>): Promise<void> {
    await this.ctx.runSql('BEGIN TRANSACTION');
    try {
      await work();
      await this.ctx.runSql('COMMIT');
    } catch (error) {
      try {
        await this.ctx.runSql('ROLLBACK');
      } catch (rollbackError) {
        this.requireRecovery(rollbackError);
      }
      throw error;
    }
  }

  private requireRecovery(cause: unknown): never {
    const error = new Error(dataOperationMessage('tableRecoveryRequired'), { cause });
    this.ctx.blockUntilReopen(error);
    throw error;
  }
}
