import type { HandshakeDirection as MoneyHandshakeDirection } from '../money';

/** Integer rupees. */
export type Rupees = number;

/** Shop share in basis points. 30% is 3000. */
export type BasisPoints = number;

/** Mongo id as JSON. */
export type Id = string;

/** `YYYY-MM-DD` in Asia/Karachi. */
export type DayKey = string;

/** UTC instant as ISO-8601. */
export type IsoInstant = string;

export const shopStatus = {
  trial: 'trial',
  active: 'active',
  past_due: 'past_due',
  suspended: 'suspended',
} as const;

export type ShopStatus = (typeof shopStatus)[keyof typeof shopStatus];

export const rentPlan = {
  monthly: 'monthly',
  yearly: 'yearly',
  intro: 'intro',
} as const;

export type RentPlan = (typeof rentPlan)[keyof typeof rentPlan];

export const role = {
  super_admin: 'super_admin',
  shop_admin: 'shop_admin',
  operator: 'operator',
} as const;

export type Role = (typeof role)[keyof typeof role];

export const jobStatus = {
  open: 'open',
  paid: 'paid',
  void: 'void',
} as const;

export type JobStatus = (typeof jobStatus)[keyof typeof jobStatus];

export const lineKind = {
  stock: 'stock',
  outside: 'outside',
} as const;

export type LineKind = (typeof lineKind)[keyof typeof lineKind];

export const outsidePaidBy = {
  shop: 'shop',
  mechanic: 'mechanic',
} as const;

export type OutsidePaidBy = (typeof outsidePaidBy)[keyof typeof outsidePaidBy];

export const cashSide = {
  shop: 'shop',
  mechanic: 'mechanic',
} as const;

export type CashSide = (typeof cashSide)[keyof typeof cashSide];

export const closeStatus = {
  preview: 'preview',
  locked: 'locked',
} as const;

export type CloseStatus = (typeof closeStatus)[keyof typeof closeStatus];

export const percentMode = {
  snapshots: 'snapshots',
  override: 'override',
} as const;

export type PercentMode = (typeof percentMode)[keyof typeof percentMode];

export const handshakeDirection = {
  gives: 'gives',
  pay: 'pay',
  even: 'even',
} as const satisfies Record<MoneyHandshakeDirection, MoneyHandshakeDirection>;

export type HandshakeDirection = MoneyHandshakeDirection;

export const returnMode = {
  in_place: 'in_place',
  later: 'later',
} as const;

export type ReturnMode = (typeof returnMode)[keyof typeof returnMode];
