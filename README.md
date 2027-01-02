# Lux Trainingsplaner

Plans quadball trainings: exercise cards, a planner that suggests a full training, and a shared
calendar for all trainers. The interface is German and can be switched to English.

It runs on Cloudflare's free plan: a static React app, a small API (Worker) and a database (D1).
The planner itself runs in the browser.

## Going live (once)

You need Node.js 24, a Cloudflare account and this repository on your computer (`npm ci`).

1. **Log in to Cloudflare:** `npx wrangler login`
2. **Create the database** (the EU restriction cannot be added later):
   `npx wrangler d1 create lux-training --jurisdiction=eu`
   Copy the `database_id` it prints into `wrangler.jsonc`. The ID is not a secret.
3. **Create tables and starter cards:** `npm run db:migrate`
4. **Deploy:** `npm run deploy`
5. **Set the two secrets.** Until both exist, the app refuses every login.
   - `npx wrangler secret put TEAM_PASSWORD` – the password for the trainers. Use a long one, for
     example four random words: the login page is public.
   - `npx wrangler secret put SESSION_SECRET` – any long random text. Nobody has to remember it.
6. **Connect GitHub:** in the Cloudflare dashboard open the Worker `lux-training-planer`, then
   *Settings → Build*, and connect this repository.
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy`

   From then on every push to `main` is deployed.

## Everyday tasks

| Task | How |
|---|---|
| Change the password, remove a former trainer | `npx wrangler secret put TEAM_PASSWORD`. Everyone is logged out and needs the new password. |
| Change the database structure | Add a file to `migrations/` and run `npm run db:migrate` **before** pushing code that needs it. The automatic deployment does not touch the database. |
| Back up all data | `npx wrangler d1 export lux-training --remote --output=backup.sql`. Do not commit the file. |

## Development

```sh
npm ci
cp .dev.vars.example .dev.vars   # local password: local-password
npm run db:local                 # local database with the starter cards
npm run dev
npm test
```

| Folder | Content |
|---|---|
| `shared/` | Data types and pure logic: planner, plan checks, materials, recurring dates |
| `worker/` | API, login and sessions |
| `src/` | Interface; texts are in `src/i18n/` |
| `migrations/` | Database structure and starter cards |
| `tests/` | Unit tests, and API tests in the Workers runtime with a local database |

## How the planner decides

- Order: warm-up → agility → relay → throwing → game → split training → main part → game →
  finisher → feedback. Blocks with 0 minutes are left out.
- Tags on a card apply always or optionally. An excluded tag only removes cards that always have it.
- In split training, chasers, beaters and seekers only get cards that do not always have another
  position's tag.
- The last game is the card marked as real quadball whenever it fits. This can be switched off.
- The combined group seeker + beater gets cards that have both tags. Cards that always have the
  seeker tag are excluded by default; a split group always gets cards with its own tags.
- Cards marked as preparation for body contact are only used directly before an exercise that always
  has that tag.
- Tag, number of people and intensity limits are never violated. If nothing fits, the block stays
  empty and says why.
- Tactical complexity never drops from the throwing warm-up to the final game. The early game and
  exercises that match the focus are exempt.
- In the main part it avoids three or more exercises in a row on the same level, unless the only
  other way would be a drop in complexity.
- If there are too few cards, it first stretches durations, then repeats an exercise, then allows a
  drop in complexity. Each compromise is shown on the block.
- Trainers can add, rename and remove tags. Tags the planner needs can only be renamed.
- Cards tagged warm-up, agility, relay, throwing warm-up (Einwerfen), game or finisher have their own blocks. They appear
  in the main part only if their tag is in focus.
- Materials are the highest number needed at any one time. Parallel groups are added together.

## Address

The app is a Worker, whose own address contains the account name. The small Pages project in
`address/` passes every request on to it and provides <https://lux-training-planer.pages.dev>.
It only has to be deployed again if something in that folder changes. Copy the folder to a place
outside this repository first (Wrangler otherwise mixes it up with the app), then run
`npx wrangler pages deploy --branch=main` in the copy.
