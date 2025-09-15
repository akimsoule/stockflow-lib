// Exemple complet d'utilisation de la librairie StockFlow
// Pour exécuter: npm run build && node dist/main.js

import { InventoryEngine } from "./inventory";
import type { Notification } from "./types";
import { EmailChannel, type EmailTransport } from "./channels/email";

// Transport e-mail minimal: log vers la console
const consoleEmailTransport: EmailTransport = {
  sendMail: async ({ to, subject, text, html, headers }) => {
    // eslint-disable-next-line no-console
    console.log("[Email] to=%s subject=%s", to, subject);
    if (text) console.log(text);
    if (html) console.log(html);
    if (headers) console.log("[Headers]", headers);
  },
};

async function main() {
  // 1) Initialisation de l'engine avec options
  const inv = new InventoryEngine({
    defaultValuation: "FIFO",
    forbidExpiredShipment: true,
  });

  // 2) Bus de notifications: canal e-mail + configuration
  inv.addNotificationChannel(
    new EmailChannel(consoleEmailTransport, {
      to: (n: Notification) => `ops+${n.type}@example.com`,
      subject: (n) => `[StockFlow] ${n.type.toUpperCase()} - ${n.severity}`,
      format: (n) => ({
        text: `${n.message}\nref: p=${n.productId ?? ""} w=${
          n.warehouseId ?? ""
        } lot=${n.lotId ?? ""}`,
      }),
      headers: { "X-App": "StockFlow" },
    })
  );
  inv.configureNotifications({
    enableMovementNotifications: true,
    expiryDaysThreshold: 21,
  });

  // 3) Ecoute de quelques événements (mouvements, lots, notifications)
  inv.on("movement.created", (m) =>
    console.log("[movement]", m.type, m.quantity, "p=", m.productId)
  );
  inv.on("lot.created", ({ lot }) =>
    console.log("[lot.created]", lot.id, "qty=", lot.quantity, "bin=", lot.bin)
  );
  inv.on("lot.updated", ({ lot }) =>
    console.log("[lot.updated]", lot.id, "qty=", lot.quantity)
  );
  inv.on("lot.deleted", ({ lotId }) => console.log("[lot.deleted]", lotId));
  inv.on("notification.created", (n: Notification) =>
    console.log("[notification]", n.type, n.severity, n.message)
  );

  // 4) Référentiels: produit, entrepôts, emplacements, seuil de réappro
  const p = inv.addProduct({
    sku: "SKU-1",
    name: "Widget",
    uom: "pcs",
    uomConversions: { box: 10 },
  });
  const w1 = inv.addWarehouse({ name: "WH-Paris" });
  const w2 = inv.addWarehouse({ name: "WH-Lyon" });
  inv.addLocation({ warehouseId: w1.id, code: "A1-01" });
  inv.addLocation({ warehouseId: w1.id, code: "A1-02" });
  inv.setReorderPoint(p.id, 5);

  // 5) Réceptions (dont UoM et lots avec dates d'expiration)
  const r1 = inv.receive(p.id, w1.id, 20, 5, new Date("2025-01-01")); // 20 pcs @ 5
  const r2 = inv.receive(p.id, w1.id, 2, 5, new Date("2025-01-05"), {
    uom: "box",
  }); // 2 box => 20 pcs @ 5
  const soon = new Date(Date.now() + 14 * 24 * 3600 * 1000); // expire sous 14 jours
  const far = new Date(Date.now() + 90 * 24 * 3600 * 1000);
  const fefo1 = inv.receive(p.id, w1.id, 3, 6, new Date("2025-01-10"), {
    expiresAt: soon,
    bin: "A1-01",
  });
  const fefo2 = inv.receive(p.id, w1.id, 4, 7, new Date("2025-01-12"), {
    expiresAt: far,
    bin: "A1-01",
  });

  // 6) Réservations et libérations
  const reservedLots = inv.reserve(p.id, w1.id, 5, "FIFO");
  console.log("Reserved lot ids:", reservedLots);
  inv.release(p.id, w1.id, 2); // libère 2

  // 7) Expédition (FEFO), conversion UoM possible à l'expédition via opts.uom
  const ship1 = inv.ship(p.id, w1.id, 3, "FEFO");
  console.log(
    "Shipment FEFO cost:",
    ship1.cost,
    "breakdown:",
    ship1.lotBreakdown
  );
  // expédier 1 box (10 pcs) en FIFO
  const ship2 = inv.ship(p.id, w1.id, 1, "FIFO", new Date(), { uom: "box" });
  console.log("Shipment FIFO 1 box cost:", ship2.cost);

  // 8) Transfert interne entre emplacements (bins) dans le même entrepôt
  const newLotId = inv.internalTransferBin(
    p.id,
    w1.id,
    2,
    "A1-01",
    "A1-02",
    "FIFO"
  );
  console.log("Internal transfer new lot:", newLotId);

  // 9) Coûts additionnels (landed cost) répartis proportionnellement
  inv.applyLandedCost(p.id, w1.id, [r1.id, r2.id], 50); // +50 réparti sur r1 et r2

  // 10) Revalorisation (fixe tous les lots à un nouveau coût unitaire)
  inv.revalue(p.id, w1.id, 6.5);

  // 11) Transfert inter-entrepôts
  inv.transfer(p.id, w1.id, w2.id, 5, "FIFO");

  // 12) RMA: réception en quarantaine
  inv.rmaReceive(p.id, w1.id, 2, 0, new Date(), {
    reasonCode: "DEFECT",
    bin: "A1-01",
  });

  // 13) Requêtes: niveaux, snapshot, valorisation (WA), réappro
  const lvl1 = inv.getStockLevel(p.id, w1.id);
  const lvl2 = inv.getStockLevel(p.id, w2.id);
  const snap = inv.snapshot(p.id, w1.id);
  const valWA = inv.valuation(p.id, w1.id, "WEIGHTED_AVERAGE");
  console.log("WH1 level:", lvl1, "WH2 level:", lvl2);
  console.log("Snapshot WH1:", snap, "Valuation WA WH1:", valWA);
  console.log("Needs reorder WH1?", inv.needsReorder(p.id, w1.id));

  // 14) Affichage mouvements générés
  console.log("Movements total:", inv.getMovements().length);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
