import { Inject, Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types, type ClientSession } from 'mongoose';
import { karachiDay } from '../canonical';
import { CustomersService } from '../customers/customers.service';
import { settleShopWrite } from '../customers/shop-write';
import {
  cashSide,
  jobStatus,
  lineKind,
  type CashSide,
  type LabourCorrection,
  type PaymentResult,
} from '../contract';
import { mechanicLabourKeep } from '../money';
import {
  DrawerCount,
  Job,
  JobLine,
  Mechanic,
  PriceChange,
  Shop,
  runTransaction,
  type JobDocument,
  type JobLineDocument,
} from '../database';
import { AuditService } from '../audit/audit.service';
import { AppError, notFound } from '../common/app-error';
import { idOf } from '../common/doc-id';
import { CLOSE_PORT, NoopClosePort, type ClosePort } from './close-port';
import type { CorrectLabourDto, CorrectLinePriceDto, PayJobDto } from './dto';

@Injectable()
export class PaymentsService {
  constructor(
    @Inject(getModelToken(Job.name))
    private readonly jobs: Model<Job>,
    @Inject(getModelToken(JobLine.name))
    private readonly lines: Model<JobLine>,
    @Inject(getModelToken(Mechanic.name))
    private readonly mechanics: Model<Mechanic>,
    @Inject(getModelToken(DrawerCount.name))
    private readonly drawers: Model<DrawerCount>,
    @Inject(getModelToken(Shop.name))
    private readonly shops: Model<Shop>,
    @Inject(getModelToken(PriceChange.name))
    private readonly priceChanges: Model<PriceChange>,
    private readonly customers: CustomersService,
    private readonly audit: AuditService,
    private readonly moduleRef: ModuleRef,
    private readonly noopClose: NoopClosePort,
  ) {}

  async pay(
    shopId: string,
    jobId: string,
    body: PayJobDto,
  ): Promise<PaymentResult> {
    await settleShopWrite(this.shops, shopId, true);
    const phone = body.phone.trim();
    const printedName = body.printedName.trim();
    const clientPaymentId = body.clientPaymentId.trim();
    if (!printedName) {
      throw new AppError(400, null, 'Name is required');
    }
    if (!clientPaymentId) {
      throw new AppError(400, null, 'Payment id is required');
    }
    assertRupees(body.labour);
    assertRupees(body.cashShop);
    assertRupees(body.cashMechanic);

    return runTransaction(async (session) => {
      const job = await this.requireJob(shopId, jobId, session);
      if (
        job.status === jobStatus.paid &&
        job.clientPaymentId === clientPaymentId
      ) {
        return this.toResult(job, session);
      }
      if (job.status !== jobStatus.open) {
        throw new AppError(409, null, 'Job is already paid');
      }

      const openLines = await this.activeLines(shopId, job._id, session);
      const bill = partsAndCharges(openLines) + body.labour;
      if (body.cashShop + body.cashMechanic !== bill) {
        throw new AppError(409, 'SPLIT_MISMATCH');
      }

      const paidAt = new Date();
      const day = karachiDay(paidAt);
      await this.assertDayOpen(shopId, day, session);
      const snapshot = await this.snapshotRate(
        shopId,
        job,
        body.labour,
        session,
      );
      const customer = await this.customers.findOrCreate(
        shopId,
        phone,
        printedName,
        session,
      );
      const updated = await this.jobs.findOneAndUpdate(
        {
          _id: job._id,
          shopId: objectId(shopId),
          status: jobStatus.open,
        },
        {
          $set: {
            status: jobStatus.paid,
            labour: body.labour,
            shopShareBpsSnapshot: snapshot,
            cashShop: body.cashShop,
            cashMechanic: body.cashMechanic,
            customerId: customer._id,
            printedName,
            phone: customer.phoneCanonical,
            paidAt,
            dayKey: day,
            clientPaymentId,
          },
        },
        { returnDocument: 'after', session },
      );
      if (!updated) {
        const current = await this.requireJob(shopId, jobId, session);
        if (
          current.status === jobStatus.paid &&
          current.clientPaymentId === clientPaymentId
        ) {
          return this.toResult(current, session);
        }
        throw new AppError(409, null, 'Job is already paid');
      }
      await this.shops.updateOne(
        { _id: objectId(shopId) },
        { $set: { lastSaleAt: paidAt } },
        { session },
      );
      return this.toResult(updated, session);
    });
  }

