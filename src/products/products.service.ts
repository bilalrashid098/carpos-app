import { randomInt } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  role,
  type OperatorProduct,
  type Product as ProductResponse,
  type Role,
} from '../contract';
import { Product, type ProductDocument } from '../database';
import { AppError, notFound } from '../common/app-error';
import { idOf } from '../common/doc-id';
import type {
  CreateProductDto,
  ProductSearchDto,
  UpdateProductDto,
} from './dto';

const BARCODE_ATTEMPTS = 5;

@Injectable()
export class ProductsService {
  constructor(
    @Inject(getModelToken(Product.name))
    private readonly products: Model<Product>,
  ) {}

  async create(
    shopId: string,
    body: CreateProductDto,
  ): Promise<ProductResponse> {
    const name = requiredText(body.name, 'Name');
    const unit = requiredText(body.unit, 'Unit');
    for (let attempt = 0; attempt < BARCODE_ATTEMPTS; attempt += 1) {
      try {
        const created = await this.products.create({
          shopId: objectId(shopId),
          name,
          catalogPrice: body.catalogPrice,
          cost: 0,
          qty: 0,
          unit,
          barcode: newBarcode(),
          active: true,
        });
        return toProduct(created);
      } catch (error) {
        if (!isDuplicateKey(error)) {
          throw error;
        }
      }
    }
    throw new AppError(409, null, 'Barcode is already in use');
  }

  async update(
    shopId: string,
    productId: string,
    body: UpdateProductDto,
  ): Promise<ProductResponse> {
    const product = await this.require(shopId, productId);
    if (body.name !== undefined) {
      product.name = requiredText(body.name, 'Name');
    }
    if (body.catalogPrice !== undefined) {
      product.catalogPrice = body.catalogPrice;
    }
    if (body.unit !== undefined) {
      product.unit = requiredText(body.unit, 'Unit');
    }
    if (body.active !== undefined) {
      product.active = body.active;
    }
    await product.save();
    return toProduct(product);
  }

  async search(
    shopId: string,
    query: ProductSearchDto,
    actor: Role,
  ): Promise<ProductResponse[] | OperatorProduct[]> {
    const operator = actor === role.operator;
    const barcode = query.barcode?.trim() ?? '';
    const rows = barcode
      ? await this.byBarcode(shopId, barcode, operator)
      : await this.byName(shopId, query.q, operator);
    return operator ? rows.map(toOperatorProduct) : rows.map(toProduct);
  }

  async label(
    shopId: string,
    productId: string,
  ): Promise<{ name: string; barcode: string }> {
    const product = await this.require(shopId, productId);
    return { name: product.name, barcode: product.barcode };
  }

  private async byBarcode(
    shopId: string,
    barcode: string,
    activeOnly: boolean,
  ): Promise<ProductDocument[]> {
    const row = await this.products.findOne({
      shopId: objectId(shopId),
      barcode,
      ...(activeOnly ? { active: true } : {}),
    });
    return row ? [row] : [];
  }

  private async byName(
    shopId: string,
    q: string | undefined,
    activeOnly: boolean,
  ): Promise<ProductDocument[]> {
    const rows = await this.products
      .find({
        shopId: objectId(shopId),
        ...(activeOnly ? { active: true } : {}),
      })
      .sort({ name: 1 });
    return rows.filter((row) => nameMatches(row.name, q));
  }

  private async require(
    shopId: string,
    productId: string,
  ): Promise<ProductDocument> {
    if (!Types.ObjectId.isValid(productId)) {
      throw notFound();
    }
    const product = await this.products.findOne({
      _id: productId,
      shopId: objectId(shopId),
    });
    if (!product) {
      throw notFound();
    }
    return product;
  }
}

/** Code 128 data. The browser prints the bars. Twelve digits, unique per shop. */
function newBarcode(): string {
  let code = String(randomInt(1, 10));
  for (let index = 1; index < 12; index += 1) {
    code += String(randomInt(0, 10));
  }
  return code;
}

function nameMatches(name: string, q: string | undefined): boolean {
  const text = q?.trim() ?? '';
  if (!text) {
    return true;
  }
  const haystack = name.toLowerCase();
  return text
    .toLowerCase()
    .split(/\s+/)
    .every((token) => haystack.includes(token));
}

function requiredText(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new AppError(400, null, `${label} is required`);
  }
  return trimmed;
}

function objectId(id: string): Types.ObjectId {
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

function toOperatorProduct(doc: ProductDocument): OperatorProduct {
  return {
    id: idOf(doc),
    name: doc.name,
    qty: doc.qty,
    sellPrice: doc.catalogPrice,
    unit: doc.unit,
    barcode: doc.barcode,
  };
}
