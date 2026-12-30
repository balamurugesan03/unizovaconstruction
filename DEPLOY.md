# Deploying to https://unizova.com/construction

The app runs as **one Node process** (API + built React app) on port **5055**, served under the `/construction` sub-path
(`BASE_PATH=/construction` in `server/.env`, `VITE_BASE_PATH=/construction/` in `client/.env.production`).
Nginx proxies `https://unizova.com/construction/` to it.

| Item | Value |
|---|---|
| Repo | https://github.com/balamurugesan03/unizova-erp |
| Folder on server | `/var/www/unizova-cms` |
| PM2 app name | `unizova-cms` |
| Port | `5055` |
| Database | `unizova` |

These are deliberately different from any other app on the same server (e.g. unixova.com) so the two never clash.

## 1. Server prerequisites (Ubuntu VPS)

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs git
sudo npm i -g pm2
```
MongoDB: install MongoDB 7/8 on the server, or use a **MongoDB Atlas** connection string.
Recommended: run it as a replica set (Atlas already is one). Goods receipt, billing, settlements and similar steps then save
completely or not at all. On a single server: add `replication: { replSetName: rs0 }` to `mongod.conf`, restart, run
`rs.initiate()` once in `mongosh` and use `MONGO_URI=mongodb://127.0.0.1:27017/<db>?replicaSet=rs0`. Without it the app works the same, without that protection.

DNS: `unizova.com` and `www.unizova.com` A-records must point to this server's IP.

## 2. First deploy

```bash
cd /var/www
git clone https://github.com/balamurugesan03/unizova-erp.git unizova-cms && cd unizova-cms

cp deploy/.env.production.example server/.env
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # paste as JWT_SECRET
nano server/.env                                                             # set JWT_SECRET, MONGO_URI

npm --prefix server ci --omit=dev
npm --prefix client ci && npm --prefix client run build
npm --prefix admin ci && npm --prefix admin run build          # Super Admin panel -> /construction/admin/

pm2 start ecosystem.config.cjs && pm2 save && pm2 startup     # auto-start on reboot
curl http://127.0.0.1:5055/construction/api/health                     # -> {"ok":true,"db":true}
```

Multi-company setup (run once, then on every deploy — `deploy.sh` does it; safe to re-run):
```bash
npm --prefix server run migrate                                  # links existing data to the first company (UZ-0001)
npm --prefix server run platform-admin -- you@unizova.com "StrongPass" "Your Name"   # Super Admin panel login
```
Then open **https://unizova.com/construction/admin/** to create client companies, their logins, plans and payments.

The first company Super Admin must exist in the database. If you copied an old database that has demo data, clear it
(keeps Super Admin logins only, then change that password in the app):
```bash
cd server && NODE_ENV=production node src/reset.js --force
```

## 3. Nginx

```bash
sudo cp deploy/nginx-unizova-cms.conf /etc/nginx/sites-available/unizova.com
sudo ln -s /etc/nginx/sites-available/unizova.com /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d unizova.com -d www.unizova.com           # HTTPS
```
If an `unizova.com` server block already exists, paste only the `location` blocks into it. The `socket.io` block is needed for
live updates and chat; the `data/restore` block allows large backup files. **After an update from an older version, copy these two new blocks too.**

Open **https://unizova.com/construction/**

## 4. Updates

```bash
cd /var/www/unizova-cms && bash deploy/deploy.sh
```

## Troubleshooting: /construction opens unixova.com (or another site)

- `grep -rn "unizova" /etc/nginx/sites-enabled/` — no match means nginx has no block for this domain
  and is answering with its default site. Do step 3.
- `pm2 ls` — make sure `unizova-cms` is online and not sharing a port with the other app
  (`sudo ss -ltnp | grep 5055` should show only this app).
- After fixing, clear the browser cache / unregister the old service worker (DevTools → Application → Service workers),
  because the installed PWA can keep showing the old site.

## Production checklist
- [ ] Strong `JWT_SECRET` (server refuses to start in production with the placeholder)
- [ ] Change the Super Admin password; create real users in **Users & Roles**
- [ ] Set company name / GSTIN / bank details in **Settings** (printed on quotations & invoices)
- [ ] Back up MongoDB (`mongodump`) and the `server/uploads/` folder regularly
- [ ] MongoDB not exposed to the internet (bind 127.0.0.1 or use Atlas IP allow-list)
