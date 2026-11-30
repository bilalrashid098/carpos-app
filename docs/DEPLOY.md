# Deploy

One VPS runs the API. MongoDB is Atlas in Mumbai. Chrome on the shop PC is the supported browser. Do not use Kubernetes.

## Process

Build on the VPS with pnpm, then run `node dist/main.js` (`pnpm start:prod`). Node 22 or newer. The process listens on `PORT`, or 3000 when `PORT` is unset. Routes sit under `/api`. Health is `GET /api/health`.

Set `NODE_ENV=production` on that process. Swagger at `/docs` stays off in production.

`docker-compose.yml` is the local MongoDB replica set (`rs0` on port 27017). It is not the production database and it is not a production orchestrator.

## Database

Atlas region: Mumbai. The cluster must be a replica set. Stock and payment use multi-document transactions. A standalone `mongod` fails those writes.

`MONGO_URI` is the Atlas connection string. Keep the replica-set parameter in the URI. The local example in `.env.example` is `mongodb://127.0.0.1:27017/carpos?replicaSet=rs0`.

Backups: turn on Atlas backup, or schedule `mongodump` against that URI and store the dump off the VPS. One of those is enough.

## Configuration

`.env.example` lists names only. Put real values in the VPS environment. Do not commit a filled-in `.env`.

| Name | Role |
|---|---|
| `MONGO_URI` | Atlas replica set. Required for a real database. |
| `COOKIE_SECRET` | Signs cookies. Use a long random string, not the example value. |
| `PORT` | Listen port. Defaults to 3000. |

## Browser

The counter is used in Chrome. Receipts and labels are browser prints. Other browsers are not supported.

## Rent

Public rent is Rs 5,000 per shop per month, or Rs 50,000 per shop per year. No setup fee. Three logins. Say it as one sentence: five thousand a month, fifty thousand for the year, no setup.

The app does not collect the rent. JazzCash, Easypaisa, or bank stays outside the product. Super admin marks a shop paid. There is no second public price.

## Sindh sales tax

Confirm the Sindh sales tax rate before the first rent invoice to a shop. That confirmation is for the rent invoice. It is not a line on the customer receipt. Receipts are not tax invoices.

## Left out of this deploy

No Kubernetes, no second service, no payment gateway, and no SMTP. Super admin sets a new admin password. The shop admin sets an operator PIN. Add error reporting when a shop is on the counter daily.
