import { Inject, Injectable } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { karachiDay } from '../canonical';
import { ClosesService } from '../closes';
import { AppError, notFound } from '../common/app-error';
import { idOf, shopIdOf } from '../common/doc-id';
import { assertCanWrite, settleShopStatus } from '../common/shop-status';
import {
  closeStatus,
  jobStatus,
  lineKind,
  percentMode,
  returnMode,
  shopStatus,
  type DrawerCount as DrawerCountResponse,
  type DrawerView,
  type MechanicStillOpen,
  type ShopStatus,
  type SixNumbers,
  type TodayReport,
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
  type DrawerCountDocument,
  type JobDocument,
  type JobLineDocument,
} from '../database';
import { expectedDrawer, lineProfit, shopShareOfLabour } from '../money';
import { OutsideReads } from '../outside/outside-reads';
import type { CountDrawerDto } from './dto';

type DayNumbers = SixNumbers & {
  openingFloat: number;
  expected: number;
};

/**
 * Expected cash while the day is open, and the stored count after it locks.
 * Pocket is not an input. A counted day is never recomputed.
 */
@Injectable()
export class DrawerService {
  constructor(
    @Inject(getModelToken(DrawerCount.name))
    private readonly drawers: Model<DrawerCount>,
    @Inject(getModelToken(Job.name))
    private readonly jobs: Model<Job>,
    @Inject(getModelToken(JobLine.name))
    private readonly lines: Model<JobLine>,
    @Inject(getModelToken(LabourClose.name))
    private readonly closes: Model<LabourClose>,
    @Inject(getModelToken(Return.name))
    private readonly returns: Model<Return>,
    @Inject(getModelToken(VoidReversal.name))
    private readonly voids: Model<VoidReversal>,
    @Inject(getModelToken(BalanceLedger.name))
    private readonly ledger: Model<BalanceLedger>,
    @Inject(getModelToken(Shop.name))
    private readonly shops: Model<Shop>,
    private readonly closeService: ClosesService,
    private readonly outside: OutsideReads,
  ) {}

  async expected(shopId: string, dayKey: string): Promise<number> {
    const report = await this.todayReport(shopId, dayKey);
    return report.cashInDrawer.expected;
  }

  async todayReport(shopId: string, dayKey: string): Promise<TodayReport> {
    const stored = await this.findCount(shopId, dayKey);
    if (stored) {
      return {
        dayKey,
        locked: true,
        partsSales: stored.partsSales,
        partsProfit: stored.partsProfit,
        shopShareEarned: stored.shopShareEarned,
        balancesAddedToday: stored.balancesAddedToday,
        stillOnOpenCars: stored.stillOnOpenCars,
        cashInDrawer: {
          expected: stored.expected,
          counted: stored.counted,
          difference: stored.difference,
        },
      };
    }
    const numbers = await this.compute(shopId, dayKey);
    return {
      dayKey,
      locked: false,
      partsSales: numbers.partsSales,
      partsProfit: numbers.partsProfit,
      shopShareEarned: numbers.shopShareEarned,
      balancesAddedToday: numbers.balancesAddedToday,
      stillOnOpenCars: numbers.stillOnOpenCars,
      cashInDrawer: {
        expected: numbers.expected,
        counted: null,
        difference: null,
      },
    };
  }

  async view(shopId: string): Promise<DrawerView> {
    const dayKey = karachiDay(new Date());
    const stored = await this.findCount(shopId, dayKey);
    if (stored) {
      return { locked: true, count: toCount(stored) };
    }
    const numbers = await this.compute(shopId, dayKey);
    return {
      locked: false,
      dayKey,
      expected: numbers.expected,
      mechanicsStillOpen: await this.mechanicsStillOpen(shopId, dayKey),
    };
  }

