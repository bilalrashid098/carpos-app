import { Inject, Injectable } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types, type ClientSession } from 'mongoose';
import { karachiDay } from '../canonical';
import { idOf } from '../common/doc-id';
import { AppError, notFound } from '../common/app-error';
import {
  role,
  type Mechanic as MechanicResponse,
  type Role,
} from '../contract';
import {
  BalanceLedger,
  Mechanic,
  balanceReason,
  runTransaction,
  type MechanicDocument,
} from '../database';

/**
 * Standing percent and the mechanic's balance.
 * A labour close does not call `setOpeningBalance` or `adjust`.
 * Changing `shopShareBps` stores the new standing percent and leaves bills alone.
 */
@Injectable()
export class MechanicsService {
  constructor(
    @Inject(getModelToken(Mechanic.name))
    private readonly mechanics: Model<Mechanic>,
    @Inject(getModelToken(BalanceLedger.name))
    private readonly ledger: Model<BalanceLedger>,
  ) {}

  list(shopId: string): Promise<MechanicResponse[]>;
  list(
    shopId: string,
    actor: Role,
  ): Promise<MechanicResponse[] | OperatorMechanicListItem[]>;
  async list(
    shopId: string,
    actor?: Role,
  ): Promise<MechanicResponse[] | OperatorMechanicListItem[]> {
    const rows = await this.mechanics.find({ shopId }).sort({ name: 1 }).exec();
    if (actor === role.operator) {
      return rows.map(toOperatorListItem);
    }
    return rows.map(toMechanic);
  }

  /** The mechanic in this shop. Another shop's id is 404. */
  async findForShop(
    shopId: string,
    mechanicId: string,
  ): Promise<MechanicResponse> {
    return toMechanic(await this.requireInShop(shopId, mechanicId));
  }

  async create(
    shopId: string,
    input: { name: string; shopShareBps: number },
  ): Promise<MechanicResponse> {
    const name = requireName(input.name);
    assertBasisPoints(input.shopShareBps);
    const created = await this.mechanics.create({
      shopId,
      name,
      shopShareBps: input.shopShareBps,
      active: true,
      balance: 0,
    });
    return toMechanic(created);
  }

  async update(
    shopId: string,
    mechanicId: string,
    input: { name?: string; shopShareBps?: number; active?: boolean },
  ): Promise<MechanicResponse> {
    const mechanic = await this.requireInShop(shopId, mechanicId);
    if (input.name != null) {
      mechanic.name = requireName(input.name);
    }
    if (input.shopShareBps != null) {
      assertBasisPoints(input.shopShareBps);
      mechanic.shopShareBps = input.shopShareBps;
    }
    if (input.active != null) {
      mechanic.active = input.active;
    }
    await mechanic.save();
    return toMechanic(mechanic);
  }

  /** Sets the opening figure once. Later changes go through `adjust`. */
  async setOpeningBalance(
    shopId: string,
    mechanicId: string,
    amount: number,
    userId: string,
  ): Promise<MechanicResponse> {
    assertIntegerRupees(amount);
    assertUserId(userId);
    return runTransaction(async (session) => {
      const mechanic = await this.requireInShop(shopId, mechanicId, session);
      const existing = await this.ledger
        .exists({ shopId, mechanicId })
        .session(session);
      if (existing) {
        throw new AppError(409, null, 'Opening balance is already set');
      }
      mechanic.balance = amount;
      await mechanic.save({ session });
      await this.ledger.create(
        [
          {
            shopId,
            mechanicId,
            dayKey: karachiDay(new Date()),
            amount,
            reason: balanceReason.opening,
            note: null,
            userId,
          },
        ],
        { session },
      );
      return toMechanic(mechanic);
    });
  }

  /** Adds a signed rupee adjustment and a ledger line. Does not touch bills. */
  async adjust(
    shopId: string,
    mechanicId: string,
    amount: number,
    userId: string,
    note?: string | null,
  ): Promise<MechanicResponse> {
    assertIntegerRupees(amount);
    if (amount === 0) {
      throw new AppError(400, null, 'Adjustment must not be zero');
    }
    assertUserId(userId);
    const storedNote = note?.trim() ? note.trim() : null;
    return runTransaction(async (session) => {
      const mechanic = await this.requireInShop(shopId, mechanicId, session);
      mechanic.balance += amount;
      await mechanic.save({ session });
      await this.ledger.create(
        [
          {
            shopId,
            mechanicId,
            dayKey: karachiDay(new Date()),
            amount,
            reason: balanceReason.adjustment,
            note: storedNote,
            userId,
          },
        ],
        { session },
      );
      return toMechanic(mechanic);
    });
  }

  private async requireInShop(
    shopId: string,
    mechanicId: string,
    session?: ClientSession,
  ): Promise<MechanicDocument> {
    if (!Types.ObjectId.isValid(mechanicId)) {
      throw notFound();
    }
    const query = this.mechanics.findOne({ _id: mechanicId, shopId });
    if (session) {
      query.session(session);
    }
    const mechanic = await query.exec();
    if (!mechanic) {
      throw notFound();
    }
    return mechanic;
  }
}

function requireName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new AppError(400, null, 'Name is required');
  }
  return trimmed;
}

function assertBasisPoints(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0 || value > 10_000) {
    throw new AppError(
      400,
      null,
      'shopShareBps must be an integer from 0 to 10000',
    );
  }
}

function assertIntegerRupees(amount: number): void {
  if (!Number.isSafeInteger(amount)) {
    throw new AppError(400, null, 'Amount must be an integer number of rupees');
  }
}

function assertUserId(value: string): void {
  if (!Types.ObjectId.isValid(value)) {
    throw new AppError(400, null, 'User id is not valid');
  }
}

type OperatorMechanicListItem = Omit<MechanicResponse, 'shopShareBps'>;

function toMechanic(doc: MechanicDocument): MechanicResponse {
  return {
    id: idOf(doc),
    name: doc.name,
    shopShareBps: doc.shopShareBps,
    active: doc.active,
    balance: doc.balance,
  };
}

function toOperatorListItem(doc: MechanicDocument): OperatorMechanicListItem {
  return {
    id: idOf(doc),
    name: doc.name,
    active: doc.active,
    balance: doc.balance,
  };
}
