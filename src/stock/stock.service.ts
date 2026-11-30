import { Inject, Injectable } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types, type ClientSession } from 'mongoose';
import type {
  Product as ProductResponse,
  StockIn,
  StockInResult,
} from '../contract';
import {
  Product,
  StockMovement,
  runTransaction,
  stockMovementReason,
  type ProductDocument,
  type StockMovementDocument,
} from '../database';
import { AppError, notFound } from '../common/app-error';
import { idOf } from '../common/doc-id';
import type { StockInDto } from './dto';

const restoreReasons = [
  stockMovementReason.return_line,
  stockMovementReason.delete_line,
  stockMovementReason.void,
] as const;

export type RestoreReason = (typeof restoreReasons)[number];

@Injectable()
export class StockService {
  constructor(
    @Inject(getModelToken(Product.name))
    private readonly products: Model<Product>,
    @Inject(getModelToken(StockMovement.name))
    private readonly movements: Model<StockMovement>,
  ) {}

  async receive(shopId: string, body: StockInDto): Promise<StockInResult> {
    assertQty(body.qty);
    return runTransaction(async (session) => {
      const product = await this.products.findOneAndUpdate(
        { _id: objectId(body.productId), shopId: objectId(shopId) },
        { $inc: { qty: body.qty }, $set: { cost: body.unitCost } },
        { returnDocument: 'after', session },
      );
      if (!product) {
        throw notFound();
      }
      const movement = new this.movements({
        shopId: product.shopId,
        productId: product._id,
        qtyDelta: body.qty,
        unitCost: body.unitCost,
        supplierName: supplierOf(body.supplierName),
        reason: stockMovementReason.stock_in,
        refType: 'product',
        refId: product._id,
      });
      await movement.save({ session });
      return {
        movement: toStockIn(movement),
        product: toProduct(product),
      };
    });
  }

  /** Takes units off the shelf. One of two parallel calls wins the last unit. */
  async issue(productId: string, qty: number): Promise<void> {
    assertQty(qty);
    const id = objectId(productId);
    await runTransaction(async (session) => {
      const product = await this.products.findOneAndUpdate(
        { _id: id, qty: { $gte: qty } },
        { $inc: { qty: -qty } },
        { returnDocument: 'after', session },
      );
      if (!product) {
        await this.assertExists(id, session);
        throw new AppError(409, 'STOCK_SHORT');
      }
      await this.writeMovement(
        product,
        -qty,
        stockMovementReason.issue,
        session,
      );
    });
  }

  /**
   * Puts units back. Defaults to a deleted line.
   * Returns and voids pass their own movement reason.
   */
  async restore(
    productId: string,
    qty: number,
    reason: RestoreReason = stockMovementReason.delete_line,
  ): Promise<void> {
    assertQty(qty);
    if (!restoreReasons.some((allowed) => allowed === reason)) {
      throw new AppError(400, null, 'Restore reason is not valid');
    }
    const id = objectId(productId);
    await runTransaction(async (session) => {
      const product = await this.products.findOneAndUpdate(
        { _id: id },
        { $inc: { qty } },
        { returnDocument: 'after', session },
      );
      if (!product) {
        throw notFound();
      }
      await this.writeMovement(product, qty, reason, session);
    });
  }

  private async assertExists(
    id: Types.ObjectId,
    session: ClientSession,
  ): Promise<void> {
    const exists = await this.products.exists({ _id: id }).session(session);
    if (!exists) {
      throw notFound();
    }
  }

  private async writeMovement(
    product: ProductDocument,
    qtyDelta: number,
    reason: string,
    session: ClientSession,
  ): Promise<void> {
    const movement = new this.movements({
      shopId: product.shopId,
      productId: product._id,
      qtyDelta,
      unitCost: product.cost,
      supplierName: null,
      reason,
      refType: 'product',
      refId: product._id,
    });
    await movement.save({ session });
  }
}

function assertQty(qty: number): void {
  if (!Number.isSafeInteger(qty) || qty < 1) {
    throw new AppError(400, null, 'Quantity is required');
  }
}

function supplierOf(name: string | undefined): string | null {
  const trimmed = name?.trim() ?? '';
  return trimmed ? trimmed : null;
}

function objectId(id: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) {
    throw notFound();
  }
  return new Types.ObjectId(id);
}

function toStockIn(doc: StockMovementDocument): StockIn {
  return {
    id: idOf(doc),
    productId: idOf({ _id: doc.productId }),
    qty: doc.qtyDelta,
    unitCost: doc.unitCost,
    supplierName: doc.supplierName,
  };
}

function toProduct(doc: ProductDocument): ProductResponse {
  return {
    id: idOf(doc),
    name: doc.name,
    catalogPrice: doc.catalogPrice,
    cost: doc.cost,
    qty: doc.qty,
    unit: doc.unit,
    barcode: doc.barcode,
    active: doc.active,
  };
}
