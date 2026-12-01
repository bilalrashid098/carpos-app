import { Inject, Injectable } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types, type ClientSession } from 'mongoose';
import { karachiDay, plateKey } from '../canonical';
import {
  jobStatus,
  lineKind,
  outsidePaidBy,
  role,
  type AddLineResult,
  type AdminJob,
  type AdminJobLine,
  type AdminOutsideLine,
  type AdminStockLine,
  type LineUpdateResult,
  type OpenJobResult,
  type OpenJobSummary,
  type OperatorJob,
  type OperatorJobLine,
  type OperatorOutsideLine,
  type OperatorStockLine,
  type OutsidePaidBy,
  type Role,
} from '../contract';
import { lineProfit } from '../money';
import {
  DrawerCount,
  Job,
  JobLine,
  Mechanic,
  PriceChange,
  Product,
  Shop,
  runTransaction,
  type JobDocument,
  type JobLineDocument,
} from '../database';
import { AuditService } from '../audit/audit.service';
import { AppError, notFound } from '../common/app-error';
import { idOf, shopIdOf } from '../common/doc-id';
import {
  assertCanWrite,
  assertCanWriteBill,
  settleShopStatus,
} from '../common/shop-status';
import { StockService } from '../stock/stock.service';
import type {
  AddStockLineDto,
  OpenJobDto,
  UpdateLinePriceDto,
  UpdateLineQtyDto,
} from './dto';

@Injectable()
export class JobsService {
  constructor(
    @Inject(getModelToken(Job.name))
    private readonly jobs: Model<Job>,
    @Inject(getModelToken(JobLine.name))
    private readonly lines: Model<JobLine>,
    @Inject(getModelToken(Product.name))
    private readonly products: Model<Product>,
    @Inject(getModelToken(Mechanic.name))
    private readonly mechanics: Model<Mechanic>,
    @Inject(getModelToken(PriceChange.name))
    private readonly priceChanges: Model<PriceChange>,
    @Inject(getModelToken(DrawerCount.name))
    private readonly drawers: Model<DrawerCount>,
    @Inject(getModelToken(Shop.name))
    private readonly shops: Model<Shop>,
    private readonly stock: StockService,
    private readonly audit: AuditService,
  ) {}

  async openOrResume(shopId: string, body: OpenJobDto): Promise<OpenJobResult> {
    await this.requireShop(shopId, true);
    const key = plateKey(body.plate);
    const display = key ? (body.plate?.trim() ?? null) : null;
    if (key) {
      const open = await this.findOpenPlate(shopId, key);
      if (open) {
        return this.resumed(open);
      }
    }
    try {
      const job = await this.jobs.create({
        shopId: objectId(shopId),
        plateDisplay: display,
        plateKey: key,
        mechanicId: null,
        status: jobStatus.open,
        customerId: null,
        printedName: null,
        phone: null,
        labour: 0,
        shopShareBpsSnapshot: null,
        cashShop: 0,
        cashMechanic: 0,
        paidAt: null,
        dayKey: null,
        closeId: null,
        clientPaymentId: null,
      });
      return {
        jobId: idOf(job),
        plateDisplay: job.plateDisplay,
        resumed: false,
      };
    } catch (error) {
      if (key && isDuplicateKey(error)) {
        const open = await this.findOpenPlate(shopId, key);
        if (open) {
          return this.resumed(open);
        }
        throw new AppError(409, 'PLATE_OPEN');
      }
      throw error;
    }
  }

  async listOpen(shopId: string): Promise<OpenJobSummary[]> {
    const jobs = await this.jobs
      .find({ shopId: objectId(shopId), status: jobStatus.open })
      .sort({ updatedAt: -1 });
    const lines = await this.activeLines(
      shopId,
      jobs.map((job) => job._id),
    );
    const names = await this.mechanicNames(jobs.map((job) => job.mechanicId));
    return jobs.map((job) => {
      const jobLines = lines.get(idOf(job)) ?? [];
      return {
        id: idOf(job),
        plateDisplay: job.plateDisplay,
        mechanicId: shopIdOf(job.mechanicId),
        mechanicName: names.get(shopIdOf(job.mechanicId) ?? '') ?? null,
        itemCount: jobLines.reduce((sum, line) => sum + line.qty, 0),
        partsTotal: partsTotal(jobLines),
        updatedAt: job.updatedAt.toISOString(),
      };
    });
  }