  async correctLabour(
    shopId: string,
    jobId: string,
    userId: string,
    body: CorrectLabourDto,
  ): Promise<LabourCorrection> {
    await settleShopWrite(this.shops, shopId, false);
    assertRupees(body.labour);
    const corrected = await runTransaction(async (session) => {
      const job = await this.requirePaid(shopId, jobId, session);
      await this.assertDayOpen(shopId, job.dayKey ?? '', session);
      const openLines = await this.activeLines(shopId, job._id, session);
      const parts = partsAndCharges(openLines);
      const cash = moveCash(job, body.labour - job.labour, body.side);
      await this.reopen(idOf(job));
      job.labour = body.labour;
      job.cashShop = cash.cashShop;
      job.cashMechanic = cash.cashMechanic;
      await job.save({ session });
      return {
        jobId: idOf(job),
        labour: job.labour,
        cashShop: job.cashShop,
        cashMechanic: job.cashMechanic,
        bill: parts + job.labour,
        labourKeep: labourKeep(job),
      };
    });
    await this.audit.record({
      actorId: userId,
      shopId,
      action: 'labour.correct',
      entity: 'Job',
      entityId: corrected.jobId,
      meta: {
        labour: corrected.labour,
        labourKeep: corrected.labourKeep,
        cashShop: corrected.cashShop,
        cashMechanic: corrected.cashMechanic,
      },
    });
    return {
      jobId: corrected.jobId,
      labour: corrected.labour,
      cashShop: corrected.cashShop,
      cashMechanic: corrected.cashMechanic,
      bill: corrected.bill,
    };
  }

  async correctLinePrice(
    shopId: string,
    jobId: string,
    lineId: string,
    userId: string,
    body: CorrectLinePriceDto,
  ): Promise<LabourCorrection> {
    await settleShopWrite(this.shops, shopId, false);
    assertRupees(body.unitPrice);
    const corrected = await runTransaction(async (session) => {
      const job = await this.requirePaid(shopId, jobId, session);
      await this.assertDayOpen(shopId, job.dayKey ?? '', session);
      const line = await this.requireLine(shopId, job, lineId, session);
      const oldPrice = chargedPrice(line);
      const cash = moveCash(
        job,
        (body.unitPrice - oldPrice) * line.qty,
        body.side,
      );
      await this.reopen(idOf(job));
      if (line.kind === lineKind.outside) {
        line.outsideCharge = body.unitPrice;
      } else {
        line.unitPrice = body.unitPrice;
      }
      job.cashShop = cash.cashShop;
      job.cashMechanic = cash.cashMechanic;
      await line.save({ session });
      await job.save({ session });
      await this.priceChanges.create(
        [
          {
            shopId: objectId(shopId),
            lineId: line._id,
            oldPrice,
            newPrice: body.unitPrice,
            userId: objectId(userId),
            at: new Date(),
            belowCost: body.unitPrice < floorOf(line),
          },
        ],
        { session },
      );
      const openLines = await this.activeLines(shopId, job._id, session);
      return {
        jobId: idOf(job),
        lineId: idOf(line),
        labour: job.labour,
        cashShop: job.cashShop,
        cashMechanic: job.cashMechanic,
        bill: partsAndCharges(openLines) + job.labour,
        oldPrice,
        newPrice: body.unitPrice,
        labourKeep: labourKeep(job),
      };
    });
    await this.audit.record({
      actorId: userId,
      shopId,
      action: 'price.correct',
      entity: 'JobLine',
      entityId: corrected.lineId,
      meta: {
        oldPrice: corrected.oldPrice,
        newPrice: corrected.newPrice,
        labourKeep: corrected.labourKeep,
        cashShop: corrected.cashShop,
        cashMechanic: corrected.cashMechanic,
      },
    });
    return {
      jobId: corrected.jobId,
      labour: corrected.labour,
      cashShop: corrected.cashShop,
      cashMechanic: corrected.cashMechanic,
      bill: corrected.bill,
    };
  }

  private async reopen(jobId: string): Promise<void> {
    let port: ClosePort;
    try {
      port = this.moduleRef.get<ClosePort>(CLOSE_PORT, { strict: false });
    } catch (error) {
      if (isMissingPort(error)) {
        await this.noopClose.reopenIfLocked(jobId);
        return;
      }
      throw error;
    }
    await port.reopenIfLocked(jobId);
  }

  private async toResult(
    job: JobDocument,
    session: ClientSession,
  ): Promise<PaymentResult> {
    const openLines = await this.activeLines(job.shopId, job._id, session);
    return {
      jobId: idOf(job),
      clientPaymentId: job.clientPaymentId ?? '',
      status: 'paid',
      dayKey: job.dayKey ?? '',
      bill: partsAndCharges(openLines) + job.labour,
      cashShop: job.cashShop,
      cashMechanic: job.cashMechanic,
      printedName: job.printedName ?? '',
      phone: job.phone ?? '',
    };
  }

