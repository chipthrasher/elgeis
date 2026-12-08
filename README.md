# Elgeis Map

## Developing

The site runs in Docker, driven by [Task](https://taskfile.dev). To start it (the frontend, the backend, Postgres, and [Mailpit](http://localhost:8025) to catch email):

```sh
cp .env.example .env
task dev
```

`task dev` pulls, restarts the site, and follows the logs (Ctrl-C stops following; the site keeps running). For one step at a time, add `DEV=1`: `task up DEV=1`, `task logs DEV=1` (`task logs DEV=1 -- backend` for one service), and `task down DEV=1`.

The site is at http://localhost:8080. When you save a frontend file, it rebuilds and open pages reload; when you save a backend file, the backend restarts. After changing `package.json`, run the command again so the images are rebuilt.

To sign in, create a test site admin (`admin@example.com`) and a test regular user (`user@example.com`):

```sh
docker compose exec backend node backend/seed.ts
```

They have no passwords: under "Sign in", choose "Email me a link" (or "Forgot password?" to set one) and open the email in Mailpit. To make a new account, sign up and open the confirmation email in Mailpit.

Map data lives in its own repo, [chipthrasher/elgeisdata](https://github.com/chipthrasher/elgeisdata): a folder per layer, each with a `layer.json` manifest plus one GeoJSON file per object. The backend clones it on first start and builds it into the static JSON the map loads.

### Checks

Linting and tests run on your machine, with Node 22.18 or newer (see `.nvmrc`):

```sh
npm install
npm run lint   # ESLint and TypeScript
npm test
npm run build  # bundle the frontend into dist/
```

Database tests are skipped unless `DATABASE_URL` points at a Postgres server where they can create throwaway databases, e.g. `DATABASE_URL=postgres://postgres:test@localhost:5432/postgres npm test`. Migrations live in `backend/migrations/` and run when the backend starts; `node backend/migrate.ts down` undoes the last one.

## Deploying

On the server, copy `.env.example` to `.env`, fill it in (see below), and start it:

```sh
task up
```

To update it, `git pull` and run `task down up logs`. `task logs` and `task down` work on their own too.

It serves plain HTTP on `HTTP_PORT`. To put it on the internet:

- **Use HTTPS.** Put it behind a reverse proxy or tunnel that terminates HTTPS, and set `SITE_URL` to the public `https://` address. Sign-in links and cookies are built from `SITE_URL`.
- **Pass on the client's address.** Have your proxy send `X-Forwarded-For` and `X-Forwarded-Proto`, and list its address in `TRUSTED_PROXIES`. Otherwise every visitor looks like your proxy, and rate limits lump them together. The default, `private_ranges`, trusts localhost and private networks.
- **Let the backend push the map data.** Put the private half of `elgeisdata`'s deploy key (one with write access) at `secrets/layers_deploy_key`, run `chmod 600 secrets/layers_deploy_key`, and set `LAYERS_REMOTE=git@github.com:chipthrasher/elgeisdata.git` in `.env`. The repo is cloned the first time the backend starts; if it already was over HTTPS, switch it with `docker compose exec backend git -C /data/repo remote set-url origin git@github.com:chipthrasher/elgeisdata.git`.
- **Set up SPF and DKIM** for the domain that sign-in email comes from, or it will land in spam.
- **Back up.** Approved map data is pushed to a git remote after every change. Copy the `backups` volume, which holds nightly Postgres dumps, off the machine regularly.
