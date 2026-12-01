import type { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { addProduct, countProducts, type Kind, type NewProduct } from './products.ts';
import { t } from './texts.ts';

/** Thrown when the data file already has products. */
export class SeedRefusedError extends Error {}

const photosDir = new URL('../seed/photos/', import.meta.url);

// Sample products. Tea prices are for 100 g (spec 005, D1). Prices are whole koruny.
const samples: Omit<NewProduct, 'photo'>[] = [
  { kind: 'green', name: 'Sencha Kagoshima', price: 320, stock: 24,
    description: 'Japonský zelený čaj s jemnou sladkostí a svěží travnatou vůní.' },
  { kind: 'green', name: 'Lung Ching', price: 390, stock: 12,
    description: 'Čínský zelený čaj s plochými lístky a tónem pražených kaštanů.' },
  { kind: 'green', name: 'Gunpowder', price: 160, stock: 0,
    description: 'Zelený čaj stočený do kuliček. Silný a lehce kouřový, dobrý i s mátou.' },
  { kind: 'black', name: 'Assam Mokalbari', price: 240, stock: 30,
    description: 'Plný a sladový indický čaj. Snese i trochu mléka.' },
  { kind: 'black', name: 'Darjeeling First Flush', price: 420, stock: 8,
    description: 'Jarní sklizeň z Himálaje, lehká a květinová.' },
  { kind: 'black', name: 'Earl Grey', price: 190, stock: 40,
    description: 'Černý čaj s bergamotem. Klasika na každý den.' },
  { kind: 'oolong', name: 'Tie Guan Yin', price: 360, stock: 15,
    description: 'Lehce oxidovaný oolong s květinovou vůní orchideje.' },
  { kind: 'oolong', name: 'Da Hong Pao', price: 540, stock: 6,
    description: 'Pražený skalní oolong z pohoří Wu-i. Tmavý, minerální a hřejivý.' },
  { kind: 'herbal', name: 'Máta peprná', price: 120, stock: 50,
    description: 'Celé lístky máty. Osvěží za tepla i za studena.' },
  { kind: 'herbal', name: 'Heřmánek', price: 110, stock: 35,
    description: 'Celé květy heřmánku na klidný večer.' },
  { kind: 'herbal', name: 'Rooibos', price: 150, stock: 20,
    description: 'Jihoafrický keř bez kofeinu, přirozeně nasládlý.' },
  { kind: 'teaware', name: 'Litinová konvice 0,8 l', price: 1290, stock: 4,
    description: 'Japonská konvice z litiny se sítkem. Dlouho drží teplo.' },
  { kind: 'teaware', name: 'Skleněná konvice 1 l', price: 690, stock: 7,
    description: 'Konvice z varného skla se sítkem z nerezové oceli.' },
  { kind: 'teaware', name: 'Porcelánový šálek', price: 240, stock: 18,
    description: 'Bílý šálek na 150 ml, pro zelené čaje i oolongy.' },
];

function photoOf(kind: Kind): NewProduct['photo'] {
  return { bytes: readFileSync(new URL(`${kind}.svg`, photosDir)), type: 'image/svg+xml' };
}

/**
 * Fills an empty data file with sample products and photos, in one transaction.
 * Returns how many products it added. A data file with any product, hidden or not, is refused.
 */
export function seedProducts(db: DatabaseSync, file = ':memory:'): number {
  db.exec('BEGIN IMMEDIATE');
  try {
    if (countProducts(db) > 0) throw new SeedRefusedError(t.seedRefused(file));
    for (const sample of samples) addProduct(db, { ...sample, photo: photoOf(sample.kind) });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return samples.length;
}