  async getForSession(
    shopId: string,
    jobId: string,
    actor: Role,
  ): Promise<OperatorJob | AdminJob> {
    const job = await this.requireJob(shopId, jobId);
    const lines = await this.lines
      .find({
        shopId: objectId(shopId),
        jobId: job._id,
        deletedAt: null,
      })
      .sort({ savedAt: 1 });
    const mechanicName = await this.oneMechanicName(job.mechanicId);
    if (actor === role.operator) {
      return toOperatorJob(job, lines, mechanicName);
    }
    return toAdminJob(job, lines, mechanicName);
  }

  async setMechanic(
    shopId: string,
    jobId: string,
    mechanicId: string | null,
    actor: Role,
  ): Promise<OperatorJob | AdminJob> {
    await this.requireShop(shopId, false);
    const job = await this.assertOpen(shopId, jobId);
    if (mechanicId === null) {
      job.mechanicId = null;
    } else {
      if (!Types.ObjectId.isValid(mechanicId)) {
        throw notFound();
      }
      const mechanic = await this.mechanics.findOne({
        _id: mechanicId,
        shopId: objectId(shopId),
        active: true,
      });
      if (!mechanic) {
        throw notFound();
      }
      job.mechanicId = mechanic._id;
    }
    await job.save();
    return this.getForSession(shopId, jobId, actor);
  }

  async addLine(
    shopId: string,
    jobId: string,
    body: AddStockLineDto,
  ): Promise<AddLineResult> {
    if (body.kind === lineKind.outside) {
      throw new AppError(400, null, 'Outside lines are not added here');
    }
    assertQty(body.qty);
    const clientLineId = body.clientLineId.trim();
    if (!clientLineId) {
      throw new AppError(400, null, 'Line id is required');
    }
    await this.requireShop(shopId, true);
    const now = new Date();
    const day = karachiDay(now);
    await this.assertDayOpen(shopId, day);
    const product = await this.products.findOne({
      _id: objectId(body.productId),
      shopId: objectId(shopId),
      active: true,
    });
    if (!product) {
      throw notFound();
    }

    return runTransaction(async (session) => {
      const job = await this.assertOpen(shopId, jobId);
      const existing = await this.lines
        .findOne({ shopId: objectId(shopId), clientLineId })
        .session(session);
      if (existing && existing.deletedAt === null) {
        if (idOf({ _id: existing.jobId }) !== idOf(job)) {
          throw new AppError(409, null, 'Line id is already used');
        }
        return { lineId: idOf(existing), clientLineId };
      }

      await this.stock.issue(body.productId, body.qty);
      try {
        const created = await this.lines.create(
          [
            {
              shopId: objectId(shopId),
              jobId: job._id,
              kind: lineKind.stock,
              productId: product._id,
              name: product.name,
              qty: body.qty,
              catalogPrice: product.catalogPrice,
              unitPrice: product.catalogPrice,
              cost: product.cost,
              clientLineId,
              savedAt: now,
              dayKey: day,
              outsideFrom: null,
              outsidePaid: null,
              outsideCharge: null,
              outsidePaidBy: null,
              deletedAt: null,
            },
          ],
          { session },
        );
        await this.touch(job, session);
        const line = created[0];
        if (!line) {
          throw new Error('Line was not created');
        }
        return { lineId: idOf(line), clientLineId };
      } catch (error) {
        await this.stock.restore(body.productId, body.qty);
        if (isDuplicateKey(error)) {
          const raced = await this.lines.findOne({
            shopId: objectId(shopId),
            clientLineId,
            deletedAt: null,
          });
          if (raced) {
            return { lineId: idOf(raced), clientLineId };
          }
        }
        throw error;
      }
    });
  }

  async updateQty(
    shopId: string,
    jobId: string,
    lineId: string,
    body: UpdateLineQtyDto,
  ): Promise<LineUpdateResult> {
    assertQty(body.qty);
    await this.requireShop(shopId, false);
    const job = await this.assertOpen(shopId, jobId);
    const line = await this.requireStockLine(shopId, job, lineId);
    await this.assertDayOpen(shopId, line.dayKey);
    const delta = body.qty - line.qty;
    const productId = idOf({ _id: line.productId });
    if (delta > 0) {
      await this.stock.issue(productId, delta);
    } else if (delta < 0) {
      await this.stock.restore(productId, -delta);
    }
    line.qty = body.qty;
    await line.save();
    await this.touch(job);
    return {
      lineId: idOf(line),
      qty: line.qty,
      unitPrice: line.unitPrice ?? 0,
    };
  }

