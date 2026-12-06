import { Inject, Injectable } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types, type ClientSession } from 'mongoose';
import { karachiDay } from '../canonical';
import { AppError, forbidden, notFound } from '../common/app-error';
import { idOf, shopIdOf } from '../common/doc-id';
import { assertCanWrite, settleShopStatus } from '../common/shop-status';
import {
  jobStatus,
  lineKind,
  outsidePaidBy,
  percentMode,
  returnMode,
  role,
  shopStatus,
  type ReturnMode,
  type ReturnRecord,
  type Role,
  type ShopStatus,
  type VoidResult,
} from '../contract';
import {
  BalanceLedger,
  DrawerCount,
  Job,
  JobLine,
  LabourClose,
  Return,
  Shop,
  VoidReversal,
  balanceReason,
  runTransaction,
  stockMovementReason,
  type JobDocument,
  type JobLineDocument,
  type ReturnDocument,
} from '../database';
import { lineProfit, mechanicLabourKeep } from '../money';
import { MechanicsService } from '../mechanics';
import { CLOSE_PORT, type ClosePort } from '../payments/close-port';
import { StockService } from '../stock/stock.service';
import type { CreateReturnDto, CreateVoidDto } from './dto';

const OUTSIDE_CASH_NOTE = 'Outside cash is not reversed.';

type StockPutBack = {
  productId: string;
  qty: number;
};

type ReturnPlan = {
  jobId: string;
  lineId: string;
  qty: number;
  mode: ReturnMode;
  effectDay: string;
  productId: string;
  refund: number;
  profitReversed: number;
};

/**
 * A return or a void lands on one effect day.
 * An uncounted bill day unwinds in place. A counted bill day posts on an open today.
 */
@Injectable()
export class ReturnsService {
  constructor(
    @Inject(getModelToken(Job.name))
    private readonly jobs: Model<Job>,
    @Inject(getModelToken(JobLine.name))
    private readonly lines: Model<JobLine>,
    @Inject(getModelToken(Return.name))
    private readonly returns: Model<Return>,
    @Inject(getModelToken(VoidReversal.name))
    private readonly voids: Model<VoidReversal>,
    @Inject(getModelToken(DrawerCount.name))
    private readonly drawers: Model<DrawerCount>,
    @Inject(getModelToken(LabourClose.name))
    private readonly closes: Model<LabourClose>,
    @Inject(getModelToken(BalanceLedger.name))
    private readonly ledger: Model<BalanceLedger>,
    @Inject(getModelToken(Shop.name))
    private readonly shops: Model<Shop>,
    @Inject(CLOSE_PORT)
    private readonly closePort: ClosePort,
    private readonly stock: StockService,
    private readonly mechanics: MechanicsService,
  ) {}

  async createReturn(
    shopId: string,
    userId: string,
    actor: Role,
    body: CreateReturnDto,
  ): Promise<ReturnRecord> {
    await this.requireWritable(shopId);
    const plan = await this.planReturn(shopId, actor, body);
    return this.withStock(
      [{ productId: plan.productId, qty: plan.qty }],
      stockMovementReason.return_line,
      async () => {
        const saved = await runTransaction((session) =>
          this.writeReturn(shopId, userId, plan, session),
        );
        if (plan.mode === returnMode.in_place) {
          await this.closePort.reopenIfLocked(plan.jobId);
        }
        return toReturn(saved);
      },
    );
  }

