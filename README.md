# Elgeis Map

## Develop

```sh
cp .env.example .env
task dev
```

The site is at http://localhost:8080.

The dev site does not send real emails. Instead, emails go to Mailpit on [localhost:8025](http://localhost:8025).

The dev site DOES use the real map data at [chipthrasher/elgeisdata](https://github.com/chipthrasher/elgeisdata). Be careful. If you change the schema, it will change locally. Idea: the dev site uses a specified branch of this repo that does not mess with main.

The site

## Deploy

On the server, copy `.env.example` to `.env`, fill it in, and start it:

```sh
task up logs
```

To update it:
```sh
git pull && task down up logs
```

The backend pulls in edits made to the data repo every 5 minutes. To pull them in now, run `task pull` (`task pull DEV=1` for the dev site).

This is built to run behind a Cloudflare tunnel, which handles all the HTTPS side.

Make sure `SITE_URL` is configured to the public `https://` address.

It serves plain HTTP on `HTTP_PORT`. To put it on the internet:

To specify a data repo:
1. Set `LAYERS_REMOTE` in `.env` to a Git URL like `git@github.com:chipthrasher/elgeisdata.git`
2. Make a deploy key that has write/push access. Put the private key in `secrets/layers_deploy_key`
3. Run `chmod 600 secrets/layers_deploy_key` and make sure `LAYERS_REMOTE` 

Other tips:
- **Set up SPF and DKIM** for the domain that sign-in email comes from, or it will land in spam.
- **Back up.** Copy the `backups` volume, which holds nightly Postgres dumps, off the machine regularly.