  private async snapshotRate(
    shopId: string,
    job: JobDocument,
    labour: number,
    session: ClientSession,
  ): Promise<number | null> {
    if (!job.mechanicId) {
      if (labour > 0) {
        throw new AppError(409, 'MECHANIC_REQUIRED');
      }
      return null;
    }
    const mechanic = await this.mechanics
      .findOne({
        _id: job.mechanicId,
        shopId: objectId(shopId),
      })
      .session(session);
    if (!mechanic) {
      if (labour > 0) {
        throw new AppError(409, 'MECHANIC_REQUIRED');
      }
      return null;
    }
    return mechanic.shopShareBps;
  }

  private async requirePaid(
    shopId: string,
    jobId: string,
    session: ClientSession,
  ): Promise<JobDocument> {
    const job = await this.requireJob(shopId, jobId, session);
    if (job.status !== jobStatus.paid) {
      throw new AppError(409, null, 'Job is not paid');
    }
    return job;
  }

  private async requireJob(
    shopId: string,
    jobId: string,
    session: ClientSession | null,
  ): Promise<JobDocument> {
    if (!Types.ObjectId.isValid(shopId) || !Types.ObjectId.isValid(jobId)) {
      throw notFound();
    }
    const query = this.jobs.findOne({
      _id: jobId,
      shopId: objectId(shopId),
    });
    const job = session ? await query.session(session) : await query;
    if (!job) {
      throw notFound();
    }
    return job;
  }

  private async requireLine(
    shopId: string,
    job: JobDocument,
    lineId: string,
    session: ClientSession,
  ): Promise<JobLineDocument> {
    if (!Types.ObjectId.isValid(lineId)) {
      throw notFound();
    }
    const line = await this.lines
      .findOne({
        _id: lineId,
        shopId: objectId(shopId),
        jobId: job._id,
        deletedAt: null,
      })
      .session(session);
    if (!line) {
      throw notFound();
    }
    return line;
  }

  private async activeLines(
    shopId: unknown,
    jobId: unknown,
    session: ClientSession | null,
  ): Promise<JobLineDocument[]> {
    const query = this.lines.find({
      shopId,
      jobId,
      deletedAt: null,
    });
    return session ? query.session(session) : query;
  }

  private async assertDayOpen(
    shopId: string,
    day: string,
    session: ClientSession | null,
  ): Promise<void> {
    const query = this.drawers.exists({
      shopId: objectId(shopId),
      dayKey: day,
    });
    const counted = session ? await query.session(session) : await query;
    if (counted) {
      throw new AppError(409, 'DAY_LOCKED');
    }
  }
}

function partsAndCharges(lines: readonly JobLineDocument[]): number {
  return lines.reduce((sum, line) => sum + chargedPrice(line) * line.qty, 0);
}

function chargedPrice(line: JobLineDocument): number {
  if (line.kind === lineKind.outside) {
    return line.outsideCharge ?? 0;
  }
  return line.unitPrice ?? 0;
}

function floorOf(line: JobLineDocument): number {
  if (line.kind === lineKind.outside) {
    return line.outsidePaid ?? 0;
  }
  return line.cost ?? 0;
}

function labourKeep(job: JobDocument): number {
  if (job.shopShareBpsSnapshot == null) {
    return job.labour;
  }
  return mechanicLabourKeep(job.labour, job.shopShareBpsSnapshot);
}

function moveCash(
  job: JobDocument,
  delta: number,
  side: CashSide | undefined,
): { cashShop: number; cashMechanic: number } {
  if (delta === 0) {
    return { cashShop: job.cashShop, cashMechanic: job.cashMechanic };
  }
  const split = job.cashShop > 0 && job.cashMechanic > 0;
  if (split) {
    if (!side) {
      throw new AppError(409, 'SIDE_REQUIRED');
    }
    if (side === cashSide.shop) {
      return shifted(job.cashShop, delta, job.cashMechanic, false);
    }
    return shifted(job.cashMechanic, delta, job.cashShop, true);
  }
  if (job.cashShop === 0 && job.cashMechanic > 0) {
    return shifted(job.cashMechanic, delta, 0, true);
  }
  return shifted(job.cashShop, delta, job.cashMechanic, false);
}

function shifted(
  moving: number,
  delta: number,
  staying: number,
  mechanicMoves: boolean,
): { cashShop: number; cashMechanic: number } {
  const next = moving + delta;
  if (next < 0) {
    throw new AppError(409, 'SIDE_EXHAUSTED');
  }
  if (mechanicMoves) {
    return { cashShop: staying, cashMechanic: next };
  }
  return { cashShop: next, cashMechanic: staying };
}

function isMissingPort(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes('does not exist in the current context')
  );
}

function assertRupees(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new AppError(400, null, 'Amount must be an integer number of rupees');
  }
}

function objectId(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) {
    throw notFound();
  }
  return new Types.ObjectId(id);
}
