import { Inject, Injectable } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types, type ClientSession } from 'mongoose';
import type { ClosePort } from '../payments/close-port';
import { MechanicsService } from '../mechanics';
import { OutsideReads } from '../outside/outside-reads';
import {
  closeStatus,
  jobStatus,
  percentMode,
  shopStatus,
  type CloseStatus,
  type HandshakeDirection,
  type LabourClose as LabourCloseResponse,
  type LabourCloseListItem,
  type Mechanic as MechanicResponse,
  type OpenJobSummary,
  type PercentMode,
  type ShopStatus,
} from '../contract';
import { handshake, mechanicLabourKeep, pocketPrefill } from '../money';
import {
  DrawerCount,
  Job,
  JobLine,
  LabourClose,
  Shop,
  runTransaction,
  type JobDocument,
  type JobLineDocument,
  type LabourCloseDocument,
} from '../database';
import { AppError, notFound } from '../common/app-error';
import { idOf, shopIdOf } from '../common/doc-id';
import { assertCanWrite, settleShopStatus } from '../common/shop-status';
import type { SaveLabourCloseDto } from './dto';

type DayFigures = {
  labourTotal: number;
  labourKeep: number;
  outsideHePaid: number;
  takeHome: number;
  pocketPrefilled: number;
  shopCash: number;
  jobIds: string[];
};

type CloseWrite = {
  status: string;
  percentMode: string;
  overrideBps: number | null;
  labourTotal: number;
  labourKeep: number;
  outsideHePaid: number;
  pocketPrefilled: number;
  pocketAdjusted: number | null;
  pocketDifference: number;
  direction: string;
  amount: number;
  sentence: string;
  jobIds: Types.ObjectId[];
};

/**
 * One mechanic's evening close. Open cars are listed and left out of the totals.
 * A lock does not change `Mechanic.balance` or the cars' cash marks.
 */
@Injectable()
export class ClosesService implements ClosePort {
  constructor(
    @Inject(getModelToken(LabourClose.name))
    private readonly closes: Model<LabourClose>,
    @Inject(getModelToken(Job.name))
    private readonly jobs: Model<Job>,
    @Inject(getModelToken(JobLine.name))
    private readonly lines: Model<JobLine>,
    @Inject(getModelToken(DrawerCount.name))
    private readonly drawers: Model<DrawerCount>,
    @Inject(getModelToken(Shop.name))
    private readonly shops: Model<Shop>,
    private readonly mechanics: MechanicsService,
    private readonly outside: OutsideReads,
  ) {}

  async listForDay(
    shopId: string,
    dayKey: string,
  ): Promise<LabourCloseListItem[]> {
    assertDayKey(dayKey);
    const mechanics = await this.mechanics.list(shopId);
    const byId = new Map(mechanics.map((mechanic) => [mechanic.id, mechanic]));
    const paid = await this.jobs.find({
      shopId: objectId(shopId),
      status: jobStatus.paid,
      dayKey,
      mechanicId: { $ne: null },
    });
    const stored = await this.closes.find({
      shopId: objectId(shopId),
      dayKey,
    });
    const ids = new Set<string>();
    for (const job of paid) {
      const id = shopIdOf(job.mechanicId);
      if (id) {
        ids.add(id);
      }
    }
    for (const close of stored) {
      const id = shopIdOf(close.mechanicId);
      if (id) {
        ids.add(id);
      }
    }

    const items: LabourCloseListItem[] = [];
    for (const id of ids) {
      const mechanic = byId.get(id);
      if (!mechanic) {
        continue;
      }
      const close =
        stored.find((row) => shopIdOf(row.mechanicId) === id) ?? null;
      const view = await this.assemble(shopId, mechanic, dayKey, close, null);
      items.push({
        mechanicId: mechanic.id,
        mechanicName: mechanic.name,
        status: view.status,
        sentence: view.sentence,
      });
    }
    items.sort((left, right) =>
      left.mechanicName.localeCompare(right.mechanicName),
    );
    return items;
  }

  async read(
    shopId: string,
    mechanicId: string,
    dayKey: string,
  ): Promise<LabourCloseResponse> {
    assertDayKey(dayKey);
    const mechanic = await this.mechanics.findForShop(shopId, mechanicId);
    const stored = await this.findClose(shopId, mechanicId, dayKey, null);
    return this.assemble(shopId, mechanic, dayKey, stored, null);
  }

