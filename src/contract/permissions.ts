import type { Role } from './common';

/**
 * One row of the PLAN.md permissions table.
 * `roles` are the roles that may do the action. Super admin is absent from shop actions.
 * Books access is not a row: it is a separate mode.
 */
export const permissions = [
  {
    action: 'Create or suspend a shop',
    roles: ['super_admin'],
  },
  {
    action: 'Create the first shop admin',
    roles: ['super_admin'],
  },
  {
    action: 'Products, cost, barcode, stock-in',
    roles: ['shop_admin'],
  },
  {
    action: "Set a mechanic's percent",
    roles: ['shop_admin'],
  },
  {
    action: 'Add or disable an operator',
    roles: ['shop_admin'],
  },
  {
    action: 'See parts profit and shop share',
    roles: ['shop_admin'],
  },
  {
    action: 'Open a car and add parts',
    roles: ['shop_admin', 'operator'],
  },
  {
    action: "Change this sale's price, down to cost",
    roles: ['shop_admin', 'operator'],
  },
  {
    action: 'Sell below cost, or void a bill',
    roles: ['shop_admin'],
  },
  {
    action: 'Mark who has this bill',
    roles: ['shop_admin', 'operator'],
  },
  {
    action: 'Add an outside part, with paid and charged',
    roles: ['shop_admin', 'operator'],
  },
  {
    action: 'See outside cost on a later lookup',
    roles: ['shop_admin'],
  },
  {
    action: 'Take payment, lookup phone or plate',
    roles: ['shop_admin', 'operator'],
  },
  {
    action: 'Return a part from today',
    roles: ['shop_admin', 'operator'],
  },
  {
    action: 'Change the pocket and close the labour',
    roles: ['shop_admin'],
  },
  {
    action: "Change today's percent before closing",
    roles: ['shop_admin'],
  },
  {
    action: 'Count the drawer and lock the day',
    roles: ['shop_admin'],
  },
  {
    action: 'See quantity on hand',
    roles: ['shop_admin', 'operator'],
  },
] as const satisfies readonly {
  action: string;
  roles: readonly Role[];
}[];

export type Permission = (typeof permissions)[number];

export type PermissionAction = Permission['action'];

export function rolesFor(action: PermissionAction): readonly Role[] {
  const row = permissions.find((entry) => entry.action === action);
  if (!row) {
    throw new Error(`Unknown permission action: ${action}`);
  }
  return row.roles;
}

export function mayPerform(role: Role, action: PermissionAction): boolean {
  return rolesFor(action).some((allowed) => allowed === role);
}