  async updatePrice(
    shopId: string,
    jobId: string,
    lineId: string,
    userId: string,
    actor: Role,
    body: UpdateLinePriceDto,
  ): Promise<LineUpdateResult> {
    await this.requireShop(shopId, false);
    const job = await this.assertOpen(shopId, jobId);
    const line = await this.requireStockLine(shopId, job, lineId);
    await this.assertDayOpen(shopId, line.dayKey);
    const cost = line.cost ?? 0;
    const belowCost = body.unitPrice < cost;
    if (belowCost && actor !== role.shop_admin) {
      throw new AppError(403, 'BELOW_COST');
    }
    const oldPrice = line.unitPrice ?? 0;
    line.unitPrice = body.unitPrice;
    await line.save();
    await this.priceChanges.create({
      shopId: objectId(shopId),
      lineId: line._id,
      oldPrice,
      newPrice: body.unitPrice,
      userId: objectId(userId),
      at: new Date(),
      belowCost,
    });
    if (belowCost) {
      await this.audit.record({
        actorId: userId,
        shopId,
        action: 'price.below_cost',
        entity: 'JobLine',
        entityId: idOf(line),
        meta: { oldPrice, newPrice: body.unitPrice },
      });
    }
    await this.touch(job);
    return {
      lineId: idOf(line),
      qty: line.qty,
      unitPrice: body.unitPrice,
    };
  }

  async removeLine(
    shopId: string,
    jobId: string,
    lineId: string,
  ): Promise<void> {
    await this.requireShop(shopId, false);
    const job = await this.assertOpen(shopId, jobId);
    const line = await this.requireStockLine(shopId, job, lineId);
    await this.assertDayOpen(shopId, line.dayKey);
    const productId = idOf({ _id: line.productId });
    const qty = line.qty;
    line.deletedAt = new Date();
    await line.save();
    try {
      await this.stock.restore(productId, qty);
    } catch (error) {
      line.deletedAt = null;
      await line.save();
      throw error;
    }
    await this.touch(job);
  }

  async assertOpen(shopId: string, jobId: string): Promise<JobDocument> {
    const job = await this.requireJob(shopId, jobId);
    if (job.status !== jobStatus.open) {
      throw new AppError(409, null, 'Job is not open');
    }
    return job;
  }

  private async touch(
    job: JobDocument,
    session?: ClientSession,
  ): Promise<void> {
    job.updatedAt = new Date();
    await job.save(session ? { session } : undefined);
  }

  private resumed(job: JobDocument): OpenJobResult {
    return {
      jobId: idOf(job),
      plateDisplay: job.plateDisplay,
      resumed: true,
    };
  }

