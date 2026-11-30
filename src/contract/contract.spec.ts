import {
  apiRoutes,
  errorCodes,
  isErrorCode,
  rentPlan,
  shopStatus,
  type AdminHistoryPart,
  type AdminJobLine,
  type AdminOutsideLine,
  type HistoryForRole,
  type JobForRole,
  type OperatorHistoryRow,
  type OperatorJob,
  type OperatorOutsideLine,
  type OperatorProduct,
} from './index';

type ForbiddenKey =
  | 'cost'
  | 'profit'
  | 'shopShare'
  | 'shopShareBps'
  | 'shopShareBpsSnapshot'
  | 'outsidePaid'
  | 'paid'
  | 'outsideFrom'
  | 'from'
  | 'otherShop'
  | 'otherShopName';

type HasForbiddenKey<T> = T extends unknown
  ? [T] extends [readonly (infer Item)[]]
    ? HasForbiddenKey<Item>
    : [T] extends [object]
      ? Extract<keyof T, ForbiddenKey> extends never
        ? true extends {
            [K in keyof T]: HasForbiddenKey<T[K]>;
          }[keyof T]
          ? true
          : false
        : true
      : false
  : never;

type NoForbidden<T> = HasForbiddenKey<T> extends false ? true : never;

type Rejects<T> = NoForbidden<T> extends never ? true : never;

type Has<T, K extends PropertyKey> = K extends keyof T ? true : false;

describe('contract', () => {
  it('fails when a cost field is added to the operator job', () => {
    const operatorJob: NoForbidden<OperatorJob> = true;
    const operatorHistory: NoForbidden<OperatorHistoryRow> = true;
    const operatorOutside: NoForbidden<OperatorOutsideLine> = true;
    const operatorProduct: NoForbidden<OperatorProduct> = true;
    const operatorJobRole: NoForbidden<JobForRole<'operator'>> = true;
    const operatorHistoryRole: NoForbidden<HistoryForRole<'operator'>> = true;
    const rejectsNestedCost: Rejects<{ lines: Array<{ cost: number }> }> = true;
    const rejectsProfit: Rejects<{ profit: number }> = true;
    const rejectsShopShare: Rejects<{ shopShareBpsSnapshot: number }> = true;
    const rejectsOutsidePaid: Rejects<{ outsidePaid: number }> = true;
    const rejectsPaid: Rejects<{ paid: number }> = true;
    const rejectsFrom: Rejects<{ from: string }> = true;
    const rejectsOtherShop: Rejects<{
      lines: Array<{ outsideFrom: string }>;
    }> = true;

    expect(
      operatorJob &&
        operatorHistory &&
        operatorOutside &&
        operatorProduct &&
        operatorJobRole &&
        operatorHistoryRole &&
        rejectsNestedCost &&
        rejectsProfit &&
        rejectsShopShare &&
        rejectsOutsidePaid &&
        rejectsPaid &&
        rejectsFrom &&
        rejectsOtherShop,
    ).toBe(true);
  });

  it('keeps cost and shop fields on the admin payloads', () => {
    const stockCost: Has<
      Extract<AdminJobLine, { kind: 'stock' }>,
      'cost'
    > = true;
    const outsidePaid: Has<AdminOutsideLine, 'outsidePaid'> = true;
    const outsideFrom: Has<AdminOutsideLine, 'outsideFrom'> = true;
    const historyProfit: Has<AdminHistoryPart, 'profit'> = true;

    expect(stockCost && outsidePaid && outsideFrom && historyProfit).toBe(true);
  });

  it('matches the API paths frozen with the web contract', () => {
    expect(apiRoutes).toEqual({
      adminLogin: '/auth/admin/login',
      operatorLogin: '/auth/operator/login',
      logout: '/auth/logout',
      me: '/auth/me',
      shops: '/shops',
      shop: '/shops/:id',
      shopSuspend: '/shops/:id/suspend',
      shopReactivate: '/shops/:id/reactivate',
      shopMarkPaid: '/shops/:id/mark-paid',
      shopMarkOverdue: '/shops/:id/mark-overdue',
      shopAdmins: '/shops/:id/admins',
      shopBooks: '/shops/:id/books',
      shopBooksEnd: '/shops/:id/books/end',
      mechanics: '/mechanics',
      mechanic: '/mechanics/:id',
      operators: '/operators',
      operator: '/operators/:id',
      operatorPin: '/operators/:id/pin',
      products: '/products',
      product: '/products/:id',
      productLabel: '/products/:id/label',
      stockIns: '/stock-ins',
      jobs: '/jobs',
      job: '/jobs/:id',
      jobLines: '/jobs/:id/lines',
      jobLine: '/jobs/:id/lines/:lineId',
      jobPayment: '/jobs/:id/payment',
      jobLabour: '/jobs/:id/labour',
      returns: '/returns',
      voids: '/voids',
      history: '/history',
      closes: '/closes',
      close: '/closes/:mechanicId',
      drawer: '/drawer',
      today: '/reports/today',
      outsideLines: '/outside-lines',
      outsideLinesLastFrom: '/outside-lines/last-from',
      settings: '/settings',
    });

    for (const path of Object.values(apiRoutes)) {
      expect(path.startsWith('/api')).toBe(false);
    }
  });

  it('lists the error codes, shop statuses, and rent plans', () => {
    expect([...errorCodes]).toEqual([
      'NOT_IN_SHOP',
      'STOCK_SHORT',
      'BELOW_COST',
      'PLATE_OPEN',
      'DAY_LOCKED',
      'CLOSE_LOCKED',
      'SPLIT_MISMATCH',
      'LOGIN_LIMIT',
      'NEW_BILLS_STOPPED',
      'SHOP_SUSPENDED',
      'IDEMPOTENT_REPLAY',
      'PHONE_INVALID',
      'MECHANIC_REQUIRED',
      'COUNT_ALREADY_IN',
      'MECHANICS_STILL_OPEN',
      'SIDE_REQUIRED',
      'SIDE_EXHAUSTED',
      'PIN_TAKEN',
      'ALREADY_VOID',
      'RETURN_EXCEEDS_QTY',
    ]);
    expect(new Set(errorCodes).size).toBe(errorCodes.length);
    expect(isErrorCode('STOCK_SHORT')).toBe(true);
    expect(isErrorCode('NO_SUCH_CODE')).toBe(false);
    expect(Object.values(shopStatus)).toEqual([
      'trial',
      'active',
      'past_due',
      'suspended',
    ]);
    expect(Object.values(rentPlan)).toEqual(['monthly', 'yearly', 'intro']);
  });
});
