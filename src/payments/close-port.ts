import { Injectable } from '@nestjs/common';

/**
 * CP-60 provides `CLOSE_PORT` from `closes` and exports it.
 * This no-op is the binding until that provider exists.
 */
export const CLOSE_PORT = Symbol('ClosePort');

export interface ClosePort {
  reopenIfLocked(jobId: string): Promise<void>;
}

@Injectable()
export class NoopClosePort implements ClosePort {
  reopenIfLocked(jobId: string): Promise<void> {
    void jobId;
    return Promise.resolve();
  }
}