  async count(
    shopId: string,
    userId: string,
    body: CountDrawerDto,
  ): Promise<DrawerView> {
    if (body.confirm !== true) {
      throw new AppError(400, null, 'Confirm the day will lock');
    }
    await this.requireWritable(shopId);
    const dayKey = karachiDay(new Date());
    await this.closeService.assertAllPaidMechanicsLocked(shopId, dayKey);
    if (await this.findCount(shopId, dayKey)) {
      throw new AppError(409, 'COUNT_ALREADY_IN');
    }
    const numbers = await this.compute(shopId, dayKey);
    const note = body.note?.trim() ? body.note.trim() : null;
    try {
      const created = await this.drawers.create({
        shopId: objectId(shopId),
        dayKey,
        openingFloat: numbers.openingFloat,
        expected: numbers.expected,
        counted: body.counted,
        difference: body.counted - numbers.expected,
        note,
        partsSales: numbers.partsSales,
        partsProfit: numbers.partsProfit,
        shopShareEarned: numbers.shopShareEarned,
        balancesAddedToday: numbers.balancesAddedToday,
        stillOnOpenCars: numbers.stillOnOpenCars,
        countedAt: new Date(),
        userId: objectId(userId),
      });
      return { locked: true, count: toCount(created) };
    } catch (error) {
      if (isDuplicateKey(error)) {
        throw new AppError(409, 'COUNT_ALREADY_IN');
      }
      throw error;
    }
  }

  private async compute(shopId: string, dayKey: string): Promise<DayNumbers> {
    const shop = await this.requireShop(shopId);
    const shopObject = objectId(shopId);
    const paid = await this.jobs.find({
      shopId: shopObject,
      status: jobStatus.paid,
      dayKey,
    });
    const paidIds = paid.map((job) => job._id);
    const paidLines =
      paidIds.length === 0
        ? []
        : await this.lines.find({
            shopId: shopObject,
            jobId: { $in: paidIds },
            deletedAt: null,
          });
    const open = await this.jobs.find({
      shopId: shopObject,
      status: jobStatus.open,
    });
    const openIds = open.map((job) => job._id);
    const openLines =
      openIds.length === 0
        ? []
        : await this.lines.find({
            shopId: shopObject,
            jobId: { $in: openIds },
            deletedAt: null,
          });
    const closes = await this.closes.find({ shopId: shopObject, dayKey });
    const override = new Map<string, number>();
    for (const close of closes) {
      const mechanicId = shopIdOf(close.mechanicId);
      if (
        mechanicId &&
        close.percentMode === percentMode.override &&
        close.overrideBps != null
      ) {
        override.set(mechanicId, close.overrideBps);
      }
    }

    let bills = 0;
    let shopShareEarned = 0;
    const keepByMechanic = new Map<string, number>();
    for (const job of paid) {
      bills += job.cashShop + job.cashMechanic;
      const mechanicId = shopIdOf(job.mechanicId);
      const rate = rateOf(
        job,
        mechanicId ? override.get(mechanicId) : undefined,
      );
      if (rate != null) {
        shopShareEarned += shopShareOfLabour(job.labour, rate);
      }
      if (!mechanicId) {
        continue;
      }
      const keep =
        rate == null
          ? job.labour
          : job.labour - shopShareOfLabour(job.labour, rate);
      keepByMechanic.set(
        mechanicId,
        (keepByMechanic.get(mechanicId) ?? 0) + keep,
      );
    }

    let mechanicTakeHome = 0;
    for (const [mechanicId, keep] of keepByMechanic) {
      const hePaid = await this.outside.hePaidForMechanic(
        shopId,
        mechanicId,
        dayKey,
      );
      mechanicTakeHome += keep + hePaid;
    }

    const later = await this.returns.find({
      shopId: shopObject,
      effectDay: dayKey,
      mode: returnMode.later,
    });
    const reversals = await this.voids.find({
      shopId: shopObject,
      effectDay: dayKey,
    });
    const ledger = await this.ledger.find({ shopId: shopObject, dayKey });
    const laterReturnRefunds = sum(later, (row) => row.refund);
    const laterProfit = sum(later, (row) => row.profitReversed);
    const lockedVoidRefunds = sum(reversals, (row) => row.refund);
    const voidParts = sum(reversals, (row) => row.partsRefund);
    const voidProfit = sum(reversals, (row) => row.profitReversed);
    const outsideShopPaid = await this.outside.shopPaidOn(shopId, dayKey);

    return {
      openingFloat: shop.openingFloat,
      partsSales: sum(paidLines, lineCharge) - laterReturnRefunds - voidParts,
      partsProfit: sum(paidLines, lineProfitOf) - laterProfit - voidProfit,
      shopShareEarned,
      balancesAddedToday: sum(ledger, (row) => row.amount),
      stillOnOpenCars: sum(openLines, lineCharge),
      expected: expectedDrawer({
        openingFloat: shop.openingFloat,
        bills,
        outsideShopPaid,
        mechanicTakeHome,
        laterReturnRefunds,
        lockedVoidRefunds,
      }),
    };
  }