  async voidJob(
    shopId: string,
    userId: string,
    body: CreateVoidDto,
  ): Promise<VoidResult> {
    await this.requireWritable(shopId);
    const today = karachiDay(new Date());
    const job = await this.requirePaidJob(shopId, body.jobId);
    const mode = await this.effectMode(shopId, job.dayKey ?? '', today);
    const lines = await this.activeLines(shopId, job);
    const puts: StockPutBack[] = [];
    let partsRefund = 0;
    let profitReversed = 0;
    for (const line of lines) {
      if (line.kind === lineKind.outside) {
        partsRefund += (line.outsideCharge ?? 0) * line.qty;
        profitReversed += lineProfit({
          kind: 'outside',
          charge: line.outsideCharge ?? 0,
          paid: line.outsidePaid ?? 0,
        });
        continue;
      }
      const qty = await this.remainingQty(shopId, line);
      partsRefund += (line.unitPrice ?? 0) * qty;
      if (qty > 0) {
        profitReversed += lineProfit({
          kind: 'stock',
          unitPrice: line.unitPrice ?? 0,
          cost: line.cost ?? 0,
          qty,
        });
        const productId = shopIdOf(line.productId);
        if (!productId) {
          throw notFound();
        }
        puts.push({ productId, qty });
      }
    }
    const keep =
      mode === returnMode.later ? await this.labourKeep(shopId, job) : 0;
    const outsideLeft = lines.some(
      (line) =>
        line.kind === lineKind.outside &&
        line.outsidePaidBy === outsidePaidBy.shop &&
        (line.outsidePaid ?? 0) > 0,
    );
    const note = voidNote(body.note, mode === returnMode.later && outsideLeft);
    const result: VoidResult = {
      jobId: idOf(job),
      effectDay: mode === returnMode.later ? today : (job.dayKey ?? today),
      refund: partsRefund + job.labour,
      partsRefund,
      profitReversed,
      labourKeepClawback: keep,
      mode,
      note,
    };
    await this.withStock(puts, stockMovementReason.void, async () => {
      await runTransaction((session) =>
        this.writeVoid(shopId, userId, job, mode, result, session),
      );
    });
    if (mode === returnMode.in_place) {
      await this.closePort.reopenIfLocked(idOf(job));
      return result;
    }
    await this.clawBack(shopId, job, keep, userId, note);
    return result;
  }

  private async planReturn(
    shopId: string,
    actor: Role,
    body: CreateReturnDto,
  ): Promise<ReturnPlan> {
    if (!Number.isSafeInteger(body.qty) || body.qty < 1) {
      throw new AppError(400, null, 'Quantity is required');
    }
    const today = karachiDay(new Date());
    const job = await this.requirePaidJob(shopId, body.jobId);
    const line = await this.requireLine(shopId, job, body.lineId);
    if (line.kind !== lineKind.stock) {
      throw new AppError(409, null, 'Outside lines cannot be returned');
    }
    const mode = await this.effectMode(shopId, job.dayKey ?? '', today);
    if (mode === returnMode.later && actor === role.operator) {
      throw forbidden();
    }
    const remaining = await this.remainingQty(shopId, line);
    if (body.qty > remaining) {
      throw new AppError(409, 'RETURN_EXCEEDS_QTY');
    }
    const productId = shopIdOf(line.productId);
    if (!productId) {
      throw notFound();
    }
    const unitPrice = line.unitPrice ?? 0;
    const cost = line.cost ?? 0;
    return {
      jobId: idOf(job),
      lineId: idOf(line),
      qty: body.qty,
      mode,
      effectDay: mode === returnMode.later ? today : (job.dayKey ?? today),
      productId,
      refund: unitPrice * body.qty,
      profitReversed: lineProfit({
        kind: 'stock',
        unitPrice,
        cost,
        qty: body.qty,
      }),
    };
  }

  private async writeReturn(
    shopId: string,
    userId: string,
    plan: ReturnPlan,
    session: ClientSession,
  ): Promise<ReturnDocument> {
    const today = karachiDay(new Date());
    const job = await this.requirePaidJob(shopId, plan.jobId, session);
    const line = await this.requireLine(shopId, job, plan.lineId, session);
    if (line.kind !== lineKind.stock) {
      throw new AppError(409, null, 'Outside lines cannot be returned');
    }
    const mode = await this.effectMode(
      shopId,
      job.dayKey ?? '',
      today,
      session,
    );
    if (mode === returnMode.later && plan.mode !== returnMode.later) {
      throw new AppError(409, 'DAY_LOCKED');
    }
    if (mode !== plan.mode) {
      throw new AppError(409, 'DAY_LOCKED');
    }
    const remaining = await this.remainingQty(shopId, line, session);
    if (plan.qty > remaining) {
      throw new AppError(409, 'RETURN_EXCEEDS_QTY');
    }
    if (mode === returnMode.in_place) {
      const cash = shrinkCash(job.cashShop, job.cashMechanic, plan.refund);
      job.cashShop = cash.cashShop;
      job.cashMechanic = cash.cashMechanic;
      line.qty -= plan.qty;
      await line.save({ session });
      await job.save({ session });
    }
    const created = await this.returns.create(
      [
        {
          shopId: objectId(shopId),
          jobId: job._id,
          lineId: line._id,
          qty: plan.qty,
          refund: plan.refund,
          profitReversed: plan.profitReversed,
          effectDay: plan.effectDay,
          mode,
          userId: objectId(userId),
        },
      ],
      { session },
    );
    const saved = created[0];
    if (!saved) {
      throw new Error('Return was not created');
    }
    return saved;
  }

