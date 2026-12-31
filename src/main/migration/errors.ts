import type { MigrationError } from '../../shared/contracts/migration';

export class MigrationFailure extends Error {
  constructor(readonly reason: MigrationError | 'cancelled') {
    super(reason);
  }
}

export function verify(condition: unknown, reason: MigrationError = 'invalid'): asserts condition {
  if (!condition) throw new MigrationFailure(reason);
}