  private async findOpenPlate(
    shopId: string,
    key: string,
  ): Promise<JobDocument | null> {
    return this.jobs.findOne({
      shopId: objectId(shopId),
      plateKey: key,
      status: jobStatus.open,
    });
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

  private async requireJob(
    shopId: string,
    jobId: string,
  ): Promise<JobDocument> {
    if (!Types.ObjectId.isValid(shopId) || !Types.ObjectId.isValid(jobId)) {
      throw notFound();
    }
    const job = await this.jobs.findOne({
      _id: jobId,
      shopId: objectId(shopId),
    });
    if (!job) {
      throw notFound();
    }
    return job;
  }

  private async requireStockLine(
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
    if (!line || line.kind !== lineKind.stock || !line.productId) {
      throw notFound();
    }
    return line;
  }

  private async activeLines(
    shopId: string,
    jobIds: unknown[],
  ): Promise<Map<string, JobLineDocument[]>> {
    const rows = await this.lines.find({
      shopId: objectId(shopId),
      jobId: { $in: jobIds },
      deletedAt: null,
    });
    const grouped = new Map<string, JobLineDocument[]>();
    for (const line of rows) {
      const key = idOf({ _id: line.jobId });
      const list = grouped.get(key) ?? [];
      list.push(line);
      grouped.set(key, list);
    }
    return grouped;
  }

  private async mechanicNames(
    mechanicIds: unknown[],
  ): Promise<Map<string, string>> {
    const ids = [
      ...new Set(
        mechanicIds
          .map((id) => shopIdOf(id))
          .filter((id): id is string => id !== null),
      ),
    ];
    if (ids.length === 0) {
      return new Map();
    }
    const rows = await this.mechanics.find({ _id: { $in: ids } });
    return new Map(rows.map((row) => [idOf(row), row.name]));
  }

  private async oneMechanicName(mechanicId: unknown): Promise<string | null> {
    const id = shopIdOf(mechanicId);
    if (!id) {
      return null;
    }
    const mechanic = await this.mechanics.findById(id);
    return mechanic?.name ?? null;
  }
}

function assertQty(qty: number): void {
  if (!Number.isSafeInteger(qty) || qty < 1) {
    throw new AppError(400, null, 'Quantity is required');
  }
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

function partsTotal(lines: readonly JobLineDocument[]): number {
  return lines.reduce((sum, line) => sum + (line.unitPrice ?? 0) * line.qty, 0);
}

function toOperatorJob(
  job: JobDocument,
  lines: JobLineDocument[],
  mechanicName: string | null,
): OperatorJob {
  const parts = partsTotal(lines);
  return {
    ...jobBase(job, mechanicName, parts),
    lines: lines.map(toOperatorLine),
  };
}

function toAdminJob(
  job: JobDocument,
  lines: JobLineDocument[],
  mechanicName: string | null,
): AdminJob {
  const parts = partsTotal(lines);
  return {
    ...jobBase(job, mechanicName, parts),
    shopShareBpsSnapshot: job.shopShareBpsSnapshot,
    shopShare: null,
    labourKeep: null,
    lines: lines.map(toAdminLine),
  };
}

function jobBase(
  job: JobDocument,
  mechanicName: string | null,
  parts: number,
): Omit<OperatorJob, 'lines'> {
  return {
    id: idOf(job),
    plateDisplay: job.plateDisplay,
    mechanicId: shopIdOf(job.mechanicId),
    mechanicName,
    status: knownStatus(job.status),
    customerId: shopIdOf(job.customerId),
    printedName: job.printedName,
    phone: job.phone,
    labour: job.labour,
    cashShop: job.cashShop,
    cashMechanic: job.cashMechanic,
    paidAt: job.paidAt ? job.paidAt.toISOString() : null,
    dayKey: job.dayKey,
    closeId: shopIdOf(job.closeId),
    partsTotal: parts,
    bill: parts + job.labour,
    updatedAt: job.updatedAt.toISOString(),
  };
}

function toOperatorLine(line: JobLineDocument): OperatorJobLine {
  if (line.kind === lineKind.outside) {
    return toOperatorOutsideLine(line);
  }
  return toOperatorStockLine(line);
}

function toOperatorStockLine(line: JobLineDocument): OperatorStockLine {
  return {
    id: idOf(line),
    kind: 'stock',
    productId: idOf({ _id: line.productId }),
    name: line.name,
    qty: line.qty,
    unitPrice: line.unitPrice ?? 0,
    clientLineId: line.clientLineId,
    savedAt: line.savedAt.toISOString(),
    dayKey: line.dayKey,
  };
}

function toOperatorOutsideLine(line: JobLineDocument): OperatorOutsideLine {
  return {
    id: idOf(line),
    kind: 'outside',
    name: line.name,
    qty: line.qty,
    outsideCharge: line.outsideCharge ?? 0,
    outsidePaidBy: knownPaidBy(line.outsidePaidBy),
    clientLineId: line.clientLineId,
    savedAt: line.savedAt.toISOString(),
    dayKey: line.dayKey,
  };
}

function toAdminLine(line: JobLineDocument): AdminJobLine {
  if (line.kind === lineKind.outside) {
    return toAdminOutsideLine(line);
  }
  return toAdminStockLine(line);
}

function toAdminStockLine(line: JobLineDocument): AdminStockLine {
  const unitPrice = line.unitPrice ?? 0;
  const cost = line.cost ?? 0;
  return {
    id: idOf(line),
    kind: 'stock',
    productId: idOf({ _id: line.productId }),
    name: line.name,
    qty: line.qty,
    catalogPrice: line.catalogPrice ?? 0,
    unitPrice,
    cost,
    profit: lineProfit({ kind: 'stock', unitPrice, cost, qty: line.qty }),
    clientLineId: line.clientLineId,
    savedAt: line.savedAt.toISOString(),
    dayKey: line.dayKey,
  };
}

function toAdminOutsideLine(line: JobLineDocument): AdminOutsideLine {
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
    outsidePaidBy: knownPaidBy(line.outsidePaidBy),
    profit: lineProfit({ kind: 'outside', charge, paid }),
    clientLineId: line.clientLineId,
    savedAt: line.savedAt.toISOString(),
    dayKey: line.dayKey,
  };
}

function knownPaidBy(value: string | null): OutsidePaidBy {
  if (value === outsidePaidBy.shop || value === outsidePaidBy.mechanic) {
    return value;
  }
  throw new Error('Outside paid-by is not a known value');
}

function knownStatus(status: string): 'open' | 'paid' | 'void' {
  if (
    status === jobStatus.open ||
    status === jobStatus.paid ||
    status === jobStatus.void
  ) {
    return status;
  }
  throw new Error('Job status is not a known value');
}