  private async writeVoid(
    shopId: string,
    userId: string,
    loaded: JobDocument,
    mode: ReturnMode,
    result: VoidResult,
    session: ClientSession,
  ): Promise<void> {
    const today = karachiDay(new Date());
    const job = await this.requirePaidJob(shopId, idOf(loaded), session);
    const freshMode = await this.effectMode(
      shopId,
      job.dayKey ?? '',
      today,
      session,
    );
    if (freshMode !== mode) {
      throw new AppError(409, 'DAY_LOCKED');
    }
    job.status = jobStatus.void;
    await job.save({ session });
    if (mode === returnMode.in_place) {
      // Shop-paid and he-paid reads skip deleted lines. The voided sale leaves both.
      await this.lines.updateMany(
        {
          shopId: objectId(shopId),
          jobId: job._id,
          kind: lineKind.outside,
          deletedAt: null,
        },
        { $set: { deletedAt: new Date() } },
        { session },
      );
      return;
    }
    await this.voids.create(
      [
        {
          shopId: objectId(shopId),
          jobId: job._id,
          effectDay: result.effectDay,
          refund: result.refund,
          partsRefund: result.partsRefund,
          profitReversed: result.profitReversed,
          labourKeepClawback: result.labourKeepClawback,
          userId: objectId(userId),
          note: result.note,
        },
      ],
      { session },
    );
  }

  /**
   * `adjust` always stores reason `adjustment`. The void row has to say
   * `void_clawback`, so the reason is retagged after the balance moves.
   */
  private async clawBack(
    shopId: string,
    job: JobDocument,
    keep: number,
    userId: string,
    note: string | null,
  ): Promise<void> {
    const mechanicId = shopIdOf(job.mechanicId);
    if (!mechanicId || keep === 0) {
      return;
    }
    const ledgerNote = note ?? `void:${idOf(job)}`;
    await this.mechanics.adjust(shopId, mechanicId, -keep, userId, ledgerNote);
    const row = await this.ledger
      .findOne({
        shopId: objectId(shopId),
        mechanicId: objectId(mechanicId),
        amount: -keep,
        reason: balanceReason.adjustment,
        note: ledgerNote,
      })
      .sort({ _id: -1 });
    if (!row) {
      throw new Error('Void clawback was not written');
    }
    row.reason = balanceReason.void_clawback;
    await row.save();
  }

  private async labourKeep(shopId: string, job: JobDocument): Promise<number> {
    const mechanicId = shopIdOf(job.mechanicId);
    if (!mechanicId || !job.dayKey) {
      return 0;
    }
    const close = await this.closes.findOne({
      shopId: objectId(shopId),
      mechanicId: objectId(mechanicId),
      dayKey: job.dayKey,
    });
    const override =
      close?.percentMode === percentMode.override && close.overrideBps != null
        ? close.overrideBps
        : null;
    const rate = override ?? job.shopShareBpsSnapshot;
    if (rate == null) {
      return job.labour;
    }
    return mechanicLabourKeep(job.labour, rate);
  }

  private async effectMode(
    shopId: string,
    billDay: string,
    today: string,
    session?: ClientSession,
  ): Promise<ReturnMode> {
    const billCounted = await this.dayCounted(shopId, billDay, session);
    if (!billCounted) {
      return returnMode.in_place;
    }
    const todayCounted = await this.dayCounted(shopId, today, session);
    if (!todayCounted) {
      return returnMode.later;
    }
    throw new AppError(409, 'DAY_LOCKED');
  }

  private async dayCounted(
    shopId: string,
    dayKey: string,
    session?: ClientSession,
  ): Promise<boolean> {
    const query = this.drawers.exists({
      shopId: objectId(shopId),
      dayKey,
    });
    const counted = session ? await query.session(session) : await query;
    return counted !== null;
  }

