# stockflow-lib

Une librairie TypeScript simple et professionnelle pour gérer vos stocks (PME/TPE), même si vous n’êtes pas expert·e en supply chain.

Points forts:
- Lots (batches), emplacements (bins), entrepôts, réservations, transferts
- Valorisation FIFO, LIFO, Coût moyen pondéré (WA) et FEFO (périssables)
- UoM (unités de mesure) avec conversions (ex: 1 boîte = 10 pièces)
- Coûts additionnels (landed costs) et revalorisation
- RMA (retours) et quarantaine
- Journal d’audit des mouvements, snapshots, seuils de réappro
- Event Bus et système de notifications (incl. e-mail)

---

## 1. Installation

Prérequis: Node 18+, npm.

```bash
npm install
```

Scripts utiles:
- `npm run test`: exécute les tests (couv. 100% lignes/fonctions)
- `npm run build`: compile en ESM vers `dist/`
- `npm run start`: lance l’exemple TypeScript avec tsx (`src/main.ts`)
- `npm run dev`: lance l’exemple en mode watch

---

## 2. Concepts sans jargon

- Produit: ce que vous stockez (ex: “Widget”). UoM de base (ex: “pcs”).
- Entrepôt: un lieu physique (ex: “WH-Paris”).
- Emplacement (bin): sous-zone d’un entrepôt (ex: “A1-01”).
- Lot (batch): un colis/une réception avec une quantité, un coût unitaire et (optionnel) une date d’expiration.
- Réserver: mettre de côté pour une commande, sans sortir du stock.
- Expédier: sortir du stock (décrémenter la quantité). FEFO permet d’écouler d’abord ce qui expire le plus tôt.
- Valorisation: valoriser la sortie (FIFO/LIFO/WA).
- Landed cost: coûts additionnels (transport, douane) répartis sur les lots.
- Revalorisation: fixer un nouveau coût unitaire à tous les lots d’un produit.
- RMA/quarantaine: réceptionner un retour client séparément, non expédiable.

---

## 3. Exemple complet et commenté

Voici un exemple pas-à-pas. Vous pouvez le lancer via `npm run start` (tsx exécute `src/main.ts`).

```ts
import { InventoryEngine } from 'stockflow-lib';
import { EmailChannel } from 'stockflow-lib/channels/email';

// 1) Créez l’engine avec options (FIFO par défaut, interdit d’expédier un lot expiré)
const inv = new InventoryEngine({ defaultValuation: 'FIFO', forbidExpiredShipment: true });

// 2) Branchez un canal e-mail (ici un transport “console” de démonstration)
const consoleEmailTransport = { sendMail: async (opts: any) => console.log('[Email]', opts) };
inv.addNotificationChannel(new EmailChannel(consoleEmailTransport, {
	to: (n) => `ops+${n.type}@example.com`,
	subject: (n) => `[StockFlow] ${n.type.toUpperCase()} - ${n.severity}`,
}));
inv.configureNotifications({ enableMovementNotifications: true, expiryDaysThreshold: 21 });

// 3) Référentiels: produit/entrepôts/locations
const p = inv.addProduct({ sku: 'SKU-1', name: 'Widget', uom: 'pcs', uomConversions: { box: 10 } });
const w1 = inv.addWarehouse({ name: 'WH-Paris' });
const w2 = inv.addWarehouse({ name: 'WH-Lyon' });
inv.addLocation({ warehouseId: w1.id, code: 'A1-01' });
inv.addLocation({ warehouseId: w1.id, code: 'A1-02' });
inv.setReorderPoint(p.id, 5); // alerte interne si disponible <= 5

// 4) Réceptions (incluant conversions UoM et dates d’expiration)
inv.receive(p.id, w1.id, 20, 5, new Date('2025-01-01')); // 20 pcs @ 5
inv.receive(p.id, w1.id, 2, 5, new Date('2025-01-05'), { uom: 'box' }); // 2 box => 20 pcs @ 5
const soon = new Date(Date.now() + 14 * 24 * 3600 * 1000);
const far = new Date(Date.now() + 90 * 24 * 3600 * 1000);
inv.receive(p.id, w1.id, 3, 6, new Date('2025-01-10'), { expiresAt: soon, bin: 'A1-01' });
inv.receive(p.id, w1.id, 4, 7, new Date('2025-01-12'), { expiresAt: far, bin: 'A1-01' });

// 5) Réserver puis libérer une partie
inv.reserve(p.id, w1.id, 5, 'FIFO');
inv.release(p.id, w1.id, 2);

// 6) Expédier (FEFO écoule d’abord ce qui expire le plus tôt)
const ship1 = inv.ship(p.id, w1.id, 3, 'FEFO');
console.log('Expédition FEFO coût =', ship1.cost, ship1.lotBreakdown);
// Expédier 1 boîte (10 pcs) en FIFO avec conversion UoM
const ship2 = inv.ship(p.id, w1.id, 1, 'FIFO', new Date(), { uom: 'box' });
console.log('Expédition 1 box coût =', ship2.cost);

// 7) Transfert interne de bin A1-01 -> A1-02
const newLotId = inv.internalTransferBin(p.id, w1.id, 2, 'A1-01', 'A1-02', 'FIFO');
console.log('Nouveau lot après transfert interne:', newLotId);

// 8) Landed costs (répartition proportionnelle) et revalorisation
// Astuce: gardez trace des lotIds renvoyés par receive si vous voulez les cibler
inv.applyLandedCost(p.id, w1.id, inv.getMovements().flatMap(m => m.lotIds ?? []).slice(0,2), 50);
inv.revalue(p.id, w1.id, 6.5);

// 9) Transfert vers un autre entrepôt
inv.transfer(p.id, w1.id, w2.id, 5, 'FIFO');

// 10) RMA: retour en quarantaine (non expédiable)
inv.rmaReceive(p.id, w1.id, 2, 0, new Date(), { reasonCode: 'DEFECT', bin: 'A1-01' });

// 11) Requêtes utiles
console.log('Niveaux WH1:', inv.getStockLevel(p.id, w1.id));
console.log('Niveaux WH2:', inv.getStockLevel(p.id, w2.id));
console.log('Snapshot WH1:', inv.snapshot(p.id, w1.id));
console.log('Valorisation WA WH1:', inv.valuation(p.id, w1.id, 'WEIGHTED_AVERAGE'));
console.log('Réappro WH1 nécessaire ?', inv.needsReorder(p.id, w1.id));
console.log('Mouvements totaux:', inv.getMovements().length);
```