  async save(
    shopId: string,
    mechanicId: string,
    dayKey: string,
    body: SaveLabourCloseDto,
  ): Promise<LabourCloseResponse> {
    assertDayKey(dayKey);
    assertRupees(body.pocketAdjusted);
    if (typeof body.lock !== 'boolean') {
      throw new AppError(400, null, 'Lock is required');
    }
    await this.requireWritable(shopId);
    const mechanic = await this.mechanics.findForShop(shopId, mechanicId);

    return runTransaction(async (session) => {
      await this.assertDayOpen(shopId, dayKey, session);
      const existing = await this.findClose(
        shopId,
        mechanicId,
        dayKey,
        session,
      );
      if (existing?.status === closeStatus.locked) {
        throw new AppError(409, 'CLOSE_LOCKED');
      }
      const override = chosenOverride(body, existing);
      const figures = await this.figures(
        shopId,
        mechanic.id,
        dayKey,
        override,
        session,
      );
      const hand = handshake(
        mechanic.name,
        figures.takeHome,
        body.pocketAdjusted,
      );
      const write: CloseWrite = {
        status: body.lock ? closeStatus.locked : closeStatus.preview,
        percentMode:
          override == null ? percentMode.snapshots : percentMode.override,
        overrideBps: override,
        labourTotal: figures.labourTotal,
        labourKeep: figures.labourKeep,
        outsideHePaid: figures.outsideHePaid,
        pocketPrefilled: figures.pocketPrefilled,
        pocketAdjusted: body.pocketAdjusted,
        pocketDifference: body.pocketAdjusted - figures.pocketPrefilled,
        direction: hand.direction,
        amount: hand.amount,
        sentence: hand.sentence,
        jobIds: figures.jobIds.map((id) => objectId(id)),
      };
      const doc = await this.store(
        shopId,
        mechanicId,
        dayKey,
        existing,
        write,
        session,
      );
      if (body.lock || existing) {
        await this.syncCloseIds(
          shopId,
          doc._id,
          figures.jobIds,
          body.lock,
          session,
        );
      }
      return this.assemble(shopId, mechanic, dayKey, doc, session);
    });
  }

  /**
   * Drawer count calls this. A mechanic with a paid car today must be locked.
   * Open cars and walk-in bills do not count.
   */
  async assertAllPaidMechanicsLocked(
    shopId: string,
    dayKey: string,
  ): Promise<void> {
    assertDayKey(dayKey);
    const paid = await this.jobs.find({
      shopId: objectId(shopId),
      status: jobStatus.paid,
      dayKey,
      mechanicId: { $ne: null },
    });
    const mechanicIds = [
      ...new Set(
        paid
          .map((job) => shopIdOf(job.mechanicId))
          .filter((id): id is string => id !== null),
      ),
    ];
    if (mechanicIds.length === 0) {
      return;
    }
    const locked = await this.closes.find({
      shopId: objectId(shopId),
      dayKey,
      status: closeStatus.locked,
      mechanicId: { $in: mechanicIds.map((id) => objectId(id)) },
    });
    const lockedIds = new Set(
      locked
        .map((close) => shopIdOf(close.mechanicId))
        .filter((id): id is string => id !== null),
    );
    if (mechanicIds.some((id) => !lockedIds.has(id))) {
      throw new AppError(409, 'MECHANICS_STILL_OPEN');
    }
  }

