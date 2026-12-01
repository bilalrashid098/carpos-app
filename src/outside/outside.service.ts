import { Inject, Injectable } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types, type ClientSession } from 'mongoose';
import { karachiDay } from '../canonical';
import {
  jobStatus,
  lineKind,
  outsidePaidBy,
  role,
  type AdminOutsideLine,
  type LastOutsideFrom,
  type OperatorOutsideLine,
  type OutsideLineRow,
  type OutsidePaidBy,
  type Role,
} from '../contract';
import { lineProfit } from '../money';
import {
  DrawerCount,
  Job,
  JobLine,
  Shop,
  runTransaction,
  type JobDocument,
  type JobLineDocument,
} from '../database';
import { AppError, notFound } from '../common/app-error';
import { idOf } from '../common/doc-id';
import {
  assertCanWrite,
  assertCanWriteBill,
  settleShopStatus,
} from '../common/shop-status';
import type { AddOutsideLineDto, OutsideLinesQueryDto } from './dto';

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class OutsideService {
  constructor(
    @Inject(getModelToken(Job.name))
    private readonly jobs: Model<Job>,
    @Inject(getModelToken(JobLine.name))
    private readonly lines: Model<JobLine>,
    @Inject(getModelToken(DrawerCount.name))
    private readonly drawers: Model<DrawerCount>,
    @Inject(getModelToken(Shop.name))
    private readonly shops: Model<Shop>,
  ) {}

  async add(
    shopId: string,
    jobId: string,
    actor: Role,
    body: AddOutsideLineDto,
  ): Promise<OperatorOutsideLine | AdminOutsideLine> {
    if (body.kind === lineKind.stock) {
      throw new AppError(400, null, 'Stock lines are not added here');
    }
    const name = body.name.trim();
    const clientLineId = body.clientLineId.trim();
    const paid = rupees(body.paid, 'Paid');
    const charge = rupees(body.charge, 'Charge');
    if (!name || !clientLineId) {
      throw new AppError(400, null, 'Item and line id are required');
    }
    await this.requireShop(shopId, true);
    const now = new Date();
    const day = karachiDay(now);
    await this.assertDayOpen(shopId, day);
    const from = await this.resolveFrom(shopId, day, body.from);

    const line = await runTransaction(async (session) => {
      const job = await this.requireOpenJob(shopId, jobId, 'add', session);
      const existing = await this.lines
        .findOne({ shopId: objectId(shopId), clientLineId })
        .session(session);
      if (existing && existing.deletedAt === null) {
        if (
          idOf({ _id: existing.jobId }) !== idOf(job) ||
          existing.kind !== lineKind.outside
        ) {
          throw new AppError(409, null, 'Line id is already used');
        }
        return existing;
      }

      try {
        const created = await this.lines.create(
          [
            {
              shopId: objectId(shopId),
              jobId: job._id,
              kind: lineKind.outside,
              productId: null,
              name,
              qty: 1,
              catalogPrice: null,
              // Open-car totals read unitPrice. The customer charge is that price.
              unitPrice: charge,
              cost: null,
              clientLineId,
              savedAt: now,
              dayKey: day,
              outsideFrom: from,
              outsidePaid: paid,
              outsideCharge: charge,
              outsidePaidBy: body.paidBy,
              deletedAt: null,
            },
          ],
          { session },
        );
        const saved = created[0];
        if (!saved) {
          throw new Error('Line was not created');
        }
        return saved;
      } catch (error) {
        if (isDuplicateKey(error)) {
          const raced = await this.lines
            .findOne({
              shopId: objectId(shopId),
              clientLineId,
              deletedAt: null,
              kind: lineKind.outside,
            })
            .session(session);
          if (raced && idOf({ _id: raced.jobId }) === idOf(job)) {
            return raced;
          }
          throw new AppError(409, null, 'Line id is already used');
        }
        throw error;
      }
    });

    return this.toLine(line, actor);
  }

  async remove(shopId: string, jobId: string, lineId: string): Promise<void> {
    await this.requireShop(shopId, false);
    const job = await this.requireOpenJob(shopId, jobId, 'remove');
    const line = await this.requireOutsideLine(shopId, job, lineId);
    await this.assertDayOpen(shopId, line.dayKey);
    line.deletedAt = new Date();
    await line.save();
  }

  async lastFrom(shopId: string): Promise<LastOutsideFrom> {
    const day = karachiDay(new Date());
    const latest = await this.latestFrom(shopId, day);
    return { from: latest, dayKey: day };
  }

  async weekly(
    shopId: string,
    query: OutsideLinesQueryDto,
  ): Promise<OutsideLineRow[]> {
    const days = query.days ?? 7;
    const today = karachiDay(new Date());
    const start = shiftDay(today, 1 - days);
    const lines = await this.lines
      .find({
        shopId: objectId(shopId),
        kind: lineKind.outside,
        deletedAt: null,
        dayKey: { $gte: start, $lte: today },
      })
      .sort({ savedAt: -1 });
    const jobs = await this.jobs.find({
      _id: { $in: lines.map((line) => line.jobId) },
      shopId: objectId(shopId),
    });
    const plates = new Map(jobs.map((job) => [idOf(job), job.plateDisplay]));
    return lines.map((line) => ({
      ...toAdmin(line),
      jobId: idOf({ _id: line.jobId }),
      plateDisplay: plates.get(idOf({ _id: line.jobId })) ?? null,
    }));
  }

  private async resolveFrom(
    shopId: string,
    day: string,
    typed: string | undefined,
  ): Promise<string> {
    const trimmed = typed?.trim() ?? '';
    if (trimmed) {
      return trimmed;
    }
    const previous = await this.latestFrom(shopId, day);
    if (!previous) {
      throw new AppError(400, null, 'From is required');
    }
    return previous;
  }

  private async latestFrom(
    shopId: string,
    day: string,
  ): Promise<string | null> {
    const latest = await this.lines
      .findOne({
        shopId: objectId(shopId),
        kind: lineKind.outside,
        dayKey: day,
        deletedAt: null,
        outsideFrom: { $type: 'string' },
      })
      .sort({ savedAt: -1 });
    const from = latest?.outsideFrom?.trim() ?? '';
    return from.length > 0 ? from : null;
  }

  private async requireShop(shopId: string, bill: boolean): Promise<void> {
    if (!Types.ObjectId.isValid(shopId)) {
      throw notFound();
    }
    const shop = await this.shops.findById(shopId);
    if (!shop) {
      throw notFound();
    }
    const status = shop.status;
    if (
      status !== 'trial' &&
      status !== 'active' &&
      status !== 'past_due' &&
      status !== 'suspended'
    ) {
      throw new Error('Shop status is not a known value');
    }
    const next = settleShopStatus(
      {
        status,
        trialEndsAt: shop.trialEndsAt,
        paidThrough: shop.paidThrough,
      },
      new Date(),
    );
    if (next !== shop.status) {
      shop.status = next;
      await shop.save();
    }
    if (bill) {
      assertCanWriteBill({ status: next });
    } else {
      assertCanWrite({ status: next });
    }
  }

  private async assertDayOpen(shopId: string, day: string): Promise<void> {
    const counted = await this.drawers.exists({
      shopId: objectId(shopId),
      dayKey: day,
    });
    if (counted) {
      throw new AppError(409, 'DAY_LOCKED');
    }
  }

  private async requireOpenJob(
    shopId: string,
    jobId: string,
    action: 'add' | 'remove',
    session?: ClientSession,
  ): Promise<JobDocument> {
    if (!Types.ObjectId.isValid(jobId)) {
      throw notFound();
    }
    const query = this.jobs.findOne({
      _id: jobId,
      shopId: objectId(shopId),
    });
    if (session) {
      query.session(session);
    }
    const job = await query;
    if (!job) {
      throw notFound();
    }
    if (job.status !== jobStatus.open) {
      throw new AppError(
        409,
        null,
        action === 'remove'
          ? 'Outside lines cannot be returned after payment'
          : 'Job is not open',
      );
    }
    return job;
  }

  private async requireOutsideLine(
    shopId: string,
    job: JobDocument,
    lineId: string,
  ): Promise<JobLineDocument> {
    if (!Types.ObjectId.isValid(lineId)) {
      throw notFound();
    }
    const line = await this.lines.findOne({
      _id: lineId,
      shopId: objectId(shopId),
      jobId: job._id,
      deletedAt: null,
    });
    if (!line || line.kind !== lineKind.outside) {
      throw notFound();
    }
    return line;
  }

  private toLine(
    line: JobLineDocument,
    actor: Role,
  ): OperatorOutsideLine | AdminOutsideLine {
    if (actor === role.operator) {
      return toOperator(line);
    }
    return toAdmin(line);
  }
}