Ce que fait cet exemple:
- crée les référentiels et configure des notifications
- reçoit des lots (avec UoM et dates d’expiration)
- réserve/libère/expédie (FEFO et conversion UoM)
- transfère en interne et entre entrepôts
- applique des coûts additionnels et revalorise
- fournit des métriques (niveaux, snapshot, valorisation)

---

## 4. Notifications e-mail (simple)

Le moteur émet `notification.created`. Vous pouvez ajouter un canal e-mail:

```ts
import { EmailChannel } from 'stockflow-lib/channels/email';

const transport = { sendMail: async (opts: any) => {/* appel SMTP */} };
inv.addNotificationChannel(new EmailChannel(transport, {
	to: 'ops@example.com',
	subject: (n) => `[StockFlow] ${n.type}`,
}));
inv.configureNotifications({ enableMovementNotifications: true, expiryDaysThreshold: 30 });
```

Astuce: vous pouvez écouter directement:

```ts
inv.on('notification.created', (n) => console.log(n));
```

---

## 5. Exécuter l’exemple avec tsx

```bash
npm run start     # exécute src/main.ts directement
# ou
npm run dev       # watch + relance
```

---

## 6. FAQ rapide

- “Je dois expédier d’abord ce qui expire le plus tôt” → utilisez `ship(..., 'FEFO')` et laissez `forbidExpiredShipment: true`.
- “Je reçois parfois en boîtes” → passez `{ uom: 'box' }` à `receive` ou `ship` si des conversions existent sur le produit.
- “Je veux ajouter des frais de transport” → `applyLandedCost(productId, warehouseId, lotIds, totalCost)`.
- “J’ai des retours à isoler” → `rmaReceive(..., { status: 'QUARANTINE' })` (défaut).
- “Alerter mon équipe” → `addNotificationChannel(new EmailChannel(...))` et `configureNotifications(...)`.

---

## 7. Scripts utiles

- `npm run test`: exécute les tests (Vitest, couverture 100% lignes/fonctions)
- `npm run build`: compile en ESM vers `dist/`
- `npm run start`: lance `src/main.ts` via tsx
- `npm run dev`: mode watch avec tsx

---

## 8. Licence

MIT