  /**
   * Payment corrections and later returns call this before they write the job.
   * The close document is updated here. Job `closeId` is cleared on the next
   * save, so this method does not write the job the caller is about to save.
   */
  async reopenIfLocked(jobId: string): Promise<void> {
    if (!Types.ObjectId.isValid(jobId)) {
      return;
    }
    const job = await this.jobs.findById(jobId);
    if (!job?.dayKey) {
      return;
    }
    const shopId = shopIdOf(job.shopId);
    const mechanicId = shopIdOf(job.mechanicId);
    if (!shopId || !mechanicId) {
      return;
    }
    await this.requireWritable(shopId);
    await this.assertDayOpen(shopId, job.dayKey, null);
    const close = await this.findClose(shopId, mechanicId, job.dayKey, null);
    if (!close || close.status !== closeStatus.locked) {
      return;
    }

    const mechanic = await this.mechanics.findForShop(shopId, mechanicId);
    const override = storedOverride(close);
    const figures = await this.figures(
      shopId,
      mechanicId,
      job.dayKey,
      override,
      null,
    );
    const pocket = close.pocketAdjusted ?? figures.pocketPrefilled;
    const hand = handshake(mechanic.name, figures.takeHome, pocket);
    close.previousSentences = [...close.previousSentences, close.sentence];
    applyWrite(close, {
      status: closeStatus.preview,
      percentMode:
        override == null ? percentMode.snapshots : percentMode.override,
      overrideBps: override,
      labourTotal: figures.labourTotal,
      labourKeep: figures.labourKeep,
      outsideHePaid: figures.outsideHePaid,
      pocketPrefilled: figures.pocketPrefilled,
      pocketAdjusted: close.pocketAdjusted,
      pocketDifference: pocket - figures.pocketPrefilled,
      direction: hand.direction,
      amount: hand.amount,
      sentence: hand.sentence,
      jobIds: figures.jobIds.map((id) => objectId(id)),
    });
    await close.save();
  }

  private async assemble(
    shopId: string,
    mechanic: MechanicResponse,
    dayKey: string,
    stored: LabourCloseDocument | null,
    session: ClientSession | null,
  ): Promise<LabourCloseResponse> {
    const openCars = await this.openCars(
      shopId,
      mechanic.id,
      mechanic.name,
      session,
    );
    if (stored?.status === closeStatus.locked) {
      const jobIds = idsOf(stored.jobIds);
      return closeResponse({
        id: idOf(stored),
        mechanic,
        dayKey,
        status: closeStatus.locked,
        percentMode: knownPercentMode(stored.percentMode),
        overrideBps: stored.overrideBps,
        labourTotal: stored.labourTotal,
        labourKeep: stored.labourKeep,
        outsideHePaid: stored.outsideHePaid,
        pocketPrefilled: stored.pocketPrefilled,
        pocketAdjusted: stored.pocketAdjusted,
        pocketDifference: stored.pocketDifference,
        direction: knownDirection(stored.direction),
        amount: stored.amount,
        sentence: stored.sentence,
        previousSentences: [...stored.previousSentences],
        shopCash: await this.shopCashOf(shopId, jobIds, session),
        openCars,
        jobIds,
      });
    }

    const override = stored ? storedOverride(stored) : null;
    const figures = await this.figures(
      shopId,
      mechanic.id,
      dayKey,
      override,
      session,
    );
    const pocketAdjusted = stored?.pocketAdjusted ?? null;
    const pocket = pocketAdjusted ?? figures.pocketPrefilled;
    const hand = handshake(mechanic.name, figures.takeHome, pocket);
    return closeResponse({
      id: stored ? idOf(stored) : null,
      mechanic,
      dayKey,
      status: closeStatus.preview,
      percentMode:
        override == null ? percentMode.snapshots : percentMode.override,
      overrideBps: override,
      labourTotal: figures.labourTotal,
      labourKeep: figures.labourKeep,
      outsideHePaid: figures.outsideHePaid,
      pocketPrefilled: figures.pocketPrefilled,
      pocketAdjusted,
      pocketDifference: pocket - figures.pocketPrefilled,
      direction: hand.direction,
      amount: hand.amount,
      sentence: hand.sentence,
      previousSentences: stored ? [...stored.previousSentences] : [],
      shopCash: figures.shopCash,
      openCars,
      jobIds: figures.jobIds,
    });
  }

  private async figures(
    shopId: string,
    mechanicId: string,
    dayKey: string,
    overrideBps: number | null,
    session: ClientSession | null,
  ): Promise<DayFigures> {
    const query = this.jobs
      .find({
        shopId: objectId(shopId),
        mechanicId: objectId(mechanicId),
        status: jobStatus.paid,
        dayKey,
      })
      .sort({ paidAt: 1, _id: 1 });
    const paid = session ? await query.session(session) : await query;
    let labourTotal = 0;
    let labourKeep = 0;
    let shopCash = 0;
    const cars: { cashShop: number; cashMechanic: number }[] = [];
    const jobIds: string[] = [];
    for (const job of paid) {
      labourTotal += job.labour;
      labourKeep += keepOf(job, overrideBps);
      shopCash += job.cashShop;
      jobIds.push(idOf(job));
      cars.push({ cashShop: job.cashShop, cashMechanic: job.cashMechanic });
    }
    const outsideHePaid = await this.outside.hePaidForMechanic(
      shopId,
      mechanicId,
      dayKey,
    );
    const pocketPrefilled = pocketPrefill(cars);
    return {
      labourTotal,
      labourKeep,
      outsideHePaid,
      takeHome: labourKeep + outsideHePaid,
      pocketPrefilled,
      shopCash,
      jobIds,
    };
  }