function toOperator(line: JobLineDocument): OperatorOutsideLine {
  return {
    id: idOf(line),
    kind: 'outside',
    name: line.name,
    qty: line.qty,
    outsideCharge: line.outsideCharge ?? 0,
    outsidePaidBy: paidBy(line.outsidePaidBy),
    clientLineId: line.clientLineId,
    savedAt: line.savedAt.toISOString(),
    dayKey: line.dayKey,
  };
}

function toAdmin(line: JobLineDocument): AdminOutsideLine {
  const paid = line.outsidePaid ?? 0;
  const charge = line.outsideCharge ?? 0;
  return {
    id: idOf(line),
    kind: 'outside',
    name: line.name,
    qty: line.qty,
    outsideFrom: line.outsideFrom ?? '',
    outsidePaid: paid,
    outsideCharge: charge,
    outsidePaidBy: paidBy(line.outsidePaidBy),
    profit: lineProfit({ kind: 'outside', charge, paid }),
    clientLineId: line.clientLineId,
    savedAt: line.savedAt.toISOString(),
    dayKey: line.dayKey,
  };
}

function paidBy(value: string | null): OutsidePaidBy {
  if (value === outsidePaidBy.shop || value === outsidePaidBy.mechanic) {
    return value;
  }
  throw new Error('Outside paid-by is not a known value');
}

function rupees(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new AppError(400, null, `${label} is required`);
  }
  return value;
}

function objectId(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) {
    throw notFound();
  }
  return new Types.ObjectId(id);
}

function isDuplicateKey(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  );
}

function shiftDay(day: string, delta: number): string {
  const midnight = new Date(`${day}T00:00:00.000+05:00`);
  return karachiDay(new Date(midnight.getTime() + delta * DAY_MS));
}
