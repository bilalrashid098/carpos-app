import { Model, Types } from 'mongoose';
import {
  assertCanWrite,
  assertCanWriteBill,
  settleShopStatus,
} from '../common/shop-status';
import { notFound } from '../common/app-error';
import { shopStatus, type ShopStatus } from '../contract';
import { Shop } from '../database';

export async function settleShopWrite(
  shops: Model<Shop>,
  shopId: string,
  bill: boolean,
): Promise<void> {
  if (!Types.ObjectId.isValid(shopId)) {
    throw notFound();
  }
  const shop = await shops.findById(shopId);
  if (!shop) {
    throw notFound();
  }
  const status = knownStatus(shop.status);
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
    return;
  }
  assertCanWrite({ status: next });
}

function knownStatus(status: string): ShopStatus {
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