  private async openCars(
    shopId: string,
    mechanicId: string,
    mechanicName: string,
    session: ClientSession | null,
  ): Promise<OpenJobSummary[]> {
    const query = this.jobs
      .find({
        shopId: objectId(shopId),
        mechanicId: objectId(mechanicId),
        status: jobStatus.open,
      })
      .sort({ updatedAt: -1 });
    const jobs = session ? await query.session(session) : await query;
    if (jobs.length === 0) {
      return [];
    }
    const lineQuery = this.lines.find({
      shopId: objectId(shopId),
      jobId: { $in: jobs.map((job) => job._id) },
      deletedAt: null,
    });
    const lines = session ? await lineQuery.session(session) : await lineQuery;
    const byJob = new Map<string, JobLineDocument[]>();
    for (const line of lines) {
      const key = shopIdOf(line.jobId);
      if (!key) {
        continue;
      }
      const group = byJob.get(key);
      if (group) {
        group.push(line);
      } else {
        byJob.set(key, [line]);
      }
    }
    return jobs.map((job) => {
      const jobLines = byJob.get(idOf(job)) ?? [];
      return {
        id: idOf(job),
        plateDisplay: job.plateDisplay,
        mechanicId,
        mechanicName,
        itemCount: jobLines.reduce((sum, line) => sum + line.qty, 0),
        partsTotal: jobLines.reduce(
          (sum, line) => sum + (line.unitPrice ?? 0) * line.qty,
          0,
        ),
        updatedAt: job.updatedAt.toISOString(),
      };
    });
  }

  private async shopCashOf(
    shopId: string,
    jobIds: readonly string[],
    session: ClientSession | null,
  ): Promise<number> {
    if (jobIds.length === 0) {
      return 0;
    }
    const query = this.jobs.find({
      shopId: objectId(shopId),
      _id: { $in: jobIds },
    });
    const jobs = session ? await query.session(session) : await query;
    return jobs.reduce((sum, job) => sum + job.cashShop, 0);
  }

  private async findClose(
    shopId: string,
    mechanicId: string,
    dayKey: string,
    session: ClientSession | null,
  ): Promise<LabourCloseDocument | null> {
    const query = this.closes.findOne({
      shopId: objectId(shopId),
      mechanicId: objectId(mechanicId),
      dayKey,
    });
    return session ? query.session(session) : query;
  }

  private async store(
    shopId: string,
    mechanicId: string,
    dayKey: string,
    existing: LabourCloseDocument | null,
    write: CloseWrite,
    session: ClientSession,
  ): Promise<LabourCloseDocument> {
    if (existing) {
      applyWrite(existing, write);
      await existing.save({ session });
      return existing;
    }
    const created = await this.closes.create(
      [
        {
          shopId: objectId(shopId),
          mechanicId: objectId(mechanicId),
          dayKey,
          previousSentences: [],
          ...write,
        },
      ],
      { session },
    );
    const doc = created[0];
    if (!doc) {
      throw new Error('Close was not created');
    }
    return doc;
  }

  private async syncCloseIds(
    shopId: string,
    closeId: unknown,
    jobIds: readonly string[],
    lock: boolean,
    session: ClientSession,
  ): Promise<void> {
    const shop = objectId(shopId);
    if (!lock) {
      await this.jobs.updateMany(
        { shopId: shop, closeId },
        { $set: { closeId: null } },
        { session },
      );
      return;
    }
    if (jobIds.length > 0) {
      await this.jobs.updateMany(
        { shopId: shop, _id: { $in: jobIds } },
        { $set: { closeId } },
        { session },
      );
    }
    await this.jobs.updateMany(
      { shopId: shop, closeId, _id: { $nin: jobIds } },
      { $set: { closeId: null } },
      { session },
    );
  }

