import type { Id, Role, Rupees } from './common';

export type Product = {
  id: Id;
  name: string;
  catalogPrice: Rupees;
  cost: Rupees;
  qty: number;
  unit: string;
  barcode: string;
  active: boolean;
};

export type OperatorProduct = {
  id: Id;
  name: string;
  qty: number;
  sellPrice: Rupees;
  unit: string;
  barcode: string;
};

export type ProductForRole<R extends Role> = R extends 'operator'
  ? OperatorProduct
  : Product;

export type CreateProductRequest = {
  name: string;
  catalogPrice: Rupees;
  unit: string;
};

export type UpdateProductRequest = {
  name?: string;
  catalogPrice?: Rupees;
  unit?: string;
  active?: boolean;
};

export type ProductSearchQuery = {
  q?: string;
  barcode?: string;
};

export type StockInRequest = {
  productId: Id;
  qty: number;
  unitCost: Rupees;
  supplierName?: string;
};

export type StockIn = {
  id: Id;
  productId: Id;
  qty: number;
  unitCost: Rupees;
  supplierName: string | null;
};

export type StockInResult = {
  movement: StockIn;
  product: Product;
};

export type BarcodeLabel = {
  name: string;
  barcode: string;
};
