import { Inject, Injectable } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { karachiDay, plateKey } from '../canonical';
import { requirePhone } from '../customers/customers.service';
import { AppError, notFound } from '../common/app-error';
import { idOf } from '../common/doc-id';
import {
  jobStatus,
  lineKind,
  role,
  type AdminHistoryPart,
  type AdminHistoryRow,
  type OperatorHistoryRow,
  type Role,
} from '../contract';
import { lineProfit, shopShareOfLabour } from '../money';
import {
  Job,
  JobLine,
  type JobDocument,
  type JobLineDocument,
} from '../database';
import type { HistoryQueryDto } from './dto';

@Injectable()
export class HistoryService {
  constructor(
    @Inject(getModelToken(Job.name))
    private readonly jobs: Model<Job>,
    @Inject(getModelToken(JobLine.name))
    private readonly lines: Model<JobLine>,
  ) {}

  async search(
    shopId: string,
    actor: Role,
    query: HistoryQueryDto,
  ): Promise<OperatorHistoryRow[] | AdminHistoryRow[]> {
    const phone = query.phone?.trim() ?? '';
    const plate = query.plate?.trim() ?? '';
    if (!phone && !plate) {
      throw new AppError(400, null, 'Phone or plate is required');
    }
    const filter: Record<string, unknown> = {
      shopId: objectId(shopId),
      status: { $in: [jobStatus.paid, jobStatus.void] },
    };
    if (phone) {
      filter.phone = requirePhone(phone);
    }
    if (plate) {
      const key = plateKey(plate);
      if (!key) {
        throw new AppError(400, null, 'Plate is required');
      }
      filter.plateKey = key;
    }
    const jobs = await this.jobs.find(filter).sort({ paidAt: -1 });
    const lines = await this.lines
      .find({
        shopId: objectId(shopId),
        jobId: { $in: jobs.map((job) => job._id) },
        deletedAt: null,
      })
      .sort({ savedAt: 1 });
    const grouped = new Map<string, JobLineDocument[]>();
    for (const line of lines) {
      const key = idOf({ _id: line.jobId });
      const list = grouped.get(key) ?? [];
      list.push(line);
      grouped.set(key, list);
    }
    if (actor === role.operator) {
      return jobs.map((job) => toOperator(job, grouped.get(idOf(job)) ?? []));
    }
    return jobs.map((job) => toAdmin(job, grouped.get(idOf(job)) ?? []));
  }
}

function toOperator(
  job: JobDocument,
  lines: JobLineDocument[],
): OperatorHistoryRow {
  return {
    ...rowBase(job, lines),
    parts: lines.map((line) => ({
      name: line.name,
      qty: line.qty,
      unitPrice: pricePaid(line),
    })),
  };
}

function toAdmin(job: JobDocument, lines: JobLineDocument[]): AdminHistoryRow {
  return {
    ...rowBase(job, lines),
    parts: lines.map(toAdminPart),
    shopShareBpsSnapshot: job.shopShareBpsSnapshot,
    shopShare:
      job.shopShareBpsSnapshot == null
        ? 0
        : shopShareOfLabour(job.labour, job.shopShareBpsSnapshot),
  };
}

function rowBase(
  job: JobDocument,
  lines: JobLineDocument[],
): Omit<OperatorHistoryRow, 'parts'> {
  return {
    jobId: idOf(job),
    dayKey: job.dayKey ?? karachiDay(job.paidAt ?? job.updatedAt),
    plateDisplay: job.plateDisplay,
    printedName: job.printedName,
    phone: job.phone,
    labour: job.labour,
    bill: partsAndCharges(lines) + job.labour,
  };
}

function toAdminPart(line: JobLineDocument): AdminHistoryPart {
  const unitPrice = pricePaid(line);
  if (line.kind === lineKind.outside) {
    const paid = line.outsidePaid ?? 0;
    return {
      name: line.name,
      qty: line.qty,
      unitPrice,
      cost: null,
      profit: lineProfit({
        kind: 'outside',
        charge: unitPrice * line.qty,
        paid: paid * line.qty,
      }),
      outsideFrom: line.outsideFrom,
      outsidePaid: line.outsidePaid,
    };
  }
  const cost = line.cost ?? 0;
  return {
    name: line.name,
    qty: line.qty,
    unitPrice,
    cost: line.cost,
    profit: lineProfit({
      kind: 'stock',
      unitPrice,
      cost,
      qty: line.qty,
    }),
    outsideFrom: null,
    outsidePaid: null,
  };
}

function partsAndCharges(lines: readonly JobLineDocument[]): number {
  return lines.reduce((sum, line) => sum + pricePaid(line) * line.qty, 0);
}

function pricePaid(line: JobLineDocument): number {
  if (line.kind === lineKind.outside) {
    return line.outsideCharge ?? 0;
  }
  return line.unitPrice ?? 0;
}

function objectId(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) {
    throw notFound();
  }
  return new Types.ObjectId(id);
}