  private async mechanicsStillOpen(
    shopId: string,
    dayKey: string,
  ): Promise<MechanicStillOpen[]> {
    const paid = await this.jobs.find({
      shopId: objectId(shopId),
      status: jobStatus.paid,
      dayKey,
      mechanicId: { $ne: null },
    });
    const paidIds = new Set(
      paid
        .map((job) => shopIdOf(job.mechanicId))
        .filter((id): id is string => id !== null),
    );
    if (paidIds.size === 0) {
      return [];
    }
    const listed = await this.closeService.listForDay(shopId, dayKey);
    return listed
      .filter(
        (item) =>
          paidIds.has(item.mechanicId) && item.status !== closeStatus.locked,
      )
      .map((item) => ({ id: item.mechanicId, name: item.mechanicName }))
      .sort((left, right) => left.name.localeCompare(right.name));
  }

  private async findCount(
    shopId: string,
    dayKey: string,
  ): Promise<DrawerCountDocument | null> {
    if (!Types.ObjectId.isValid(shopId)) {
      throw notFound();
    }
    return this.drawers.findOne({ shopId: objectId(shopId), dayKey });
  }

  private async requireShop(shopId: string) {
    if (!Types.ObjectId.isValid(shopId)) {
      throw notFound();
    }
    const shop = await this.shops.findById(shopId);
    if (!shop) {
      throw notFound();
    }
    return shop;
  }

  private async requireWritable(shopId: string): Promise<void> {
    const shop = await this.requireShop(shopId);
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

function rateOf(job: JobDocument, override: number | undefined): number | null {
  if (override !== undefined) {
    return override;
  }
  return job.shopShareBpsSnapshot;
}

function lineCharge(line: JobLineDocument): number {
  if (line.kind === lineKind.outside) {
    return (line.outsideCharge ?? 0) * line.qty;
  }
  return (line.unitPrice ?? 0) * line.qty;
}

function lineProfitOf(line: JobLineDocument): number {
  if (line.kind === lineKind.outside) {
    return lineProfit({
      kind: 'outside',
      charge: (line.outsideCharge ?? 0) * line.qty,
      paid: (line.outsidePaid ?? 0) * line.qty,
    });
  }
  return lineProfit({
    kind: 'stock',
    unitPrice: line.unitPrice ?? 0,
    cost: line.cost ?? 0,
    qty: line.qty,
  });
}

function sum<T>(rows: readonly T[], value: (row: T) => number): number {
  return rows.reduce((total, row) => total + value(row), 0);
}

function toCount(doc: DrawerCountDocument): DrawerCountResponse {
  return {
    id: idOf(doc),
    dayKey: doc.dayKey,
    openingFloat: doc.openingFloat,
    expected: doc.expected,
    counted: doc.counted,
    difference: doc.difference,
    note: doc.note,
    partsSales: doc.partsSales,
    partsProfit: doc.partsProfit,
    shopShareEarned: doc.shopShareEarned,
    balancesAddedToday: doc.balancesAddedToday,
    stillOnOpenCars: doc.stillOnOpenCars,
    countedAt: doc.countedAt.toISOString(),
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

function isDuplicateKey(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  );
}
