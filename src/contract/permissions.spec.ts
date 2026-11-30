import {
  mayPerform,
  permissions,
  role,
  type PermissionAction,
  type Role,
} from './index';

/**
 * Research names each row once. PLAN.md keeps the same row and shortens two labels.
 * The fixture stores the PLAN.md label.
 */
const researchActions = [
  'Create or suspend a shop',
  'Create the first shop admin',
  'Products, cost, barcode, stock-in',
  "Set a mechanic's percent",
  'Add or disable an operator',
  'See parts profit and shop share',
  'Open a car and add parts',
  "Change this sale's price, down to cost",
  'Sell below cost, or void an old bill',
  'Mark who has this bill',
  'Add an outside part, with paid and charged',
  'See outside cost on a later lookup',
  'Take payment, lookup phone or plate',
  'Return a part from today',
  'Change the pocket total and close the labour',
  "Change today's percent before closing",
  'Count the drawer and lock the day',
  'See quantity on hand',
] as const;

const planLabel = {
  'Create or suspend a shop': 'Create or suspend a shop',
  'Create the first shop admin': 'Create the first shop admin',
  'Products, cost, barcode, stock-in': 'Products, cost, barcode, stock-in',
  "Set a mechanic's percent": "Set a mechanic's percent",
  'Add or disable an operator': 'Add or disable an operator',
  'See parts profit and shop share': 'See parts profit and shop share',
  'Open a car and add parts': 'Open a car and add parts',
  "Change this sale's price, down to cost":
    "Change this sale's price, down to cost",
  'Sell below cost, or void an old bill': 'Sell below cost, or void a bill',
  'Mark who has this bill': 'Mark who has this bill',
  'Add an outside part, with paid and charged':
    'Add an outside part, with paid and charged',
  'See outside cost on a later lookup': 'See outside cost on a later lookup',
  'Take payment, lookup phone or plate': 'Take payment, lookup phone or plate',
  'Return a part from today': 'Return a part from today',
  'Change the pocket total and close the labour':
    'Change the pocket and close the labour',
  "Change today's percent before closing":
    "Change today's percent before closing",
  'Count the drawer and lock the day': 'Count the drawer and lock the day',
  'See quantity on hand': 'See quantity on hand',
} as const satisfies Record<(typeof researchActions)[number], PermissionAction>;

const allowed: Record<PermissionAction, readonly Role[]> = {
  'Create or suspend a shop': [role.super_admin],
  'Create the first shop admin': [role.super_admin],
  'Products, cost, barcode, stock-in': [role.shop_admin],
  "Set a mechanic's percent": [role.shop_admin],
  'Add or disable an operator': [role.shop_admin],
  'See parts profit and shop share': [role.shop_admin],
  'Open a car and add parts': [role.shop_admin, role.operator],
  "Change this sale's price, down to cost": [role.shop_admin, role.operator],
  'Sell below cost, or void a bill': [role.shop_admin],
  'Mark who has this bill': [role.shop_admin, role.operator],
  'Add an outside part, with paid and charged': [
    role.shop_admin,
    role.operator,
  ],
  'See outside cost on a later lookup': [role.shop_admin],
  'Take payment, lookup phone or plate': [role.shop_admin, role.operator],
  'Return a part from today': [role.shop_admin, role.operator],
  'Change the pocket and close the labour': [role.shop_admin],
  "Change today's percent before closing": [role.shop_admin],
  'Count the drawer and lock the day': [role.shop_admin],
  'See quantity on hand': [role.shop_admin, role.operator],
};

const superAdminActions = new Set<PermissionAction>([
  'Create or suspend a shop',
  'Create the first shop admin',
]);

describe('permissions', () => {
  it('has every research action exactly once', () => {
    expect(new Set(researchActions).size).toBe(researchActions.length);
    expect(permissions.map((row) => row.action)).toEqual(
      researchActions.map((research) => planLabel[research]),
    );
  });

  it('names the roles that may do each action', () => {
    for (const row of permissions) {
      expect([...row.roles]).toEqual(allowed[row.action]);
      for (const current of Object.values(role)) {
        expect(mayPerform(current, row.action)).toBe(
          allowed[row.action].includes(current),
        );
      }
    }
  });

  it('leaves super admin off shop actions and does not grant books', () => {
    for (const row of permissions) {
      if (!superAdminActions.has(row.action)) {
        expect(row.roles).not.toContain(role.super_admin);
        expect(mayPerform(role.super_admin, row.action)).toBe(false);
      }
    }

    expect(
      permissions.some((row) => row.action.toLowerCase().includes('book')),
    ).toBe(false);
  });
});