  /**
   * In-place returns already reduced `line.qty`. Later returns did not,
   * so only those quantities are still sitting on the line.
   */
  private async remainingQty(
    shopId: string,
    line: JobLineDocument,
    session?: ClientSession,
  ): Promise<number> {
    const query = this.returns.find({
      shopId: objectId(shopId),
      lineId: line._id,
      mode: returnMode.later,
    });
    const later = session ? await query.session(session) : await query;
    const taken = later.reduce((total, row) => total + row.qty, 0);
    return line.qty - taken;
  }

  private async activeLines(
    shopId: string,
    job: JobDocument,
  ): Promise<JobLineDocument[]> {
    return this.lines.find({
      shopId: objectId(shopId),
      jobId: job._id,
      deletedAt: null,
    });
  }

  private async requirePaidJob(
    shopId: string,
    jobId: string,
    session?: ClientSession,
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
    if (job.status === jobStatus.void) {
      throw new AppError(409, 'ALREADY_VOID');
    }
    if (job.status !== jobStatus.paid || !job.dayKey) {
      throw new AppError(409, null, 'Job is not paid');
    }
    return job;
  }

  private async requireLine(
    shopId: string,
    job: JobDocument,
    lineId: string,
    session?: ClientSession,
  ): Promise<JobLineDocument> {
    if (!Types.ObjectId.isValid(lineId)) {
      throw notFound();
    }
    const query = this.lines.findOne({
      _id: lineId,
      shopId: objectId(shopId),
      jobId: job._id,
      deletedAt: null,
    });
    const line = session ? await query.session(session) : await query;
    if (!line) {
      throw notFound();
    }
    return line;
  }

  private async withStock<T>(
    puts: readonly StockPutBack[],
    reason:
      typeof stockMovementReason.return_line | typeof stockMovementReason.void,
    work: () => Promise<T>,
  ): Promise<T> {
    const restored: StockPutBack[] = [];
    try {
      for (const put of puts) {
        if (put.qty < 1) {
          continue;
        }
        await this.stock.restore(put.productId, put.qty, reason);
        restored.push(put);
      }
      return await work();
    } catch (error) {
      for (const put of restored) {
        try {
          await this.stock.issue(put.productId, put.qty);
        } catch (compensate) {
          void compensate;
        }
      }
      throw error;
    }
  }

  private async requireWritable(shopId: string): Promise<void> {
    if (!Types.ObjectId.isValid(shopId)) {
      throw notFound();
    }
    const shop = await this.shops.findById(shopId);
    if (!shop) {
      throw notFound();
    }
    const status = knownShopStatus(shop.status);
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
    assertCanWrite({ status: next });
  }
}

function shrinkCash(
  cashShop: number,
  cashMechanic: number,
  refund: number,
): { cashShop: number; cashMechanic: number } {
  const fromShop = Math.min(cashShop, refund);
  const rest = refund - fromShop;
  const fromMechanic = Math.min(cashMechanic, rest);
  return {
    cashShop: cashShop - fromShop,
    cashMechanic: cashMechanic - fromMechanic,
  };
}

function voidNote(typed: string | undefined, outside: boolean): string | null {
  const parts = [typed?.trim() ?? '', outside ? OUTSIDE_CASH_NOTE : ''].filter(
    (part) => part.length > 0,
  );
  return parts.length > 0 ? parts.join(' ') : null;
}

function toReturn(doc: ReturnDocument): ReturnRecord {
  const mode =
    doc.mode === returnMode.later ? returnMode.later : returnMode.in_place;
  return {
    id: idOf(doc),
    jobId: idOf({ _id: doc.jobId }),
    lineId: idOf({ _id: doc.lineId }),
    qty: doc.qty,
    refund: doc.refund,
    effectDay: doc.effectDay,
    mode,
  };
}

function knownShopStatus(status: string): ShopStatus {
  if (
    status === shopStatus.trial ||
    status === shopStatus.active ||
    status === shopStatus.past_due ||
    status === shopStatus.suspended
  ) {
    return status;
  }
  throw new Error('Shop status is not a known value');
}

function objectId(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) {
    throw notFound();
  }
  return new Types.ObjectId(id);
}
