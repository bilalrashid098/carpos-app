import { Inject, Injectable } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model, Types, type ClientSession } from 'mongoose';
import { InvalidPhoneError, phoneCanonical } from '../canonical';
import { AppError, notFound } from '../common/app-error';
import { idOf } from '../common/doc-id';
import { Customer, Shop, type CustomerDocument } from '../database';
import { settleShopWrite } from './shop-write';

export type CustomerView = {
  id: string;
  name: string;
  phone: string;
};

@Injectable()
export class CustomersService {
  constructor(
    @Inject(getModelToken(Customer.name))
    private readonly customers: Model<Customer>,
    @Inject(getModelToken(Shop.name))
    private readonly shops: Model<Shop>,
  ) {}

  async findByPhone(
    shopId: string,
    phone: string,
  ): Promise<CustomerView | null> {
    const canonical = requirePhone(phone);
    const customer = await this.customers.findOne({
      shopId: objectId(shopId),
      phoneCanonical: canonical,
    });
    return customer ? toView(customer) : null;
  }

  async rename(
    shopId: string,
    customerId: string,
    name: string,
  ): Promise<CustomerView> {
    await settleShopWrite(this.shops, shopId, false);
    const trimmed = name.trim();
    if (!trimmed) {
      throw new AppError(400, null, 'Name is required');
    }
    if (!Types.ObjectId.isValid(customerId)) {
      throw notFound();
    }
    const customer = await this.customers.findOneAndUpdate(
      { _id: customerId, shopId: objectId(shopId) },
      { $set: { name: trimmed } },
      { returnDocument: 'after' },
    );
    if (!customer) {
      throw notFound();
    }
    return toView(customer);
  }

  async findOrCreate(
    shopId: string,
    phone: string,
    name: string,
    session: ClientSession,
  ): Promise<CustomerDocument> {
    const canonical = requirePhone(phone);
    const existing = await this.customers
      .findOne({
        shopId: objectId(shopId),
        phoneCanonical: canonical,
      })
      .session(session);
    if (existing) {
      return existing;
    }
    try {
      const created = await this.customers.create(
        [
          {
            shopId: objectId(shopId),
            phoneCanonical: canonical,
            name,
          },
        ],
        { session },
      );
      const customer = created[0];
      if (!customer) {
        throw new Error('Customer was not created');
      }
      return customer;
    } catch (error) {
      if (!isDuplicateKey(error)) {
        throw error;
      }
      const raced = await this.customers
        .findOne({
          shopId: objectId(shopId),
          phoneCanonical: canonical,
        })
        .session(session);
      if (!raced) {
        throw error;
      }
      return raced;
    }
  }
}

export function requirePhone(phone: string): string {
  try {
    return phoneCanonical(phone);
  } catch (error) {
    if (error instanceof InvalidPhoneError) {
      throw new AppError(400, 'PHONE_INVALID');
    }
    throw error;
  }
}

function toView(customer: CustomerDocument): CustomerView {
  return {
    id: idOf(customer),
    name: customer.name,
    phone: customer.phoneCanonical,
  };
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
