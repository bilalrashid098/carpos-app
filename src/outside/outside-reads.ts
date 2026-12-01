import { Inject, Injectable } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { lineKind, outsidePaidBy } from '../contract';
import { Job, JobLine } from '../database';

/**
 * Drawer and close totals. Shop cash is the line's day. He-paid follows the
 * mechanic on the job. Deleted lines are already reversed.
 */
@Injectable()
export class OutsideReads {
  constructor(
    @Inject(getModelToken(JobLine.name))
    private readonly lines: Model<JobLine>,
    @Inject(getModelToken(Job.name))
    private readonly jobs: Model<Job>,
  ) {}

  async shopPaidOn(shopId: string, day: string): Promise<number> {
    if (!Types.ObjectId.isValid(shopId)) {
      return 0;
    }
    const rows = await this.lines.find({
      shopId: new Types.ObjectId(shopId),
      kind: lineKind.outside,
      outsidePaidBy: outsidePaidBy.shop,
      dayKey: day,
      deletedAt: null,
    });
    return rows.reduce((sum, line) => sum + (line.outsidePaid ?? 0), 0);
  }

  async hePaidForMechanic(
    shopId: string,
    mechanicId: string,
    day: string,
  ): Promise<number> {
    if (
      !Types.ObjectId.isValid(shopId) ||
      !Types.ObjectId.isValid(mechanicId)
    ) {
      return 0;
    }
    const shop = new Types.ObjectId(shopId);
    const jobs = await this.jobs.find({
      shopId: shop,
      mechanicId: new Types.ObjectId(mechanicId),
    });
    if (jobs.length === 0) {
      return 0;
    }
    const rows = await this.lines.find({
      shopId: shop,
      jobId: { $in: jobs.map((job) => job._id) },
      kind: lineKind.outside,
      outsidePaidBy: outsidePaidBy.mechanic,
      dayKey: day,
      deletedAt: null,
    });
    return rows.reduce((sum, line) => sum + (line.outsidePaid ?? 0), 0);
  }
}
