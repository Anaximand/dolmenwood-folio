# Dolmenwood Folio

A self-hosted Owlbear Rodeo extension for trusted groups. Open the folio in a room to see your characters. Each room has separate characters and an encumbrance setting. The GM can read, edit and delete all sheets in that room, including those of offline players. No scene, separate account or access code is required.

## Test with GitHub Pages

The included GitHub Actions workflow builds the static version on pushes to `main`. GitHub runs the build, so you only need Git locally. The self-hosted version below uses SQLite and WebSockets separately.

**Use sample data in a test room.** The Pages version saves sheets in Owlbear's shared room metadata. Player and GM views are filtered in the interface. Anyone reading the underlying metadata can see all sheets. The entire room shares a 16 kB limit with other extensions. Use JSON export for backups and avoid simultaneous edits to the same sheet.

1. Create an [empty public repository](https://github.com/new) called `dolmenwood-folio`. Leave README, license and gitignore unselected.
2. Select **Settings → Pages → Build and deployment → Source → GitHub Actions**. If the empty repository hides the option, do this after the first push and rerun the workflow.
3. In the project folder run the following, replacing `YOUR_USERNAME` with your GitHub login.

```sh
git init -b main
git add .github/workflows/pages.yml .gitignore .containerignore Containerfile README.md index.html package.json tsconfig.json server.mjs store.mjs public scripts src test
git commit -m "Add Dolmenwood Folio and GitHub Pages test deployment"
git remote add origin https://github.com/YOUR_USERNAME/dolmenwood-folio.git
git push -u origin main
```

4. Open **Actions → Deploy Dolmenwood Folio**. When the run turns green, copy the install link from its summary. The URL typically looks like `https://YOUR_USERNAME.github.io/dolmenwood-folio/manifest.json`.
5. In your Owlbear profile choose **Add Extension**, paste the manifest link and enable **Dolmenwood Folio** in a new room. Open the spiral-carved standing stone icon to start. Try a second browser profile as a player. Only the GM sees all sheets in the UI.

### Storage and upgrades

The room storage counter estimates the UTF-8 size of all room metadata, including other extensions. Pages stores each character separately. It omits unchanged defaults, uses short inventory row IDs and applies lossless DEFLATE compression when it saves space. The amount saved depends on your items and notes. JSON exports remain readable.

Before upgrading, export important sheets. Have the group refresh the extension after deployment. Older versions cannot display the compact format. Existing sheets stay readable in the new version and convert individually on their next edit. Characters, ownership and inventory order are preserved. Internal item IDs may change. The SQLite server continues to use ordinary JSON.

## Run with Podman

```sh
podman build -t dolmenwood-folio .
podman run -d --name dolmenwood-folio \
  -p 127.0.0.1:3000:3000 -v folio-data:/app/data dolmenwood-folio
```

Open http://localhost:3000 to try the standalone GM preview. It uses a separate room named `local-preview`. The build downloads npm dependencies and runs the tests and type check. The named volume holds the SQLite database. Keep the volume when replacing the container. Stop the container before copying the whole data directory for a consistent backup.

### Run directly

Use Node.js 24 and npm.

```sh
npm install
npm test
npm run build
npm start
```

The server listens on port 3000 by default. Change it with `PORT`. Run from the project root. Repeat the build and restart after changing the frontend. The server serves only the built files from `dist` and the WebSocket endpoint at `/sync`.

## Connect Owlbear Rodeo

1. Serve the app at the root of a dedicated HTTPS hostname accessible to the whole group. Proxy WebSocket upgrades and allow the site to be embedded. A minimal Caddy configuration with DNS pointing to the host is shown below.
2. In Owlbear Rodeo's extension manager, add a custom extension using `https://folio.example.org/manifest.json`, replacing the hostname. Enable it for the room and open **Dolmenwood Folio** from the action bar.
3. The GM can choose the encumbrance method under **Manage sheets & room**. The default is Slots.
4. Players choose **+ Character** and switch between sheets with the selector. The GM sees characters grouped by player.

```caddyfile
folio.example.org {
    reverse_proxy 127.0.0.1:3000
}
```

**Access model.** The extension reads the room ID, player ID, display name and role from Owlbear. The server filters by room and owner using that information. Names are labels only. Returning with the same Owlbear ID restores your sheets. A new guest ID has a separate roster. Role changes reopen the folio with the new permissions. Wait for **Synced** before switching roles.

The server trusts the identity reported by the client. A modified client could claim a different ID or GM role and read or change sheets in a known room. Use this version for trusted groups and keep sensitive information out of sheets. A publicly reachable server does not independently verify room membership.

**Upgrading from code-based access.** Existing sheets remain in the database and are visible to the room GM. Legacy owners have no recorded Owlbear ID. To restore player ownership, export each old sheet as JSON and have its owner import it in the room. Keep a backup before removing old copies.

## During play

- **Overview** tracks identity, HP, abilities and prime ability choices. Class, kindred, advancement, saves, armour AC and special traits are entered manually. Set **Armour bulk** separately for Basic movement. Enter explicit armour and weapon rows for carrying calculations. Portraits use a remote HTTPS URL visible to the sheet's readers. Use a trusted image host.
- **Inventory** has three columns. Add a row, type a name, quantity and slots, then press Enter for another row. Drag the dotted handle or use **Move & details** to change location. Use this same inline section to set a bundle size, weight or category. Slots apply per started bundle. Weight applies to each unit. A pound is ten coins of weight.
- **Equipped** and **Stowed** track 10 and 16 slots respectively. Each backpack or sack individually rejects more than 10 slots. One backpack and two sacks are available. Each carried sack uses a hand. Dropped containers keep their contents. Items left behind and dropped containers do not affect movement or carried money. Zero-slot items still contribute weight. In Slots mode, exceeding the equipped or combined maximum stops movement. The slower of the two slot categories sets Speed.
- Use **+ Coins** for currency. Pick the denomination under **Move & details**. Each stack rounds up to one slot per 100 coins. Put small loose change in Zero slots when the GM allows it. **Basic** counts currency and items marked Treasure toward the 1,600-coin treasure limit. The significant treasure checkbox is a referee judgment. **Weight** optionally counts miscellaneous Gear as 100 coins collectively. Mark weapons and armour as Arms and valuables as Treasure so they remain separate.
- Ability and combat calculations use the entered base values and bonuses. The Speed adjustment on Overview applies after the load calculation. An overloaded character stays immobile. The rules reference is the Dolmenwood Player's Book, pp. 22–23 and 147–149.
- Wait for **Synced** before closing. A disconnected open editor keeps its draft in memory and reconnects. If someone changed the sheet, export your draft or save a personal copy before reloading. Closing the page loses unsaved edits. JSON imports create new sheets under the importing account. Keep sheets below 500 KB.

## Verification

Run `npm test` for rules, SQLite isolation, persistence and simulated synchronization. Run `npm run build` for the frontend type check and production bundle.

For a live smoke test, open a GM and two players in separate browser profiles in the same room. Create two sheets under one player and one under the other. Check the GM sees all three and each player sees only their own. Edit HP from the GM view, reconnect the player and confirm the saved value. Fill a backpack to 10, attempt another item, then add six slots to a sack. Check Speed 10, drop the sack and check Speed 40 with no equipped items. Switch methods, resize the panel and check both themes. Try keyboard entry, item moves, duplicate, JSON round-trip and deletion using temporary sheets.
