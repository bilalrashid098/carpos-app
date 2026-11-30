import type {
  BooksBanner,
  MeResponse,
  Role,
  SessionShop,
  SessionUser,
} from '../contract';

export type SessionState = {
  userId: string;
  role: Role;
  shopId: string | null;
  user: SessionUser;
  shop: SessionShop | null;
  books: BooksBanner | null;
};

export function toMe(session: SessionState): MeResponse {
  return {
    user: session.user,
    role: session.role,
    shop: session.shop,
    books: session.books,
  };
}
