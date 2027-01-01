import { createHash } from "node:crypto";
import { documents } from "./agents.js";
import { suite, topics } from "./suite.js";

// Adjacent logistics SOPs sharing real warehouse vocabulary without contradicting metric contracts.
export const distractors = [
  "ops-sla-01 | Dock door reservations close 90 minutes before carrier arrival at every regional hub. Drivers without a confirmed slot wait in overflow staging until bay turnover completes.",
  "ops-sla-02 | Pallet wrap tension audits run at the start of each weekday shift. Outbound freight requires three overlapping film passes around base corners before forklift release.",
  "ops-sla-03 | Weekend linehaul cutoffs shift two hours earlier on Saturdays for regional carrier depots. Trailers sealed after cutoff roll into Monday morning dispatch queues without exception.",
  "ops-sla-04 | Battery swap logs for electric reach trucks record serial ID, voltage check, and operator badge before releasing equipment onto inbound hub aisles.",
  "ops-sla-05 | Cross-dock sorting lanes enforce a 45-minute dwell guideline for ambient cartons moving between regional hub transfers and linehaul trailers.",
  "ops-sla-06 | Receiving dock clerks photograph broken shrink wrap on inbound pallets before signing carrier bills of lading, logging exception tickets for vendor reconciliation.",
  "ops-sla-07 | Cycle counting teams audit 5 percent of high-velocity SKU bins each week to keep inventory records aligned with physical shelf counts.",
  "ops-sla-08 | Thermal label printer heads are cleaned with alcohol wipes every 2,000 outbound cartons to prevent barcode smudges during carrier sortation.",
  "ops-sla-09 | Mezzanine chute sensors trigger yellow warning beacons when carton accumulation exceeds 80 percent capacity during afternoon peak waves.",
  "ops-sla-10 | Hazardous battery shipments require lithium UN-class diamond labels placed flat on the largest side panel, never folded across seam edges.",
  "ops-sla-11 | Empty returnable totes stack twelve high inside marked staging grids near bay 14 awaiting backhaul carrier pickup.",
  "ops-sla-12 | Regional hub snow-day protocols permit temporary staging of dry cartons inside indoor aisle buffers until exterior apron de-icing finishes.",
  "carrier-bulletin-13 | Seasonal surcharge notices for Q1 regional carrier lanes apply only to oversized freight exceeding 120 cm on any single edge.",
  "carrier-bulletin-14 | Trailer seal verification requires matching the physical bolt number against the outbound manifest PDF prior to yard gate departure.",
  "carrier-bulletin-15 | Drop-trailer pool counts are reconciled every Tuesday at 06:00 local time between hub yard marshals and carrier dispatch coordinators.",
  "carrier-bulletin-16 | Driver rest-area access near the North and East hubs stays open overnight for linehaul tractors carrying sealed transit loads.",
  "carrier-bulletin-17 | Fuel surcharge index updates publish on the first business Monday of each month and apply to freight invoice line items only.",
  "carrier-bulletin-18 | Oversized rug and tube cartons route through manual roller conveyors rather than high-speed tilt-tray hub sorters.",
  "carrier-bulletin-19 | Carrier portal EDI 214 milestone feeds retry every 15 minutes during scheduled weekend maintenance windows.",
  "carrier-bulletin-20 | Third-party drayage invoices must cite the master appointment reference number and inbound container tare weight.",
  "carrier-bulletin-21 | Liftgate delivery appointments for commercial addresses require advance confirmation at least one business day before carrier dispatch.",
  "carrier-bulletin-22 | Empty flatbed trailers returning from regional depots undergo floor-nail inspection before joining outbound pallet rotation.",
  "hub-handoff-23 | Morning standup notes summarize bay utilization, staffing attendance, forklift downtime, and projected inbound trailer volume for the next eight hours.",
  "hub-handoff-24 | Conveyor belt emergency-stop pull cords are tested weekly by facility maintenance and recorded in the locked hub safety binder.",
  "hub-handoff-25 | Stretch-wrapper turntable speed drops from 12 RPM to 8 RPM for tall light cartons stacked over 160 cm to prevent toppling.",
  "hub-handoff-26 | Mezzanine replenishment carts prioritize bins falling below two hours of projected wave pick demand during peak retail promotions.",
  "hub-handoff-27 | Cold-chain insulated totes receive gel packs conditioned to 2 degrees Celsius inside staging coolers for 12 hours prior to use.",
  "hub-handoff-28 | Floor sweeping robots operate between 02:00 and 04:00 local time when outbound dock lanes clear after final night departures.",
  "hub-handoff-29 | Scale calibration weights of 10 kg and 25 kg are verified against certified check logs on the first Friday of every month.",
  "hub-handoff-30 | Yard jockey handheld radios switch to backup channel 4 whenever primary repeater maintenance runs at South hub.",
  "hub-handoff-31 | Corrugated box recycling balers trigger automatic service alerts when wire spools drop below 20 percent remaining length.",
  "hub-handoff-32 | Visitor high-visibility vests and toe-cap guards are signed out at the security desk and returned before facility exit.",
  "hub-handoff-33 | Spare pallet jacks park inside painted yellow zones adjacent to battery bays to keep fire egress aisles unobstructed.",
  "hub-handoff-34 | Lighting motion sensors along low-velocity reserve racks maintain 20 percent baseline dimming between picker passes.",
  "quarterly-changelog-35 | Q4 warehouse software release added batch barcode reprint buttons and keyboard shortcuts for receiving station terminals.",
  "quarterly-changelog-36 | Mobile scanner firmware update improved screen legibility in glare-heavy yard docks and extended standby battery duration.",
  "quarterly-changelog-37 | Facility HVAC scheduling lowered heating setpoints by 1.5 degrees overnight inside reserve storage zones without affecting office wings.",
  "quarterly-changelog-38 | Parking lot striping refreshed 18 tractor staging stalls and repainted pedestrian crosswalk markings near gate 2.",
  "quarterly-changelog-39 | Cafeteria vending suppliers rotated stock schedules to restock fresh sandwiches prior to the 11:30 second-shift meal break.",
  "quarterly-changelog-40 | IT rotated Wi-Fi access point channels on mezzanine aisles B through F to eliminate roaming drops on handheld terminals.",
  "quarterly-changelog-41 | Maintenance replaced pneumatic air lines on dock levelers 7 through 10 and updated preventative greasing intervals.",
  "quarterly-changelog-42 | Finance standardized freight accrual coding across regional cost centers to simplify monthly close reconciliation spreadsheets.",
  "quarterly-changelog-43 | Procurement onboarded a backup corrugated tape supplier using water-activated kraft strips for heavy export cartons.",
  "quarterly-changelog-44 | Security upgraded badge readers at north employee entrances to support encrypted proximity cards with faster tap response.",
  "quarterly-changelog-45 | Training updated ergonomic lifting posters near bulk-pick stations with QR links to two-minute stretch videos.",
  "picklist-audit-46 | Voided shipping labels must be struck through with black marker and placed inside shredding bins rather than discarded intact.",
  "picklist-audit-47 | Tote dividers lock flat along center channels before robotic arm transfers enter automated vertical lift modules.",
  "picklist-audit-48 | Dunnage air-pillow dispensers calibrate fill pressure according to ambient warehouse humidity readings each Monday morning.",
  "picklist-audit-49 | Return-to-vendor pallet tags use bright orange stock and include the purchase-order reference and quarantine bay number.",
  "picklist-audit-50 | Gift-wrap station benches restock tissue sheets and ribbon spools at shift change without blocking standard outbound lanes.",
  "picklist-audit-51 | Regional customs brokers require commercial invoice copies attached in clear exterior pouches for cross-border parcel shipments.",
  "picklist-audit-52 | Bulk stretch film rolls store upright on climate-stable racks away from exterior loading doors to avoid brittle edges.",
  "picklist-audit-53 | Fire extinguisher pressure gauges along outbound pack walls are initialed monthly by certified floor safety leads.",
  "picklist-audit-54 | Acoustic foam panels around high-speed sorter curves reduced decibel readings by 6 dB near supervisor desk enclosures.",
];

export const scaleCounts = { "1x": 6, "3x": 18, "10x": 60 };

export function corpusForScale(scale = "1x") {
  if (!Object.hasOwn(scaleCounts, scale)) {
    throw Error("Unknown scale: " + scale);
  }
  const extra = scaleCounts[scale] - documents.length;
  return [...documents, ...distractors.slice(0, extra)];
}

export function scaleDigest(scale = "1x") {
  return createHash("sha256")
    .update(JSON.stringify(corpusForScale(scale)))
    .digest("hex");
}

// 6 stratified cases (1 per topic across pilot, paraphrase, and memory alias kinds).
export const scaleSliceTasks = topics.map((topic, idx) => {
  const kind = idx % 3 === 0 ? "pilot" : idx % 3 === 1 ? "paraphrase" : "memory";
  return suite.find((t) => t.topic === topic && t.kind === kind);
});
