import type { Page } from '@playwright/test';

/** Writes realistic diary records straight into IndexedDB (used for screenshots and the week view). */
export async function seedDiary(page: Page, today: string) {
  await page.evaluate(async (todayIso) => {
    const add = (s: string, n: number) => {
      const [y, m, d] = s.split('-').map(Number);
      const dt = new Date(y!, m! - 1, d! + n, 12);
      return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    };
    const r = (lo: number, hi: number) => ({ low: lo, high: hi });
    const foods = [
      ['breakfast', 'Porridge with banana', 1, 'serving', r(280, 340), r(270, 380), 'manual', null],
      ['breakfast', 'Coffee with milk', 250, 'ml', r(225, 275), r(30, 45), 'custom', null],
      ['lunch', 'Lentil soup', 300, 'g', r(240, 360), r(220, 300), 'ai', 'medium'],
      ['lunch', 'Wholemeal bread roll', 1, 'serving', r(55, 70), r(140, 190), 'ai', 'high'],
      ['lunch', 'Apple', 160, 'g', r(130, 190), r(70, 100), 'search', null],
      ['dinner', 'Chickpea curry with rice', 420, 'g', r(340, 500), r(520, 700), 'ai', 'low'],
      ['snacks', 'Oat flapjack', 1, 'serving', r(60, 70), r(260, 300), 'barcode', null],
    ] as const;
    const db: IDBDatabase = await new Promise((res, rej) => {
      const q = indexedDB.open('ladlelog', 1);
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    });
    const tx = db.transaction(['entries', 'dayNotes', 'customFoods'], 'readwrite');
    const es = tx.objectStore('entries');
    let t = 1;
    for (let day = -6; day <= 0; day++) {
      const date = add(todayIso, day);
      const skip = day === -4; // a gap is fine
      if (skip) continue;
      foods.forEach(([meal, name, amount, unit, grams, kcal, source, confidence], i) => {
        if (day !== 0 && i % 3 === (day + 7) % 3) return;
        const f = 1 + ((day + 6) % 3) * 0.08;
        es.put({
          id: `seed-${day}-${i}`, date, meal, name, amount, unit, grams,
          nutrients: { kcal: r(kcal.low * f, kcal.high * f), protein: r(5 * f, 9 * f), carbs: r(20 * f, 30 * f), fat: r(4 * f, 8 * f) },
          source, confidence, offCode: null, photoId: null, createdAt: t++,
        });
      });
    }
    tx.objectStore('dayNotes').put({ date: todayIso, text: 'Walked to the market for lunch.', updatedAt: 1 });
    tx.objectStore('customFoods').put({ id: 'cf1', name: 'Coffee with milk', per: { amount: 250, unit: 'ml' }, nutrients: { kcal: 38, protein: 2, carbs: 3, fat: 2 }, createdAt: 1 });
    await new Promise((res) => (tx.oncomplete = res));
    db.close();
  }, today);
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