  private async assertDayOpen(
    shopId: string,
    dayKey: string,
    session: ClientSession | null,
  ): Promise<void> {
    const query = this.drawers.exists({
      shopId: objectId(shopId),
      dayKey,
    });
    const counted = session ? await query.session(session) : await query;
    if (counted) {
      throw new AppError(409, 'DAY_LOCKED');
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

function closeResponse(input: {
  id: string | null;
  mechanic: MechanicResponse;
  dayKey: string;
  status: CloseStatus;
  percentMode: PercentMode;
  overrideBps: number | null;
  labourTotal: number;
  labourKeep: number;
  outsideHePaid: number;
  pocketPrefilled: number;
  pocketAdjusted: number | null;
  pocketDifference: number;
  direction: HandshakeDirection;
  amount: number;
  sentence: string;
  previousSentences: string[];
  shopCash: number;
  openCars: OpenJobSummary[];
  jobIds: string[];
}): LabourCloseResponse {
  return {
    id: input.id,
    mechanicId: input.mechanic.id,
    mechanicName: input.mechanic.name,
    dayKey: input.dayKey,
    status: input.status,
    percentMode: input.percentMode,
    overrideBps: input.overrideBps,
    labourTotal: input.labourTotal,
    labourKeep: input.labourKeep,
    shopShare: input.labourTotal - input.labourKeep,
    outsideHePaid: input.outsideHePaid,
    takeHome: input.labourKeep + input.outsideHePaid,
    pocketPrefilled: input.pocketPrefilled,
    pocketAdjusted: input.pocketAdjusted,
    pocketDifference: input.pocketDifference,
    direction: input.direction,
    amount: input.amount,
    sentence: input.sentence,
    previousSentences: input.previousSentences,
    priorBalance: input.mechanic.balance,
    shopCash: input.shopCash,
    openCars: input.openCars,
    jobIds: input.jobIds,
  };
}

function applyWrite(doc: LabourCloseDocument, write: CloseWrite): void {
  doc.status = write.status;
  doc.percentMode = write.percentMode;
  doc.overrideBps = write.overrideBps;
  doc.labourTotal = write.labourTotal;
  doc.labourKeep = write.labourKeep;
  doc.outsideHePaid = write.outsideHePaid;
  doc.pocketPrefilled = write.pocketPrefilled;
  doc.pocketAdjusted = write.pocketAdjusted;
  doc.pocketDifference = write.pocketDifference;
  doc.direction = write.direction;
  doc.amount = write.amount;
  doc.sentence = write.sentence;
  doc.jobIds = write.jobIds;
}

function chosenOverride(
  body: SaveLabourCloseDto,
  existing: LabourCloseDocument | null,
): number | null {
  if (body.overrideBps === null) {
    return null;
  }
  if (body.overrideBps !== undefined) {
    assertBasisPoints(body.overrideBps);
    return body.overrideBps;
  }
  return existing ? storedOverride(existing) : null;
}

function storedOverride(close: LabourCloseDocument): number | null {
  if (close.percentMode !== percentMode.override || close.overrideBps == null) {
    return null;
  }
  return close.overrideBps;
}

function keepOf(job: JobDocument, overrideBps: number | null): number {
  const rate = overrideBps == null ? job.shopShareBpsSnapshot : overrideBps;
  if (rate == null) {
    return job.labour;
  }
  return mechanicLabourKeep(job.labour, rate);
}

function idsOf(values: readonly unknown[]): string[] {
  return values
    .map((value) => shopIdOf(value))
    .filter((id): id is string => id !== null);
}

function knownDirection(value: string): HandshakeDirection {
  if (value === 'gives' || value === 'pay' || value === 'even') {
    return value;
  }
  throw new Error('Close direction is not a known value');
}

function knownPercentMode(value: string): PercentMode {
  if (value === percentMode.snapshots || value === percentMode.override) {
    return value;
  }
  throw new Error('Close percent mode is not a known value');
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

function assertDayKey(dayKey: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) {
    throw new AppError(400, null, 'Day is required');
  }
}

function assertRupees(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new AppError(400, null, 'Amount must be an integer number of rupees');
  }
}

function assertBasisPoints(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0 || value > 10_000) {
    throw new AppError(
      400,
      null,
      'Percent must be basis points from 0 to 10000',
    );
  }
}

function objectId(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) {
    throw notFound();
  }
  return new Types.ObjectId(id);
}
